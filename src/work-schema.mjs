export const WORK_SCHEMA = `
CREATE TABLE IF NOT EXISTS project (
 workspace TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>=1),
 data TEXT NOT NULL, source_url TEXT, updated_at TEXT NOT NULL,
 PRIMARY KEY(workspace,id), UNIQUE(workspace,source_url)
);
CREATE TABLE IF NOT EXISTS task (
 workspace TEXT NOT NULL, id TEXT NOT NULL, project_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1), data TEXT NOT NULL, due_day TEXT,
 status TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(workspace,id), FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE INDEX IF NOT EXISTS task_project ON task(workspace,project_id);
CREATE INDEX IF NOT EXISTS task_due ON task(workspace,due_day,status);
CREATE TABLE IF NOT EXISTS work_history (
 workspace TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
 version INTEGER NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL,
 PRIMARY KEY(workspace,entity,entity_id,version)
);
CREATE TABLE IF NOT EXISTS work_outbox (
 event_id TEXT PRIMARY KEY, workspace TEXT NOT NULL, topic TEXT NOT NULL,
 entity_id TEXT NOT NULL, entity_version INTEGER NOT NULL, payload TEXT NOT NULL,
 created_at TEXT NOT NULL, UNIQUE(workspace,topic,entity_id,entity_version)
);
CREATE TABLE IF NOT EXISTS work_request (
 workspace TEXT NOT NULL, actor TEXT NOT NULL, operation TEXT NOT NULL,
 request_key TEXT NOT NULL, request_hash TEXT NOT NULL, result TEXT NOT NULL,
 PRIMARY KEY(workspace,actor,operation,request_key)
);
CREATE TABLE IF NOT EXISTS intake_receipt (
 workspace TEXT NOT NULL, batch_id TEXT NOT NULL, imported_at TEXT NOT NULL,
 PRIMARY KEY(workspace,batch_id)
);
`;
