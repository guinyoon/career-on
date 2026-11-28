# V1 code-first operation
Date: 2026-11-28

Purpose: reserve model inference for genuinely judgment-dependent work. Existing management maintenance, scheduling, expiry reconciliation, issue routing, knowledge capture, performance settlement and academy queue creation already run as code without inference.

- The manual operation session now admits only independently approved deterministic tool plans. It does not enqueue ordinary reasoning work into its local-only lane. The legacy management API retains its existing behavior.
- A single shared allowlist covers sample summaries, critical-path schedules, unit economics, conversion analysis and cashflow forecasts. Virtual investment remains out of V1. No prompt or task title can choose arbitrary executable code.
- Previously enrolled candidates who are later independently activated are discovered using their existing credentials, with current active state checked each cycle; no automatic qualification, grants or credential issuance. At most eight active credentials per cycle, bounded rotation and original WIP limit retained. Existing task grants and independent tool approval remain required.
- New integration test verifies candidate-to-active transition in the running session, execution and capture of an approved unit-economics calculation, no queue entry for ordinary judgment work, no provider reservation or automatic review. Tests are synthetic.
- Existing non-code queue entries are not deleted; if they occupy WIP slots they can still require reconciliation. Existing code-only tasks with unavailable worker credentials may wait. No new live intake scraper, semantic classifier, model connection, reviewer account or production permission is provided here.
- Test results: npm test 295 total, 290 pass, 0 fail, 5 skipped. git diff --check passed. Actual sealed portal -Check passed (8 candidates, 0 configured worker tokens, operation not started). Actual local-model preflight blocked on AC power for development; production also has unknown temperature, capacity and user-activity restrictions. No model inference, scheduler changes, external effects, or staging employee changes.
- Rollback: revert this scoped commit. No schema migration. Prior uncommitted work remains untouched.

PowerShell, from company repository:
  .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal
  node scripts/offline-model-pilot.mjs
  node scripts/offline-model-pilot.mjs --run
Run the final command only after the local development preflight permits it. This is a single synthetic local inference test, not a company release. External providers remain NO-GO.
