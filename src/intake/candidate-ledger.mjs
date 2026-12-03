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
// listings stay two candidates even when they look identical. The full export can suggest review groups.
// Source health is kept per batch, so a failed or partial run is never read back as "no new
// postings". Deterministic, no network, no model calls.
//
// Storage (P1-D2): the ledger tables are part of the Enterprise database schema (added in V14; current V15)
// (src/candidate-ledger-schema.mjs), so the normal snapshot/restore path (src/recovery.mjs) covers them.
// P1-D kept them in a standalone file <root>/candidate-ledger.db (user_version 1); readLegacyCandidateLedger
// and importCandidateLedgerRows move such a file into the Enterprise database
// (scripts/migrate-enterprise-data-v15.mjs --import-ledger). The constructor never creates tables and never
// touches PRAGMA user_version: the Enterprise schema version belongs to schema-migration.mjs alone.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DomainError, Store } from '../store.mjs';
import { validateContract } from '../contract-validate.mjs';
import { groupDuplicateCandidates } from './dedup.mjs';
import {CollectionFailureLog} from '../events/collection-failures.mjs';
import { CANDIDATE_LEDGER_SCHEMA, CANDIDATE_LEDGER_TABLES } from '../candidate-ledger-schema.mjs';

/** Name of the P1-D standalone ledger file inside an Enterprise data root (legacy, import source only). */
export const CANDIDATE_LEDGER_FILE = 'candidate-ledger.db';
const LEGACY_LEDGER_VERSION = 1;
const RECEIPT_COLUMNS = ['workspace', 'batch_id', 'payload_digest', 'producer', 'observed_at', 'observed_ms', 'source_health', 'candidate_count', 'received_at'];
const OBSERVATION_COLUMNS = ['workspace', 'batch_id', 'listing_id', 'producer', 'observed_ms', 'candidate'];

