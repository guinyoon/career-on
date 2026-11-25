export const PROVIDER_SCHEMA=`
CREATE TABLE IF NOT EXISTS provider_reservation (
 workspace TEXT NOT NULL, run_id TEXT NOT NULL, generation INTEGER NOT NULL,
 provider TEXT NOT NULL, state TEXT NOT NULL, day_kst TEXT NOT NULL,
 created_at INTEGER NOT NULL, settled_at INTEGER,
 PRIMARY KEY(workspace,run_id,generation),
 FOREIGN KEY(workspace,run_id,generation) REFERENCES run_authorization(workspace,run_id,generation)
);
CREATE INDEX IF NOT EXISTS provider_daily ON provider_reservation(workspace,day_kst,provider);
CREATE TABLE IF NOT EXISTS provider_readiness (
 workspace TEXT NOT NULL, provider TEXT NOT NULL, version TEXT NOT NULL, checks TEXT NOT NULL,
 evidence TEXT NOT NULL, actor TEXT NOT NULL, recorded_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 reviewer TEXT, reviewed_at INTEGER, PRIMARY KEY(workspace,provider)
);
CREATE TABLE IF NOT EXISTS provider_readiness_audit (
 id INTEGER PRIMARY KEY, workspace TEXT NOT NULL, provider TEXT NOT NULL, actor TEXT NOT NULL,
 action TEXT NOT NULL, at INTEGER NOT NULL, detail TEXT NOT NULL
);
`;
