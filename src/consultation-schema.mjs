export const CONSULTATION_SCHEMA=`
CREATE TABLE IF NOT EXISTS consultation_request(
 workspace TEXT NOT NULL,id TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,
 project_version INTEGER NOT NULL,source_task_id TEXT NOT NULL,source_version INTEGER NOT NULL,
 question TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,task_id,task_version,source_task_id),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id),
 FOREIGN KEY(workspace,source_task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS consultation_approval(
 workspace TEXT NOT NULL,request_id TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,request_id),FOREIGN KEY(workspace,request_id) REFERENCES consultation_request(workspace,id)
);
CREATE TABLE IF NOT EXISTS consultation_delivery(
 workspace TEXT NOT NULL,request_id TEXT NOT NULL,run_id TEXT NOT NULL,generation INTEGER NOT NULL,
 artifact_id TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,request_id,run_id,generation),
 FOREIGN KEY(workspace,request_id) REFERENCES consultation_request(workspace,id),
 FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id),
 FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
`;
