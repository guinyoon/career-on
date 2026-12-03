import {randomUUID} from 'node:crypto';

const TYPES = ['opportunity.created', 'opportunity.revised', 'opportunity.state_changed'];
const COLLECTION_FAILURE = 'collection.failed';
const RETRY_MS = [60_000, 300_000, 1_800_000, 7_200_000];
const CLAIM_MS = 30_000;

// The caller supplies a dedicated outbox database and one destination's delivery worker.
export class WebhookOutbox {
  constructor(db, {clock = Date.now, includeDecisions = false, includeCollectionFailures = false} = {}) {
    this.db = db;
    this.clock = clock;
    this.types = [
      ...TYPES,
      ...(includeDecisions ? ['decision.recorded'] : []),
    ];
    this.stagedTypes = [...this.types, COLLECTION_FAILURE];
    if (includeCollectionFailures === true) this.types.push(COLLECTION_FAILURE);
    db.exec(`
      CREATE TABLE IF NOT EXISTS discord_outbox_feed (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        epoch TEXT NOT NULL,
        position INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS discord_outbox (
        sequence INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('ready','sending','retry','sent','dead','unknown')),
        attempts INTEGER NOT NULL DEFAULT 0,
        due_ms INTEGER NOT NULL,
        claim_id TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS discord_outbox_gate (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        blocked_until_ms INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS discord_outbox_due ON discord_outbox (state, due_ms, sequence);
    `);
  }

  // Copy the minimal public envelope and commit the cursor in the same transaction.
  // A restore or retention gap requires operator reconciliation before staging resumes.
  stage(log) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const saved = db.prepare('SELECT epoch, position FROM discord_outbox_feed WHERE id = 1').get();
      const {epoch, purgedThrough} = log.state();
      if (saved && saved.epoch !== epoch) throw new Error('outbox feed epoch changed');
      const from = saved?.position ?? purgedThrough;
      // Inspect every sequence so a deleted row cannot be mistaken for a filtered event.
      const {items, position} = log.page({after: from});
      const current = log.state();
      if (current.epoch !== epoch) throw new Error('outbox feed epoch changed');
      if (current.purgedThrough > from || position !== from + items.length ||
          items.some((event, index) => event.sequence !== from + index + 1)) {
        throw new Error('outbox feed retention gap');
      }
      const insert = db.prepare(`
        INSERT INTO discord_outbox (sequence, event_id, type, state, due_ms)
        VALUES (?, ?, ?, 'ready', ?) ON CONFLICT(event_id) DO NOTHING
      `);
      const now = this.clock();
      let count = 0;
      for (const event of items) {
        if (this.stagedTypes.includes(event.type)) {
          count += Number(insert.run(event.sequence, event.eventId, event.type, now).changes);
        }
      }
      db.prepare(`
        INSERT INTO discord_outbox_feed VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET position = excluded.position
      `).run(epoch, position);
      db.exec('COMMIT');
      return count;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  claim() {
    const now = this.clock();
    const db = this.db;
    // An expired claim could have sent successfully before its process stopped.
    db.prepare(`
      UPDATE discord_outbox SET state = 'unknown', claim_id = NULL WHERE state = 'sending' AND due_ms <= ?
    `).run(now);
    return db.prepare(`
      UPDATE discord_outbox SET state = 'sending', attempts = attempts + 1, claim_id = ?, due_ms = ?
      WHERE sequence = (SELECT sequence FROM discord_outbox
        WHERE state IN ('ready', 'retry') AND due_ms <= ?
        AND COALESCE((SELECT blocked_until_ms FROM discord_outbox_gate WHERE id = 1), 0) <= ?
        AND type IN (${this.types.map(() => '?').join(',')}) ORDER BY sequence LIMIT 1)
      RETURNING sequence, event_id AS eventId, type, attempts, claim_id AS claimId
    `).get(randomUUID(), now + CLAIM_MS, now, now, ...this.types) ?? null;
  }

  settle(claim, outcome, retryAfterMs = 0) {
    if (!['sent', 'dead', 'unknown', 'retry'].includes(outcome)) throw new RangeError('invalid delivery outcome');
    const now = this.clock();
    const backoff = RETRY_MS[claim.attempts - 1];
    const state = outcome === 'retry' && backoff === undefined ? 'dead' : outcome;
    const delay = state === 'retry' ? Math.min(Math.max(retryAfterMs, backoff), Number.MAX_SAFE_INTEGER - now) : 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.db.prepare(`
        UPDATE discord_outbox SET state = ?, due_ms = ?, claim_id = NULL
        WHERE sequence = ? AND state = 'sending' AND claim_id = ?
      `).run(state, now + delay, claim.sequence, claim.claimId);
      if (result.changes === 1 && outcome === 'retry') {
        const until = Math.min(Number.MAX_SAFE_INTEGER, now + (retryAfterMs || RETRY_MS[0]));
        this.db.prepare(`
          INSERT INTO discord_outbox_gate VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET blocked_until_ms = MAX(blocked_until_ms, excluded.blocked_until_ms)
        `).run(until);
      }
      this.db.exec('COMMIT');
      return result.changes === 1 ? state : 'unknown';
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
