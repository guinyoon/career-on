export const CONTEST_WORKFLOW_SCHEMA=`
CREATE TABLE IF NOT EXISTS contest_brief(
 workspace TEXT NOT NULL,project_id TEXT NOT NULL,project_version INTEGER NOT NULL,
 body TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,project_id,project_version),FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS contest_brief_approval(
 workspace TEXT NOT NULL,project_id TEXT NOT NULL,project_version INTEGER NOT NULL,
 actor TEXT NOT NULL,digest TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,project_id,project_version),FOREIGN KEY(workspace,project_id,project_version) REFERENCES contest_brief(workspace,project_id,project_version)
);
CREATE TABLE IF NOT EXISTS contest_plan_release(
 workspace TEXT NOT NULL,project_id TEXT NOT NULL,project_version INTEGER NOT NULL,
 artifact_id TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,project_id,project_version),
 FOREIGN KEY(workspace,project_id,project_version) REFERENCES contest_brief(workspace,project_id,project_version),
 FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
CREATE TABLE IF NOT EXISTS contest_stage(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,project_id TEXT NOT NULL,project_version INTEGER NOT NULL,stage TEXT NOT NULL,
 PRIMARY KEY(workspace,task_id),UNIQUE(workspace,project_id,project_version,stage),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id),
 FOREIGN KEY(workspace,project_id,project_version) REFERENCES contest_brief(workspace,project_id,project_version)
);
`;
