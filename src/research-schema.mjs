export const RESEARCH_SCHEMA=`
CREATE TABLE IF NOT EXISTS research_job(
 workspace TEXT NOT NULL,id TEXT NOT NULL,project_id TEXT NOT NULL,project_version INTEGER NOT NULL,
 source_key TEXT NOT NULL,purpose TEXT NOT NULL,digest TEXT NOT NULL,actor TEXT NOT NULL,
 created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,status TEXT NOT NULL,
 PRIMARY KEY(workspace,id),FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS research_approval(
 workspace TEXT NOT NULL,job_id TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,job_id),FOREIGN KEY(workspace,job_id) REFERENCES research_job(workspace,id)
);
CREATE TABLE IF NOT EXISTS research_execution(
 workspace TEXT NOT NULL,job_id TEXT NOT NULL,source_key TEXT NOT NULL,day_kst TEXT NOT NULL,
 actor TEXT NOT NULL,started_at INTEGER NOT NULL,finished_at INTEGER,
 PRIMARY KEY(workspace,job_id),UNIQUE(workspace,source_key,day_kst),
 FOREIGN KEY(workspace,job_id) REFERENCES research_job(workspace,id)
);
CREATE INDEX IF NOT EXISTS research_daily ON research_execution(day_kst);
CREATE TABLE IF NOT EXISTS research_capture(
 workspace TEXT NOT NULL,job_id TEXT NOT NULL,observed_at INTEGER NOT NULL,raw BLOB NOT NULL,digest TEXT NOT NULL,
 PRIMARY KEY(workspace,job_id),FOREIGN KEY(workspace,job_id) REFERENCES research_job(workspace,id)
);
CREATE TABLE IF NOT EXISTS research_adoption(
 workspace TEXT NOT NULL,job_id TEXT NOT NULL,source_id TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,job_id),UNIQUE(workspace,source_id),
 FOREIGN KEY(workspace,job_id) REFERENCES research_capture(workspace,job_id),
 FOREIGN KEY(workspace,source_id) REFERENCES evidence_source(workspace,id)
);
`;
