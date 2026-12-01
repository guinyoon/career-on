# GUINYOON / Career On — Parallel Integration Pass

Date: 2026-11-30
Branch: `feat/v1-development-execution`

## Goal

Connect existing founder intake, GPT Plus handoff, employee authorization, autonomous research, and the founder/employee portals without weakening the local-first permission model.

## Implemented

### 1. Special-instruction dependency workflow

- Special instructions still create one project and a deterministic role-routed task plan.
- Tasks without prerequisites start as `open`; dependent tasks start as `blocked` with a human-readable blocker.
- `POST /api/special-instructions/:id/reconcile` releases a blocked task only when every named predecessor is `completed`.
- Completion still requires the existing independent review path; a GPT result or a task merely entering review does not unlock downstream work.
- Reconciliation is audited and version-bound.
- Both the command desk and founder portal expose the reconcile action.
- Repeated reconciliation is idempotent; no new run or model call is created.

### 2. GPT Plus handoff across project types

- The manual GPT workbench now includes non-terminal `intake` and `active` projects of kinds `contest`, `development`, `business`, `research`, and `internal`.
- Employee role-slot matching and task-version checks remain mandatory.
- Project source URL and notes are included in the handoff packet.
- Prompts explicitly bound GPT to research, analysis, planning, and draft work. They prohibit claiming external submission, file modification, account changes, purchases, payments, or deployments were performed.
- The integration remains ChatGPT Plus manual copy/paste. It does not call an API or access a founder browser session in the background.
- Workbench refreshes and detail requests are session-generation fenced. Logout clears sensitive UI state and stale network responses cannot repopulate it.

### 3. Assignment readiness visibility

- Assignment recommendations distinguish:
  - `authorized`: an active task-scoped grant exists;
  - `grant_required`: a currently qualified active employee matches the role slot, but a task-scoped grant is still required;
  - `unassigned`: no qualified active employee is currently available.
- Candidate employee IDs and counts are returned to founder-only projections.
- No task grant is created automatically. Grant issuance remains a separate, scoped approval.

### 4. Employee work queue

- The employee portal now displays tasks only when the signed-in employee has a current, non-revoked, non-expired grant whose task and project versions still match.
- Service-worker identities are further restricted to active internal projects.
- The first pass left the employee queue read-only. The second integration pass below adds narrowly scoped task start/submission actions.
- Logout clears the employee task list and count.

### 5. Founder work queue and project detail

- Added filters for task status, department code, and valid task-grant state.
- Project detail now shows prerequisite task names and their actual statuses for special-instruction and autonomous-research plans.
- Founder navigation now links directly to the special-instruction desk and AI employee/messenger workspace.

### 6. Autonomous idle research sequencing

- The bounded Google Trends opportunity pipeline remains below all founder-directed work.
- Autonomous research tasks now have explicit dependencies:
  1. independent source verification;
  2. trend persistence and counter-signal analysis;
  3. problem, alternatives, and business-hypothesis research;
  4. independent review.
- Only the first task is initially open. Later tasks are blocked until their prerequisites pass independent review.
- Each operation cycle reconciles eligible blocked tasks using optimistic task versions.
- WIP caps, duplicate-candidate checks, no-spend limits, and the explicit `marketValidated=false` / `willingnessToPayVerified=false` boundaries remain in force.

## Verification

- `npm run verify`: exit code 0.
  - 401 tests discovered
  - 389 passed
  - 0 failed
  - 12 environment-dependent tests skipped
- Actual Chromium integration:
  - GPT Plus employee assignment, contest-intake handoff, result review, and delayed-response logout: passed
  - Founder portal, department/assignment filters, employee task lifecycle, review controls, grant/revoke and project messenger: passed
  - Special-instruction intake, dependency visibility, and work-order display: passed
  - 3 browser tests passed, 0 failed
- `git diff --check`: passed; Git emitted only existing LF/CRLF working-copy warnings.

## Deliberately not claimed

