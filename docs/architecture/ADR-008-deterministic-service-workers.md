# ADR-008 — Deterministic service workers

Date: 2026-11-29
Status: Implemented in isolated V1 staging schema V9; no service identity provisioned.

## Context

The five-minute local company cycle can reconcile management state and prepare research evidence, but the ordinary task-claim path requires an active employee. The current rehearsal has no active employees and no eligible independent assessors. Automatically promoting candidate employees would bypass qualification and independent review.

## Decision

Introduce a separate non-human deterministic service-worker identity. It is not a human employee and is not counted as one.

- The service identity receives exactly the runtime:worker scope.
- A service-worker record binds the identity to one existing role slot and a maximum of ten deterministic V1 code tools that are valid for that role.
- Service identities are represented with employee state service, excluded from ordinary employee lists and activation/assessment flows, and separately reported.
- A service identity cannot configure or approve a tool plan, change a task, grant itself work, or access general workspace data.
- A founder with people:manage provisions or registers the identity. A founder with people:grant grants one exact task/version/project-version for no more than 24 hours.
- A grant is accepted only when the task belongs to an active internal project, the task role matches the service role, the current deterministic tool plan has independent approval, and the tool is in the service allowlist.
- Existing task grants and run authorization are reused so revocation, expiry, project-version changes and task-version changes immediately fence the service identity.
- Suspension revokes all grants for the service identity.
- The worker can claim only tool-only runs. The result remains result_ready and still requires independent human review.
- No model inference, network research, customer contact, organizer contact, external submission, deployment, payment or additional spend is authorized.

## API

- GET /api/service-workers
- POST /api/service-workers
- POST /api/service-workers/provision
- POST /api/service-workers/:id/grant
- POST /api/service-workers/:id/suspend

Provision returns a one-time bearer token to the authenticated founder. The caller must store it in the current-user DPAPI worker roster; it must not be placed in source code, JSONL logs, reports or the public dashboard.

## Current state

The framework and integration tests are implemented. The staging database was migrated from schema V8 to V9 after a verified SQLite online backup; the new service_worker table and index are empty. No service worker has been provisioned, no service token has been added to the DPAPI roster, and no service grant has been created. The scheduled company cycle therefore continues to report zero configured workers. The existing local management principal has management:operate only; no active founder principal in this workspace currently has the people:manage and people:grant scopes required for provisioning and exact task grants. See docs/DEV-v1-staging-schema-v9-migration-2026-11-29.md.

The first suitable pilot is a single E-R001 service worker restricted to trend-signal-analysis. It should be granted only an internal, synthetic trend-comparison task. This is a deterministic calculation worker, not an AI employee.
