export const QUALITY_SCHEMA=`
CREATE TABLE IF NOT EXISTS draft_artifact (
 workspace TEXT NOT NULL, id TEXT NOT NULL, run_id TEXT NOT NULL, task_id TEXT NOT NULL,
 task_version INTEGER NOT NULL, generation INTEGER NOT NULL, digest TEXT NOT NULL,
 body TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(workspace,id), UNIQUE(workspace,run_id),
 FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id)
);
CREATE TABLE IF NOT EXISTS artifact_context (
 workspace TEXT NOT NULL, artifact_id TEXT NOT NULL, grant_id TEXT NOT NULL, project_version INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id), FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
CREATE TABLE IF NOT EXISTS artifact_decision (
 workspace TEXT NOT NULL, artifact_id TEXT NOT NULL, actor TEXT NOT NULL, decision TEXT NOT NULL,
 reason TEXT NOT NULL, digest TEXT NOT NULL, task_version INTEGER NOT NULL, at TEXT NOT NULL,
 PRIMARY KEY(workspace,artifact_id), FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
CREATE TABLE IF NOT EXISTS artifact_review (
 workspace TEXT NOT NULL, artifact_id TEXT NOT NULL, actor TEXT NOT NULL,
 decision TEXT NOT NULL, checks TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL,
 PRIMARY KEY(workspace,artifact_id),
 FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
`;