- GPT Plus is not an unattended autonomous model connection.
- No Codex or Claude execution was enabled by this change.
- A qualified employee candidate is not an assigned worker until the required task-scoped grant exists.
- Employee task actions are limited to start and evidence submission; completion still requires independent review.
- Google Trends is one discovery signal, not independent market validation. Market demand, customer willingness to pay, and commercial viability remain unverified.
- No external submission, customer contact, deployment, purchase, or payment was performed.

## Next work

1. Add explicit founder-controlled bulk grant policy for bounded role/employee scopes; keep default deny.
2. Add task-linked notifications, due-date reminders, and review handoff summaries.
3. Expand autonomous research to independent official/public sources and preserve per-source provenance.
4. Continue consolidating the founder portal, messenger, and GPT workbench into one consistent navigation model.
5. Add employee-facing progress and review feedback history without exposing ungranted work.

## Repository safety

The working tree already contained numerous modified and untracked files before this integration pass. Existing changes were preserved. No commit, push, production deployment, or live-data migration was performed.


## Second integration pass — employee execution, founder review, assignment and project messenger

Date: 2026-11-30

### Employee task lifecycle

- Added staff-only routes:
  - `POST /api/portal/staff/tasks/:id/start`
  - `POST /api/portal/staff/tasks/:id/submit`
- Every action rechecks the active employee, current academy/revalidation status, exact role slot, current task/project version, active grant issuer, grant expiry and task state inside a SQLite write transaction.
- Start and submit each advance the task version and write work history, outbox and people-audit records.
- The task grant is rebound to the new task version while the task is in review, allowing the employee to answer project-channel questions during review. The independent reviewer changes the task version; the previous grant then becomes stale automatically.
- Employee evidence is bounded to 20–2,000 characters. Submission never marks a task completed.

### Founder review

- Added `POST /api/portal/tasks/:id/review`, protected by founder authentication, same-origin checks, task-version checks and the `work:review` capability.
- Founder task details now show review controls only for a submitted task that the founder did not submit.
- Generic approval is disabled when the task has specialized development, contest, business, dependency, tool, creative, or AI-run evidence requiring its dedicated review path.
- Rework requests remain available when a dedicated approval path is required.

### Founder-controlled assignment

- Founder task detail now lists only active, qualified employees whose role slot matches the task.
- The founder can grant a task-scoped permission for 1, 4, 12 or 24 hours and can revoke it.
- Granting rechecks task eligibility and candidate identity server-side. No employee receives a blanket workspace permission.
- A successful grant creates or reuses the project's private chat channel and adds the employee only after the current task grant exists. If channel provisioning fails, the just-created grant is revoked.
- Expired, revoked, issuer-revoked, task-version-stale or project-version-stale grants do not authorize employee actions or project chat.

### Project messenger

- The manual founder/employee portal now serves `/messenger?portal=1` and its local messenger assets.
- The existing CompanyCommunication service is reused for channel membership, message pagination, read receipts, posting, channel management and project access checks.
- Founder sessions can manage channels. Employee sessions see only channels for which their current task grant validates; employees cannot create or archive channels.
- GPT/account-management tabs are hidden in portal messenger mode, keeping employee access limited to messaging.
- The employee task card and founder task detail both link directly to the matching project channel.
- Project-channel membership remains usable during the submitted task's review window and becomes inaccessible after review changes the task version or the founder revokes/expires the grant.

### Verification — second integration pass

- `npm run verify`: exit code 0.
  - 406 tests discovered
  - 394 passed
  - 0 failed
  - 12 environment-dependent tests skipped
- Actual Chromium integration: 3 passed, 0 failed.
  - Employee task start, evidence submission, review-wait state and logout
  - Founder review, role-candidate assignment, grant/revoke and messenger navigation
  - Employee and founder portal-mode messenger login, project-channel selection, message send and founder channel creation
- Additional project-chat lifecycle test confirms access remains valid through employee submission and is removed automatically after independent review.
- No commit, push, production deployment, external model invocation, payment, or external submission was performed.


