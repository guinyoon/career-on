export const AI_PROVIDER_SCHEMA=`
CREATE TABLE IF NOT EXISTS employee_ai_assignment (
 workspace TEXT NOT NULL,employee_id TEXT NOT NULL,provider TEXT NOT NULL,
 model TEXT,mode TEXT NOT NULL,status TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,employee_id),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id),
 CHECK(provider IN ('chatgpt_manual','openai_api','codex','claude','unassigned')),
 CHECK(mode IN ('manual_handoff','responses_api','official_cli','none')),
 CHECK(status IN ('active','pending','disabled'))
);
CREATE TABLE IF NOT EXISTS employee_ai_assignment_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,employee_id TEXT NOT NULL,actor TEXT NOT NULL,
 action TEXT NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL,
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE INDEX IF NOT EXISTS employee_ai_assignment_audit_time
 ON employee_ai_assignment_audit(workspace,employee_id,at,id);
CREATE TABLE IF NOT EXISTS gpt_handoff (
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,task_id TEXT NOT NULL,
 project_id TEXT NOT NULL,task_version INTEGER NOT NULL,project_version INTEGER NOT NULL,
 model_label TEXT NOT NULL,status TEXT NOT NULL,prompt TEXT NOT NULL,prompt_digest TEXT NOT NULL,
 response TEXT,response_digest TEXT,created_by TEXT NOT NULL,created_at INTEGER NOT NULL,
 request_key TEXT NOT NULL,request_hash TEXT NOT NULL,submit_request_key TEXT,submitted_at INTEGER,
 reviewed_by TEXT,reviewed_at INTEGER,review_decision TEXT,review_note TEXT,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,created_by,request_key),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id),
 CHECK(status IN ('prepared','submitted_for_review','accepted','rejected','stale')),
 CHECK(review_decision IS NULL OR review_decision IN ('accept','reject'))
);
CREATE INDEX IF NOT EXISTS gpt_handoff_employee_time
 ON gpt_handoff(workspace,employee_id,created_at,id);
CREATE INDEX IF NOT EXISTS gpt_handoff_task_version
 ON gpt_handoff(workspace,task_id,task_version,status);
CREATE TABLE IF NOT EXISTS gpt_handoff_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,handoff_id TEXT NOT NULL,actor TEXT NOT NULL,
 action TEXT NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL,
 FOREIGN KEY(workspace,handoff_id) REFERENCES gpt_handoff(workspace,id)
);
CREATE INDEX IF NOT EXISTS gpt_handoff_audit_time
 ON gpt_handoff_audit(workspace,handoff_id,at,id);
`;
