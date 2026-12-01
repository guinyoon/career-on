# GUINYOON local messenger and provider registry implementation

Date: 2026-11-29 KST
Status: local messenger and GPT Plus manual handoff integrated; V11 database migration and live browser verification complete; direct provider login and automated model execution remain NO-GO.

## Delivered

- Integrated the V10 CompanyCommunication domain service into the local HTTP server.
- Added V11 employee-specific AI provider assignments, immutable assignment audit, version-bound ChatGPT Plus prompt handoffs, result capture and founder review.
- Added loopback-only /messenger UI and scoped /api/chat/* endpoints.
- Added provider account metadata endpoints and activity recording bound to the exact active worker lease.
- Added text-only messaging, channel membership, read receipts, idempotent send, stable (created_at, id) pagination, archive, and audit records.
- Added an employee roster view and per-employee Codex account actions.
- Added a read-only /company founder dashboard with an AI account registry panel and aggregate review/approval queue counts.
- Added Chromium end-to-end coverage for login, channel creation, XSS-safe text rendering, roster visibility, Codex account onboarding UI and logout.
- Added a separate messenger founder principal and token file; the existing founder token was not widened.

## Authorization boundaries

- General and direct channels require active employee identities or the current channel manager.
- Department rooms require the employee's role-slot department to match the room department.
- Project rooms require a current, unrevoked task grant whose task and project versions still match.
- Suspended/candidate/blocked/unqualified employees cannot read or write rooms.
- Project-room membership is revalidated on each operation.
- Message bodies are rendered with textContent; attachments, HTML rendering, and arbitrary external links are not supported.
- Provider activity must match the caller's current exact run, generation, task, and live lease.
- Provider account registration stores metadata only. It does not store API keys or passwords, and registration does not claim a provider account is connected.

## Main local data migration and onboarding

The default .enterprise-data database was migrated from schema V0 to V11 after an SQLite online snapshot. The migration added 108 schema objects in total (V11 adds eight AI objects) and preserved all pre-existing row counts. The separate .enterprise-staging rehearsal workspace was not modified by this onboarding.

Post-onboarding main workspace state:

- 19 active principals: the pre-existing founder principal, a separate local admin principal, a separate messenger founder principal, a read-only company viewer principal, a separate GPT workbench founder principal and 14 service-worker principals.
- 14 service-worker records and 14 employee records in service state, one for each department lead role slot A-R001 through N-R001.
- Every service-worker principal has only the runtime:worker scope. These are machine identities, not qualified human employees and not LLM agents.
- Fourteen worker tokens, the local admin token and the read-only company viewer token are stored in Windows Credential Manager. The GPT workbench founder token is a separate file at .enterprise-data/gpt-founder.token and is not printed by provisioning. The identity verification command retrieved and matched each worker token to the exact active principal/employee record.
- A real Windows Credential Manager put/get/delete integration test passed; its temporary test entry was deleted.
- Fifteen active channels: one general company channel and fourteen department channels, with 73 active memberships. Three founder identities are in all channels; each department room also has its matching service lead; the general room contains all fourteen leads. The GPT founder identity was idempotently attached to all fifteen channels.
- There are 12 open tasks and zero current active task grants. The 14-worker one-shot supervisor returned idle for every worker with no run ID, no tool result, no failures and no automatic retry. No work was dispatched.

## Read-only company dashboard

- UI: http://127.0.0.1:5186/company.
- Token file: .enterprise-data/company-viewer.token; principal local-founder-company-viewer.
- Read scopes only: work:read, research:read, business:read, finance:read, knowledge:read, performance:read, agent-account:read.
- No write, review, approval or provider-management scopes.
- Company dashboard reads /api/agent-accounts to display provider metadata and /api/review-inbox/summary for aggregate counts only.
- Company dashboard reads /api/staff/roster for a safe employee directory, /api/staff/assignments for current qualification/grant-bound task assignment state and /api/management/report for internal coordination and handoff counts.
- Company dashboard reads /api/staff/service-grant-readiness for deterministic tool-plan, distinct-principal approval, role-slot, project-state and worker-allowlist blockers. It is a read-only diagnostic; a separate people:grant authority is still required to issue a time-limited task grant.
- Detailed review inbox routes remain protected by work:review and work:approve.
- The three Codex CLI status/usage/disconnect POST routes enforce agent-account:manage before any Docker profile operation. A read-only viewer cannot create or delete a profile.
- Distinct principal IDs do not prove different human identities; the current approval gate is not an independent human audit.
## GPT Plus manual handoff

- Dedicated founder principal: local-founder-gpt; token file .enterprise-data/gpt-founder.token. It is separate from the messenger founder and read-only company viewer.
- The GPT founder token has chat, work and agent-account read/manage scopes and is a member of all fifteen existing company channels.
- All 14 active service-worker employee slots are selectable for per-employee GPT Plus manual assignment. No employee was automatically assigned during migration or provisioning.
- The UI generates a task-version-bound prompt, opens ChatGPT for the founder to choose a model, accepts the pasted result and routes it to founder review. Review approval does not complete the task or trigger an external side effect.
- The current live database has zero active internal projects; existing contest/development intake records are not treated as active internal tasks. Create/approve an internal project and open task before the first live handoff.
- Direct OpenAI API, Codex and Claude execution remain disabled; paid budget is 0 KRW. No model was called during this rollout.

## Provider account status

- One Codex account metadata record is registered for H-R001, the technology development lead.
- A dedicated per-employee Docker profile volume was prepared.
- The observed state is pending_connection, profilePrepared=true, chatgptLogin=false.
- The interactive ChatGPT device login has not been completed. Profile preparation is not provider authentication.
- The account UI exposes login-command copy, status check, usage observation and local profile deletion.
- Local profile deletion revokes the local metadata record and removes the employee's local profile; it does not revoke the provider website account.
- Other providers remain metadata-only. Do not paste API keys, passwords or refresh tokens into the UI.

The H-R001 login command is recorded in docs/DEV-v1-company-onboarding-2026-11-29.md. It performs interactive login only; it does not start a model turn or authorize task execution.

### Live read-only dashboard smoke test

- 14/14 employee roster rows visible; all are service identities with executionAuthorized=false.
- 12/12 open tasks remain unassigned; zero live task grants.
- One H-R001 Codex account is registered but still pending ChatGPT login; no model calls were made.
- Review/approval queues and unacknowledged handoffs are all zero.
- Read-only viewer write and Codex runtime-management attempts are rejected with HTTP 403 before side effects.
## Verification

- npm run verify: 378 tests, 367 passed, 0 failed, 11 environment-dependent skipped.
- Static verification: 358 JavaScript files passed syntax checking; 160 source modules and 344 local imports; 0 missing imports and 0 cycles.
- Actual Chromium messenger end-to-end: 1 passed; isolated GPT workbench end-to-end: 1 passed; live GPT founder Chrome smoke: passed; company dashboard browser tests: 2 passed.
- Actual Windows Credential Manager put/get/delete integration test: 1 passed.
- Actual one-shot service-worker supervisor: 14/14 identities authenticated and returned idle, 0 failures.
- Full verify-all.ps1: 371 tests passed, 0 failed, 0 skipped. Chromium, PDF, document renderers, pinned offline Docker, Windows awake-clock and actual Credential Manager integration tests all ran successfully.

## Remaining work before real AI staff operations

1. Independent human qualification and activation for employee roles; service identities do not satisfy this requirement.
2. Distinct-principal task-grant authority enrollment; a separate human reviewer still requires organizational enrollment and identity controls.
3. Complete the H-R001 interactive ChatGPT login and observe status/usage. Repeat per employee only after the founder chooses the provider/account allocation.
4. Real provider usage/billing evidence and provider-specific credential revocation/recovery controls.
5. GPT Plus manual handoff is now implemented. Remaining work is task evidence/attachment selection, notifications and independent provider lifecycle controls; Codex/Claude adapters are still deferred.
6. Independent security review of the complete Windows process/tool surface before any model inference.
7. Resolve the host-injected tool inventory, nested tool surface, Windows sandbox positive/negative controls, egress, provider auto-recharge, installed-release integrity, reviewer identity and one-use signed release gates.

No provider model call, external API call, paid usage, public deployment, contest submission or third-party contact was performed. Additional paid spend remains 0 KRW. The first Codex model turn remains NO-GO.

No tests or metadata registration should be described as proof of provider authentication, employee competence, or autonomous company operation.
