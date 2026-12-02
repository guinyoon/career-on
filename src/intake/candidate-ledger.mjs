// Candidate ledger (P1-D): records collector batches that follow contracts/v1/candidate.schema.json.
//
// Idempotency follows WorkStore.importIntake (P1-A): the SHA-256 of the canonical JSON batch is
// stored per (workspace, batchId). The same batchId with the same digest is an idempotent replay
// that changes nothing; the same batchId with a different digest is a 409 conflict that changes
// nothing. importIntake itself is not called because it turns every item into a project + VERIFY
// task and rejects any sourceUrl that is already a project, so the second collection run of an
// unchanged listing would be a 409 instead of a new observation.
//
// Every observation is kept per (batchId, listingId). Nothing is merged by title or domain: two
// listings stay two candidates even when they look identical (grouping belongs to P1-F).
// Source health is kept per batch, so a failed or partial run is never read back as "no new
// postings". Deterministic, no network, no model calls.
//
// Storage: the Enterprise database schema is digest-locked (schema-migration.mjs, v13) and rejects
// unknown tables, so the ledger lives in its own SQLite file next to it in the same Enterprise data
// root (CANDIDATE_LEDGER_FILE). Moving these tables into the Enterprise schema needs a v14 migration.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DomainError } from '../store.mjs';
import { validateContract } from '../contract-validate.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS candidate_batch_receipt (
    workspace TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    payload_digest TEXT NOT NULL,
    producer TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    observed_ms INTEGER NOT NULL,
    source_health TEXT NOT NULL,
    candidate_count INTEGER NOT NULL,
    received_at TEXT NOT NULL,
    PRIMARY KEY (workspace, batch_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS candidate_batch_receipt_producer
    ON candidate_batch_receipt (workspace, producer, observed_ms);
  CREATE TABLE IF NOT EXISTS candidate_observation (
    workspace TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    producer TEXT NOT NULL,
    observed_ms INTEGER NOT NULL,
    candidate TEXT NOT NULL,
    PRIMARY KEY (workspace, batch_id, listing_id),
    FOREIGN KEY (workspace, batch_id) REFERENCES candidate_batch_receipt (workspace, batch_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS candidate_observation_listing
    ON candidate_observation (workspace, producer, listing_id, observed_ms);
`;

export const CANDIDATE_LEDGER_FILE = 'candidate-ledger.db';
const LEDGER_VERSION = 1;

/** Opens the ledger file inside an existing, already authenticated Enterprise data root. */
export function openCandidateLedgerDatabase(root) {
  const db = new DatabaseSync(join(root, CANDIDATE_LEDGER_FILE));
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

export const SOURCE_HEALTH = Object.freeze(['complete', 'partial', 'failed', 'not_run']);
// Worst first: the summary of a run reports its least healthy batch.
const healthRank = { failed: 0, not_run: 1, partial: 2, complete: 3 };

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Canonical JSON: sorted object keys, array order kept (same rule as WorkStore.importIntake). */
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(item => item === undefined ? 'null' : canonicalJson(item)).join(',') + ']';
  if (isObject(value)) {
    return '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function candidateBatchDigest(batch) {
  return 'sha256:' + createHash('sha256').update(canonicalJson(batch)).digest('hex');
}

function invalid(message, code = 'invalid_candidate_batch', status = 400) {
  const error = new DomainError(status, message);
  error.code = code;
  throw error;
}

/** Validates one batch against the v1 candidate contract plus cross-field rules the schema cannot state. */
export function validateCandidateBatch(batch) {
  if (!isObject(batch)) invalid('candidate batch must be a JSON object');
  if (Number.isInteger(batch.schemaVersion) && batch.schemaVersion !== 1) {
    invalid('unsupported candidate schemaVersion ' + batch.schemaVersion, 'unsupported_schema_version', 422);
  }
  if (!validateContract('candidate', batch)) invalid('candidate batch does not match contracts/v1/candidate.schema.json');
  const seen = new Set();
  for (const { listingId } of batch.candidates) {
    // Two rows with one listingId in a batch cannot both be kept and must not be merged silently.
    if (seen.has(listingId)) invalid('duplicate listingId in batch: ' + listingId);
    seen.add(listingId);
  }
  return batch;
}

export class CandidateLedger {
  #db;
  #workspace;
  #clock;

  // The caller supplies an Enterprise database connection and a server-resolved, authorized workspace.
  constructor(db, workspace, { clock = Date.now } = {}) {
    if (typeof workspace !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,79}$/.test(workspace)) invalid('invalid workspace');
    this.#db = db;
    this.#workspace = workspace;
    this.#clock = clock;
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version !== 0 && version !== LEDGER_VERSION) throw new Error('unsupported candidate ledger version ' + version);
    db.exec(schema);
    if (version === 0) db.exec('PRAGMA user_version=' + LEDGER_VERSION);
  }

  #transaction(fn) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.#db.exec('COMMIT');
      return value;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * Records one candidate batch. Returns `{status:'created'|'replayed', ...}`; throws DomainError 400/422
   * for contract violations and 409 (`code: 'idempotency_conflict'`) for a reused batchId with another payload.
   */
  record(batch) {
    validateCandidateBatch(batch);
    const digest = candidateBatchDigest(batch);
    const observedMs = Date.parse(batch.observedAt);
    return this.#transaction(() => {
      const receipt = this.#db.prepare('SELECT payload_digest AS digest FROM candidate_batch_receipt WHERE workspace=? AND batch_id=?')
        .get(this.#workspace, batch.batchId);
      if (receipt) {
        if (receipt.digest !== digest) {
          const error = new DomainError(409, 'candidate batch already recorded with a different payload');
          Object.assign(error, { code: 'idempotency_conflict', batchId: batch.batchId, existingDigest: receipt.digest, receivedDigest: digest });
          throw error;
        }
        return { status: 'replayed', alreadyImported: true, batchId: batch.batchId, digest, accepted: 0 };
      }
      this.#db.prepare('INSERT INTO candidate_batch_receipt VALUES(?,?,?,?,?,?,?,?,?)').run(
        this.#workspace, batch.batchId, digest, batch.producer, batch.observedAt, observedMs,
        batch.sourceHealth, batch.candidates.length, new Date(this.#clock()).toISOString());
      const insert = this.#db.prepare('INSERT INTO candidate_observation VALUES(?,?,?,?,?,?)');
      for (const candidate of batch.candidates) {
        insert.run(this.#workspace, batch.batchId, candidate.listingId, batch.producer, observedMs, JSON.stringify(candidate));
      }
      return {
        status: 'created', alreadyImported: false, batchId: batch.batchId, digest,
        producer: batch.producer, sourceHealth: batch.sourceHealth, accepted: batch.candidates.length,
      };
    });
  }

  /**
   * Read model for clients (Discord feed now, HTTP after P0-10). Per producer: latest run health and
   * lastCompleteAt; per (producer, listingId): the latest observation with first/last seen times.
   */
  exportView() {
    const ws = this.#workspace;
    const receipts = this.#db.prepare(`SELECT batch_id, producer, observed_at, observed_ms, source_health, candidate_count
      FROM candidate_batch_receipt WHERE workspace=? ORDER BY producer, observed_ms, batch_id`).all(ws);
    const latestRunMs = receipts.reduce((max, row) => Math.max(max, row.observed_ms), -Infinity);
    const producers = new Map();
    for (const row of receipts) {
      const entry = producers.get(row.producer) ?? { producer: row.producer, latestMs: -Infinity, batches: [], lastCompleteAt: null };
      if (row.observed_ms > entry.latestMs) { entry.latestMs = row.observed_ms; entry.batches = []; entry.latestObservedAt = row.observed_at; }
      if (row.observed_ms === entry.latestMs) entry.batches.push(row);
      if (row.source_health === 'complete') entry.lastCompleteAt = row.observed_at;
      producers.set(row.producer, entry);
    }
    const sources = [...producers.values()].map(entry => {
      const health = entry.batches.map(b => b.source_health).sort((a, b) => healthRank[a] - healthRank[b])[0];
      return {
        producer: entry.producer,
        sourceHealth: health,
        latestObservedAt: entry.latestObservedAt,
        latestBatchIds: entry.batches.map(b => b.batch_id),
        latestCandidateCount: entry.batches.reduce((n, b) => n + b.candidate_count, 0),
        lastCompleteAt: entry.lastCompleteAt,
        // A source missing from the newest run was not checked in that run.
        inLatestRun: entry.latestMs === latestRunMs,
      };
    });
    const latestBySource = new Map([...producers.values()].map(entry => [entry.producer, entry.latestMs]));
    const rows = this.#db.prepare(`SELECT o.producer, o.listing_id, o.batch_id, o.observed_ms, o.candidate, r.observed_at,
        MIN(o.observed_ms) OVER w AS first_ms, MAX(o.observed_ms) OVER w AS last_ms,
        ROW_NUMBER() OVER (PARTITION BY o.producer, o.listing_id ORDER BY o.observed_ms DESC, o.batch_id DESC) AS rn
      FROM candidate_observation o JOIN candidate_batch_receipt r ON r.workspace=o.workspace AND r.batch_id=o.batch_id
      WHERE o.workspace=?
      WINDOW w AS (PARTITION BY o.producer, o.listing_id)
      ORDER BY o.producer, o.listing_id`).all(ws).filter(row => row.rn === 1);
    const candidates = rows.map(row => ({
      producer: row.producer,
      ...JSON.parse(row.candidate),
      firstSeenAt: new Date(row.first_ms).toISOString(),
      lastSeenAt: row.observed_at,
      lastBatchId: row.batch_id,
      seenInLatestRun: row.last_ms === latestBySource.get(row.producer),
    }));
    const incompleteSources = sources.filter(s => s.sourceHealth !== 'complete' || !s.inLatestRun).map(s => s.producer);
    return {
      schemaVersion: 1,
      kind: 'candidate-ledger-export',
      generatedAt: new Date(this.#clock()).toISOString(),
      latestRunAt: Number.isFinite(latestRunMs) ? new Date(latestRunMs).toISOString() : null,
      // "No new postings" may only be claimed when at least one run exists and every source completed it.
      allSourcesComplete: sources.length > 0 && incompleteSources.length === 0,
      incompleteSources,
      sources,
      candidates,
    };
  }
}
