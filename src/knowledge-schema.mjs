export const KNOWLEDGE_SCHEMA=`
CREATE TABLE IF NOT EXISTS knowledge_record(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,project_id TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,
 digest TEXT NOT NULL,review_outcome TEXT NOT NULL,final_outcome TEXT NOT NULL,recorded_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
CREATE TABLE IF NOT EXISTS knowledge_quarantine(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES knowledge_record(workspace,artifact_id)
);
`;
