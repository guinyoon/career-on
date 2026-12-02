// Idempotency-Key replay store (docs/program/API.md §2.1.6).
// In-memory and bounded: entries expire after `ttlMs` and the oldest entry is
// evicted once `maxEntries` is reached. A restart forgets every key, so a
// client retry after a restart executes again; durable storage is a follow-up.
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
