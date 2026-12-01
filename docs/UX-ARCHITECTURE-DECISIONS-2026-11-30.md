# GUINYOON Founder Workspace — UX Architecture Decisions

Date: 2026-11-30
Scope: local founder/admin portal, V1 rehearsal workspace
Decision status: first UX pass and read-only detail views implemented; validate with founder before expanding scope

## 1. Problem statement

The previous portal exposed many technical counters and several different concepts under the vague label "company operation". A founder could not easily distinguish:
- the local web portal being reachable;
- the autonomous operation session being enabled;
- a deterministic company-management cycle being in progress;
- an AI employee actually executing an assigned task;
- a task merely existing in the backlog;
- a task result being independently reviewed.

The redesign must make these states explicit and must never imply that an AI employee is working when only the deterministic management loop is running.

## 2. External product patterns reviewed

### Linear — issue / project / view separation
Linear's conceptual model treats issues as the atomic unit of work, workflows as ordered states, projects as collections of related issues, and views as alternate ways to inspect the same work.
Reference: https://linear.app/docs/conceptual-model

Adopted:
- one canonical task record is the unit of work;
- projects group related tasks;
- the same task set can be rendered as a list or a status board;
- a view change must not create or mutate work.

### GitHub Projects — multiple layouts over the same project data
GitHub Projects supports table, board and roadmap layouts, with filtering, sorting and grouping over the same underlying project items.
Reference: https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/changing-the-layout-of-a-view

Adopted:
- list and board are two views of the same task records;
- task counts are derived from the stored status field;
- no duplicate task store is introduced for the board.

### Jira — explicit status categories and board columns
Jira documents a simple To do / In progress / Done workflow, and boards group work by status so teams can see what has not started, is being worked on and is complete.
References:
- https://support.atlassian.com/jira-software-cloud/docs/use-jira-work-management-for-project-management/
- https://support.atlassian.com/jira-software-cloud/docs/what-is-a-board-in-business-projects/

Adopted:
- clear status lanes: waiting, in progress, review/rework, blocked, completed, cancelled;
- the board is read-only until a safe, authorized task-transition API is available;
- moving a card must not visually imply a state change when no backend transition has occurred.

## 3. Information architecture

### A. Dashboard — founder's control room
First screen answers, in order:
1. Is the automatic operation session off, running, or currently performing a check?
2. Are actual employee runs active right now?
3. How many tasks are waiting, in progress, under review, blocked, completed?
4. What needs the founder's attention, and where can they go to resolve it?
5. What did the last operation cycle actually record?

Dashboard modules:
- automatic-check state and explicit Start/Stop control;
- a plain-language note distinguishing the operation loop from AI employee execution;
- four work metrics based on stored task/run records;
- clickable workflow counts that open the corresponding work view;
- actual active runs (from unexpired run leases) separated from management-cycle progress;
- founder attention items with direct navigation actions;
- activity history;
- autonomous opportunity discovery, explicitly labeled as a discovery signal rather than market validation.

### B. Work inbox — request intake and delivery
- founder instruction entry remains at the top;
- request records show the resulting work plan;
- task list and status board are alternate views over the same read-only dashboard projection;
- status filter is available in both views;
- project list remains a grouping view;
- no drag-and-drop or state mutation is offered until a server-side transition API with authorization, optimistic concurrency, audit events and allowed-transition checks exists.

### C. Teams and staff
Show candidates, qualification state, actual service state and active task grants as separate facts. A registered candidate is not described as a running employee.

### D. Activity and reports
Show saved management cycles, actual worker run events, founder instruction audit events and management briefs. A current page refresh timestamp is not presented as proof that a work cycle ran.

### E. Settings / system state
Technical architecture and detailed security evidence are moved out of the normal daily work flow and remain available to an administrator/developer.

## 4. Truth model — source of each visible state

| UI concept | Authoritative source | Interpretation |
|---|---|---|
| Portal connected | authenticated HTTP API response | local web portal is reachable |
| Automatic check running | ManualOperation session state | deterministic company check is executing |
| Actual employee work running | unexpired `run.status=running` lease | an employee task run is genuinely active |
| Task waiting / in progress / blocked / review / done | `task.status` | persisted task workflow state |
| Employee available | employee + service worker state + current grant | candidate status alone is insufficient |
| Last activity | management cycle / run log / instruction audit | saved event, not a guessed progress indicator |
| Autonomous opportunity | trend and opportunity report | discovery candidate only, not proof of demand |

No numeric completion percentage is shown for an asynchronous cycle that does not expose measurable completion units. The animated line is indeterminate and appears only while the cycle is busy.

## 5. Plain-language rules

- "자동 점검" is used for the deterministic management loop; avoid calling this "AI 직원 업무".
- "직원 실제 실행 중" is derived from live run records, not from the operation session's busy flag.
- "포털 연결됨" is separate from the company operation state.
- "대기" means not started; it does not imply that a person or agent has accepted the task.
- "검수 · 보완" includes both review waiting and rework.
- "업무 권한 연결" is distinct from candidate registration and training.
- Trend counts are discovery signals and never presented as verified market demand.
- Technical identifiers remain in task details or advanced views, not as the primary labels.

## 6. Accessibility and responsive behavior

- Navigation and status actions remain keyboard-focusable.
- The work board uses horizontal scrolling on narrow screens rather than compressing cards into unreadable columns.
- Status is conveyed with text as well as color.
- The interface respects reduced-motion preferences.
- Board/list controls expose `aria-pressed` state.

## 7. Verification

Automated Chromium test covers:
- founder login and private dashboard rendering;
- four primary work metrics and five workflow summary actions;
- clear absence of internal sleep-clock implementation details in user-facing copy;
- actual mobile viewport width without page-level horizontal overflow;
- list ↔ board switching using one task dataset;
- all six workflow columns and task counts;
- task detail, acceptance criteria and revision-history display;
- project detail, source link, related task navigation and project history;
- founder request intake and audit trail;
- Start/Stop and logout safety behavior, including clearing task/project detail content.

The board remains read-only by design. Enabling task transitions is a separate backend feature, not a visual-only change.

## 8. Follow-up implemented — 2026-11-30

- Task detail now includes the persisted task revision history in addition to existing evidence, run and review projections.
- Project detail now shows project metadata, notes, source URL, task counts, related tasks and project revision history.
- Read-only project detail endpoint is protected by the same founder authentication boundary as task detail.
- Detail requests are generation-fenced and sensitive detail DOM is cleared on logout.
- Existing data model has no dedicated attachment/comment records or milestone schema; the UI does not invent these fields.

## 9. Deferred improvements

1. Add attachment/comment data models with upload validation, scoped access and immutable audit.
2. Add project milestone and schedule model tied to verified source evidence.
3. Add department/team work queues based on actual role-slot assignments.
4. Add a safe task transition API with role grants, audit and concurrency checks before drag-and-drop.
5. Add report filters for time period, department and event type.
6. Add live event updates when a real event transport is implemented; until then the 2-second refresh is labeled as a portal data refresh, not a live worker heartbeat.
