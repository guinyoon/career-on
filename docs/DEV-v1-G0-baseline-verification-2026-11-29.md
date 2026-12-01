# G0 baseline verification — 2026-11-29 KST

Task: OPS-G0-2026-11-29  
Scope: read-only repository, runtime, staging and verification inspection  
Disposition: **G0 PARTIAL — preserve current worktree; no new product code, commit, push, merge or deployment in this check.**

## 1. Repository identity and change-control state

- Local root: C:\Users\user\Documents\GUINYOON\career-on
- Remote: https://github.com/guinyoon/career-on.git
- GitHub connector confirms repository ID 1471524020 is private, owned by the guinyoon Organization; connected identity permissions include admin, maintain and push. This verifies repository-level access, not legal incorporation, organization recovery/2FA or collaborator policy.
- Current local branch: feat/v1-development-execution
- Current HEAD: 5168c56359404c7f1e2823cbff6674e1b310b9a2
- Observed remote default/tracking branch: origin/main at 88482c3cb8f822431cff22b80ff13a8482ef9a22
- git rev-list --left-right --count origin/main...HEAD: 0 140 (local branch is 140 commits ahead of remote main, zero behind).
- No upstream is configured for the current branch; the current branch does not exist in the remote git ls-remote branch listing.
- One open GitHub PR was found: PR #1, DEV-01 / CAL-01: isolated enterprise calendar pilot, from a different branch. It remains untouched.
- At inspection, git status --short contained 135 modified/untracked path entries. The worktree already contains extensive development in progress. Do not reset, clean, stash, overwrite, commit, push or merge these changes as part of unrelated work.
- No tracked LICENSE/NOTICE/COPYING file was found. package.json is private; package ownership/licensing and any future redistribution policy still need explicit confirmation.
- package-lock.json exists; node_modules is absent. Runtime observed: Node v22.23.2, npm 10.9.8. The package declares Node >=22.13.0 and uses Node built-in test tooling; the optional integration suite relies on separately pinned local tools.

## 2. Current local runtime and staging

- Company service listener observed on 127.0.0.1:5186; no listener observed on founder portal 5190 at inspection.
- Staging root is .enterprise-staging, protected by its V1 marker and ignored by Git.
- V8→V9 migration record and backup exist. Post-migration checks previously recorded SQLite integrity_check=ok, no foreign-key violations, 10 projects, 10 tasks, 8 employee candidates, zero service workers and zero active task grants.
- Current read-only management status: 17 open issues, zero queued/running runs, zero configured/available workers. The 17 issues are 8 tentative deadline verifications and 9 missing task grants.
- Eight stage-one education drafts remain awaiting independent human assessment; eligible assessor count is zero.
- No staging data, credential, permission, task grant or employee status was changed by this verification.

## 3. Automatic cycle and power condition

- Windows Scheduled Task GUINYOON-V1-AutoCompany exists and is enabled.
- It is restricted to the current interactive user, isolated .enterprise-staging / v1-rehearsal, AC power, no wake-from-sleep, no missed-run catch-up, ignore overlapping instances and a four-minute execution limit.
- The last observed cycle was completed at 2026-11-29T01:50:01+09:00, with LastTaskResult=0.
- At the later inspection the battery was discharging (73%); AC-only scheduling is therefore expected to pause. The power restriction was not relaxed.
- No AI inference, paid provider call, external submission, customer/organizer contact, payment, account mutation or production deployment was performed.

## 4. Verification performed in this check

### Standard verification

Command: npm run verify

- JavaScript syntax: 325 files passed.
- Architecture: 152 source modules, 325 local imports, zero missing imports, zero static cycles.
- Tests: 346 total, 339 passed, 0 failed, 7 environment-dependent skips.
- npm run verify:academy-review: valid packet, 8 candidates, 14 files, 13 checksums; live competence and execution authorization remain false.
- git diff --check: passed; only existing LF→CRLF normalization warnings.

### Full local integration verification

Command: powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-all.ps1

- Exit code: 0.
- Tests: **346 passed, 0 failed, 0 skipped**.
- Actual Chromium dashboard integration passed.
- Synthetic DOCX/PPTX/XLSX/PNG/MP4 generation and package inspection passed.
- PDF parsing and page-count/excerpt checks passed.
- Offline Docker worker integration passed using the exact already-present pinned image; no image pull occurred.
- Actual Windows QueryUnbiasedInterruptTime helper integration passed.
- No guinyoon-pilot containers remained after the run.
- All 70 pre-existing .enterprise-staging/draft-preview-* directories were still present after verification; they were not deleted.
- The verification did not call an external model or perform an external action.

These are local software/integration results only. They do not certify production security, provider billing, human competence, market demand or AI model isolation.

## 5. Remaining G0 / G1 work

1. Repository ownership/access is verified at GitHub level: guinyoon Organization, private repo, connected identity has admin/maintain/push. Still verify organization recovery/2FA, owner succession and approved collaborators; this does not establish legal incorporation.
2. Confirm the license/IP policy and third-party asset/license inventory before reuse or redistribution.
3. Reconcile the 140-commit local branch, absent remote branch/upstream and 135-entry dirty worktree. Preserve all work and the existing open PR; perform no bulk push or merge.
4. Confirm current deployment targets, school-server usage permission, data classification and any external service ownership. The local listener is not proof of an approved production deployment.
5. Complete the approved architecture/backup/isolation/cost/security decision record before expanding product code beyond the current rehearsal.
6. Keep model release NO-GO until every independent tool-inventory, host-tool, sandbox, egress, cleanup, provider-billing, reviewer-integrity and installed-release gate has evidence.
7. Obtain real independent assessors and separately authorized D-R004, grant-approver, artifact-reviewer and final-approver people. Do not promote synthetic candidates or fabricate grants.
8. Verify the eight tentative contest deadlines against current official organizer notices before changing calendar status. The aggregator records remain discovery metadata, not final evidence.

## 6. Change and rollback statement

This check added no product code and changed no production system, remote branch, pull request, database schema, identity, permission or scheduler policy. The only verification outputs were transient test artifacts that the test suite cleaned up; pre-existing staging preview directories and the V8 backup were preserved. No rollback was required.

**Decision:** local engineering verification is green, but G0/G1 is not fully closed. Continue only with small, isolated, reversible work that preserves the current worktree and all fail-closed controls. Do not interpret a green test suite as authorization to release an AI worker or production system.