export const COLLECTION_EVENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS collection_event_feed (
 workspace TEXT PRIMARY KEY, epoch TEXT NOT NULL, last_issued INTEGER NOT NULL DEFAULT 0,
 purged_through INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS collection_event (
 workspace TEXT NOT NULL, sequence INTEGER NOT NULL, recorded_ms INTEGER NOT NULL, event TEXT NOT NULL,
 PRIMARY KEY(workspace,sequence), FOREIGN KEY(workspace) REFERENCES collection_event_feed(workspace)
);
CREATE TABLE IF NOT EXISTS collection_failure_receipt (
 workspace TEXT NOT NULL, producer TEXT NOT NULL, observed_ms INTEGER NOT NULL,
 event_id TEXT NOT NULL UNIQUE, PRIMARY KEY(workspace,producer,observed_ms)
);
`;
