# Enterprise data V12 → V13 migration and legacy intake receipt reconciliation — 2026-12-02

Task: P1-A2 (follow-up of P1-A, commit 546983a). Risk: `data-migration` — applying this to a real database needs founder confirmation.

## Scope

Database: `.enterprise-data/enterprise.sqlite`, resolved from the current working directory.
Script: `scripts/migrate-enterprise-data-v13.mjs`.
Rehearsal test: `test/migrate-enterprise-data-v13.test.mjs` (synthetic V12 databases in temp directories only).

P1-A added one schema object, the table `intake_receipt_digest(workspace, batch_id, payload_digest)`, and bumped the store schema to V13. `importIntake` now stores a canonical-JSON SHA-256 for every imported batch:

| Existing receipt for `(workspace, batchId)` | Result |
| --- | --- |
| none | batch imported, receipt and digest stored |
| digest equal to the resent payload | idempotent success, `alreadyImported: true`, no data change |
| digest different | `409 intake batch already imported with a different payload` |
| no digest (legacy, imported before V13) | `409 intake batch receipt has no payload digest; manual reconciliation required` |

Since P1-A a V12 database refuses normal startup (`explicit reviewed migration required before normal startup`). This script is the reviewed migration.

**Status of this document: procedure and synthetic rehearsal only. The script has not been run against `.enterprise-data`, `.enterprise-staging` or any real database.**

## Commands

Exactly one argument is accepted.

| Command | Mode | Writes |
| --- | --- | --- |
| `npm run db:migrate:v13:plan` | `--plan`: read-only inspection, prints the plan | nothing |
| `npm run db:migrate:v13` | `--apply`: snapshot backup, then one migration transaction | backup directory, database |
| `npm run db:migrate:v13:legacy-receipts` | `--list-legacy-receipts`: read-only list of receipts without a digest | nothing |

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | `planned`, `migrated_and_verified`, `already_current` (re-run on V13 is a no-op: no backup, no write) or `legacy_receipts_listed` |
| 1 | `refused` before any change, or `rolled_back` (the transaction failed; database unchanged, backup kept) |
| 2 | `usage_error` |
| 3 | `post_verification_failed`: the migration committed but the post-commit check failed. Stop and restore from the printed backup |

All output is one JSON document (stdout on success, stderr on failure). Every result reports `modelCalled:false`, `externalAuthorized:false`, `additionalSpendKrw:0`.

## Preconditions (checked by the script, refused otherwise)

- `.enterprise-data` is an ordinary directory (no link), with the `ENTERPRISE` marker `careeron-enterprise-v1` and an ordinary `enterprise.sqlite`.
- `.enterprise-data/backups` exists and is an ordinary directory (`--plan` and `--apply`).
- The database is closed: no `-journal` sidecar; `-wal`, if present, is empty. A non-empty WAL means the server is running or crashed — stop it cleanly first. Empty `-wal`/`-shm` files left by a read-only open are accepted.
- The schema is the pinned V12 schema (V12 digest in `src/schema-migration.mjs`) with exactly one missing object, or already V13 with none missing. V11 and older, future versions, an extra column or an unversioned `intake_receipt_digest` are refused. Use the V10/V11/V12 scripts first for older databases.
- `PRAGMA integrity_check` is `ok` and `PRAGMA foreign_key_check` is empty.

## What `--apply` does

1. Read-only inspection as above; records a per-table row count and row-content SHA-256 for every table.
2. Snapshot via `createSnapshot` (`src/recovery.mjs`) into `.enterprise-data/backups/before-v13-intake-digest-<timestamp>-<id>/` (`snapshot.sqlite` + `manifest.json` with SHA-256, bytes, counts). If the backup fails, nothing is migrated.
3. One `BEGIN IMMEDIATE` transaction (`migrateSchema` with `verifyBeforeCommit`): adds `intake_receipt_digest`, then, before `COMMIT`, re-checks that the database was still V12, integrity and foreign keys, that every existing table is row-for-row identical (count and content digest) and that the only new table is the empty `intake_receipt_digest`. Any failure rolls back.
4. After commit, reopens read-only and checks V13 with 0 missing objects, integrity, foreign keys, row preservation again, and that the number of receipts without a digest is unchanged.

The migration is additive. **No digest is written for legacy receipts** (`legacyReceiptsBackfilled: 0`): the original payloads were never stored, so the system cannot prove what a legacy batch contained. Every receipt that existed before the migration stays a legacy receipt and keeps answering 409.

## Operator runbook

1. Stop the server and any scheduled job that writes to `.enterprise-data`.
2. `npm run db:migrate:v13:plan` → expect exit 0, `status: planned`, `plan.addObjects: ["intake_receipt_digest"]`. Note `preservedTables`, `preservedRows` and `legacyReceiptsWithoutDigest`.
3. `npm run db:migrate:v13:legacy-receipts` → save the list (it is the reconciliation worklist).
4. With founder confirmation: `npm run db:migrate:v13` → expect exit 0, `status: migrated_and_verified`, `after.version: 13`, `after.missingObjects: 0`, the same `preservedRows` as the plan. Record the backup path and SHA-256.
5. Start the server normally. A second `npm run db:migrate:v13` must print `already_current` (exit 0).

