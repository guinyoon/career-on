export const PIPELINE_SCHEMA=`
CREATE TABLE IF NOT EXISTS pipeline_block(
 workspace TEXT NOT NULL,run_id TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,run_id),FOREIGN KEY(workspace,run_id) REFERENCES run(workspace,id)
);
`;
