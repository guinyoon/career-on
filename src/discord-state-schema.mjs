// Schema V17 (P1-K2): backend placement of the iseol (apps/discord) data/*.json state per docs/program/erd/iseol.md §2.
// PROJECT core and PROJECT_TASK go to the existing WorkStore `project` and `task` tables; the tables below hold the
// remaining backend-side entities. Discord display state (channel/message IDs, guild feeds, user links, reminders, music,
// voice) stays in apps/discord and is not stored here. Google OAuth refresh tokens never enter this database.
// discord_state_migration / discord_state_migration_row are the once-per-installation receipt that rollback consumes.
export const DISCORD_STATE_SCHEMA = `
CREATE TABLE IF NOT EXISTS discord_state_migration (
 workspace TEXT NOT NULL, installation_id TEXT NOT NULL, migration_id TEXT NOT NULL UNIQUE,
 source_digest TEXT NOT NULL CHECK(length(source_digest)=64), receipt TEXT NOT NULL, applied_at TEXT NOT NULL,
 PRIMARY KEY(workspace,installation_id)
);
CREATE TABLE IF NOT EXISTS discord_state_migration_row (
 migration_id TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>=1), table_name TEXT NOT NULL, row_key TEXT NOT NULL,
 row_digest TEXT NOT NULL CHECK(length(row_digest)=64),
 PRIMARY KEY(migration_id,seq), UNIQUE(table_name,row_key),
 FOREIGN KEY(migration_id) REFERENCES discord_state_migration(migration_id)
);
CREATE TABLE IF NOT EXISTS integration_hook (
 workspace TEXT NOT NULL, project_id TEXT NOT NULL, provider TEXT NOT NULL, side TEXT NOT NULL, purpose TEXT NOT NULL,
 repo TEXT NOT NULL, hook_id INTEGER NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(workspace,project_id,provider,side,purpose),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
CREATE TABLE IF NOT EXISTS integration_source (
 workspace TEXT NOT NULL, source_id TEXT NOT NULL, project_id TEXT NOT NULL, provider TEXT NOT NULL,
 external_ref TEXT, url TEXT,
 PRIMARY KEY(workspace,source_id)
);
CREATE INDEX IF NOT EXISTS integration_source_project ON integration_source(workspace,project_id);
CREATE TABLE IF NOT EXISTS source_cursor (
 workspace TEXT NOT NULL, source_id TEXT NOT NULL, cursor_kind TEXT NOT NULL, cursor TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(workspace,source_id,cursor_kind),
 FOREIGN KEY(workspace,source_id) REFERENCES integration_source(workspace,source_id)
);
CREATE TABLE IF NOT EXISTS external_link (
 workspace TEXT NOT NULL, task_id TEXT NOT NULL, provider TEXT NOT NULL, ref TEXT NOT NULL, url TEXT,
 PRIMARY KEY(workspace,task_id,provider),
 FOREIGN KEY(workspace,task_id) REFERENCES task(workspace,id)
);
CREATE TABLE IF NOT EXISTS team_vote (
 workspace TEXT NOT NULL, vote_id TEXT NOT NULL, subject_kind TEXT NOT NULL, subject_id TEXT NOT NULL,
 subject_snapshot TEXT NOT NULL, eligible_refs TEXT, majority INTEGER, status TEXT,
 finalized INTEGER NOT NULL CHECK(finalized IN (0,1)), created_at TEXT NOT NULL,
 PRIMARY KEY(workspace,vote_id)
);
CREATE TABLE IF NOT EXISTS team_vote_ballot (
 workspace TEXT NOT NULL, vote_id TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>=1), voter_ref TEXT NOT NULL,
 choice TEXT NOT NULL,
 PRIMARY KEY(workspace,vote_id,seq), UNIQUE(workspace,vote_id,voter_ref),
 FOREIGN KEY(workspace,vote_id) REFERENCES team_vote(workspace,vote_id)
);
CREATE TABLE IF NOT EXISTS scrum_entry (
 workspace TEXT NOT NULL, project_id TEXT NOT NULL, member_ref TEXT NOT NULL, date_kst TEXT NOT NULL,
 todo TEXT NOT NULL, did TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(workspace,project_id,member_ref,date_kst)
);
CREATE TABLE IF NOT EXISTS review_run (
 workspace TEXT NOT NULL, repo TEXT NOT NULL, pull_number INTEGER NOT NULL, head_sha TEXT NOT NULL,
 state TEXT NOT NULL, reviewed_at TEXT NOT NULL,
 PRIMARY KEY(workspace,repo,pull_number,head_sha)
);
CREATE TABLE IF NOT EXISTS calendar_sync (
 workspace TEXT NOT NULL, external_key TEXT NOT NULL, provider TEXT NOT NULL, project_id TEXT NOT NULL,
 calendar_id TEXT NOT NULL, event_id TEXT NOT NULL, source TEXT NOT NULL, repository TEXT, number INTEGER,
 PRIMARY KEY(workspace,external_key)
);
`;
