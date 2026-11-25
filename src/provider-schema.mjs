export const PROVIDER_SCHEMA=`
CREATE TABLE IF NOT EXISTS provider_reservation (
 workspace TEXT NOT NULL, run_id TEXT NOT NULL, generation INTEGER NOT NULL,
 provider TEXT NOT NULL, state TEXT NOT NULL, day_kst TEXT NOT NULL,
 created_at INTEGER NOT NULL, settled_at INTEGER,
 PRIMARY KEY(workspace,run_id,generation),
 FOREIGN KEY(workspace,run_id,generation) REFERENCES run_authorization(workspace,run_id,generation)
);
CREATE INDEX IF NOT EXISTS provider_daily ON provider_reservation(workspace,day_kst,provider);
`;
