# V1 founder calendar integration

Date: 2026-11-30 KST
Scope: local Windows founder portal, V1 staging workspace
Status: implemented locally; verification recorded below. No production release or external action.

## 1. Founder experience

- Added a dedicated Calendar navigation view to the founder portal.
- Added a monthly grid, project search, status filter, upcoming event list, and a separate queue for unknown or tentative dates.
- Added a 14-day dashboard preview for confirmed upcoming events and items that still need verification.
- Added event creation and editing with explicit project, event kind, date precision, source type, official URL, verification time, evidence, conditional finalist state, attendance, venue, travel note and internal notes.
- Added a first-class internal project milestone kind with automatic internal-source defaults.
- Added a versioned change-history view.
- Added task-detail and project-detail links from calendar cards.
- The task list, Kanban and task schedule remain separate views of the canonical task register.

## 2. Data sources and truth semantics

The founder calendar combines three read-only projections with editable event records:

1. Persisted calendar records from the workspace calendar table.
2. Work-task deadlines derived from the task register. These remain read-only in the calendar; task due dates must be changed through the task workflow.
3. Approved contest-brief deadline projections, with source references. These are projections, not editable duplicate calendar events.

Rules:

- Date-only values remain date-only.
- Exact times require an explicit timezone offset and are displayed in Korea Standard Time.
- Unknown dates remain null and appear in the verification queue.
- A third-party contest portal is discovery evidence only; a portal-sourced record cannot be marked confirmed.
- An official-sourced confirmed event requires an HTTPS source URL, explicit check time and evidence text.
- Finalist events must be marked conditional. Attendance accepted/completed requires result evidence.
- Superseded portal deadline records remain auditable and are labelled rather than deleted or rewritten.
- Cancelled events remain in history; they are not physically deleted.
- No contest presentation, travel, finalist or submission date is invented from a general description.

## 3. API and security

Added founder-only endpoints to the local portal:

- GET /api/portal/calendar?month=YYYY-MM
- POST /api/portal/calendar
- PUT /api/portal/calendar/:uuid
- GET /api/portal/calendar/:uuid/history
- POST /api/portal/tasks/:taskId/transition (founder-only task state control)

Controls:

- Every endpoint requires the founder admin credential.
- Mutations require same-origin Origin and application/json.
- Request bodies are capped at 16 KiB.
- Calendar update accepts only expectedVersion and event; the underlying store validates the event schema and current project/workspace scope.
- Optimistic version checks reject stale updates with HTTP 409.
- The founder UI principal has explicit calendar scopes; the autonomous scheduler uses a separate principal limited to work:read and work:write.
- Staff credentials do not gain calendar read or write access through these founder routes.

## 4. Dashboard preview

- Reads the current and next calendar month only when the founder opens the dashboard.
- Deduplicates events by persisted event ID.
- Shows confirmed dated events within the next 14 KST days separately from tentative/unknown items.
- Cancelled items are excluded from the preview.
- The dashboard does not convert tentative dates into deadlines or automatically trigger submissions, notifications to external systems, travel bookings or model calls.

## 5. Verification

- Targeted calendar, task-transition and founder portal API regressions passed; see the consolidated release-readiness report for exact counts.
- Actual Chromium founder-portal integration: 1 passed, 0 failed.
  - Month grid and source/status distinction
  - Tentative/unknown queue
  - Search and status filter
  - Internal event creation
  - Official event edit and optimistic versioned history
  - Dashboard 14-day preview refresh
  - Mobile viewport overflow check
- Full repository verification is recorded after the final integration pass.
- No commit, push, merge, production deployment, model invocation, payment, external contact or contest submission was performed.


## Final full verification — 2026-11-30 KST

- `npm run verify`: exit code 0.
- 414 tests discovered; 402 passed, 0 failed, 12 environment-dependent tests skipped.
- Explicit syntax checks passed for the founder portal API, V1 founder launcher, browser portal JavaScript, portal unit tests and browser tests.
- Actual Chromium founder portal integration: 1 passed, 0 failed, including calendar, milestone creation, activity filters and task state controls.
- Isolated Windows V1 process startup and API integration: 1 passed, 0 failed.
- `git diff --check`: exit code 0. Git emitted only the existing LF/CRLF working-copy normalization warnings; no whitespace errors.
- The working tree remains uncommitted. No commit, push, merge, production deployment, model call, payment, external contact or submission was performed.


## Local runtime handoff

- The V1 portal listener on 127.0.0.1:5190 was observed running during this pass.
- Its process was left untouched to avoid interrupting an active founder session. The new calendar code is saved and tested, but the already-running process will continue serving its previous in-memory build until a controlled restart.
- The separate legacy calendar listener on 127.0.0.1:5186 was also left untouched.