## Manual reconciliation of legacy receipts

### Listing

`npm run db:migrate:v13:legacy-receipts` prints `{workspace, batchId, importedAt}` for every receipt without a digest. It is read-only and may run while the server is up (on V12 every receipt is listed; on V13 only those without a digest row).

### When a collector re-sends a legacy batch and gets 409

Message: `intake batch receipt has no payload digest; manual reconciliation required`. This is the intended fail-closed behavior, not an outage. The most likely sender is `npm run import:intake` (`src/import-intake.mjs`, which always sends `INITIAL_INTAKE`) on a database where the initial intake was imported before V13.

1. **Do not retry.** A 409 is not transient; the same request will fail the same way. The collector must stop and hand the batch to an operator.
2. **Identify the receipt** in the legacy list by `(workspace, batchId)`; note `importedAt`.
3. **Compare the resent payload with what is in the database** (read-only, through the founder portal or `GET /api/projects` with `work:read`): for every batch item `id`, the project with that id, the task `INTAKE-<id>-VERIFY`, and calendar events whose `projectId` is that id. Later edits are in `work_history` / `calendar_history`; compare against version 1 for what the import wrote.
4. **Decide and act — no database write by this procedure:**
   - *Same content* (every item matches version 1): the batch is already imported. Mark the delivery as done on the collector side and stop re-sending. No change to the database.
   - *Corrected or extended content*: do not overwrite the old import. Apply the corrections through the normal versioned work and calendar APIs (they keep history), or send the new items as a new batch with a new `batchId` (for example `<old>-r2`), which is imported normally and receives a digest. A new batch that reuses an existing item id fails on the project primary key (workspace, id), so only genuinely new items belong in a new batch.
   - *Cannot tell* (records changed since import, sources disagree): escalate to the founder; do nothing.
5. **Record** the decision (date, workspace, batchId, decision, operator, evidence) in the operations log / `docs/program/PROGRESS.md` entry for the run.

### Not provided (proposal only)

Writing a digest for a legacy receipt, so that an identical re-send later returns `alreadyImported: true` instead of 409, is **not implemented**. It would assert payload identity the system cannot prove. If it is ever needed, it requires a separately reviewed tool, a backup first, the digest computed by the same canonical JSON as `src/work.mjs`, and founder approval per receipt.

## Rollback

The migration only adds an empty table, so the backup is an exact pre-migration copy.

1. Stop the server.
2. Verify the backup: SHA-256 of `<backup>/snapshot.sqlite` equals `manifest.json` `sha256` and the value printed by `--apply`.
3. Move the migrated `enterprise.sqlite` (and any `-wal`/`-shm`) aside; copy `snapshot.sqlite` to `.enterprise-data/enterprise.sqlite`.
4. The restored database is V12. **Current code (V13) refuses to start on it**; run it only with the pre-P1-A code (before commit 546983a), or re-run the migration.
5. Any batch imported after the migration and before rollback is lost by the restore; re-send it after re-migrating.

Use `restoreIsolated` (`src/recovery.mjs`) instead when the goal is an inert inspection copy rather than a production replacement.

## Failure modes

| Failure | Behavior |
| --- | --- |
| Server running / crash (non-empty WAL, hot journal) | refused, exit 1, no change |
| Wrong schema version, incompatible or corrupted database, FK violation | refused, exit 1, no change, no backup |
| Backup cannot be written | refused, exit 1, no migration |
| Concurrent change between inspection and transaction, or any in-transaction check | `rolled_back`, exit 1, database unchanged, backup kept |
| Post-commit check fails | `post_verification_failed`, exit 3; restore from backup |
| Legacy batch re-sent after migration | 409 by design; follow the reconciliation procedure |

## Rehearsal evidence

Synthetic V12 database built by the real code (initial intake imported plus one extra synthetic receipt), the V13 table removed and `user_version` pinned to 12, verified against the pinned V12 digest. The test covers: plan is byte-for-byte read-only with no backup; apply creates a V12 backup matching its manifest, migrates to V13 and keeps every table row-for-row; normal `Store` startup then works, the legacy batch still gets 409 and a fresh batch is imported and idempotent; re-run is `already_current` with unchanged bytes and no new backup; listing works on V12, on V13 and against a live WAL database while plan is refused; V11, future version, incompatible schema, unversioned V13 table, non-database bytes, truncated file, foreign-key violation, non-empty WAL, hot journal, missing marker, missing backup directory and missing data directory are refused with exit 1 and no change; bad arguments exit 2.

Command: `node --test test/migrate-enterprise-data-v13.test.mjs`. Results are recorded in the commit message and review of P1-A2.

Not verified: a run against a real V12 database; the `rolled_back` and `post_verification_failed` paths (no deterministic way to trigger them without changing `src/`).
