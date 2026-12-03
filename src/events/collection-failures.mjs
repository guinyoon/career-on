import {randomBytes, randomUUID} from 'node:crypto';
import {EVENT_RETENTION_MS, EventLogError} from './log.mjs';
import {validateContract} from '../contract-validate.mjs';

export class CollectionFailureLog {
  constructor(db, workspace, {clock = Date.now} = {}) {
    this.db = db;
    this.workspace = workspace;
    this.clock = clock;
    db.prepare('INSERT OR IGNORE INTO collection_event_feed(workspace,epoch) VALUES(?,?)')
      .run(workspace, randomBytes(8).toString('hex'));
  }

  state() {
    return this.db.prepare('SELECT epoch,last_issued AS lastIssued,purged_through AS purgedThrough FROM collection_event_feed WHERE workspace=?')
      .get(this.workspace);
  }

  recordFailure(producer, observedMs) {
    if (!this.db.isTransaction) throw new Error('collection failure publication requires the receipt transaction');
    const old = this.db.prepare('SELECT 1 FROM collection_failure_receipt WHERE workspace=? AND producer=? AND observed_ms=?')
      .get(this.workspace, producer, observedMs);
    if (old) return;
    this.purge();
    const {lastIssued} = this.state();
    const eventId = 'EVT-' + randomUUID();
    const event = {schemaVersion: 1, eventId, sequence: lastIssued + 1,
      occurredAt: new Date(observedMs).toISOString(), type: 'collection.failed',
      subjectRef: {kind: 'collection_run', id: 'RUN-' + randomUUID()}, payload: {schemaVersion: 1}};
    if (!validateContract('event', event)) throw new Error('invalid collection failure event');
    this.db.prepare('INSERT INTO collection_failure_receipt VALUES(?,?,?,?)').run(this.workspace, producer, observedMs, eventId);
    this.db.prepare('INSERT INTO collection_event VALUES(?,?,?,?)')
      .run(this.workspace, event.sequence, this.clock(), JSON.stringify(event));
    this.db.prepare('UPDATE collection_event_feed SET last_issued=? WHERE workspace=?').run(event.sequence, this.workspace);
  }

  purge() {
    const ownsTransaction = !this.db.isTransaction;
    if (ownsTransaction) this.db.exec('BEGIN IMMEDIATE');
    try {
      const edge = this.db.prepare('SELECT MAX(sequence) AS edge FROM collection_event WHERE workspace=? AND recorded_ms<?')
        .get(this.workspace, this.clock() - EVENT_RETENTION_MS).edge;
      if (edge !== null) {
        this.db.prepare('DELETE FROM collection_event WHERE workspace=? AND sequence<=?').run(this.workspace, edge);
        this.db.prepare('UPDATE collection_event_feed SET purged_through=MAX(purged_through,?) WHERE workspace=?').run(edge, this.workspace);
      }
      if (ownsTransaction) this.db.exec('COMMIT');
    } catch (error) {
      if (ownsTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  page({after = null, limit = 50, types = null} = {}) {
    const {purgedThrough, lastIssued} = this.state();
    if (after !== null && after < purgedThrough) throw new EventLogError('cursor_expired', 'expired');
    if (after !== null && after > lastIssued) throw new EventLogError('invalid_cursor', 'ahead');
    const rows = this.db.prepare('SELECT event FROM collection_event WHERE workspace=? AND sequence>? AND sequence<=? ORDER BY sequence LIMIT ?')
      .all(this.workspace, after ?? purgedThrough, lastIssued, limit + 1);
    if (this.state().purgedThrough > (after ?? purgedThrough)) {
      throw new EventLogError('cursor_expired', 'retention advanced during page read');
    }
    const items = types && !types.includes('collection.failed') ? [] : rows.slice(0, limit).map(row => JSON.parse(row.event));
    const hasMore = items.length > 0 && rows.length > limit;
    return {items, hasMore, position: hasMore ? items.at(-1).sequence : lastIssued};
  }
}

export function collectionFailureEventSource(db, raw, {clock = Date.now} = {}) {
  let entries;
  try { entries = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(entries) || entries.length > 32) return null;
  const bindings = new Map();
  for (const entry of entries) {
    if (!entry || Object.keys(entry).sort().join(',') !== 'principalId,workspace'
        || typeof entry.principalId !== 'string' || !/^(?:jebris|discord|plugin:[a-z][a-z0-9-]{0,39})$/u.test(entry.principalId)
        || typeof entry.workspace !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,79}$/u.test(entry.workspace)
        || bindings.has(entry.principalId)) return null;
    bindings.set(entry.principalId, entry.workspace);
  }
  return {
    forPrincipal(principal) {
      const workspace = bindings.get(principal.id);
      if (!workspace) return null;
      return {log: () => new CollectionFailureLog(db, workspace, {clock})};
    },
  };
}
