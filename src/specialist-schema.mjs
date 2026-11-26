export const SPECIALIST_SCHEMA=`
CREATE TABLE IF NOT EXISTS specialist_attempt(
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,role_slot TEXT NOT NULL,
 curriculum_digest TEXT NOT NULL,bank_digest TEXT NOT NULL,variant INTEGER NOT NULL,
 actor TEXT NOT NULL,issued_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,employee_id,curriculum_digest,bank_digest,variant),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE TABLE IF NOT EXISTS specialist_result(
 workspace TEXT NOT NULL,attempt_id TEXT NOT NULL,actor TEXT NOT NULL,answers TEXT NOT NULL,
 feedback TEXT NOT NULL,correct_count INTEGER NOT NULL,total INTEGER NOT NULL,submitted_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,attempt_id),FOREIGN KEY(workspace,attempt_id) REFERENCES specialist_attempt(workspace,id)
);
`;