const ledgerTablesPresent = db => db.prepare(
  "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN (" + CANDIDATE_LEDGER_TABLES.map(() => '?').join(',') + ')',
).get(...CANDIDATE_LEDGER_TABLES).n === CANDIDATE_LEDGER_TABLES.length;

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
    // Fail closed on a V13 (or older) Enterprise database instead of creating tables outside the migration.
    if (!ledgerTablesPresent(db)) {
      throw new Error('candidate ledger tables missing: Enterprise schema V15 required (scripts/migrate-enterprise-data-v15.mjs)');
    }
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
      if (batch.sourceHealth === 'failed') {
        new CollectionFailureLog(this.#db, this.#workspace, {clock: this.#clock}).recordFailure(batch.producer, observedMs);
      }
      return {
        status: 'created', alreadyImported: false, batchId: batch.batchId, digest,
        producer: batch.producer, sourceHealth: batch.sourceHealth, accepted: batch.candidates.length,
      };
    });
  }

  /** Stored outcome of one batch (GET /v1/candidates/batches/{batchId}); null when the batch is unknown. */
  receipt(batchId) {
    const row = this.#db.prepare(`SELECT batch_id, payload_digest, producer, observed_at, source_health, candidate_count, received_at
      FROM candidate_batch_receipt WHERE workspace=? AND batch_id=?`).get(this.#workspace, batchId);
    if (!row) return null;
    return {
      batchId: row.batch_id, payloadDigest: row.payload_digest, producer: row.producer, observedAt: row.observed_at,
      sourceHealth: row.source_health, accepted: row.candidate_count, receivedAt: row.received_at,
    };
  }

  /**
   * Per-producer source rows plus the run instants the candidate rows need. A producer's "run" is every batch
   * it recorded at one observedAt; the run's health is its least healthy batch.
   *
   * - lastAttemptAt: newest batch that was not `not_run` (the collector actually tried the source).
   * - lastCompleteAt / lastPartialAt / lastFailedAt: newest batch with that health (a later failure never
   *   erases an earlier success, REQ-OPP-005).
   * - consecutiveIncompleteRuns: this producer's newest runs that did not complete (partial, failed or not_run),
   *   counted back to its last complete run. A global run the producer is missing from is not a recorded run
   *   of that producer and is reported through inLatestRun=false instead.
   * - newInLatestRun: listings first observed in this producer's latest run.
   */
  #sourceState() {
    const ws = this.#workspace;
    const receipts = this.#db.prepare(`SELECT batch_id, producer, observed_at, observed_ms, source_health, candidate_count
      FROM candidate_batch_receipt WHERE workspace=? ORDER BY producer, observed_ms, batch_id`).all(ws);
    const latestRunMs = receipts.reduce((max, row) => Math.max(max, row.observed_ms), -Infinity);
    const producers = new Map();
    const lastAtKey = { complete: 'lastCompleteAt', partial: 'lastPartialAt', failed: 'lastFailedAt' };
    for (const row of receipts) {
      const entry = producers.get(row.producer) ?? {
        producer: row.producer, latestMs: -Infinity, batches: [], runs: [],
        lastAttemptAt: null, lastCompleteAt: null, lastPartialAt: null, lastFailedAt: null,
      };
      if (row.observed_ms > entry.latestMs) {
        entry.latestMs = row.observed_ms; entry.batches = []; entry.latestObservedAt = row.observed_at;
        entry.runs.push({ ms: row.observed_ms, health: row.source_health });
      }
      entry.batches.push(row);
      const run = entry.runs.at(-1);
      if (healthRank[row.source_health] < healthRank[run.health]) run.health = row.source_health;
      // Rows arrive in observed_ms order, so the last assignment is the newest instant.
      if (row.source_health !== 'not_run') entry.lastAttemptAt = row.observed_at;
      if (Object.hasOwn(lastAtKey, row.source_health)) entry[lastAtKey[row.source_health]] = row.observed_at;
      producers.set(row.producer, entry);
    }
    const firstSeen = this.#db.prepare(`SELECT producer, first_ms, COUNT(*) AS n FROM (
        SELECT producer, listing_id, MIN(observed_ms) AS first_ms FROM candidate_observation WHERE workspace=? GROUP BY producer, listing_id)
      GROUP BY producer, first_ms`).all(ws);
    const newCount = new Map(firstSeen.map(row => [row.producer + '\u0000' + row.first_ms, row.n]));
    const sources = [...producers.values()].map(entry => {
      let incompleteRuns = 0;
      for (let i = entry.runs.length - 1; i >= 0 && entry.runs[i].health !== 'complete'; i--) incompleteRuns++;
      return {
        producer: entry.producer,
        sourceHealth: entry.runs.at(-1).health,
        latestObservedAt: entry.latestObservedAt,
        latestBatchIds: entry.batches.map(b => b.batch_id),
        latestCandidateCount: entry.batches.reduce((n, b) => n + b.candidate_count, 0),
        lastAttemptAt: entry.lastAttemptAt,
        lastCompleteAt: entry.lastCompleteAt,
        lastPartialAt: entry.lastPartialAt,
        lastFailedAt: entry.lastFailedAt,
        consecutiveIncompleteRuns: incompleteRuns,
        newInLatestRun: newCount.get(entry.producer + '\u0000' + entry.latestMs) ?? 0,
        // A source missing from the newest run was not checked in that run.
        inLatestRun: entry.latestMs === latestRunMs,
      };
    });
    const incompleteSources = sources.filter(s => s.sourceHealth !== 'complete' || !s.inLatestRun).map(s => s.producer);
    return {
      latestRunMs,
      latestBySource: new Map([...producers.values()].map(entry => [entry.producer, entry.latestMs])),
      summary: {
        latestRunAt: Number.isFinite(latestRunMs) ? new Date(latestRunMs).toISOString() : null,
        // "No new postings" may only be claimed when at least one run exists and every source completed it.
        allSourcesComplete: sources.length > 0 && incompleteSources.length === 0,
        incompleteSources,
        sources,
      },
    };
  }

  /**
   * Latest observation per (producer, listingId) in (producer, listingId) order. `after` is an exclusive
   * keyset position; whole (producer, listingId) partitions are filtered before the window, so first/last
   * seen times stay exact on every page.
   */
  #candidateRows(latestBySource, { after = null, limit = null } = {}) {
    const params = [this.#workspace];
    let keyset = '';
    if (after) {
      keyset = ' AND (o.producer > ? OR (o.producer = ? AND o.listing_id > ?))';
      params.push(after.producer, after.producer, after.listingId);
    }
    let tail = '';
    if (limit !== null) { tail = ' LIMIT ?'; params.push(limit); }
    const rows = this.#db.prepare(`SELECT * FROM (
        SELECT o.producer, o.listing_id, o.batch_id, o.observed_ms, o.candidate, r.observed_at,
          MIN(o.observed_ms) OVER w AS first_ms, MAX(o.observed_ms) OVER w AS last_ms,
          ROW_NUMBER() OVER (PARTITION BY o.producer, o.listing_id ORDER BY o.observed_ms DESC, o.batch_id DESC) AS rn
        FROM candidate_observation o JOIN candidate_batch_receipt r ON r.workspace=o.workspace AND r.batch_id=o.batch_id
        WHERE o.workspace=?${keyset}
        WINDOW w AS (PARTITION BY o.producer, o.listing_id))
      WHERE rn = 1 ORDER BY producer, listing_id${tail}`).all(...params);
    return rows.map(row => ({
      producer: row.producer,
      ...JSON.parse(row.candidate),
      firstSeenAt: new Date(row.first_ms).toISOString(),
      lastSeenAt: row.observed_at,
      lastBatchId: row.batch_id,
      seenInLatestRun: row.last_ms === latestBySource.get(row.producer),
    }));
  }

  /**
   * Read model for clients (Discord feed via GET /v1/candidates/ledger, or the CLI export file). Per producer: latest run health,
   * last attempt / complete / partial / failed instants, consecutive incomplete runs and listings new in its latest run;
   * per (producer, listingId): the latest observation with first/last seen times. Full views can suggest duplicate groups.
   * Receipt-only consumers can opt out of candidate bodies and duplicate groups with includeCandidates=false.
   */
  exportView({includeDuplicateGroups = true, includeCandidates = true} = {}) {
    const { latestBySource, summary } = this.#sourceState();
    const candidates = includeCandidates ? this.#candidateRows(latestBySource) : [];
    return {
      schemaVersion: 1,
      kind: 'candidate-ledger-export',
      generatedAt: new Date(this.#clock()).toISOString(),
      ...summary,
      candidates,
      ...(includeCandidates && includeDuplicateGroups ? {possibleDuplicates: groupDuplicateCandidates(candidates)} : {}),
    };
  }

  /**
   * One page of the read model (GET /v1/candidates/ledger?limit=&cursor=). Every page carries the full source
   * summary (one row per producer) and at most `limit` candidates in stable (producer, listingId) order after the
   * exclusive key `after`. `next` is the key to continue from, or null on the last page. Its kind differs from the
   * full export on purpose: a page is never a complete candidate list and must not be read as one.
   */
  exportPage({ limit, after = null }) {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) invalid('invalid candidate page limit');
    if (after !== null && (!isObject(after) || typeof after.producer !== 'string' || typeof after.listingId !== 'string')) {
      invalid('invalid candidate page position');
    }
    const { latestBySource, summary } = this.#sourceState();
    const rows = this.#candidateRows(latestBySource, { after, limit: limit + 1 });
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      schemaVersion: 1,
      kind: 'candidate-ledger-page',
      generatedAt: new Date(this.#clock()).toISOString(),
      ...summary,
      items,
      next: rows.length > limit ? { producer: last.producer, listingId: last.listingId } : null,
    };
  }
}

/** Upper bound of one ledger page (API.md §2.1.7: limit 1..100). */
export const MAX_PAGE_LIMIT = 100;

const sameRow = (columns, a, b) => columns.every(column => a[column] === b[column]);
const objectSignature = db => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
  .map(row => JSON.stringify([row.type, row.name, row.tbl_name, row.sql?.replace(/\s+/g, ' ').trim() ?? null])).join('\n');

/**
 * Reads every row of a P1-D standalone ledger file read-only. Refuses anything that is not an intact
 * ledger file of version 1 holding exactly the expected tables and indexes.
 */
export function readLegacyCandidateLedger(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version !== LEGACY_LEDGER_VERSION) throw new Error('unsupported candidate ledger file version ' + version);
    if (!db.prepare('PRAGMA integrity_check').all().every(row => Object.values(row)[0] === 'ok')) throw new Error('candidate ledger file integrity check failed');
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('candidate ledger file foreign key check failed');
    const expected = new DatabaseSync(':memory:');
    try {
      expected.exec(CANDIDATE_LEDGER_SCHEMA);
      if (objectSignature(db) !== objectSignature(expected)) throw new Error('candidate ledger file has an unexpected schema');
    } finally {
      expected.close();
    }
    return {
      receipts: db.prepare('SELECT ' + RECEIPT_COLUMNS.join(',') + ' FROM candidate_batch_receipt ORDER BY workspace, batch_id').all().map(row => ({ ...row })),
      observations: db.prepare('SELECT ' + OBSERVATION_COLUMNS.join(',') + ' FROM candidate_observation ORDER BY workspace, batch_id, listing_id').all().map(row => ({ ...row })),
    };
  } finally {
    db.close();
  }
}

/**
 * Compares legacy rows with the Enterprise ledger tables without writing. A row already present with
 * identical values counts as present; the same key with any other value is a conflict.
 */
export function planCandidateLedgerImport(db, { receipts, observations }) {
  if (!ledgerTablesPresent(db)) throw new Error('candidate ledger tables missing: Enterprise schema V15 required');
  const getReceipt = db.prepare('SELECT ' + RECEIPT_COLUMNS.join(',') + ' FROM candidate_batch_receipt WHERE workspace=? AND batch_id=?');
  const getObservation = db.prepare('SELECT ' + OBSERVATION_COLUMNS.join(',') + ' FROM candidate_observation WHERE workspace=? AND batch_id=? AND listing_id=?');
  const plan = { receipts: { add: 0, present: 0 }, observations: { add: 0, present: 0 }, conflicts: [] };
  for (const row of receipts) {
    const existing = getReceipt.get(row.workspace, row.batch_id);
    if (!existing) plan.receipts.add++;
    else if (sameRow(RECEIPT_COLUMNS, existing, row)) plan.receipts.present++;
    else plan.conflicts.push({ table: 'candidate_batch_receipt', workspace: row.workspace, batchId: row.batch_id });
  }
  for (const row of observations) {
    const existing = getObservation.get(row.workspace, row.batch_id, row.listing_id);
    if (!existing) plan.observations.add++;
    else if (sameRow(OBSERVATION_COLUMNS, existing, row)) plan.observations.present++;
    else plan.conflicts.push({ table: 'candidate_observation', workspace: row.workspace, batchId: row.batch_id, listingId: row.listing_id });
  }
  return plan;
}

/**
 * Copies legacy rows into the Enterprise ledger in one transaction. Any conflict refuses the whole
 * import; every legacy row is re-read and compared before COMMIT. Rows are copied verbatim (digests,
 * receivedAt), so replay and 409 behaviour carry over unchanged.
 */
export function importCandidateLedgerRows(db, rows) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const plan = planCandidateLedgerImport(db, rows);
    if (plan.conflicts.length) {
      const error = new Error('candidate ledger import conflicts with existing rows: ' + plan.conflicts.length);
      error.conflicts = plan.conflicts;
      throw error;
    }
    const insertReceipt = db.prepare('INSERT OR IGNORE INTO candidate_batch_receipt(' + RECEIPT_COLUMNS.join(',') + ') VALUES(' + RECEIPT_COLUMNS.map(() => '?').join(',') + ')');
    const insertObservation = db.prepare('INSERT OR IGNORE INTO candidate_observation(' + OBSERVATION_COLUMNS.join(',') + ') VALUES(' + OBSERVATION_COLUMNS.map(() => '?').join(',') + ')');
    for (const row of rows.receipts) insertReceipt.run(...RECEIPT_COLUMNS.map(column => row[column]));
    for (const row of rows.observations) insertObservation.run(...OBSERVATION_COLUMNS.map(column => row[column]));
    const after = planCandidateLedgerImport(db, rows);
    if (after.conflicts.length || after.receipts.add || after.observations.add
      || after.receipts.present !== rows.receipts.length || after.observations.present !== rows.observations.length) {
      throw new Error('candidate ledger import verification failed');
    }
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('candidate ledger import foreign key check failed');
    db.exec('COMMIT');
    return { receipts: plan.receipts, observations: plan.observations };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Opens the candidate ledger of an Enterprise data root for one authenticated principal and closes it
 * afterwards. Callers (intake CLI, source-health CLI, cycle runner) never need to know where the ledger
 * is stored. The token comes from tokenFile or <root>/founder.token and must hold `scope` (rechecked in the DB).
 */
export function withCandidateLedger({ root = '.enterprise-data', tokenFile = null, scope, clock } = {}, fn) {
  if (typeof scope !== 'string') throw new Error('candidate ledger scope required');
  const dataRoot = resolve(root);
  const store = new Store(dataRoot);
  try {
    const token = readFileSync(tokenFile ? resolve(tokenFile) : join(dataRoot, 'founder.token'), 'utf8').trim();
    const principal = store.require(store.authenticate(token), scope);
    return fn(new CandidateLedger(store.db, principal.workspace, clock ? { clock } : {}));
  } finally {
    store.close();
  }
}
