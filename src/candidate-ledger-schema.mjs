// Enterprise schema V14 (P1-D2): the candidate ledger (src/intake/candidate-ledger.mjs) lives in the
// Enterprise database so the normal snapshot/restore path (src/recovery.mjs) covers it.
// The table definitions are identical to the P1-D standalone ledger file (candidate-ledger.db,
// user_version 1), so an existing file can be imported row for row
// (importCandidateLedgerFile, scripts/migrate-enterprise-data-v14.mjs --import-ledger).
export const CANDIDATE_LEDGER_SCHEMA = `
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
export const CANDIDATE_LEDGER_TABLES = Object.freeze(['candidate_batch_receipt', 'candidate_observation']);
