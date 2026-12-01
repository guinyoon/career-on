# GUINYOON GPT employee access — implementation record

Date: 2026-11-29 KST  
Status: GPT Plus manual handoff implemented; V10→V11 main-database migration and dedicated founder-token provisioning completed; live API and Chrome smoke tests passed. No model was called and no paid budget was used.

## Decision

AI employee identity and model provider are separate records. A company employee remains the same employee when the founder changes the provider assigned to that role. The initial usable mode is ChatGPT Plus manual handoff, not a direct API client.

ChatGPT Plus subscription access is not an OpenAI API credit balance. The app therefore does not attempt to reuse a browser session, scrape ChatGPT, or silently call the OpenAI API. The direct API adapter remains disabled with a 0 KRW paid budget. Codex and Claude are visible as future provider choices but remain disabled until their own credential, usage, isolation and admission checks are complete.

## Founder workflow

1. Open the local messenger at `http://127.0.0.1:5186/messenger`.
2. Sign in with the dedicated `.enterprise-data/gpt-founder.token` created by `npm run gpt:provision`. It is separate from the existing messenger and read-only company-viewer identities.
3. Open **AI 직원 배정 / GPT 업무**.
4. Select an active employee and assign **GPT · ChatGPT Plus (수동 전달)**.
5. Select a task belonging to an active internal project and generate a handoff packet.
6. Copy the prompt, open ChatGPT, choose the desired model in ChatGPT, and paste the prompt.
7. Paste ChatGPT's completed response back into GUINYOON and submit it to the review queue.
8. Add a founder review note and accept or request changes. Acceptance records review only; it does not complete the underlying task, send email, modify files, or submit anything externally.

The employee assignment is persistent and can be changed independently for every employee. The model name is intentionally not hard-coded: the founder chooses the model in ChatGPT for each manual turn. GUINYOON stores each prompt, result, status and audit trail against the selected employee. The ChatGPT conversation itself remains in the same founder ChatGPT account history; it is not a separate ChatGPT account/history per employee.

## Data model and routes

V11 adds eight schema objects:
- `employee_ai_assignment`: one provider assignment per workspace employee.
- `employee_ai_assignment_audit`: append-only assignment changes.
- `gpt_handoff`: prompt/result, task and project version binding, request idempotency, review state and digests.
- `gpt_handoff_audit`: preparation, result-submission, stale-state and review events.

HTTP routes:
- `GET/POST /api/ai-assignments`
- GET /api/ai-assignments/:employeeId/audit
- GET /api/gpt-handoffs/:id/audit
- `GET/POST /api/gpt-handoffs`
- `GET /api/gpt-handoffs/:id`
- `POST /api/gpt-handoffs/:id/result`
- `POST /api/gpt-handoffs/:id/review`

The browser workbench is served from the same-origin `/gpt-workbench.js` asset. The messenger login token is held in tab memory only and cleared on logout/pagehide.

## Guardrails

- Every API operation is scoped to the authenticated workspace.
- Assignment requires an active employee principal; suspended or inactive service identities are rejected.
- Handoff creation requires both `work:write` and `agent-account:manage`.
- Only open/in-progress/rework tasks from active internal projects are eligible. Contest/external projects are rejected.
- If a task is assigned to a role slot, the selected employee must match that role slot.
- Prompt and response are bound to the exact task and project versions. A later change marks the handoff stale and prevents review/replay as current work.
- Task and project data are labelled untrusted input in the prompt. The prompt forbids claiming local file, code, mail, account or external-submission actions that were not actually performed.
- Prompt size is capped at 16,000 characters; returned text is capped at 40,000 characters.
- A result must be explicitly submitted and reviewed. Review approval never changes task status.
- Idempotency keys, SHA-256 prompt/result digests and audit rows preserve traceability. The workbench exposes assignment-change and per-handoff event timelines in the UI.
- No API key, password, refresh token, browser cookie or ChatGPT session is stored by this workflow.
- OpenAI API calls, paid fallbacks, auto-recharge and automatic provider execution remain disabled. Paid budget: 0 KRW.

## Migration

