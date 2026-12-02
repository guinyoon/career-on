// Enterprise schema V15 (P0-12 + P0-11): durable state of the external /v1 API.
//
// v1_idempotency  Idempotency-Key replay ledger (docs/program/API.md §2.1.6). One row per
//                 (principal, method, path, key) scope; the first response is stored and replayed
//                 for 30 days, then purged (src/api-v1/idempotency.mjs).
// v1_event        Append-only, contract-validated event feed (API.md §2.2.3, contracts/v1/event).
//                 `sequence` is AUTOINCREMENT so a number is never reused, even after retention
//                 purges the newest rows; cursors therefore stay monotonic across restarts.
// v1_event_feed   One row: the feed epoch (rotated by an isolated restore so cursors from another
//                 copy of the database are refused) and the highest purged sequence (older cursors
//                 answer 409 cursor_expired).
//
// work_outbox (work-schema.mjs) is NOT reused for the feed: it is keyed by workspace and internal
// topics, carries internal actor ids in its payload and has no monotonic sequence (TEXT primary key).
export const V1_API_SCHEMA = `
  CREATE TABLE IF NOT EXISTS v1_idempotency (
    scope_key TEXT PRIMARY KEY,
    principal_id TEXT NOT NULL,
    body_digest TEXT NOT NULL,
    status INTEGER NOT NULL,
    response_text TEXT NOT NULL,
    response_headers TEXT NOT NULL,
    created_ms INTEGER NOT NULL,
    expires_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS v1_idempotency_expiry ON v1_idempotency (expires_ms);
  CREATE TABLE IF NOT EXISTS v1_event (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    subject_kind TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    recorded_ms INTEGER NOT NULL,
    event TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS v1_event_type ON v1_event (type, sequence);
  CREATE INDEX IF NOT EXISTS v1_event_recorded ON v1_event (recorded_ms);
  CREATE TABLE IF NOT EXISTS v1_event_feed (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    epoch TEXT NOT NULL,
    purged_through INTEGER NOT NULL
  ) STRICT;
`;
export const V1_API_TABLES = Object.freeze(['v1_event', 'v1_event_feed', 'v1_idempotency']);
