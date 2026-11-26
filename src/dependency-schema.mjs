export const DEPENDENCY_SCHEMA=`
CREATE TABLE IF NOT EXISTS dependency_plan(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,project_version INTEGER NOT NULL,
 body TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS dependency_approval(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id,task_version) REFERENCES dependency_plan(workspace,task_id,task_version)
);
`;
