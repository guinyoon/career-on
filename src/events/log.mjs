// Event feed producer API (P0-11; docs/program/API.md §2.2.3, contracts/v1/event.schema.json).
//
// Producers call `new EventLog(db).append({...})`, ideally inside the same transaction as the state change
// they describe (append never opens its own transaction, so it joins the caller's). Every event is validated
// against the v1 event contract and the personal-data guard BEFORE it is stored, so the feed can only ever
// serve contract-valid, personal-data-free items. The X-1 webhook outbox is expected to read this log by
// sequence; it does not need a second copy of the event.
//
// Ordering: `sequence` is SQLite AUTOINCREMENT. SQLite has one writer at a time, so sequences become visible
// in order and are never reused, even after retention removes the newest rows.
// Retention: 30 days by `recorded_ms`, purged contiguously from the oldest sequence; `purged_through` records
// the highest removed sequence so older cursors can be refused (cursor_expired) instead of silently skipping.
// Producer idempotency: an eventId may be appended again with identical content (no new row, `replayed`);
// different content under the same eventId is refused. Deterministic eventIds (e.g. derived from a batchId)
// therefore make a retried producer safe.
import {randomBytes, randomUUID} from 'node:crypto';
import {validateContract} from '../contract-validate.mjs';
import {assertNoPersonalData} from '../api-v1/personal-data.mjs';
import {bodyDigest} from '../api-v1/idempotency.mjs';

export const EVENT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
// Same list and order as contracts/v1/event.schema.json#/properties/type/enum (asserted by the tests).
export const EVENT_TYPES = Object.freeze([
  'opportunity.created', 'opportunity.revised', 'opportunity.state_changed', 'prep.task_state_changed',
  'proposal.published', 'decision.recorded', 'team.task_changed', 'team.scrum_submitted',
  'team.vote_finalized', 'activity.recorded', 'collection.failed', 'project.provision_requested', 'project.completed',
]);
export const MAX_PAGE = 100;

export class EventLogError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const kst = ms => new Date(ms + 9 * 3600000).toISOString().replace('Z', '+09:00');
// Stored form omits `sequence` (the row key); items are rebuilt in contract property order.
const stripped = ({sequence, ...rest}) => rest;
const withSequence = (stored, sequence) => ({
  schemaVersion: stored.schemaVersion, eventId: stored.eventId, sequence, occurredAt: stored.occurredAt,
  type: stored.type, subjectRef: stored.subjectRef, payload: stored.payload,
});

export class EventLog {
  constructor(db, {clock = () => Date.now(), retentionMs = EVENT_RETENTION_MS, newEpoch = () => randomBytes(8).toString('hex')} = {}) {
    if (!Number.isFinite(retentionMs) || retentionMs <= 0) throw new Error('retentionMs must be positive');
    const present = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('v1_event','v1_event_feed')").get().n;
    if (present !== 2) throw new Error('v1 event tables missing: Enterprise schema V15 required (scripts/migrate-enterprise-data-v15.mjs)');
    this.db = db;
    this.clock = clock;
    this.retentionMs = retentionMs;
    db.prepare('INSERT OR IGNORE INTO v1_event_feed (id, epoch, purged_through) VALUES (1, ?, 0)').run(newEpoch());
  }

  /** Feed position facts read in one statement: epoch, highest purged and highest issued sequence. */
  state() {
    const row = this.db.prepare("SELECT f.epoch AS epoch, f.purged_through AS purgedThrough, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'v1_event'), 0) AS lastIssued FROM v1_event_feed f WHERE f.id = 1").get();
    if (!row) throw new Error('v1 event feed row missing');
    return {epoch: row.epoch, purgedThrough: row.purgedThrough, lastIssued: Math.max(row.lastIssued, row.purgedThrough)};
  }