### Founder AI employee workspace in portal mode

- Founder-only portal messenger mode now exposes the existing agent-account registry, per-employee AI assignment panel, project/task picker and GPT handoff workbench.
- The portal reuses `AgentAccounts`, `AIAssignments`, `GPTHandoffs` and `WorkStore`; no second account/assignment/handoff store was introduced.
- Added founder-only routes for account listing/registration/revocation/activity, AI assignment listing/update/history, project/task listing, and GPT handoff create/inspect/audit/result/review.
- Employee portal mode hides account and AI-management tabs and exposes only authorized project chat. Server-side founder capability checks remain authoritative.
- GPT handoffs remain ChatGPT Plus manual copy/paste. The handoff prompt is generated locally; the portal does not call a model or claim that a model completed the work.
- Codex CLI controls are hidden in the manual portal until the isolated execution runtime is wired to this portal. Codex account metadata can be revoked, but this pass does not start Codex, Claude or any external model.
- Browser coverage now exercises founder and employee messenger modes, project-channel selection and messaging, founder channel creation, AI assignment visibility, GPT handoff prompt creation, and the existing independent-review path.


## Third integration pass — batch assignment, reminders, employee history and due-date schedule

Date: 2026-11-30

### Bounded batch assignment

- Added `People.grantMany` as one SQLite transaction, capped at five tasks.
- All tasks must belong to one project revision, share the employee's exact role slot, remain in an assignable state, have matching expected versions, and have no current unrevoked task grant.
- The target employee must remain active, academy-qualified and free of revalidation requirements.
- Every grant remains a separate task-scoped grant with the same explicit expiry (maximum 24 hours) and founder-provided evidence.
- The founder task inspector exposes only same-project, same-role, ungranted task candidates.
- Added founder-only `POST /api/portal/grants/bulk`; the endpoint rechecks all candidate eligibility server-side. The project chat is provisioned only after the grants exist; if chat provisioning fails, the newly created grants are revoked.
- Employee access is never widened to a project-wide or workspace-wide permission.

### Founder attention inbox

- The founder dashboard now derives a bounded attention feed from persisted task state:
  - independent review required
  - blocked work
  - overdue work
  - due within two days
  - unassigned work
- Alerts are sorted by severity and deadline and link directly to the task inspector.
- Due-day comparisons use Korea-local dates. No milestone date is invented when the source task has no due date.

### Employee progress and review feedback

- Extracted the employee portal projection into `src/v1-staff-portal.mjs` for direct unit testing.
- The employee view now exposes up to ten recent task-history snapshots, submitted evidence, review feedback, and due-date/review reminders.
- A stale grant after review may expose the employee's own recent review history for up to 30 days, but never permits another task action.
- Historical access is removed when the founder revokes the grant or the project revision changes.
- Completed and rework outcomes remain visible for a bounded period; the employee cannot restart a stale task until a new current grant is issued.

### Due-date schedule view

- Added a third work view beside List and Kanban: Schedule.
- Tasks are grouped by their persisted `due_day`, sorted chronologically, and undated tasks are grouped separately.
- Schedule items reuse the existing task filters and open the same task inspector.
- The view is read-only. It does not create, edit, or infer contest finals, presentation, travel, or submission milestones. A dedicated project-milestone model remains a separate follow-up.

### Verification — third integration pass

- `npm run verify`: exit code 0.
  - 409 tests discovered
  - 397 passed
  - 0 failed
  - 12 environment-dependent tests skipped
- Actual Chromium integration: 3 passed, 0 failed.
  - Founder portal, dashboard attention alerts, task filters, Kanban and schedule view
  - Employee task lifecycle, GPT Plus manual handoff and review flow
  - Contest link intake and role-routed work-order creation
- Targeted domain tests cover batch-grant atomicity, role/project/version/expiry restrictions, employee history visibility, review-feedback access, and Korea-local deadline alerts.
- No commit, push, production deployment, live external model invocation, payment, external contact, or contest submission was performed.
