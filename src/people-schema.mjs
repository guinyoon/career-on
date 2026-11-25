export const PEOPLE_SCHEMA=`
CREATE TABLE IF NOT EXISTS employee (
 workspace TEXT NOT NULL,id TEXT NOT NULL,role_slot TEXT NOT NULL,principal_id TEXT NOT NULL,
 state TEXT NOT NULL,registered_by TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(workspace,id), UNIQUE(principal_id),
 FOREIGN KEY(principal_id) REFERENCES principal(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS employee_active_slot ON employee(workspace,role_slot) WHERE state='active';
CREATE TABLE IF NOT EXISTS employee_assessment (
 workspace TEXT NOT NULL,employee_id TEXT NOT NULL,assessor TEXT NOT NULL,decision TEXT NOT NULL,
 criteria TEXT NOT NULL,evidence TEXT NOT NULL,at TEXT NOT NULL,
 PRIMARY KEY(workspace,employee_id),FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE TABLE IF NOT EXISTS task_grant (
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,task_id TEXT NOT NULL,
 task_version INTEGER NOT NULL,project_version INTEGER NOT NULL,grantor TEXT NOT NULL,
 expires_at INTEGER NOT NULL,revoked_at INTEGER,evidence TEXT NOT NULL,
 PRIMARY KEY(workspace,id),FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE INDEX IF NOT EXISTS grant_lookup ON task_grant(workspace,employee_id,task_id,task_version);
CREATE TABLE IF NOT EXISTS run_authorization (
 workspace TEXT NOT NULL,run_id TEXT NOT NULL,generation INTEGER NOT NULL,grant_id TEXT NOT NULL,
 PRIMARY KEY(workspace,run_id,generation),FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id),
 FOREIGN KEY(workspace,grant_id) REFERENCES task_grant(workspace,id)
);
CREATE TABLE IF NOT EXISTS people_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,
 resource TEXT NOT NULL,at TEXT NOT NULL
);
`;
