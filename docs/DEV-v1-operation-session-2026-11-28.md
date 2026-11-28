# V1 integrated manual operation and candidate response transport
Date: 2026-11-28

Purpose: connect existing management and academy lanes to a usable local entry point, without pretending real model release is complete.

- createV1OperationSession verifies management and optional sealed worker/candidate roster bindings before startup. A manual management cycle also prepares candidate requests. No work before explicit start. Existing manual stop/sleep-gap heuristic retained; synchronous cycle cannot be interrupted mid-execution.
- Founder PowerShell launcher reads existing DPAPI rosters and provides a read-only -Check mode. Actual staging check succeeded: 8 candidates, 0 configured active-worker tokens, operationStarted=false. No scheduler changes.
- submitQueuedAcademyResponse accepts manual response with declared provider and exact request hash, verifies current request and on-disk bytes inside the academy submission transaction. Provenance is unverified; no qualification or model invocation is inferred. Replays, foreign credentials and tampered requests rejected.
- Academy.submit checks candidate state inside the transaction and rejects open revalidation cases. Legacy API input unchanged.
- Manual response CLI takes bounded JSON via stdin; callers must supply their own candidate credential through a protected channel. No credential exported.
- Targeted queue/academy tests 8/8, operation and transport tests 5/5. Full npm test: 293 total, 288 passed, 0 failed, 5 skipped. git diff --check passed.
- Actual offline model preflight returned AC required and low capacity; no local inference. Actual Codex/Claude execution remains unavailable. Eight candidates still await education review; no real active workers. No actual operation session started, actual sleep transition or live browser render tested.
- Existing development tree has unrelated pending modifications; no push, merge or production deployment. Rollback this scoped commit prior to review; no DB migration required.

Local launcher (explicit operator action):
  .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal -Check
  .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal
  http://127.0.0.1:5190/

This is a local management and queue integration, not an autonomous AI company release.
