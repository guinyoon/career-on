export const CREATIVE_SCHEMA=`
CREATE TABLE IF NOT EXISTS creative_brief(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,project_version INTEGER NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id),FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS creative_review(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,actor TEXT NOT NULL,digest TEXT NOT NULL,score REAL,
 decision TEXT NOT NULL,checks TEXT NOT NULL,evidence TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
`;
