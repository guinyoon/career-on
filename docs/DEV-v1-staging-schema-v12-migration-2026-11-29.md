# V1 staging V9 → V12 migration and manual-start policy — 2026-11-29

## Scope

Database: `.enterprise-staging/db/enterprise.sqlite`  
Workspace: `v1-rehearsal`  
This is the isolated V1 rehearsal database, not the main `.enterprise-data/enterprise.sqlite` database.

## Pre-migration verification

- Schema version: V9
- Existing schema objects: 102
- Expected V12 objects: 129
- Missing additive objects: 27
- SQLite integrity check: `ok`
- Foreign-key violations: 0
- Existing data: 10 projects, 10 tasks, 8 employee candidates, 0 active employees/service workers with execution grants.

The migration script required the exact pinned V9 schema, the explicit `--apply` argument, the isolated V1 staging marker and a clean database journal. It did not modify the main database.

## Snapshot

Path:

`C:\Users\user\Documents\GUINYOON\career-on\.enterprise-staging\automation\backups\v1-staging-before-v12-2026-11-29T14-12-55-234Z-11578a8e`

Manifest:
- SHA-256: `343e3e7d2c72fa8cecb7afa77a97488a011642295a77747ecfb4bf34736ff276`
- Bytes: 1,040,384
- Snapshot counts: project 10, task 10, run 0

## Post-migration verification

- Schema version: V12
- Existing schema objects: 129 / 129
- Missing objects: 0
- SQLite integrity check: `ok`
- Foreign-key violations: 0
- Projects: 10
- Tasks: 10
- Employee candidates: 8
- Existing table row counts and row-content digests matched the pre-migration snapshot.
- New `special_instruction` and `special_instruction_audit` tables were empty immediately after migration.
- The founder portal readiness check succeeded after migration.

The migration is additive. No project, task, employee, principal, message, calendar, run or provider-account rows were rewritten or deleted.

## Scheduler policy correction

The previous `GUINYOON-V1-AutoCompany` Windows Scheduled Task was installed and enabled. That conflicted with the founder's explicit requirement that autonomous operations remain inactive until the authenticated admin presses Start.

Actions:
- Uninstalled the Scheduled Task.
- Marked the scheduler state as disabled with `manualStartRequired=true`.
- Updated status reporting to return `NOT_INSTALLED` when disabled.
- Disabled both the old unattended `run` and `install` modes. They now direct the operator to the founder portal Start button.
- Verified `Get-ScheduledTask -TaskName GUINYOON-V1-AutoCompany` returns no task and `npm run company:auto:status` reports `exists=false`, `enabled=false`, `state=NOT_INSTALLED`.

The old last-cycle record remains as historical evidence only; it is not evidence of a currently running scheduler.

## Result

The V1 staging schema is now compatible with the current code. The founder portal can be started manually. No portal session was started during this migration, and no AI model, paid provider, external submission, customer contact or production action was authorized.
