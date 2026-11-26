export const RECONCILIATION_SCHEMA=`
CREATE TABLE IF NOT EXISTS unknown_review (
 workspace TEXT NOT NULL,kind TEXT NOT NULL,entity_id TEXT NOT NULL,
 snapshot_digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,reason TEXT NOT NULL,
 PRIMARY KEY(workspace,kind,entity_id),CHECK(kind IN ('run','research'))
);
CREATE TABLE IF NOT EXISTS unknown_disposition (
 workspace TEXT NOT NULL,kind TEXT NOT NULL,entity_id TEXT NOT NULL,
 snapshot_digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,reason TEXT NOT NULL,
 PRIMARY KEY(workspace,kind,entity_id),FOREIGN KEY(workspace,kind,entity_id) REFERENCES unknown_review(workspace,kind,entity_id)
);
`;
