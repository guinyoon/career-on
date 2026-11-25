export const RESOURCE_SCHEMA=`
CREATE TABLE IF NOT EXISTS resource_latest(
 workspace TEXT NOT NULL, device TEXT NOT NULL, sampled_at INTEGER NOT NULL, received_at INTEGER NOT NULL, sample TEXT NOT NULL,
 PRIMARY KEY(workspace,device), FOREIGN KEY(device) REFERENCES principal(id)
);
`;
