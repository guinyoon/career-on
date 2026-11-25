export const TOOL_SCHEMA=`
CREATE TABLE IF NOT EXISTS tool_plan(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,project_version INTEGER NOT NULL,
 tool TEXT NOT NULL,version TEXT NOT NULL,input TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS tool_approval(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id,task_version) REFERENCES tool_plan(workspace,task_id,task_version)
);
CREATE TABLE IF NOT EXISTS tool_receipt(
 workspace TEXT NOT NULL,run_id TEXT NOT NULL,generation INTEGER NOT NULL,tool TEXT NOT NULL,version TEXT NOT NULL,
 input_digest TEXT NOT NULL,result_digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,run_id,generation),FOREIGN KEY(workspace,run_id,generation) REFERENCES run_authorization(workspace,run_id,generation)
);
`;
