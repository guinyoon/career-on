export const PACKAGE_INSPECTION_SCHEMA=`
CREATE TABLE IF NOT EXISTS package_inspection(
 workspace TEXT NOT NULL,artifact_id TEXT NOT NULL,artifact_digest TEXT NOT NULL,
 manifest_digest TEXT NOT NULL,report TEXT NOT NULL,report_digest TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(workspace,artifact_id),FOREIGN KEY(workspace,artifact_id) REFERENCES draft_artifact(workspace,id)
);
`;
