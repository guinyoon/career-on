# V1 staging schema V8 to V9 migration record

Date: 2026-11-29 KST
Scope: only .enterprise-staging/db / v1-rehearsal
Decision: explicit one-time migration after an online SQLite backup; no production or external system touched.

## Pre-migration checks

- Existing user_version: 8.
- Schema inspection: 100 existing objects, 2 expected V9 objects missing, no incompatible objects.
- SQLite integrity_check: ok.
- SQLite foreign_key_check: no rows.
- Workspace inventory: 10 projects, 10 tasks, 8 candidate employee records.
- The scheduled task was temporarily disabled during the migration window.

## Backup

Created before any schema mutation with SQLite online backup:

- Directory: .enterprise-staging/backup-v8-before-v9-2026-11-28T16-35-44-749Z-093ed373
- File: snapshot.sqlite
- Bytes: 1,024,000
- SHA-256: 672fdcde07b1bbce1a197aa0e8a075cfb7b2366df7287bc474b820a62e1c83b6
- Snapshot counts: 10 projects, 10 tasks, 0 runs.

## Migration

- Source version: 8.
- Target version: 9.
- Added schema objects: 2 (service_worker table and service_worker_state index).
- Historical V1–V8 digest baselines remain pinned and are covered by migration tests.
- Existing business data and principals were not rewritten.
- No service-worker identity, token, or task grant was created.

## Post-migration verification

- Schema inspection: 102 existing objects, 0 missing.
- SQLite integrity_check: ok.
- SQLite foreign_key_check: no rows.
- Workspace inventory unchanged: 10 projects, 10 tasks, 8 candidate records.
- Service-worker records: 0.
- Active task grants: 0.
- Model execution, external authorization, production authorization and additional spend: false / 0 KRW.

The scheduled task GUINYOON-V1-AutoCompany was re-enabled after migration. A manual scheduled-task invocation completed with LastTaskResult=0. Its latest cycle record at final verification is 2026-11-29 01:40:01 KST and reports completed, 0 queued, 17 open issues, 0 configured workers, 0 available workers, 5 intake items for review, 10 single-source trend observations, and 0 opportunity candidates. The current result is a deterministic research/management rehearsal, not a staffed autonomous AI company.

## Remaining blockers

- Eight candidate records remain candidates; none is an active employee.
- Eight academy submissions await independent human review; eligible assessor count is zero.
- No active founder principal in this workspace has the combined people:manage / people:grant authority required to provision and grant a service worker. The local management principal has management:operate only.
- No service worker has been provisioned; no worker token has been placed in the DPAPI roster.
- No model call, paid fallback, organizer/customer contact, external submission, payment or production deployment is authorized.

## Verification

- Targeted schema-migration and service-worker tests: 17/17 passed.
- Full npm run verify: 346 tests, 339 passed, 0 failed, 7 environment-dependent skips.
- JavaScript syntax: 325 files passed.
- Architecture inventory: 152 source modules, 325 local imports, 0 missing, 0 cycles.
- git diff --check: passed; line-ending normalization warnings only.

The backup is a confidential local database snapshot. Keep it inside the protected staging directory and do not upload or publish it.