  /**
   * Append one event. `eventId` defaults to EVT-<uuid>, `occurredAt` to now in +09:00.
   * Returns {event, replayed}. Throws EventLogError invalid_event | event_conflict.
   */
  append({type, subjectRef, payload = {schemaVersion: 1}, occurredAt, eventId} = {}) {
    if (type === 'project.completed') throw new EventLogError('invalid_event', 'project completion requires its scoped project feed');
    if (type === 'collection.failed') throw new EventLogError('invalid_event', 'collection failures require a workspace feed');
    if (type === 'project.provision_requested') throw new EventLogError('invalid_event', 'project provisioning requires a workspace queue');
    const now = this.clock();
    const event = {
      schemaVersion: 1,
      eventId: eventId ?? 'EVT-' + randomUUID(),
      sequence: 1, // placeholder for validation; the stored sequence is assigned by SQLite
      occurredAt: occurredAt ?? kst(now),
      type,
      subjectRef,
      payload,
    };
    if (!validateContract('event', event)) throw new EventLogError('invalid_event', 'event does not satisfy the v1 event contract');
    try { assertNoPersonalData(event); } catch { throw new EventLogError('invalid_event', 'event carries personal data'); }
    const existing = this.db.prepare('SELECT sequence, event FROM v1_event WHERE event_id = ?').get(event.eventId);
    if (existing) {
      const stored = JSON.parse(existing.event);
      // Key order of producer objects is irrelevant; content is compared canonically.
      if (bodyDigest(stored) !== bodyDigest(stripped(event))) throw new EventLogError('event_conflict', 'eventId was already appended with different content');
      return {event: withSequence(stored, existing.sequence), replayed: true};
    }
    this.purge(now);
    const text = JSON.stringify(stripped(event));
    const result = this.db.prepare('INSERT INTO v1_event (event_id, type, subject_kind, subject_id, occurred_at, recorded_ms, event) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(event.eventId, event.type, event.subjectRef.kind, event.subjectRef.id, event.occurredAt, now, text);
    return {event: {...event, sequence: Number(result.lastInsertRowid)}, replayed: false};
  }

  /** Remove events recorded before the retention window, contiguously from the oldest. Returns rows removed. */
  purge(now = this.clock()) {
    const cutoff = now - this.retentionMs;
    const edge = this.db.prepare('SELECT max(sequence) AS s FROM v1_event WHERE recorded_ms < ?').get(cutoff).s;
    if (edge === null || edge === undefined) return 0;
    const removed = Number(this.db.prepare('DELETE FROM v1_event WHERE sequence <= ?').run(edge).changes);
    this.db.prepare('UPDATE v1_event_feed SET purged_through = max(purged_through, ?) WHERE id = 1').run(edge);
    return removed;
  }

  /**
   * Read events after `after` (a sequence; null = from the oldest retained) in sequence order.
   * The upper bound is fixed before reading so `position` never skips an event that was not yet visible.
   * Returns {items, hasMore, position} where `position` is the sequence the next read continues after.
   * Throws EventLogError cursor_expired (after < purgedThrough) | invalid_cursor (after > lastIssued).
   */
  page({after = null, limit = 50, types = null} = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE) throw new EventLogError('invalid_limit', 'limit must be 1-' + MAX_PAGE);
    const {purgedThrough, lastIssued} = this.state();
    if (after !== null) {
      if (!Number.isSafeInteger(after) || after < 0 || after > lastIssued) throw new EventLogError('invalid_cursor', 'cursor is ahead of the feed');
      if (after < purgedThrough) throw new EventLogError('cursor_expired', 'cursor is older than the retention window');
    }
    const from = after ?? purgedThrough;
    const filter = types && types.length ? ' AND type IN (' + types.map(() => '?').join(',') + ')' : '';
    const rows = this.db.prepare('SELECT sequence, event FROM v1_event WHERE sequence > ? AND sequence <= ?' + filter + ' ORDER BY sequence LIMIT ?')
      .all(from, lastIssued, ...(types ?? []), limit + 1);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map(row => withSequence(JSON.parse(row.event), row.sequence));
    const position = hasMore ? items[items.length - 1].sequence : Math.max(from, lastIssued);
    return {items, hasMore, position};
  }
}
