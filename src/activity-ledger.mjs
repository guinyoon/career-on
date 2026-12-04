import {initializeAiEvidenceMetadata} from './ai-usage-evidence-ledger.mjs';
import {validateContract} from './contract-validate.mjs';
import {V1Error} from './api-v1/errors.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {bodyDigest, readIdempotencyKey, SqliteIdempotencyStore} from './api-v1/idempotency.mjs';

const kinds = new Set(['commit', 'pr', 'ci', 'comment', 'design_version']);
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const timestamp = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/iu;
function invalid(message) { throw new V1Error('invalid_field', message); }

export function activityInstant(value) {
  if (typeof value !== 'string' || !timestamp.test(value)) invalid('invalid activity timestamp');
  const calendarDay = new Date(value.slice(0, 10) + 'T00:00:00Z');
  const instant = Date.parse(value);
  if (!Number.isFinite(instant) || !Number.isFinite(calendarDay.valueOf())
      || calendarDay.toISOString().slice(0, 10) !== value.slice(0, 10)) {
    invalid('invalid activity timestamp');
  }
  return instant;
}
export function validateActivityBody(body) {
  assertNoPersonalData(body);
  if (!validateContract('activity', body)) invalid('activity request does not satisfy the v1 contract');
  for (const item of body.items) activityInstant(item.occurredAt);
  return body;
}
function cursorFor(scope, row) {
  return Buffer.from(JSON.stringify([1, scope, row.occurred_ms, row.activity_id])).toString('base64url');
}
function readCursor(value, scope) {
  if (value === null || value === undefined) return {instant: Number.MIN_SAFE_INTEGER, id: ''};
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,2048}$/u.test(value)) invalid('invalid activity cursor');
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) invalid('invalid activity cursor');
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 4 || parsed[0] !== 1 || parsed[1] !== scope
        || !Number.isSafeInteger(parsed[2]) || typeof parsed[3] !== 'string' || !identifier.test(parsed[3])) {
      invalid('activity cursor does not match this query');
    }
    return {instant: parsed[2], id: parsed[3]};
  } catch (error) {
    if (error instanceof V1Error) throw error;
    invalid('invalid activity cursor');
  }
}
export function readActivityRecord(row) {
  try {
    const item = JSON.parse(row.body);
    validateActivityBody({schemaVersion: 1, items: [item]});
    if (item.projectId !== row.project_id || item.activityId !== row.activity_id || item.kind !== row.kind
        || activityInstant(item.occurredAt) !== row.occurred_ms || bodyDigest(item) !== row.digest) {
      throw new Error('activity integrity mismatch');
    }
    return {...item, digest: row.digest};
  } catch {
    throw new V1Error('contract_violation', 'stored activity is invalid');
  }
}

export function createActivityLedger(db, {clock = Date.now} = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity (
      workspace TEXT NOT NULL, project_id TEXT NOT NULL, activity_id TEXT NOT NULL,
      kind TEXT NOT NULL, occurred_ms INTEGER NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL,
      PRIMARY KEY (workspace, project_id, activity_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS activity_timeline ON activity(workspace, project_id, occurred_ms, activity_id);
    CREATE TABLE IF NOT EXISTS v1_idempotency (
      scope_key TEXT PRIMARY KEY, principal_id TEXT NOT NULL, body_digest TEXT NOT NULL,
      status INTEGER NOT NULL, response_text TEXT NOT NULL, response_headers TEXT NOT NULL,
      created_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL
    ) STRICT;
  `);
  initializeAiEvidenceMetadata(db);
  const replay = new SqliteIdempotencyStore(db, {clock});
  const existing = db.prepare('SELECT digest FROM activity WHERE workspace=? AND project_id=? AND activity_id=?');
  const insert = db.prepare(`
    INSERT INTO activity (workspace, project_id, activity_id, kind, occurred_ms, body, digest)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const selectPage = db.prepare(`
    SELECT * FROM activity WHERE workspace=? AND project_id=? AND (? IS NULL OR kind=?)
      AND occurred_ms >= ? AND (occurred_ms > ? OR (occurred_ms = ? AND activity_id > ?))
    ORDER BY occurred_ms, activity_id LIMIT ?
  `);
  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function record(resolved) {
    let accepted = 0;
    let duplicates = 0;
    const rejected = [];
    for (const [index, {workspace, item}] of resolved.entries()) {
      const digest = bodyDigest(item);
      const prior = existing.get(workspace, item.projectId, item.activityId);
      if (prior) {
        if (prior.digest === digest) duplicates++;
        else rejected.push({index, code: 'idempotency_conflict'});
        continue;
      }
      insert.run(workspace, item.projectId, item.activityId, item.kind,
        activityInstant(item.occurredAt), JSON.stringify(item), digest);
      accepted++;
    }
    return {schemaVersion: 1, accepted, duplicates, rejected};
  }

  return {
    db,
    ingest({workspace, projectId, items}) {
      validateActivityBody({schemaVersion: 1, items});
      if (typeof workspace !== 'string' || !workspace || items.some(item => item.projectId !== projectId)) {
        invalid('activity project binding mismatch');
      }
      return transaction(() => record(items.map(item => ({workspace, item}))));
    },
    // The route revalidates all project/task grants before checking the request receipt.
    ingestRequest(principalId, key, body, resolved) {
      validateActivityBody(body);
      readIdempotencyKey(key);
      if (typeof principalId !== 'string' || !principalId || !Array.isArray(resolved)
          || resolved.length !== body.items.length || resolved.some((entry, index) =>
            typeof entry?.workspace !== 'string' || !entry.workspace || entry.item !== body.items[index])) {
        invalid('activity request binding mismatch');
      }
      const scopeKey = SqliteIdempotencyStore.scope(principalId, 'POST', '/v1/activity', key);
      const digest = bodyDigest({body, bindings: resolved.map(({workspace, item}) => [workspace, item.projectId])});
      return transaction(() => {
        const stored = replay.lookup(scopeKey, digest);
        if (stored) return {status: stored.status, body: stored.text,
          headers: {...stored.headers, 'Idempotent-Replayed': 'true'}};
        const result = record(resolved);
        const headers = {'Cache-Control': 'no-store'};
        replay.remember(scopeKey, digest, {status: 202, text: JSON.stringify(result), headers});
        return {status: 202, body: result, headers};
      });
    },
    list({workspace, projectId, kind = null, since = null, after = null, limit = 50}) {
      if ((kind !== null && !kinds.has(kind)) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        invalid('invalid activity kind or limit');
      }
      const sinceMs = since === null ? Number.MIN_SAFE_INTEGER : activityInstant(since);
      const scope = bodyDigest([workspace, projectId, kind, sinceMs]);
      const cursor = readCursor(after, scope);
      const rows = selectPage.all(workspace, projectId, kind, kind, sinceMs,
        cursor.instant, cursor.instant, cursor.id, limit + 1);
      const page = rows.slice(0, limit);
      return {schemaVersion: 1, projectId, items: page.map(readActivityRecord),
        nextCursor: rows.length > limit ? cursorFor(scope, page.at(-1)) : null};
    },
  };
}
