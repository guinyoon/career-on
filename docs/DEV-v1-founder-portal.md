# V1 founder portal candidate
Baseline ed3eb2a. Founder requested manual company operation, no work while asleep, and a public-style company homepage with separate internal views.
Disabled only the two existing enabled GUINYOON scheduled tasks CompanyManagement and ResourceWatch; query confirmed these and already-disabled IntakeEvidence and ManagementCycle all disabled, no next run. No scheduled tasks deleted. No personal Career On repository or host sleep settings changed. Do not re-enable these tasks while using manual operation.
New local portal serves public static company introduction, separate founder and employee login screens. Admin uses a locally chosen ephemeral password (20-128 URL-safe characters) and existing management DPAPI credential via local launcher, never via browser. Staff uses own existing scoped worker token, workspace and employee row matched server-side; read-only own education state. Admin API requires distinct secret, exact loopback host, matching POST Origin, empty JSON body. No publicly reachable server or real corporate SSO configured. Public text describes planning, not established legal company or achieved results.
Manual controller starts stopped, explicit admin start required, max 8h session, 5-minute cycles, 1-second pulse. The Windows portal uses a PowerShell helper calling QueryUnbiasedInterruptTime; a wall-clock versus unbiased-awake-time divergence >750ms, a >5s event-loop gap, a >5s authenticated founder-browser heartbeat gap, clock rollback, or missing/stale helper sample stops without catch-up. Explicit restart is required. The real Windows API helper is tested, but no physical suspend/resume cycle was forced. The authenticated founder browser must heartbeat every five seconds; loss of polling stops the operation. Logout/pagehide sends a best-effort Stop. Press Stop and verify the stopped state whenever possible. No worker tokens configured, only existing bounded staging management tick; no model or external operation. Stopped portal still serves local web requests and checks a lightweight heartbeat. No persistent restart or new scheduled task.
Launch locally in PowerShell: & .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal
Choose password when prompted; visit http://127.0.0.1:5190/ while console runs. Local operator launch not performed in remote session (requires user's chosen password). No live credentials, employee qualification, model execution or deployment. NO-GO unchanged. Rollback: revert feature commit; restoring legacy scheduled tasks requires separate operator decision.
Tests: syntax checks passed; node --test test/manual-company-portal.test.mjs 3/3 passed, including public/private authorization, manual start/stop, sleep-gap simulation, session expiry, no catch-up. npm test 277 total, 272 passed, 0 failed, 5 skipped. No actual browser rendering or real suspend tested.


## Technical inspection update - 2026-11-28

The authenticated founder-only Architecture panel now includes ADR-002 (manual operation) and BLOG-002 (fail-closed AI admission, internal draft only). Its runtime projection includes detailed staffing tasks and vacancies, assessor/reviewer capacity, provider plan, contest intake evidence gaps and operating counters. It omits credentials and candidate tokens. The architecture inventory currently observes 145 source modules, 313 static import edges, no missing imports and zero static cycles after the academy/revalidation evidence extraction. The panel is read-only; it does not publish blog posts or change task schedules.

The document index also includes ADR-003 (evidence-query boundaries) and BLOG-003 (cycle-free evidence layer, internal draft only).


## Security and founder operations panel update - 2026-11-28

- Founder and employee login failures are rate-limited per loopback client: five consecutive failures cause a 60-second 429 response. A valid credential clears the failure counter. The lock expires and the failure count resets. This is a local brute-force safeguard, not a network perimeter.
- Additional browser headers: X-Frame-Options DENY, Cross-Origin-Resource-Policy same-origin, and a restrictive Permissions-Policy. Existing CSP, no-store, nosniff, loopback Host and Origin checks remain.
- The founder browser session logs out after 15 minutes without pointer, keyboard, touch, wheel or scroll activity. The idle timer is isolated in web/session-idle.mjs and has deterministic unit tests.
- The live technical panel now renders structured read-only cards/tables for security gates, operations, staffing vacancies, independent reviewer capacity, department health, provider status, contest evidence gaps and business validation. Raw JSON remains available in a collapsed disclosure. Untrusted titles/URLs are rendered as text, not HTML or links.
- Actual headless Chrome integration test now passes for both founder and employee login, structured live technical dashboard, architecture document retrieval, permission separation, logout and DOM clearing. It used synthetic credentials only; no real admin credential was entered or stored during development.

The authenticated architecture index now includes reusable ADR, system-design and technical-blog templates. The live read-only staffing panel also shows each role slot's education progress and invalidated stages without exposing employee IDs or credentials.

The authenticated architecture index also exposes docs/DEV-v1-release-gate-action-plan-2026-11-28.md, which lists all ten NO-GO evidence gates, independent human staffing blockers and contest-readiness constraints. The browser integration test verifies retrieval of this plan and the system-design/technical-blog templates.

The founder-only document index also includes the local operations runbook with start/stop, sleep-gap, contest-delivery, employee-authority, provider and emergency-recovery procedures.

## Windows suspend-aware operation - 2026-11-28

The portal now requires a live Windows QueryUnbiasedInterruptTime helper before it opens the founder listener. The helper runs without profiles, reads only the Windows unbiased interrupt clock, and is closed with the portal. ManualOperation compares its sample to wall-clock time and fails closed on >750ms divergence, >5s event-loop delay, invalid sample or helper loss. The browser operation status identifies the sleep-detection mode. Unit tests cover sleep divergence and helper loss; a real Windows API sample test passes. A physical suspend/resume test was not performed.

The authenticated founder portal polls the admin endpoint every two seconds while logged in. ManualOperation requires a fresh admin heartbeat within five seconds; missing heartbeat stops the session even while Windows remains awake. Logout and pagehide send a best-effort Stop request. The browser test now starts a synthetic operation and verifies that logout stops it.

The authenticated architecture index now includes the generated 14-department / 163-role operating model and the staffing recruitment pack. The Chrome integration test opens both documents and verifies that logout stops a synthetic running operation.

## Final integrated verification - 2026-11-28

Full Windows verify-all.ps1 run: 319/319 tests passed, 0 failures, 0 skips; 306 JavaScript files syntax-checked; 145 source modules / 313 local imports / zero missing / zero cycles. The real Windows unbiased interrupt-time helper and Chrome founder/employee browser integration passed. See docs/DEV-v1-verification-2026-11-28.md. Physical suspend/resume was not forced.

## Independent academy review packet - 2026-11-28

The founder-only architecture index includes ADR-006. A dedicated exporter creates an immutable 14-file packet for the eight development-generated stage-one drafts, without employee/principal IDs or credentials. The verifier checks the exact file inventory and all SHA-256 entries. The Chrome integration test opens ADR-006. The packet supports written-draft review only; independent human review and live model competence remain unverified.
