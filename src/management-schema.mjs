export const MANAGEMENT_SCHEMA=`
CREATE TABLE IF NOT EXISTS management_cycle (
 workspace TEXT NOT NULL, bucket INTEGER NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL, result TEXT NOT NULL,
 PRIMARY KEY(workspace,bucket)
);
CREATE TABLE IF NOT EXISTS management_issue (
 workspace TEXT NOT NULL, issue_key TEXT NOT NULL, department TEXT NOT NULL, kind TEXT NOT NULL,
 entity_id TEXT NOT NULL, state TEXT NOT NULL, first_at INTEGER NOT NULL, last_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,issue_key)
);
`;
