# GUINYOON G0 / PRE-01~03 evidence supplement — 2026-11-29

Date: 2026-11-29 KST
Scope: read-only review of the v3.1 company handbook, connected GitHub metadata and local development state.
Decision: PRE-01~03 are partially evidenced; the product-code start gate is not fully closed.

## 1. Required handbook reviewed

Read the private guinyoon/company-handbook design/v3.1 documents:
- 00_README.md
- 05_architecture_handoff.md
- 06_tabletop_and_gate.md

The handbook's controlling conditions remain:
- v3.1 is a design baseline, not proof of a working product.
- PRE-01: confirm organization ownership, account security, exact repository permissions and provider limits.
- PRE-02: inspect current local/remote Git baseline, uncommitted changes, personal data boundaries, DB/schema, migrations, authentication, deployment and backup.
- PRE-03: approve architecture, isolation, backup/restore, cost, security and data-classification decisions.
- Only after PRE-01~03 and explicit founder start decision may the next isolated product change begin.
- The original personal Career On repository and data must be preserved; no account-limit evasion or sharing of human passwords between agents.

## 2. Connected GitHub observations (read-only)

- guinyoon/career-on is a private repository owned by the guinyoon Organization; repository ID 1471524020; default branch main.
- The connected GitHub identity reports repository-level admin/maintain/push permissions. This proves access to the repository, not organization recovery, legal ownership, collaborator policy or 2FA configuration.
- guinyoon/company-handbook is also a private repository owned by the same Organization; repository ID 1471524386; default branch main.
- The authenticated user's organization-membership listing returned an empty list, despite the two repositories being visible under the Organization owner. This discrepancy is unresolved; do not infer that organization membership, owner recovery or 2FA is verified.
- A read-only search did not find the local branch feat/v1-development-execution on the remote.
- PR #1 remains open: DEV-01 / CAL-01: isolated enterprise calendar pilot. It was not modified.
- No collaborator inventory, organization 2FA/recovery state or owner-succession evidence was available from the connected read-only tools.

## 3. Local state and deployment boundary

- Local target remains the Windows development machine, as requested by the founder.
- The current working tree is heavily modified/untracked. Local branch feat/v1-development-execution was previously observed 140 commits ahead of origin/main, with no upstream configured. Do not fetch/rebase/reset/stash/clean/bulk-push or merge as part of this continuation.
- The repository has no tracked LICENSE/NOTICE/COPYING file. No license was added.
- The current enterprise service is loopback-only for local development. A loopback listener is not a production deployment.
- Do not use a school server or any third-party machine for enterprise data/workers until ownership, written usage permission, data handling and network boundaries are verified.
- The V9 staging database remains isolated; the read-only integrity and row-count observations are in the platform continuation record. No schema migration or operational-data change was performed.
- Personal and Enterprise data must remain separate. Never copy personal profiles, private applications, credentials, personal records or secrets into Enterprise workspaces.
- No paid provider call, model inference, external contact, payment, submission, public publishing or deployment was performed. Additional spend remains 0 KRW for this continuation.

## 4. Proposed conservative policy pending founder confirmation

- Keep the repository private and internally controlled.
- Do not publish, redistribute, relicense or accept third-party contributions until the IP/ownership policy is confirmed.
- Do not add a permissive public license by default.
- Treat third-party libraries, fonts, images, model weights, datasets and generated assets as separate rights-review items; record provenance and license before inclusion.
- Continue local Windows-only development with synthetic/rehearsal data until a separate deployment approval exists.

This is a proposal, not an approved legal opinion or a license grant.

## 5. Remaining founder / independent evidence

1. Confirm that the guinyoon Organization is intentionally the company-owned GitHub organization, and verify its owner account, recovery methods, 2FA and approved collaborator/team policy directly in GitHub settings.
2. Confirm the internal-only/proprietary IP policy above or provide another policy. No license file will be added until decided.
3. Confirm that local Windows remains the only approved development/runtime target for the initial platform; any school server, cloud or public deployment is out of scope until separately approved.
4. Keep independent human assessor, task-grant approver, artifact reviewer and final approver vacancies visible. Software tests do not fill these roles.

## 6. Disposition

PRE-02 has a partial local baseline and remote metadata inventory, but branch/worktree reconciliation and complete local-vs-remote source/data comparison remain open. PRE-01 has repository-level access evidence but organization membership/security recovery is unresolved. PRE-03 has a local-first, no-spend, fail-closed proposal but needs founder approval and a complete security/backup/data-classification ADR.

Continue only read-only review, documentation, test verification and reversible non-production checks until the remaining gate evidence is recorded. No product-code expansion, migration, provider connection, worker provisioning, grant creation, commit, push, merge or deployment is authorized by this supplement.