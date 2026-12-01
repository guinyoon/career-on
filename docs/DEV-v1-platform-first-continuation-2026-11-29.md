# GUINYOON platform-first continuation record — 2026-11-29

Date: 2026-11-29 KST
Decision: pause in-house LLM research and prioritize the Career On / GUINYOON operating platform.
Scope: local Windows development and isolated .enterprise-staging / v1-rehearsal only.
Status: engineering baseline rechecked; G0/G1 readiness remains partial; no release or production authority.

## 1. Priority change

The 천상천하유아독존 from-scratch LLM, tokenizer experiments, model training, LoRA/QLoRA and benchmark expansion are deferred. Do not run training, download model weights, invoke Qwen/Codex/Claude, or spend on inference as part of this workstream.

The active priority is the GUINYOON company operating platform: internal identities, employee permissions, communications, work orders, department coordination, institutional records, approvals, audit and deterministic automation. Existing provider connections may be used only after their own independent execution and billing gates are satisfied.

## 2. Rechecked engineering baseline

- Local repository: C:\Users\user\Documents\GUINYOON\career-on.
- Current branch observed: feat/v1-development-execution.
- Current worktree contains extensive pre-existing modified and untracked files. Preserve all changes; do not reset, clean, stash, bulk-stage, commit, push, merge or deploy mixed work.
- Previous G0 inspection observed 140 commits ahead of origin/main, no configured upstream, and an untracked remote branch for the current local branch. Reconcile separately.
- Runtime: Node v22.23.2 / npm 10.9.8.
- Latest npm run verify: 328 JavaScript files passed syntax checking; 155 source modules and 330 local import edges; zero missing imports and zero static cycles.
- Latest test suite: 347 tests, 340 passed, 0 failed, 7 environment-dependent skips.
- The two earlier schema-migration test failures were caused by a stale test fixture labelling a V9 schema as V8. Tests now separately cover V8→V10 and V9→V10 migration baselines. The production migration logic and existing staging database were not changed by this correction.
- Full powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-all.ps1: 347 tests passed, 0 failed, 0 skipped. Actual Chromium, PDF parsing, five-format file generation, offline Docker worker and Windows unbiased-clock integration gates all ran successfully.

## 3. Current database state and migration boundary

The staging database was inspected read-only:

- .enterprise-staging/db/enterprise.sqlite
- PRAGMA user_version = 9
- integrity_check = ok
- foreign_key_check returned no rows
- 10 projects, 10 tasks and 8 employee records
- 0 service-worker records
- Communication and provider-account tables are not present in the V9 database.

The code's current schema target is V10. V9 has 102 schema objects; V10 has 117. V10 adds the communication and provider-account schema. The V9→V10 migration has not been applied to staging. Do not let ordinary startup silently migrate it. Before any migration, create and verify a new SQLite online backup, inspect the exact schema diff, apply only to the marked staging database, and verify row preservation, integrity, foreign keys, zero provisioned identities/grants, and rollback behavior. Keep the existing V8 backup unchanged.

## 4. Communication and provider-account implementation audit

### Present as local code foundations, not a live feature

- src/communication-schema.mjs defines channels, membership, messages, read receipts, chat audit, provider account metadata, provider activity and provider-account audit tables.
- src/company-communication.mjs contains a domain-service draft for channel creation, membership changes, archiving, channel listing, message pagination, idempotent posting and read receipts.
- src/agent-accounts.mjs contains provider-account metadata registration, listing, revocation and attributable usage/activity recording.
- The relevant permission names are present in the store scope allowlist.

### Not yet wired or proven

- src/server.mjs does not import or instantiate CompanyCommunication or AgentAccounts.
- No /api/chat, /api/channels, /api/messages or provider-account routes are wired into the server.
- The portal has no messenger UI or provider-account lifecycle UI.
- There are no dedicated automated tests for these two domain services or their HTTP routes.
- The staging V9 database has no V10 tables.
- AgentAccounts.register creates only pending_connection metadata. It is not an OAuth handshake, credential vault, API-key verification or proof that an external account is connected.
- No OS-protected credential-vault lifecycle, provider callback, test-connection verification, scope reconciliation, refresh/rotation or real provider activity integration has been demonstrated.

A separate ephemeral synthetic-database smoke test passed basic channel creation, message posting, idempotent replay, message listing, read receipt, unauthorized read denial and revoked-member denial. It did not test HTTP routes, browser UI, concurrency, department/project membership enforcement or provider authentication. See docs/DEV-v1-communication-provider-preintegration-audit-2026-11-29.md.

Do not describe these foundations as an operational messenger or connected AI employee accounts.

## 5. Implementation sequence after G0/G1 gate

### P0 — close change-control prerequisites

