# GUINYOON local company onboarding and runtime status

Date: 2026-11-29 KST
Scope: main local database .enterprise-data only. The separate .enterprise-staging rehearsal workspace is not modified by this onboarding.
Status: deterministic local service identities and GPT Plus manual workbench are provisioned and verified; direct provider login and automated model execution remain NO-GO.

## 1. Identity and credential state

- Main workspace contains 19 active principals: the pre-existing founder, local admin, messenger founder, read-only company viewer, GPT workbench founder and 14 service-worker identities (one for each department lead slot A-R001 through N-R001).
- Each worker is a machine identity, not a qualified human employee or an AI model identity. Its only principal scope is runtime:worker.
- Fourteen opaque worker tokens, the separate local admin token and the read-only company viewer token (16 total) are stored in Windows Credential Manager and were retrieved and checked against their exact active principals. The GPT founder token is stored separately in .enterprise-data/gpt-founder.token and is not printed. All fourteen worker tokens were also matched to their employee records.
- The original messenger-founder token remains in .enterprise-data/messenger-founder.token; it was not widened or replaced. The company viewer token is also materialized in .enterprise-data/company-viewer.token for the local read-only dashboard.
- The real Windows Credential Manager put/get/delete integration test passed. The test credential was deleted after verification.
- No credential value was printed by the provisioning, verification or test commands.

## 2. Messenger state

- UI: http://127.0.0.1:5186/messenger (loopback only).
- Fifteen active channels exist: one company-wide announcement channel and fourteen department channels.
- There are 73 active channel memberships: three local founder identities are members of all fifteen channels; every department channel also includes its matching service lead; the company-wide channel includes all fourteen service leads. The GPT founder membership was added idempotently and verified.
- The actual Chromium end-to-end test passed: login, channel creation, XSS-safe message rendering, employee roster, Codex account onboarding UI, and logout.
- The actual Chromium GPT workbench end-to-end test and live GPT founder login smoke test also passed; 14 employee options and all 15 channels were visible, and logout cleared the session.
- Messages are text-only. No attachments, HTML execution or arbitrary external links are enabled.

## 3. GPT Plus manual workbench

- UI: http://127.0.0.1:5186/messenger → AI 직원 배정 / GPT 업무.
- Dedicated founder token: .enterprise-data/gpt-founder.token; principal local-founder-gpt. The token is separate from the existing messenger founder and company viewer identities.
- All 14 active service-worker employee slots are selectable. Assignment is per employee and can be changed without changing the employee identity.
- ChatGPT Plus is a manual handoff through one founder ChatGPT account: copy a version-bound task prompt to ChatGPT, choose the model there, paste the result back, and review it in GUINYOON. GUINYOON stores per-employee task/result history; ChatGPT conversation history remains shared in that founder account. No browser cookie, API key or ChatGPT session is stored.
- The live workspace currently has zero active internal projects and zero GPT assignments/handoffs. The existing 12 open tasks are linked to contest/development intake projects, not active internal projects, and are intentionally not eligible for the first GPT handoff.
- Live API smoke and actual Chrome login tests passed. The Chrome test confirmed 15 channels, 14 employee options, empty GPT history, same-origin scripts, no browser-storage token persistence and logout clearing.
- The direct OpenAI API adapter is locked at 0 KRW; Codex and Claude are deferred. No programmatic model call or paid usage occurred.

## 3. Read-only founder company dashboard

- UI: http://127.0.0.1:5186/company (loopback only).
- Token file: .enterprise-data/company-viewer.token. Provision/verify with npm run company:viewer:provision; the token value is never printed.
- Principal: local-founder-company-viewer.
- Exact scopes: work:read, research:read, business:read, finance:read, knowledge:read, performance:read, agent-account:read.
- No write, task review, final approval, people management or provider management scopes are granted.
- The dashboard shows company readiness, the 14-department employee roster, task assignment eligibility, inter-department coordination and unacknowledged handoff counts, aggregate review/approval queue counts and safe employee provider account metadata. It does not reveal principal IDs, review artifact contents or provider credentials.
- GET /api/staff/roster uses work:read and returns role slot, department, alias, employee state, principal-active observation and deterministic tool count only; it never returns worker tokens, principal IDs or raw tool allowlists.
- GET /api/staff/assignments uses work:read and includes task titles, role slots, matching employee identity (if qualified and granted), status and the fail-closed reason. Current service identities are not active qualified employees, so they are not silently assigned to the twelve open tasks.
- GET /api/staff/service-grant-readiness uses work:read to show whether each task has an internal active project, matching active service worker, current tool plan, distinct-principal tool approval, allowlist match and existing grant. It never grants or executes work.
- Service assignment now requires tool-plan approval by a distinct principal and a separate people:grant authority. An approved plan alone does not assign a task. Assignment status is not execution authorization; the dashboard always reports executionAuthorized=false.
- Distinct principal IDs are a technical separation control only; they do not prove that proposer and approver are different humans. Human reviewer independence requires an organizational control outside this local system.
- GET /api/review-inbox/summary uses work:read and returns counts only. Detailed review and approval inboxes still require their separate work:review and work:approve scopes.
- Codex status/usage/disconnect POST routes now require agent-account:manage before invoking Docker or touching an employee profile. A read-only viewer cannot trigger these side effects.
### Live company-viewer smoke test (2026-11-29)

