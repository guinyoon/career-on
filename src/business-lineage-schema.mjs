export const BUSINESS_LINEAGE_SCHEMA=`
CREATE TABLE IF NOT EXISTS business_signal_source(
 workspace TEXT NOT NULL,signal_id TEXT NOT NULL,source_id TEXT NOT NULL,source_digest TEXT NOT NULL,
 project_version INTEGER NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,signal_id),UNIQUE(workspace,source_id),
 FOREIGN KEY(workspace,signal_id) REFERENCES market_signal(workspace,id),
 FOREIGN KEY(workspace,source_id) REFERENCES evidence_source(workspace,id)
);
`;
