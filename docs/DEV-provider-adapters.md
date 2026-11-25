# Provider CLI protocol and readiness gate

Branch feat/provider-adapters starts at 030f25c (feat/runtime-isolation). This is an unmerged stacked feature branch.

## Observed
- Local Codex CLI 0.172.0 help: noninteractive stdin, JSONL, output schema, read-only sandbox, ephemeral, ignore user config/rules, root approval option. Claude Code 2.1.332 help: print JSON, JSON schema, restricted mode, tools allowlist, strict MCP config, safe mode, no session persistence. OpenCode 2.0.18 run help exists; Orca CLI remains unverified.
- Claude --bare explicitly excludes OAuth/keychain authentication; it is not used. Managed Claude policies/hooks may still apply despite safe mode. Neither set of flags is an independently verified isolation boundary.
- No model inference, provider quota query or credential transfer occurred. No paid API use.

## Implementation
- Pure non-executing Codex/Claude command-plan and structured-response contracts. Plans carry run ID/generation, deterministic digest, fixed synthetic prompt, output limits and a proposed 35-second deadline. OpenCode/Orca fail closed. Actual provider response format has not yet been tested; conservative parsers reject unknown events, errors, multi-turn Claude and unexpected output. Fixtures are not vendor receipts.
- Scoped, audited readiness API records seven mandatory checks: account authority, included usage, billing disabled, isolated credentials, network isolation, tool restrictions and installed version. Requires separate reviewer and one-hour freshness; revoke invalidates the assessment. A reviewed assessment does not activate live execution. The legacy reservation endpoint still denies all live providers.
- Evidence must not contain credentials or personal data. The assessment is a recorded human/operator assertion, not automatic validation of vendor quotas. Separate identities, actual isolated execution and verified provider billing policy are still needed.

## Verification and next gate
- Ran npm test with GUINYOON_DOCKER_TEST=1: 51/51 passed (47 prior plus 4 new), including real offline Docker fixture and simulated provider JSON/JSONL responses, scoped assessments, review and revocation.
- Before live execution: confirm account holder authorization, allowed automated usage and billing limits through official provider interfaces; establish dedicated credentials/profile without copying personal auth, network egress and process isolation; independent review; authorize one fixed synthetic inference. No real project data yet.
- No production DB, actual staff, remote push or merge. Rollback baseline 030f25c; additive schema only.