1. Read and reconcile the current company-handbook v3.1 architecture and tabletop gates. Evidence: docs/DEV-v1-G0-PRE01-PRE03-evidence-2026-11-29.md.
2. Review the proposed local-first boundary ADR-009 before any product-code expansion: docs/architecture/ADR-009-local-first-enterprise-runtime-boundary.md.
3. Preserve the current branch/worktree and document the 140-commit divergence, absent upstream and open PR; do not bulk push or merge.
4. Confirm the proprietary/internal-use IP and third-party asset policy. Do not add a permissive public license by default.
5. Confirm organization recovery/2FA and approved collaborator policy.
6. Keep the first deployment target local Windows only, with Personal and Enterprise data stores separated. Confirm any future external deployment separately.
7. Record approved data classification, backup/restore, security boundary, cost ceiling and external-service ownership in an ADR.
8. Keep independent human assessor, task-grant approver, artifact reviewer and final approver vacancies visible; never fabricate people or qualifications.

### P1 — complete the internal messenger

1. Add focused domain tests before HTTP wiring: workspace isolation, active principal checks, candidate/suspended employee exclusion, worker identity, channel membership, revoked membership, owner protection, direct-channel uniqueness, reply scope, idempotency, message pagination and append-only audit.
2. Review and correct channel membership policy so department and project channels cannot include principals outside the exact department/project grant.
3. Wire scoped HTTP endpoints only after tests pass. Use separate chat:read, chat:write and chat:manage scopes; worker identity must also pass current service-worker and exact task-grant checks.
4. Add a text-only messenger UI to the authenticated portal. Render untrusted messages as text, enforce membership on every request, and provide clear archived/revoked states.
5. Add handoff records that bind sender, recipient, work order, task, expected artifact, deadline, acknowledgement and status. Do not treat a chat message as a task grant or approval.
6. Add HTTP integration tests for founder, employee, worker, revoked, cross-workspace and unauthorized callers.
7. Only after an approved backup and migration rehearsal, migrate the isolated staging database from V9 to V10.

### P2 — finish AI employee/provider account lifecycle

1. Keep the internal employee identity separate from provider account identity and external application identity.
2. Store secrets only in Windows DPAPI/Credential Manager or another approved OS credential vault. Database records may contain opaque references and non-secret metadata only.
3. Add a real provider handshake/test-connection adapter for supported official authentication methods. A typed label or successful metadata insert must never set connected.
4. Bind each provider connection to one internal employee, exact allowed scopes, approved model, task/work order and cost ceiling.
5. Record provider request IDs, model/version, timestamp, usage source, billing source, latency and digests. Explicitly represent unavailable usage or billing telemetry.
6. Implement revoke/rotate/expiry handling and prove that revoked credentials cannot be used by an existing worker lease.
7. Keep external inference blocked until the separate model isolation, tool inventory, egress, cleanup, provider billing and independent reviewer gates pass.

### P3 — founder command desk and administrative workflow

1. Convert a founder request into a durable work-order record while preserving the original text.
2. Generate a proposed plan, risk classification, due date, cost ceiling, dependencies and required approvals.
3. Show the plan and assignments before restricted effects. Routine internal work may proceed only inside already approved policies and exact grants.
4. Create project/department channels and handoff records from the approved plan; do not require the founder to copy prompts between providers.
5. Collect outputs, source evidence, hashes, reviews and decisions into the work-order file.
6. Add document register, controlled numbering, versions/amendments, meeting minutes, decision/action registers, correspondence drafts, archive and export history.
7. Preserve separate proposer, reviewer, approver and founder final authority. External correspondence, publication, payment, contracts, account permission changes, destructive operations and submissions remain separately approved.

### P4 — end-to-end acceptance

A synthetic end-to-end test must cover one founder request → work order → plan preview → project/tasks/dependencies → channel creation → scoped agent handoff → attributable output → independent review → approval → document archive → replay/recovery. Include duplicate requests, revoked identity, expired grant, provider failure, partial output, timeout, restart and cross-workspace denial.

## 6. Deferred work

- In-house LLM training and model optimization.
- First live Codex/Qwen/Claude company execution.
- Contest direct-organizer-site discovery expansion; keep its backlog and regression seeds intact.
- External submissions, organizer/customer contact, paid API calls, purchases, payments, public publishing and production deployment.

## 7. Current decision

Continue with read-only audits, focused test repairs, architecture decisions and reversible local verification while G0/G1 is partial. Do not claim that the platform is a fully autonomous AI company. Do not migrate the V9 staging database, connect credentials, provision employees/service workers, issue grants, enable provider execution or deploy without the relevant explicit approval and independent evidence.

The next product implementation target, once the start gate is closed, is the internal messenger, followed by provider-account verification and then founder command-desk orchestration.