# DEV-04 — Staff slots and draft artifact review (initial slice)

Baseline: DEV-03 commit 0fef13b, feature branch feat/dev04-staff-review. Handbook v3.1 architecture defines DEV-04 as approval/review and evidence management; roster support is a companion to that work.

## Implemented
- 163 exact role slots across A–N, imported from company-handbook design/v3.1/02_staff_academy.md Git blob 4f4736721315b2ac7a9839b45330f7a0f8066950. Alias, title, candidate rank and exercise; all slots vacant, unassessed, inactive, no tools. No employee identities or credentials created.
- GET /api/staff/slots and /api/staff/assignments require work:read. Assignment view is a candidate projection of existing task slots in the authenticated workspace, not an assignment grant.
- POST /api/artifacts (runId) captures a current result_ready run once, with immutable body, SHA-256, task version, generation and worker author evidence. GET collection/detail requires work:read; capture requires work:write.
- POST /api/artifacts/:id/review requires work:review, matching digest, current task, distinct principal from all claimed workers, mandatory acceptance/evidence/safety status and reason. Any FAIL or UNVERIFIED blocks. Immutable single review per artifact. PASS is an internal recorded judgment, not proof of correctness, task completion, or authorization to send/submit/deploy.
- Additive SQLite schema; synthetic isolated databases only. No production data or credentials modified.

## Verification
Windows Node 22.23.2: npm test 26/26 (21 existing + 5 new). Roster count/capacity, inactive default, tenant scope, idempotence, digest mismatch, distinct principal, mandatory criteria, revocation, stale task and HTTP read boundaries. git diff --check passed; Git CRLF conversion warnings and Node SQLite experimental warning remain.

## Remaining / limitations
- No actual employee activation, academy assessment, role-specific delegation or real-model execution. Existing queue is not yet linked to per-employee authorization. No external effect enabled.
- Artifact review is separate from legacy manual task workflow; an artifact PASS does not auto-complete the task. Versioned task completion/approval integration, project version binding, multi-identity/underlying-session independence, founder approval/revocation, evidence verification, UI and independent reviewer acceptance remain required.
- No live DB migration/restore, browser test, CI or external provider test in this slice.
- Rollback: keep the prior DEV-03 branch; no destructive database changes. Review this branch independently before any merge or deployment.
