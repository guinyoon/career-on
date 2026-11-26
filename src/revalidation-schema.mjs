export const REVALIDATION_SCHEMA=`
CREATE TABLE IF NOT EXISTS revalidation_case(
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,role_slot TEXT NOT NULL,contract_blob TEXT NOT NULL,
 kind TEXT NOT NULL,reason TEXT NOT NULL,requester TEXT NOT NULL,at INTEGER NOT NULL,state TEXT NOT NULL,
 PRIMARY KEY(workspace,id),FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS revalidation_open_employee ON revalidation_case(workspace,employee_id) WHERE state='open';
CREATE TABLE IF NOT EXISTS revalidation_attempt(
 workspace TEXT NOT NULL,id TEXT NOT NULL,case_id TEXT NOT NULL,attempt INTEGER NOT NULL,actor TEXT NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,case_id,attempt),FOREIGN KEY(workspace,case_id) REFERENCES revalidation_case(workspace,id)
);
CREATE TABLE IF NOT EXISTS revalidation_review(
 workspace TEXT NOT NULL,attempt_id TEXT NOT NULL,actor TEXT NOT NULL,score REAL,decision TEXT NOT NULL,checks TEXT NOT NULL,evidence TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,attempt_id),FOREIGN KEY(workspace,attempt_id) REFERENCES revalidation_attempt(workspace,id)
);
CREATE TABLE IF NOT EXISTS revalidation_release(
 workspace TEXT NOT NULL,case_id TEXT NOT NULL,attempt_id TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,case_id),FOREIGN KEY(workspace,case_id) REFERENCES revalidation_case(workspace,id),FOREIGN KEY(workspace,attempt_id) REFERENCES revalidation_attempt(workspace,id)
);
CREATE TABLE IF NOT EXISTS learning_triage(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,actor TEXT NOT NULL,disposition TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES learning_case(workspace,artifact_id)
);
`;
