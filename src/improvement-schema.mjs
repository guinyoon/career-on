export const IMPROVEMENT_SCHEMA=`
CREATE TABLE IF NOT EXISTS improvement_plan(
 workspace TEXT NOT NULL,baseline_id TEXT NOT NULL,task_id TEXT NOT NULL,target_version INTEGER NOT NULL,
 project_version INTEGER NOT NULL,actor TEXT NOT NULL,change_plan TEXT NOT NULL,digest TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,baseline_id),FOREIGN KEY(workspace,baseline_id) REFERENCES learning_case(workspace,artifact_id),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS improvement_review(
 workspace TEXT NOT NULL,baseline_id TEXT NOT NULL,candidate_id TEXT NOT NULL,actor TEXT NOT NULL,
 decision TEXT NOT NULL,reason TEXT NOT NULL,comparison TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,baseline_id),UNIQUE(workspace,candidate_id),
 FOREIGN KEY(workspace,baseline_id) REFERENCES improvement_plan(workspace,baseline_id),
 FOREIGN KEY(workspace,candidate_id) REFERENCES knowledge_record(workspace,artifact_id)
);
`;
