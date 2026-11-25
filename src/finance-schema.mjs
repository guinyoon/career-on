export const FINANCE_SCHEMA=`
CREATE TABLE IF NOT EXISTS finance_entry(
 workspace TEXT NOT NULL,id TEXT NOT NULL,project_id TEXT NOT NULL,kind TEXT NOT NULL,amount_krw INTEGER NOT NULL,
 evidence_ref TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,evidence_ref),FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS finance_review(
 workspace TEXT NOT NULL,entry_id TEXT NOT NULL,actor TEXT NOT NULL,decision TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,entry_id),FOREIGN KEY(workspace,entry_id) REFERENCES finance_entry(workspace,id)
);
CREATE TABLE IF NOT EXISTS reward_pool(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,project_version INTEGER NOT NULL,
 points INTEGER NOT NULL,proposer TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS reward_approval(
 workspace TEXT NOT NULL,task_id TEXT NOT NULL,task_version INTEGER NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,task_id,task_version),FOREIGN KEY(workspace,task_id,task_version) REFERENCES reward_pool(workspace,task_id,task_version)
);
CREATE TABLE IF NOT EXISTS reward_event(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,employee_id TEXT NOT NULL,points INTEGER NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES knowledge_record(workspace,artifact_id),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE TABLE IF NOT EXISTS learning_case(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,employee_id TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES knowledge_record(workspace,artifact_id),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
`;
