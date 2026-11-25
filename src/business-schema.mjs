export const BUSINESS_SCHEMA=`
CREATE TABLE IF NOT EXISTS market_signal(
 workspace TEXT NOT NULL,id TEXT NOT NULL,source_url TEXT NOT NULL,source_kind TEXT NOT NULL,
 observed_at INTEGER NOT NULL,recorded_at INTEGER NOT NULL,claim TEXT NOT NULL,limitations TEXT NOT NULL,actor TEXT NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,source_url,claim)
);
CREATE TABLE IF NOT EXISTS business_hypothesis(
 workspace TEXT NOT NULL,id TEXT NOT NULL,fingerprint TEXT NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,id),UNIQUE(workspace,fingerprint)
);
CREATE TABLE IF NOT EXISTS business_review(
 workspace TEXT NOT NULL,hypothesis_id TEXT NOT NULL,actor TEXT NOT NULL,decision TEXT NOT NULL,checks TEXT NOT NULL,evidence TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,hypothesis_id),FOREIGN KEY(workspace,hypothesis_id) REFERENCES business_hypothesis(workspace,id)
);
CREATE TABLE IF NOT EXISTS business_approval(
 workspace TEXT NOT NULL,hypothesis_id TEXT NOT NULL,actor TEXT NOT NULL,decision TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,hypothesis_id),FOREIGN KEY(workspace,hypothesis_id) REFERENCES business_hypothesis(workspace,id)
);
CREATE TABLE IF NOT EXISTS business_intake(
 workspace TEXT NOT NULL,hypothesis_id TEXT NOT NULL,project_id TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,hypothesis_id),UNIQUE(workspace,project_id),
 FOREIGN KEY(workspace,hypothesis_id) REFERENCES business_hypothesis(workspace,id),
 FOREIGN KEY(workspace,project_id) REFERENCES project(workspace,id)
);
`;
