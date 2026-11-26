export const EVIDENCE_SCHEMA=`
CREATE TABLE IF NOT EXISTS evidence_source(
 workspace TEXT NOT NULL,id TEXT NOT NULL,project_id TEXT NOT NULL,source_url TEXT NOT NULL,
 title TEXT NOT NULL,excerpt TEXT NOT NULL,observed_at INTEGER NOT NULL,limitations TEXT NOT NULL,
 digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,project_id,source_url,digest),FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS evidence_review(
 workspace TEXT NOT NULL,source_id TEXT NOT NULL,actor TEXT NOT NULL,decision TEXT NOT NULL,checks TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,source_id),FOREIGN KEY(workspace,source_id) REFERENCES evidence_source(workspace,id)
);
CREATE TABLE IF NOT EXISTS evidence_quarantine(
 workspace TEXT NOT NULL,source_id TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,source_id),FOREIGN KEY(workspace,source_id) REFERENCES evidence_source(workspace,id)
);
CREATE TABLE IF NOT EXISTS evidence_grant(
 workspace TEXT NOT NULL,id TEXT NOT NULL,source_id TEXT NOT NULL,task_grant_id TEXT NOT NULL,grantor TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),FOREIGN KEY(workspace,source_id) REFERENCES evidence_source(workspace,id),
 FOREIGN KEY(workspace,task_grant_id) REFERENCES task_grant(workspace,id)
);
CREATE INDEX IF NOT EXISTS evidence_grant_lookup ON evidence_grant(workspace,task_grant_id,expires_at);
`;