- /api/staff/roster returned 14 service identities; all 14 principals were active, and the response contained no principal IDs or raw tool allowlists.
- /api/staff/assignments returned 12 open tasks, all unassigned. The service identities were not treated as qualified human employees and received no task grants.
- The live workspace has zero configured tool plans; all 12 service-grant readiness rows remain blocked by a combination of missing role-matched workers, non-internal/non-active projects and missing tool plans. No grant was created and no execution was authorized.
- /api/agent-accounts returned one Codex record for H-R001 in pending_connection; credentialStored=false.
- /api/review-inbox/summary returned zero review items and zero approval items; /api/management/report showed zero unacknowledged handoffs.
- Read-only viewer attempts to create projects, access detailed review items, or invoke Codex profile status/usage/disconnect routes returned HTTP 403. Runtime dependency-injection tests confirmed no Docker/profile action was invoked.
## 4. Deterministic worker smoke test

The one-shot supervisor was executed against the running loopback service.

- 14 of 14 worker processes authenticated and completed their one-shot check.
- All returned idle, with no run ID and no tool result.
- The main workspace currently has 12 open tasks and zero active task grants.
- Therefore no work was dispatched or executed. The result proves the identity/transport/idle path only; it does not prove AI competence or autonomous operations.
- The supervisor is manual and one-shot. It is not installed as a scheduler and does not retry automatically.
- Even after a future task grant, these workers can run only their deterministic local tool contract; they do not invoke an LLM.

## 5. Provider account state

- One Codex account metadata record is registered for the technology development lead (H-R001).
- A dedicated per-employee Docker profile volume was prepared.
- The current observed state is pending_connection, profilePrepared=true, chatgptLogin=false.
- The interactive ChatGPT device login has not been completed. A prepared profile is not an authenticated provider connection.
- No provider model call, external API call, paid usage or automatic account fallback has occurred.
- The messenger account UI exposes login-command copy, status check, usage observation and local-profile deletion. Local profile deletion does not revoke the provider's website account.
- Other provider entries remain metadata-only; do not paste API keys, passwords or refresh tokens into the UI.

The current H-R001 login command is:

    npm.cmd run provider:codex:account -- login SVC-512a375d-60b0-4140-88e0-d76c5c6eaff9 PAC-53fa9d9d-e781-4ea7-b314-14bcb04a1add

This command performs interactive login only; it does not start a model turn or authorize task execution. After login, the UI's status check must observe a successful ChatGPT login before usage can be queried. A future model turn remains separately gated.

## 6. Commands

Run from the repository root:

- npm run company:verify-identities — verify all fourteen service identities and Credential Manager entries.
- npm run company:viewer:provision — idempotently provision/verify the read-only company dashboard token and its Credential Manager entry.
- npm run gpt:provision — provision the separate GPT workbench founder token without printing it.
- npm run gpt:attach-messenger — idempotently add the GPT founder to all existing company channels.
- npm run gpt:verify:live and npm run gpt:verify:browser — read-only live API and actual Chrome verification.
- npm run service-worker:run-once — manually perform one bounded deterministic loopback check for each active service worker.
- npm run provider:codex:account -- status <employee-id> <account-id> — prepare/check the isolated profile and observe login state.
- npm run provider:codex:account -- login <employee-id> <account-id> — interactive provider login only.
- npm run provider:codex:account -- usage <employee-id> <account-id> — read provider usage only after observed login.
- npm run provider:codex:account -- disconnect <employee-id> <account-id> — delete this PC's isolated profile and revoke the local metadata record; does not revoke the provider website account.
- npm run verify — source syntax, static import graph and regression tests.
- powershell -ExecutionPolicy Bypass -File ./scripts/verify-all.ps1 — full optional local integration suite. It uses only the already-installed pinned Docker image and never pulls an image.

## 7. Release and authority boundary

- The 14 service workers are not qualified employees and are not counted as staffed roles in the 163-role operating model.
- No active task grants exist. The current 12 open tasks remain unassigned/unexecuted by these service workers.
- No independently enrolled human assessor or independent task-grant approver has been added.
- The first Codex model turn remains NO-GO. The host-injected tool inventory, nested tool surface, Windows native sandbox positive/negative controls, egress, provider billing/auto-recharge, installed-release integrity, reviewer identity and one-use signed release gates remain unresolved.
- The local provider record and CLI login do not grant permission to call a model, spend money, publish, contact third parties, submit contests or deploy.
- Additional paid spend remains 0 KRW. External effects remain disabled.

ADR-009 remains PROPOSED and requires explicit founder acceptance and its own evidence. This development bootstrap records the current local state; it does not accept that ADR or authorize production operations.

## 8. Verification evidence

Verified 2026-11-29 KST:

- npm run verify: 378 tests, 367 passed, 0 failed, 11 environment-dependent skipped.
- verify-all.ps1: 371 tests, 371 passed, 0 failed, 0 skipped.
- Static verification: 358 JavaScript files, 160 source modules, 344 local imports, 0 missing, 0 cycles.
- Actual Chromium messenger and company dashboard, Windows Credential Manager, offline Docker, PDF/document rendering and awake-clock integration checks ran under the expanded suite.
- Manual service-worker one-shot: 14 authenticated, 14 idle, 0 failures, 0 dispatched tasks.

A passing test suite is engineering evidence, not a production security certification, provider approval or proof of AI staff competence.
