export const SPECIAL_INSTRUCTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS special_instruction (
 workspace TEXT NOT NULL,
 id TEXT NOT NULL,
 work_order_no TEXT NOT NULL,
 actor TEXT NOT NULL,
 request_key TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 original_text TEXT NOT NULL,
 source_urls TEXT NOT NULL,
 classification TEXT NOT NULL CHECK(classification IN ('contest','development','research','business','internal')),
 title TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('plan_created','awaiting_official_review','duplicate_review')),
 project_id TEXT NOT NULL,
 plan_json TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),
 UNIQUE(workspace,work_order_no),
 UNIQUE(workspace,actor,request_key),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE INDEX IF NOT EXISTS special_instruction_workspace_time
 ON special_instruction(workspace,created_at DESC,id);
CREATE TABLE IF NOT EXISTS special_instruction_audit (
 id INTEGER PRIMARY KEY,
 workspace TEXT NOT NULL,
 instruction_id TEXT NOT NULL,
 actor TEXT NOT NULL,
 action TEXT NOT NULL,
 at INTEGER NOT NULL,
 detail TEXT NOT NULL,
 FOREIGN KEY(workspace,instruction_id) REFERENCES special_instruction(workspace,id)
);
CREATE INDEX IF NOT EXISTS special_instruction_audit_timeline
 ON special_instruction_audit(workspace,instruction_id,at DESC,id);
`;
