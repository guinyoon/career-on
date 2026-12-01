# DEV-01 / CAL-01 — Enterprise calendar pilot
Date: 2026-11-25 KST. Implementation branch: feat/dev01-enterprise-calendar. Founder explicitly requested development and competition calendar in chat.

## Scope and decisions
- Separate clone under Documents/GUINYOON/career-on; do not change the personal repository, its dirty branch, Tutorio, school deployments or personal databases. G0 confirmed local Git read access, Node 22.23.2/npm 10.9.8, existing project path and uncommitted personal changes. No personal DB contents read. G0/G1 production and provider validation remain open.
- Use dependency-free Node HTTP and node:sqlite for this small pilot, not a final replacement of the Next/React/Drizzle stack proposal. Keep the calendar domain independent so a later UI/framework can reuse it. Node SQLite emits an experimental warning in this environment. No paid API or external call. No production server, public exposure, cross-account import, school server, service auto-start or background worker.
- Dedicated .enterprise-data directory, marker, new database, hashed random local bearer, explicit workspace and read/write scopes. Never accept a client workspace ID; check the server principal and its scopes. Revision comparison and history insert are transactional. Only local loopback HTTP with matching browser Origin. This is not production identity/IAM, Windows ACL sandboxing, encrypted backup or complete security isolation.
- Calendar supports internal vs external source, official-source provenance (human-entered, not automatically authenticated), confirmed/tentative/cancelled, date unknown/day/time, KST display, source link and check time, version history, venue/travel notes, attendance pending/accepted/declined/attended/not required. Conditional finalist attendance cannot be accepted without evidence of advancement and confirmed event. A portal alone cannot mark official schedule confirmed.
- No invented contest schedule is preloaded. Intake docs are evidence of requested work, not verified dates. Official details must be verified before confirmation. Unknown event dates are shown separately and may be edited. No actual submissions or travel bookings.
- In this first pilot, no AI automation, project foreign key, duplicate submission/idempotent import, conflict detector, reminder delivery, Google Calendar integration, receipt reconciliation, notification queue, production session login, agent credentials, or independent reviewer approval. These are future tasks, not implemented. No secret in Git.

## Tests
- npm test: 6 tests on Windows Node 22.23.2 (synthetic data, no production DB): path boundary, unknown/multi-day range, offset/KST, finalist and source rules, scoped access/revision, HTTP boundary.
- node --check web/calendar.js: passed.
- Actual Chromium smoke: scripts/verify-calendar-ui.mjs, login, register unknown conditional finalist, edit venue, display two history records, 390px overflow, page errors. Use CAREERON_PLAYWRIGHT_REQUIRE pointing at existing Playwright installation package.json; no modification or installation in personal project.
- Personal regression suite not rerun (uncommitted active branch preserved). Production security/backup/restore, actual CLI model auth, independent audit, integration tests not completed.

## Next calendar work (CAL-02)
1. Link enterprise project/task and contest canonical IDs; dedupe links and distinguish source revisions.
2. Verify every contest's official cutoff, publication/result, finalist application/attendance confirmation, submission/deadline, rehearsal, event start/end, location, remote vs onsite, travel/accommodation, internal buffer. Do not invent schedule, conditional or actual attendance. Track date precision and changes.
3. Persistent reminders D-7/D-3/D-1/actual hours as policy; deadlines without exact times must not be treated as midnight. Explicit reminder time for day-only events. Recompute after changes, dedupe deliveries and acknowledge; no auto-booking, payment, external submissions.
4. Conflict detection with personal calendar opt-in busy-only projection, travel buffer and alternatives; never read personal calendar without authorization.
5. Official source watch, change review, conditional finalist status promotion, actual result/evidence, ICS or approved Google Calendar sync after explicit connection. Keep official and internal deadlines separate, prevent duplicate effects.
6. Add role-specific access, revocation, idempotency, pagination, audit, backup/restore, accessibility and real security review; integrate with DEV-02/03 and independent approval.
