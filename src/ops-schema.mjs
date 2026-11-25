export const OPS_SCHEMA=`
CREATE TABLE IF NOT EXISTS reminder_ack (
 workspace TEXT NOT NULL, actor TEXT NOT NULL, reminder_key TEXT NOT NULL,
 acknowledged_at TEXT NOT NULL, PRIMARY KEY(workspace,actor,reminder_key)
);
CREATE TABLE IF NOT EXISTS schedule_observation (
 workspace TEXT NOT NULL, project_id TEXT NOT NULL, observation_id TEXT NOT NULL,
 observed_day TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workspace,project_id,observation_id),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS run (
 workspace TEXT NOT NULL, id TEXT NOT NULL, task_id TEXT NOT NULL, task_version INTEGER NOT NULL,
 status TEXT NOT NULL, priority INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 generation INTEGER NOT NULL DEFAULT 0, lease_actor TEXT, lease_until INTEGER,
 available_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 checkpoint TEXT, result TEXT, last_error TEXT,
 PRIMARY KEY(workspace,id), UNIQUE(workspace,task_id,task_version),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE INDEX IF NOT EXISTS run_claim ON run(workspace,status,available_at,priority,created_at);
CREATE TABLE IF NOT EXISTS run_log (
 workspace TEXT NOT NULL, run_id TEXT NOT NULL, seq INTEGER NOT NULL, actor TEXT NOT NULL,
 action TEXT NOT NULL, at INTEGER NOT NULL, detail TEXT,
 PRIMARY KEY(workspace,run_id,seq), FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id)
);
`;
