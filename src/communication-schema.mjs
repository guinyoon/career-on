export const COMMUNICATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS company_channel (
 workspace TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('general','department','project','direct')),
 department TEXT,project_id TEXT,direct_key TEXT,created_by TEXT NOT NULL,created_at INTEGER NOT NULL,archived_at INTEGER,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,direct_key),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id),
 CHECK((kind='department' AND department IS NOT NULL AND project_id IS NULL AND direct_key IS NULL) OR
       (kind='project' AND department IS NULL AND project_id IS NOT NULL AND direct_key IS NULL) OR
       (kind='direct' AND department IS NULL AND project_id IS NULL AND direct_key IS NOT NULL) OR
       (kind='general' AND department IS NULL AND project_id IS NULL AND direct_key IS NULL))
);
CREATE INDEX IF NOT EXISTS company_channel_workspace ON company_channel(workspace,kind,archived_at);
CREATE TABLE IF NOT EXISTS company_channel_member (
 workspace TEXT NOT NULL,channel_id TEXT NOT NULL,principal_id TEXT NOT NULL,
 member_role TEXT NOT NULL CHECK(member_role IN ('owner','member')),joined_at INTEGER NOT NULL,revoked_at INTEGER,
 PRIMARY KEY(workspace,channel_id,principal_id),
 FOREIGN KEY(workspace,channel_id) REFERENCES company_channel(workspace,id),
 FOREIGN KEY(principal_id) REFERENCES principal(id)
);
CREATE INDEX IF NOT EXISTS company_channel_member_principal ON company_channel_member(workspace,principal_id,revoked_at);
CREATE TABLE IF NOT EXISTS company_message (
 workspace TEXT NOT NULL,id TEXT NOT NULL,channel_id TEXT NOT NULL,author_id TEXT NOT NULL,
 request_key TEXT NOT NULL,reply_to_id TEXT,body TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,author_id,request_key),
 FOREIGN KEY(workspace,channel_id) REFERENCES company_channel(workspace,id),
 FOREIGN KEY(author_id) REFERENCES principal(id),
 FOREIGN KEY(workspace,reply_to_id) REFERENCES company_message(workspace,id)
);
CREATE INDEX IF NOT EXISTS company_message_channel_time ON company_message(workspace,channel_id,created_at,id);
CREATE TABLE IF NOT EXISTS company_message_receipt (
 workspace TEXT NOT NULL,message_id TEXT NOT NULL,principal_id TEXT NOT NULL,read_at INTEGER NOT NULL,
 PRIMARY KEY(workspace,message_id,principal_id),
 FOREIGN KEY(workspace,message_id) REFERENCES company_message(workspace,id),
 FOREIGN KEY(principal_id) REFERENCES principal(id)
);
CREATE TABLE IF NOT EXISTS company_chat_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,resource TEXT NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS company_chat_audit_workspace_time ON company_chat_audit(workspace,at,id);
CREATE TABLE IF NOT EXISTS agent_provider_account (
 workspace TEXT NOT NULL,id TEXT NOT NULL,employee_id TEXT NOT NULL,provider TEXT NOT NULL,
 account_label TEXT NOT NULL,account_ref TEXT,auth_method TEXT NOT NULL,
 requested_scopes TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending_connection','connected','suspended','revoked','expired')),
 created_by TEXT NOT NULL,created_at INTEGER NOT NULL,verified_at INTEGER,expires_at INTEGER,revoked_at INTEGER,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,employee_id,provider,account_ref),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id),
 CHECK(auth_method IN ('oauth','api_key_reference','service_account','cli_session_reference')),
 CHECK(status<>'connected' OR verified_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS agent_provider_account_employee ON agent_provider_account(workspace,employee_id,status);
CREATE TABLE IF NOT EXISTS provider_activity (
 workspace TEXT NOT NULL,id TEXT NOT NULL,account_id TEXT NOT NULL,employee_id TEXT NOT NULL,
 task_id TEXT,run_id TEXT,provider_request_id TEXT,model TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,
 input_digest TEXT NOT NULL,output_digest TEXT,input_tokens INTEGER,output_tokens INTEGER,
 cost_micros INTEGER,currency TEXT,at INTEGER NOT NULL,metadata TEXT NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,account_id,provider_request_id),
 FOREIGN KEY(workspace,account_id) REFERENCES agent_provider_account(workspace,id),
 FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id),
 FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id),
 CHECK(input_tokens IS NULL OR input_tokens>=0),
 CHECK(output_tokens IS NULL OR output_tokens>=0),
 CHECK(cost_micros IS NULL OR cost_micros>=0)
);
CREATE INDEX IF NOT EXISTS provider_activity_employee_time ON provider_activity(workspace,employee_id,at);
CREATE TABLE IF NOT EXISTS agent_provider_account_audit (
 id INTEGER PRIMARY KEY,workspace TEXT NOT NULL,account_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL,
 FOREIGN KEY(workspace,account_id) REFERENCES agent_provider_account(workspace,id)
);
CREATE INDEX IF NOT EXISTS agent_provider_account_audit_time ON agent_provider_account_audit(workspace,account_id,at);
`;
