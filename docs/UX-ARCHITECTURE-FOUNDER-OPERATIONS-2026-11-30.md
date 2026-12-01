# GUINYOON founder workspace UX architecture

Date: 2026-11-30
Scope: local Windows founder portal, V1 rehearsal workspace

## External design references

These are the design-system and accessibility references used to constrain the UX decisions. They are not visual templates to copy verbatim.

- [Atlassian Design System](https://atlassian.design/get-started/design): use shared foundations, components and content guidance rather than one-off decorative patterns.
- [Atlassian status lozenges](https://atlassian.design/components/lozenge/lozenge/): use semantic, learnable labels for default, success, warning, danger and in-progress states.
- [UK Government Analysis Function — Dashboard design and accessibility](https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-testing-dashboards-for-design-and-accessibility/): place the most important headline information first, move detail to other views, minimize clicks and scrolling, avoid page-level horizontal scrolling, and test keyboard navigation.
- [W3C WAI — Designing for Web Accessibility](https://www.w3.org/WAI/tips/designing/): keep navigation consistent and make field labels explicit.

## Decision

Use an evidence-first operations cockpit backed by a single task register. Do not design the founder workspace as a generic chat page or a decorative KPI dashboard.

The information architecture follows established patterns used in operations consoles and work-management products:

1. Operations cockpit — current system connection, company operation session, actual agent runs, staffing and current cycle phase.
2. Work queue — founder requests, projects, tasks, status filters and department/role routing.
3. Kanban workflow — read-only status board for waiting, in progress, review/rework, blocked, completed and cancelled work.
4. Event timeline — persisted run events and company cycle records in chronological order.
5. Task inspector — the full task brief, acceptance criteria, assignment/grant state, actual run history, evidence, block reason, revision history and review result.
6. Project inspector — project purpose, source URL, related task roll-up, task statuses and project revision history.
7. Team and system views — staff qualification and technical/security information separated from daily operations.

This is a navigation and interaction architecture, not a claim that AI employees are currently active.

## Information hierarchy

### Founder home

The home screen answers these questions in order:

- Can the portal reach its local server?
- Is the company operation session stopped, running, or currently in a cycle?
- Are any AI employee tasks actually executing?
- How many employees are genuinely active and authorized?
- Which phase of the company cycle is executing?
- What work is waiting, blocked, under review, or complete?
- What requires founder attention now?

The home page must not require the founder to infer execution from a progress bar or from the existence of a task card.

### Work

The work screen provides one intake point and one canonical work register. A founder request creates a work order and role-routed task plan; it does not imply that an employee has started work.

Task list and Kanban board are two views of the same task records. Moving or viewing a card never changes task state. Every task row/card opens the task inspector.

### Task inspector

The task inspector displays only persisted facts:
- Task status comes from the task table status field.
- Actual execution comes from run status plus a live, unexpired lease and a run version matching the current task version.
- Employee eligibility and assignment come from employee/service state and an active task grant.
- Acceptance criteria, block reason, evidence and review outcome come from the task's stored data.
- Event history comes from the run log.

When no run exists, the UI explicitly says there is no actual execution record. It must not describe task creation, assignment, or a company cycle as employee work.

## Canonical state semantics

| UI concept | Source of truth | Meaning |
| --- | --- | --- |
| Portal connected | latest authenticated admin API response | Server responded to the latest poll |
| Company operation running | ManualOperation state | Founder-started local operation session is active |
| Company cycle busy | ManualOperation busy state and progress | Deterministic management/trend/opportunity check is in progress |
| AI employee executing | run status is running and lease expiry is in the future | A real task run has a valid live lease |
| Active employee | employee state + active service worker + valid grants | A candidate alone is not an active employee |
| Task state | task status | Workflow state; not proof of execution |
| Work completed | task completed state or accepted run, depending on the displayed metric | The UI labels the exact measure to avoid conflation |

If the portal poll fails, the interface marks its last values as stale and says that it cannot verify current state. It does not present stale values as live.

## Interaction rules

- Primary navigation is stable and role-based: Dashboard, Work, Calendar, Team, Activity/Reports, Settings.
- Dashboard status cards are clickable only when they navigate to the relevant records.
- Work list and Kanban use the same filter and same task data.
- Every task can be opened by mouse or keyboard.
- The task inspector has a single close action and never mutates task state.
- Founder intake gives immediate acknowledgement and displays the generated work-order number.
- Any action that starts, stops, submits, publishes, pays or changes permissions remains an explicit action with a clear confirmation or safety boundary.
- Technical module graphs and raw readiness data stay in the developer/system area, not on the founder home screen.

## Visual and accessibility rules

- Use a restrained light enterprise palette and consistent spacing; color is supplementary, never the only state indicator.
- Pair every status color with a plain-language label.
- Use tabular numerals for counts and timestamps.
- Preserve visible focus states, keyboard-accessible controls and reduced-motion preferences.
- At mobile widths, navigation and workflow cards remain usable without page-level horizontal overflow. The Kanban region may scroll horizontally inside its own container.
- Avoid large blank panels: dashboard columns align to their own content height.
- Prefer short Korean labels over unexplained English system terminology.

## Implemented in this pass

- Added four evidence-based live cards: portal connection, company cycle, actual employee task runs, and active employees.
- Added a seven-phase company-cycle indicator based on the real operation progress stage.
- Explicitly distinguish company maintenance checks from AI employee execution.
- Mark connection loss as stale and explain that the latest state cannot be verified.
- Added authenticated read-only task detail endpoint GET /api/portal/tasks/:id.
- Added a task inspector with description, acceptance criteria, assignment/grant state, live run history, run events, block reason, evidence, review result and revision history. Expired leases and stale task-version runs are not labelled as currently executing.
- Wired the project inspector to its authenticated read-only endpoint, including source link, related task roll-up and project revision history.
- Made task list rows and Kanban cards keyboard-accessible task-detail entry points.
- Preserved the existing work list / Kanban dual view and its read-only semantics.
- Added real Chromium browser coverage for dashboard truth cards, cycle steps, mobile layout, board shortcuts and task detail.

## Explicitly not claimed

- This UX work does not activate employee accounts or create task grants.
- It does not make AI agents execute tasks.
- It does not turn Google Trends into market validation.
- It does not enable GPT/Codex/Claude calls, paid usage, external contact, submissions, publishing or purchases.
- The existing V1 backlog remains unchanged by this UI pass.

## Verification

- Focused unit/integration tests: 15 passed, 0 failed.
- Full repository npm run verify: 369 JavaScript files passed syntax checks; 164 source modules; 355 local imports; 0 missing imports; 0 cycles; 399 tests total, 387 passed, 0 failed, 12 environment-dependent skips.
- npm run verify:portal-browser: real Chromium integration test 1 passed, 0 failed, 0 skipped.
- Browser coverage includes the execution truth cards, seven-step cycle indicator, task board entry point, task inspector and responsive layout.


## Calendar integration follow-up — 2026-11-30

- Added a founder-only monthly calendar view that combines persisted calendar events, read-only task-deadline projections and approved contest-brief deadline projections.
- Unknown and tentative events remain visibly separate from confirmed events. Official confirmation requires an HTTPS source, check time and evidence; portal discovery records cannot confirm themselves.
- Event edits use expected-version checks and retain change history. Task deadlines remain read-only in the calendar so the task register stays canonical.
- Added a dashboard preview for the next 14 Korea-local days and a separate queue for dates needing verification.
- The calendar API is founder-admin-only, same-origin for mutations, request-size limited and workspace-scoped. Staff permissions are not widened.
- Actual Chromium coverage exercises the calendar grid, filters, internal event creation, official-event edits, history and dashboard preview.
- See `docs/DEV-v1-calendar-integration-2026-11-30.md` for the implementation and verification record.


## Final verification follow-up — 2026-11-30

- `npm run verify`: 410 tests discovered, 398 passed, 0 failed, 12 environment-dependent skips; exit code 0.
- Actual Chromium founder-portal integration: 1 passed, 0 failed, including the new calendar and 14-day dashboard preview.
- `git diff --check`: exit code 0; only Git line-ending normalization warnings remain.


## Founder controls and release-readiness follow-up — 2026-11-30

- Added an audited founder task-state transition flow with valid-target filtering, required reasons/evidence and optimistic version checks.
- Added project milestones as first-class internal calendar events.
- Added activity search/filtering to the Reports view.
- Separated the broad founder UI principal from the autonomous work principal.
- Added DPAPI CurrentUser storage for the local admin credential on the next controlled restart, plus a restart helper that checks the live operation state, verifies the exact loopback process, backs up the DB and checks the calendar API after restart.
- The live process on 127.0.0.1:5190 was not stopped; the helper's dry-run passed for workspace `v1-rehearsal`.
- Full verification: 414 tests, 402 passed, 0 failed, 12 environment-dependent skips. Actual Chromium integration: 1 passed. Isolated V1 process startup/task/calendar integration: 1 passed.
- Current live preflight: portal ready, Windows sleep detection ready, 0 configured workers, 8 candidates, operation stopped, no model call. Candidate records are not qualified staff.
- See `docs/DEV-v1-founder-controls-audit-release-readiness-2026-11-30.md` for the exact gate and activation procedure.
