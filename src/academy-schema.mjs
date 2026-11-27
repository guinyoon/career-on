export const ACADEMY_SCHEMA=`
CREATE TABLE IF NOT EXISTS academy_enrollment(
 workspace TEXT NOT NULL, employee_id TEXT NOT NULL, curriculum TEXT NOT NULL, enrolled_by TEXT NOT NULL, enrolled_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,employee_id),FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE TABLE IF NOT EXISTS academy_attempt(
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,stage INTEGER NOT NULL,attempt INTEGER NOT NULL,
 author TEXT NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL,submitted_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,employee_id,stage,attempt),
 FOREIGN KEY(workspace,employee_id) REFERENCES academy_enrollment(workspace,employee_id)
);
CREATE TABLE IF NOT EXISTS academy_review(
 workspace TEXT NOT NULL,attempt_id TEXT NOT NULL,assessor TEXT NOT NULL,decision TEXT NOT NULL,score REAL,
 rubric TEXT NOT NULL,mandatory TEXT NOT NULL,evidence TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,attempt_id),FOREIGN KEY(workspace,attempt_id) REFERENCES academy_attempt(workspace,id)
);
`;

// Version 8 addition. Original review is immutable; remediation is distinct.
export const ACADEMY_REMEDIATION_SCHEMA=`
CREATE TABLE IF NOT EXISTS academy_remediation(
 workspace TEXT NOT NULL, attempt_id TEXT NOT NULL, assessor TEXT NOT NULL, digest TEXT NOT NULL,
 decision TEXT NOT NULL, score REAL, rubric TEXT NOT NULL, mandatory TEXT NOT NULL, evidence TEXT NOT NULL, at INTEGER NOT NULL,
 PRIMARY KEY(workspace,attempt_id,assessor), FOREIGN KEY(workspace,attempt_id) REFERENCES academy_review(workspace,attempt_id)
);
`;
