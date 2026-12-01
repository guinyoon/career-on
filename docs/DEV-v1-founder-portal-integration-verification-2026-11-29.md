# V1 founder portal integration verification — 2026-11-29

## Scope

This verification covers the isolated V1 rehearsal workspace and the founder portal UI/API. It does not start the production-like company operation, grant employee authority, or approve model execution.

## Automated repository verification

Command: `npm run verify`

- JavaScript syntax: 367 files passed.
- Architecture inventory: 163 source modules, 355 local imports, 0 missing imports, 0 cycles.
- Node test suite: 393 total, 381 passed, 0 failed, 12 skipped because the relevant tests require optional local browser/native/Docker conditions.
- Exit code: 0.
- Runtime: 33.57 seconds.

## Real Chromium integration

Command: `npm run verify:portal-browser`

- Chrome was discovered automatically.
- Actual Chromium test: 1 passed, 0 failed, 0 skipped.
- Public page does not expose private runtime details.
- Administrator login and authenticated dashboard render.
- Special instruction form submits a contest request and creates one auditable work order.
- Contest work plan creates seven role-routed tasks, including D-R002, D-R004 and J-R001.
- Audit history is displayed in the browser.
- Database assertions confirm one project, seven tasks, zero task grants and zero runs.
- Start changes the in-memory operation state; logout stops it and clears the private DOM/session.
- Employee login remains separate from administrator access.
- The admin dashboard displays total open tasks, founder-priority open tasks and active autonomous research projects before the first operation cycle.
- The instruction API accepts the documented 8,000-character Korean text limit (UTF-8 body up to 64 KiB), with bounded link extraction; a regression test submits 8,000 Korean characters successfully.

The test uses a temporary database and synthetic browser credentials. It does not write to the actual V1 rehearsal database.

## Startup readiness

Command: `npm run company:portal:check`

Result:
- `portalReady=true`
- `awakeClockReady=true`
- Sleep detection: `windows_unbiased_interrupt_time`
- Configured service workers: 0
- Registered candidates: 8
- Operation started: false
- Model called: false

The check mode does not start a web server or operation session.

## Manual-start policy

- Windows Scheduled Task `GUINYOON-V1-AutoCompany`: NOT_INSTALLED.
- `npm run company:auto:status`: `exists=false`, `enabled=false`, state `NOT_INSTALLED`.
- Scheduler policy: `manualStartRequired=true`, trigger `founder_admin_start_button`, interval null.
- No listener is running on port 5190 at the time of this verification.
- The portal can only run after the founder starts `npm run company:portal` and chooses a local admin password. After login, the company operation still starts stopped; only the authenticated Start button starts it.
- The dashboard's current V1 rehearsal backlog is 10 open tasks and 10 founder-priority tasks, with 0 autonomous research projects. The backlog includes nine contest-intake verification tasks and one legacy Tutorio development intake task; all remain visible and are not silently discarded.

## Current rehearsal constraints

- V1 staging database: schema V12, integrity check passed, foreign-key check empty.
- Projects: 10.
- Open tasks: 10.
- Employee candidates: 8.
- Active employees / service workers with task grants: 0.
- Because the existing non-autonomous open work has priority, autonomous candidate promotion currently returns `paused_for_founder_priority` until those tasks are completed or cancelled.
- Autonomous opportunity discovery currently uses Google Trends Korea RSS as a discovery signal. It does not establish demand, market size, revenue or willingness to pay.
- Model calls, paid provider calls, customer contact, external submissions, payments and production changes remain unauthorized.

## Result

The portal UI and special-instruction intake have passed a real Chromium integration test. The portal startup preflight passed. The autonomous loop remains intentionally stopped until the founder starts it. Full multi-source market research and model-backed AI employee execution remain future work.