The previous main database is V10 with 117 schema objects. V11 adds exactly eight additive AI objects (125 total). Migration is intentionally explicit because normal startup rejects legacy schema versions.

Command: `npm run db:migrate:v11`

The migration command:
- requires the exact existing V10 schema and an ordinary marked `.enterprise-data` directory;
- creates an SQLite online snapshot in `.enterprise-data/backups`;
- verifies integrity and foreign keys before and after;
- checks preservation of existing principal, employee, service-worker, channel, calendar, project, task, run and provider-account row counts;
- confirms the new assignment/handoff tables remain empty;
- performs no employee provisioning, assignment, model call or paid execution.

Only after the migration succeeds should `npm run gpt:provision` create the separate founder token. The token value is never printed; the file is ignored by Git.

### Applied main-database migration result

- Applied successfully on 2026-11-29 KST after gracefully stopping the local server and restarting it with the V11 code.
- Backup: .enterprise-data/backups/before-v11-gpt-2026-11-29T13-02-20-649Z-4d118213
- Backup SHA-256: fd0ec84b4c83f49c71d289c4c41d4398f5ed6b6a6c93e58b4d4a6b828546eb13 (1,101,824 bytes).
- Schema: V10 / 117 objects → V11 / 125 objects; exactly 8 new objects.
- Preserved row counts: principal 18 at migration time, employee 14, service_worker 14, company_channel 15, company_channel_member 58, calendar 10, project 12, task 12, run 12, agent_provider_account 1, provider_activity 0.
- Post-migration integrity: ok; foreign-key violations: 0.
- New assignment, assignment-audit, handoff and handoff-audit tables all started empty.
- The separate .enterprise-data/gpt-founder.token was then provisioned for principal local-founder-gpt with only chat, work and AI-account scopes. Token contents were not printed.
- The GPT founder was idempotently added to all 15 existing company channels; active memberships increased from 58 to 73. Channel history and message data were not changed.

### Live verification

- npm run gpt:verify:live: passed against the restarted local service. V11 schema valid; 14/14 active employee slots selectable; 15/15 company channels visible; 0 assigned employees; 0 handoffs; 0 KRW paid budget; no model execution.
- npm run gpt:verify:browser: passed with actual Chrome and the dedicated founder token. Login, 14 employee options, no browser-storage token persistence, same-origin assets and logout clearing all passed.
- Existing isolated Chromium E2E also passed the complete employee assignment → prompt generation → result submission → visible founder review → accepted result flow, including visible assignment and handoff audit timelines.
- The live database currently has 0 active internal projects, so the assignment UI is ready but a real handoff requires an active internal project with an eligible open task. No synthetic project/task was inserted into the live user data.

## Verification completed

- `test/gpt-access.test.mjs`: 5/5 passed, including per-employee routing, 0 KRW API lock, role-slot mismatch, cross-workspace denial, internal-project-only routing, stale task/version rejection, idempotency, human review and no task auto-completion.
- `test/schema-migration.test.mjs`: 15/15 passed, including V10→V11 explicit migration and rollback behavior.
- Chromium end-to-end: 2/2 passed across the existing messenger and the new GPT workbench; assignment, prompt generation, result submission, review, task-state preservation and logout were exercised.
- Live main database migrated from V10 to V11 with an online SQLite snapshot; all pre-existing row counts were preserved, integrity ok, and foreign-key violations 0. The local server was restarted and both live API and actual Chrome smoke tests passed.

## Known limits / next work

- This is a real persisted employee-assignment and handoff workflow, but the ChatGPT interaction itself is manual copy/paste through one founder ChatGPT account. GUINYOON separates the employee work records; ChatGPT itself does not provide a separate conversation history/account per employee in this mode. It is not an OAuth/API connection to a running ChatGPT conversation and does not run in the background.
- A direct OpenAI API adapter requires a separately approved budget and credential path; it remains disabled with 0 KRW authorization.
- Codex and Claude need independent adapters, per-employee credential isolation, provider usage observation, revocation and security admission. They must not inherit GPT's manual-handoff status.
- Next: add task evidence/attachment selection, more granular per-employee model policy, provider lifecycle controls and then separate Codex/Claude adapters. The first real handoff needs an active internal project task; the current main workspace has none.
