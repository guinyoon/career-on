# ADR-009 — local-first GUINYOON enterprise runtime boundary

Status: PROPOSED — requires founder approval and G0/G1 closure
Date: 2026-11-29 KST
Owners: Founder / platform engineering
Related: company-handbook v3.1 05_architecture_handoff.md, 06_tabletop_and_gate.md; PRODUCT-SPEC-AI-COMPANY-OPERATING-PLATFORM-2026-11-29.md; DEV-v1-G0-PRE01-PRE03-evidence-2026-11-29.md

## Context

The founder selected a personal Windows machine as the first GUINYOON development/runtime target. The product must preserve the existing personal Career On service and its data while developing a separate enterprise operating platform. The current repository contains extensive uncommitted work and the isolated V1 staging database. No production deployment or provider execution has been approved.

## Proposed decisions

### 1. Initial hosting and network boundary

- Initial platform runtime remains on the founder-controlled Windows machine.
- The application binds to loopback only for local rehearsal; it is not exposed to LAN, public internet or school networks.
- A school server, shared lab machine, cloud VM or third-party host is not an approved enterprise runtime until ownership, written usage permission, network isolation, data processing and operational responsibility are verified.
- Public source collection is limited to already approved fixed-source, read-only, bounded GET workflows. Arbitrary URL fetch, redirects, external posts, messages, submissions and provider calls remain separately gated.
- No remote public deployment, domain, TLS termination or inbound webhook is enabled by this ADR.

### 2. Personal / Enterprise data separation

- Personal Career On and Enterprise GUINYOON remain separate security domains, databases, file roots, identities, sessions, caches, backups and worker credentials.
- Only explicitly approved public facts or sanitized references may cross the boundary.
- No personal profile, private application, personal calendar, private email, credential, school record or personal evidence is copied into Enterprise by default.
- Every API, search, export, attachment, backup and worker access path must re-check workspace and resource permissions server-side.
- A shared UI or common library does not imply shared data or shared authority.

### 3. Data classification proposal

| Class | Examples | Default handling |
|---|---|---|
| Public | Official public notices, public technical documentation | Store source URL, retrieval time, version/hash and review state; treat page contents as untrusted input |
| Internal | Work orders, project plans, internal messages, synthetic rehearsal records | Workspace-scoped; only admitted members and current task roles |
| Confidential | Business plans, private project artifacts, non-public provider usage metadata, contracts in draft | Explicit role/task access, export audit, protected local storage |
| Restricted | Credentials, refresh tokens, private personal data, security incident secrets, private customer data | Do not store in ordinary SQLite rows, logs, chat, task payloads or prompts; use approved OS credential vault or do not ingest |

Classification labels are a proposal; the final data inventory and retention policy require founder approval and applicable legal review.

### 4. Credentials and provider connections

- Raw passwords, API keys, bearer tokens and refresh tokens must never be written to application tables, logs, source control, chat or task payloads.
- If an external provider connection is approved later, use its official OAuth/API/service-account/CLI mechanism and a Windows DPAPI/Credential Manager-backed secret store.
- The database stores only opaque secret references and non-sensitive connection metadata.
- A provider connection remains pending until a real provider handshake and independent scope/usage checks succeed.
- Revocation must disable the actual secret reference and invalidate in-flight work; changing a database status alone is insufficient.
- Provider quota/billing unknown, unavailable or exhausted means HOLD. No silent fallback, automatic purchase or account rotation to evade limits.

### 5. Execution and authority

- Deterministic local code may perform only the exact approved task and tool contract already granted to an eligible identity.
- An AI worker is not a security principal until a stable internal identity, qualification, exact task grant, current lease, provider connection and audited tool allowlist are all verified.
- Model output is untrusted. Models cannot grant their own authority, approve their own work, modify policy, access secrets, merge/publish/deploy, spend or submit externally.
- External correspondence, public publishing, contest submission, purchases, payments, contracts, account permission elevation, destructive operations and production deployment require separate founder approval.
- Unknown outcomes are reconciled against receipts and external state before retry. No blind retry after timeout.

### 6. Backup, recovery and change control

- Use SQLite online backup for a live database; verify backup hash, integrity and foreign keys before any schema migration.
- Restore only into a separate isolated recovery target. Fence credentials, active grants, leases and uncertain runs after restore until explicitly reconciled.
- Preserve the existing V8 backup and V9 staging data. A V9→V10 migration requires a separate reviewed script, fresh backup, exact schema diff, row-preservation checks and rollback evidence.
- Keep all existing uncommitted work, the local branch, open PR and personal repository intact. No bulk reset, clean, rebase, push, merge or deploy until the local/remote divergence is reconciled.

### 7. Cost and model execution

- Additional paid spend is 0 KRW unless the founder explicitly approves a specific provider, task, budget ceiling and time window.
- This ADR does not authorize model inference or external API calls.
- The in-house LLM research track is deferred. The current tiny models remain educational and are not company workers.
- The first Codex/model turn remains NO-GO until independent tool inventory, sandbox, egress, process cleanup, provider billing, reviewer identity and installed-release integrity gates pass.

### 8. Operations

- Preserve the existing AC-power-only deterministic company schedule, no-wake behavior, no missed-run catch-up, overlap suppression, bounded runtime and explicit founder control.
- Do not weaken the current power, thermal, resource, user-activity or manual stop gates to force work to run.
- Keep the staging workspace marked and isolated. The current V9 database remains unmigrated until separately approved.
- Keep human assessor, task-grant approver, independent artifact reviewer and final approver roles distinct and visibly vacant until genuinely enrolled and qualified.

## Consequences

Positive:
- Reduces the initial attack surface and deployment complexity.
- Preserves the personal Career On service and its data.
- Makes local development reproducible and keeps provider spend disabled.
- Establishes a controlled foundation for messenger, provider account lifecycle and founder command desk.

Trade-offs:
- The system is not reachable remotely and cannot operate when the Windows machine is off/asleep or on battery under the existing scheduler policy.
- Actual AI provider execution, OAuth connection, external correspondence and autonomous submissions remain unavailable.
- Independent human staffing and G0/G1 evidence are still required.

## Required evidence before acceptance

- Founder confirmation of local Windows-only initial target and Personal/Enterprise boundary.
- Verified organization owner/recovery/2FA/collaborator policy.
- Approved proprietary/IP/third-party asset policy.
- Approved data inventory and retention schedule.
- Current local/remote Git reconciliation plan that preserves all dirty work and PR #1.
- Backup/restore rehearsal for the current V9 staging database.
- Exact cost ceilings and provider billing evidence before any provider call.
- Independent security review of the exact runtime before enabling model workers.

## Decision

PROPOSED ONLY. This ADR is not an authorization to migrate the database, provision workers, connect providers, expose a network listener, spend money, perform external actions or deploy.