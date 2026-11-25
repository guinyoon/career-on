export const COORDINATION_SCHEMA=`
CREATE TABLE IF NOT EXISTS issue_delegation (
 workspace TEXT NOT NULL,id TEXT NOT NULL,issue_key TEXT NOT NULL,issue_epoch INTEGER NOT NULL,
 employee_id TEXT NOT NULL,grantor TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,evidence TEXT NOT NULL,
 PRIMARY KEY(workspace,id),FOREIGN KEY(workspace,issue_key) REFERENCES management_issue(workspace,issue_key),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE TABLE IF NOT EXISTS issue_decision (
 workspace TEXT NOT NULL,id TEXT NOT NULL,issue_key TEXT NOT NULL,issue_epoch INTEGER NOT NULL,grant_id TEXT NOT NULL,
 actor TEXT NOT NULL,request_key TEXT NOT NULL,action TEXT NOT NULL,evidence TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,actor,request_key),
 FOREIGN KEY(workspace,grant_id) REFERENCES issue_delegation(workspace,id)
);
CREATE TABLE IF NOT EXISTS department_handoff (
 workspace TEXT NOT NULL,issue_key TEXT NOT NULL,issue_epoch INTEGER NOT NULL,
 origin_department TEXT NOT NULL,target_department TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 acknowledged_by TEXT,acknowledged_at INTEGER,
 PRIMARY KEY(workspace,issue_key,issue_epoch,target_department),
 FOREIGN KEY(workspace,issue_key) REFERENCES management_issue(workspace,issue_key)
);
CREATE TABLE IF NOT EXISTS coordination_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,resource TEXT NOT NULL,at INTEGER NOT NULL
);
`;
