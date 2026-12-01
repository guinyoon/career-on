export const SERVICE_WORKER_SCHEMA=`
CREATE TABLE IF NOT EXISTS service_worker (
 workspace TEXT NOT NULL,employee_id TEXT NOT NULL,allowed_tools TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('active','suspended')),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(workspace,employee_id),FOREIGN KEY(workspace,employee_id) REFERENCES employee(workspace,id)
);
CREATE INDEX IF NOT EXISTS service_worker_state ON service_worker(workspace,state,employee_id);
`;
