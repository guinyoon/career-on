# GUINYOON communication and provider-account pre-integration audit — 2026-11-29

Date: 2026-11-29 KST
Scope: static review of V10 communication/provider-account code plus an isolated temporary-database smoke test.
Decision: foundations are promising but not approved for production or staging activation.

## 1. Evidence collected

- Full local integration verification: 347 tests passed, 0 failed, 0 skipped.
- A separate temporary-database smoke test exercised CompanyCommunication:
  - create a general channel with two synthetic principals;
  - post a message;
  - replay the same request key;
  - list the message;
  - mark it read;
  - deny a non-member/unauthorized principal;
  - deny a revoked member.
- All seven smoke assertions passed.
- The smoke test used a newly created temporary database and removed it afterward. It did not access or mutate .enterprise-staging.
- No live provider account, credential, model call, external network call, production or real employee was involved.

## 2. Messenger findings

### Working in the isolated domain smoke

- Channel creation and membership rows were persisted.
- Messages were attributed to the authenticated principal.
- Same-author/same-channel request-key replay returned the original message.
- A non-member could not read the channel.
- Revoked membership immediately blocked further message reads.
- Read receipts were recorded.

### Required corrections before HTTP integration

1. **Department/project membership is not yet enforced.** createChannel validates the department label or project existence and validates that each principal is active, but it does not prove that each member belongs to that department or has a current grant for that project. addMembers has the same limitation. A chat manager could accidentally add an otherwise active principal to a sensitive room. Add server-side role-slot/department checks and exact project-scope checks; do not trust client-supplied membership lists.
2. **Concurrent idempotency is not fully handled.** postMessage checks for an existing request key before opening its write transaction. Two simultaneous requests can both observe no row; the later insert may hit the unique constraint and become a server error instead of returning the first result. Move the check into a transaction or catch the uniqueness conflict and re-read the exact existing row; mismatched content must remain 409.
3. **Pagination cursor is incomplete.** listMessages uses only created_at < before while ordering by created_at and id. Messages with equal timestamps can be skipped across pages. Use a stable compound cursor (created_at, id).
4. **No owner-transfer operation exists.** Owner removal is correctly blocked, but there is no explicit owner transfer workflow. Keep owner revocation blocked until a separately audited transfer exists.
5. **No API/UI integration exists.** The service is not instantiated by server.mjs and no messenger endpoints or portal screen exist. The smoke test is not an HTTP or browser integration test.
6. **No handoff contract exists in this service.** Replies are not a substitute for a structured task handoff. Handoffs must bind sender, recipient, task/work order, expected artifact, deadline, acknowledgement and status.
7. **No attachment, search, retention, export or legal-hold workflow exists.** Keep initial release text-only; add document references only through existing permission-filtered artifact/document services.

## 3. Provider-account findings

1. AgentAccounts.register stores pending_connection metadata only. It does not authenticate with the provider and must never display connected.
2. No supported transition to connected through a real provider handshake is demonstrated. A dedicated adapter and independently verifiable test-connection result are required.
3. No OS credential-vault implementation exists in this module. Keep actual secrets out of SQLite, logs, messages, prompts, task payloads and source control. Store only opaque references to Windows DPAPI/Credential Manager-backed material.
4. recordActivity verifies that the account is assigned to the calling worker and is marked connected, but it does not itself prove the worker holds a current exact task grant and active lease for the supplied task/run. Before any connected account can be used, bind activity to the exact current lease, task/project version, grant, provider connection and approved model.
5. Usage, billing and metadata strings are caller-supplied assertions in the current draft. Label their source and verification state; do not present them as provider-confirmed unless an official response or independently checked provider ledger supports that claim.
6. revoke changes the database status only. Once a credential vault exists, revocation must also revoke/disable the actual credential reference and invalidate in-flight leases without deleting historical activity.
7. Account assignment and provider activity need separate read/manage scopes, workspace isolation, append-only audit, retention rules and secret-redaction tests.

## 4. Required test matrix before release

### Messenger
- same workspace / cross workspace;
- founder, active employee, service worker, candidate, suspended, revoked and unknown principal;
- general, department, project and direct channels;
- department mismatch and project grant missing;
- owner removal and owner transfer;
- same request key/same content replay;
- same request key/different content conflict;
- simultaneous duplicate posting;
- equal-timestamp pagination;
- reply to same channel vs another channel;
- archive and revoked membership;
- XSS/control characters, oversized content and empty message;
- HTTP auth, origin, CSRF boundary, rate limits and browser text rendering.

### Provider accounts
- pending, connected, suspended, expired and revoked lifecycle;
- successful and failed real provider handshake;
- secret absent from DB, logs, API responses and audit details;
- wrong employee, workspace, task, run, grant, lease, task version or provider connection;
- missing/unavailable usage and billing telemetry;
- provider request ID idempotency;
- revoke during in-flight work and after completion;
- credential rotation, expiration and OS-vault recovery.

## 5. Decision

The current V10 modules are development foundations only. Keep the staging database at V9 until a separately reviewed V9→V10 backup/migration rehearsal is approved. Do not add production UI or claim live messaging/account connection based on the isolated smoke test.

Next safe implementation sequence after G0/G1: fix messenger domain authorization/idempotency/pagination, add focused tests, wire scoped HTTP endpoints, add a text-only portal UI, then implement the provider credential lifecycle.