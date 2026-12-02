// Idempotency-Key replay stores (docs/program/API.md §2.1.6).
//
// SqliteIdempotencyStore (production, schema V15 table v1_idempotency): the first response for a
// (principal, method, path, key) scope survives a restart and is replayed for 30 days; expired rows
// are purged on every write. IdempotencyStore (in memory, bounded by size and age) is a test helper:
// createV1Api refuses writes (503) unless one of the two is configured explicitly or a database is given.
import {createHash} from 'node:crypto';
import {V1Error} from './errors.mjs';

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,80}$/u;

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** Digest of the parsed body, independent of key order and whitespace. */
export const bodyDigest = body => 'sha256:' + createHash('sha256').update(canonical(body), 'utf8').digest('hex');

export function readIdempotencyKey(header) {
  if (header === undefined) throw new V1Error('idempotency_key_required', 'Idempotency-Key header required for writes');
  if (typeof header !== 'string' || !IDEMPOTENCY_KEY.test(header)) {
    throw new V1Error('invalid_field', 'Idempotency-Key must be 8-80 characters of [A-Za-z0-9_-]', {details: {field: 'Idempotency-Key'}});
  }
  return header;
}

export class IdempotencyStore {
  constructor({clock = () => Date.now(), ttlMs = 24 * 60 * 60 * 1000, maxEntries = 1000} = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new Error('maxEntries must be a positive integer');
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('ttlMs must be positive');
    this.clock = clock;
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.entries = new Map();
  }

  // The stored key is scoped by principal and operation, so two clients (or
  // two endpoints) never share a key space.
  static scope(principalId, method, path, key) {
    return JSON.stringify([principalId, method, path, key]);
  }

  get size() { return this.entries.size; }

  purge(now = this.clock()) {
    for (const [key, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(key);
  }

  /** Stored response for the same digest, null when unseen, 409 when the digest differs. */
  lookup(scopeKey, digest) {
    const now = this.clock();
    const entry = this.entries.get(scopeKey);
    if (!entry) return null;
    if (entry.expiresAt <= now) { this.entries.delete(scopeKey); return null; }
    if (entry.digest !== digest) {
      throw new V1Error('idempotency_conflict', 'Idempotency-Key was already used with a different request body');
    }
    return entry.response;
  }

  remember(scopeKey, digest, response) {
    const now = this.clock();
    this.purge(now);
    this.entries.delete(scopeKey);
    while (this.entries.size >= this.maxEntries) this.entries.delete(this.entries.keys().next().value);
    this.entries.set(scopeKey, {digest, response, expiresAt: now + this.ttlMs});
  }
}

export const IDEMPOTENCY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Durable replay store in the Enterprise database (schema V15). Same interface as IdempotencyStore.
 * Rows hold the replayed response only (status, body text, headers): never request bodies or tokens.
 */
export class SqliteIdempotencyStore {
  constructor(db, {clock = () => Date.now(), ttlMs = IDEMPOTENCY_RETENTION_MS} = {}) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('ttlMs must be positive');
    const present = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='v1_idempotency'").get().n;
    if (present !== 1) throw new Error('v1_idempotency table missing: Enterprise schema V15 required (scripts/migrate-enterprise-data-v15.mjs)');
    this.db = db;
    this.clock = clock;
    this.ttlMs = ttlMs;
    this.select = db.prepare('SELECT body_digest, status, response_text, response_headers, expires_ms FROM v1_idempotency WHERE scope_key = ?');
    this.removeOne = db.prepare('DELETE FROM v1_idempotency WHERE scope_key = ?');
    this.removeExpired = db.prepare('DELETE FROM v1_idempotency WHERE expires_ms <= ?');
    this.insert = db.prepare('INSERT OR REPLACE INTO v1_idempotency (scope_key, principal_id, body_digest, status, response_text, response_headers, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    this.count = db.prepare('SELECT count(*) AS n FROM v1_idempotency');
  }

  get size() { return this.count.get().n; }

  /** Delete every expired entry; returns the number removed. */
  purge(now = this.clock()) { return Number(this.removeExpired.run(now).changes); }

  lookup(scopeKey, digest) {
    const row = this.select.get(scopeKey);
    if (!row) return null;
    if (row.expires_ms <= this.clock()) { this.removeOne.run(scopeKey); return null; }
    if (row.body_digest !== digest) {
      throw new V1Error('idempotency_conflict', 'Idempotency-Key was already used with a different request body');
    }
    return {status: row.status, text: row.response_text, headers: JSON.parse(row.response_headers)};
  }

  remember(scopeKey, digest, response) {
    const now = this.clock();
    let principalId;
    try { principalId = JSON.parse(scopeKey)[0]; } catch { principalId = null; }
    if (typeof principalId !== 'string') throw new Error('idempotency scope key must come from IdempotencyStore.scope');
    this.purge(now);
    this.insert.run(scopeKey, principalId, digest, response.status, response.text, JSON.stringify(response.headers ?? {}), now, now + this.ttlMs);
  }
}
SqliteIdempotencyStore.scope = IdempotencyStore.scope;
