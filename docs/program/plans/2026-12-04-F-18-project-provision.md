# F-18 bounded project provisioning plan

Use the existing D26 provision contract and repository durable-outbox patterns. Add a dedicated workspace queue, approval-loader boundary, fenced per-step receipts and a synthetic-only Discord/GitHub executor. Defaults do not dispatch; no operational runner, SDK write adapter, credentials or network effects are wired in this change.

Before every provider call, re-read the trusted approved task and compare its complete provision snapshot to the staged digest. Task ID is the per-workspace dedupe identity. Claim generations fence expired workers. Persist unknown before create; uncertain effects may only be recovered by exact marker lookup, never by an automatic second create. A confirmed rejection can be retried, but an unknown+absent lookup stays unknown. Completed channel receipt survives repository failure/restart. Keep private project detail out of the shared public event feed.

Tests first: default gate, duplicate/restart, rejected and uncertain effects, external success/local receipt failure, expired concurrent worker, changed/revoked approval, cross-workspace isolation, wrong marker response. Only synthetic executor is admitted. Reuse existing contract validators and node:sqlite; no package added. No production exactly-once guarantee is claimed without a future approved provider reconciliation implementation.

This candidate remains in_progress for real provider wiring/GO-LIVE. Final security/external-effect push confirmation is required after synthetic verification and independent review. Rollback: stop/remove the optional worker code; retain queue and resource receipt IDs; never automatically delete resources.


Implemented: strict dedicated queue database marker; per-workspace task/event digest dedupe; monotonic fair scheduling; claim generations and leases; step receipts with exact marker validation; unknown-before-create, no blind retry; read-only live approved-task loader; separate zod-validated synthetic Discord/GitHub executor with core interoperability test. Existing runtime imports/registration, external provider SDK adapters, credentials, network and deletion remain absent.

Failures actually observed: initial worker module missing (RED), initial trusted loader queried a nonexistent project.status column (regression RED, corrected to existing JSON field), independent two-job review exposed task-ID ordering starvation (fixed durable last_attempt order). Initial Discord type check could not resolve missing worktree dependencies; npm ci --ignore-scripts restored the existing lockfile without lock changes. npm audit reports 5 moderate/0 high/0 critical pre-existing dependency findings; no package addition or automatic audit fix.

Before final push: independent review/re-review, complete verify, source credential pattern count, exact candidate commit and founder confirmation. Keep F-18 in_progress, not operationally complete. An uncertain effect with absent lookup requires future authorized reconciliation rather than creating again. Synthetic provider state represents an external service in memory; durable-restart tests reopen the queue while preserving the simulated external service. No claim of persistent real provider state is made.


Final evidence: verified code05eed2a; npm.cmd run verify exit0 core1124/1111pass/0fail/13skip, MCP24/24 CLI34/34; typecheck:discord exit0; test:discord296/296; focused18/18; independent re-review18/18 and no remaining blocker. Live approval loader is now implemented and tested for authority, task/proposal tampering, revoked decision, delivery mismatch and changed opportunity revision. It does not independently re-check opportunity source text or expiry. Original skipped opt-in environments were not executed. No actual provider/API calls occurred.

Next: founder security/external-effect approval for the fixed local candidate, then approved develop integration. Keep status in_progress until separately implemented and approved operational provider wiring/GO-LIVE. Exact start command for user W-1 manual demo remains docs/program/W-1-LOCAL-DEMO.md; secrets are entered by user and never recorded.

Founder approved candidate2479090 develop push on 2026-12-04. evidence.founderConfirmed records that date. Explicit instruction: retain in_progress until real generator binding, and continue prohibiting actual channel/repository creation and operational activation.
