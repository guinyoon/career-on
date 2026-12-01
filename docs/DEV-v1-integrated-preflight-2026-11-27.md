# GUINYOON integrated WSL preflight — 2026-11-27

## Scope

A read-only account and containment preflight was run through the installed WSL helper. The run used a temporary systemd service, a separate relay UID, a private mount namespace, a private network namespace, a temporary managed-policy overlay, and a synthetic workspace containing only the fixed pilot schema.

No model inference, project-file access, production execution, external submission, or additional-spend authorization occurred.

## Verified results

- ChatGPT account login and the fixed read-only account/rate-limit RPC completed.
- The observed usage state was eligible for included usage, with no credit balance and no exhaustion reported.
- Windows interop checks passed. /init was masked, the binfmt namespace was empty, Windows drive mounts were absent, Windows executables were unavailable, and WSL interop environment variables were absent.
- The worker and relay used distinct UIDs. The auth file was read-only, inherited external sockets were absent, and the selected relay mount checks passed.
- The relay completed allowed TLS checks for the configured authentication and ChatGPT hosts. A mismatched SNI was rejected, four malformed CONNECT-header cases were rejected, and the synthetic denied-egress probe did not reach its listener.
- The isolated managed-policy overlay reported all 29 explicitly listed pilot feature flags disabled. The configured MCP server count was zero.
- The temporary systemd service exited. Thirty processes were observed and the transient cgroup was empty after cleanup.
- The installed schema was refreshed from scripts/wsl-pilot-schema.json after the first preflight detected an older schema in /opt/guinyoon-v1/work.

## Test results

- WSL pilot hardening tests: 10 passed.
- Repository test suite: 288 total, 283 passed, 0 failed, 5 skipped.
- Python syntax checks and git diff --check: passed.

## Remaining NO-GO conditions

- modelCalled=false, executionAuthorized=false, and productionAuthorized=false.
- autoRechargeOffVerified=false, billingVerified=false, and providerBillingEnforced=false. The read-only usage snapshot does not prove the account's auto-recharge setting or provider-side billing enforcement.
- Production egress enforcement has not been independently verified. The synthetic denied-egress test is narrower evidence.
- The previous independent security review remains FAIL / NO-GO. This preflight is implementation evidence, not an independent review.
- The legacy root-owned boolean release receipt is explicitly rejected. A cryptographically signed reviewer attestation and independently pinned reviewer key are not yet implemented.
- No pilot-release.json was present. The one-turn model pilot therefore remains blocked.
- The separate local Qwen 0.5B inference path was also blocked by its resource gate. AC power was not detected, CPU temperature was unavailable, free capacity was below the configured threshold, and the user-active guard was set. No local inference ran.

## Decision

The integrated WSL account, Windows-interop, relay, and managed-tool preflight passed its tested containment controls, but the feature gate and model-visible tool inventory remain unverified. Keep the first model call and all production operations blocked until billing controls and independent release integrity are verified.


## Additional model-visible tool inventory ? confirmed blocker

The latest Codex prompt-input diagnostic was run inside the isolated development-preflight worker after expanding the pilot feature blocklist from 17 to 29 known feature flags. All 29 explicitly listed flags were disabled, but the feature report still contained 50 additional enabled feature flags outside the reviewed blocklist. The feature gate therefore returned false.

The prompt-input diagnostic reported 11 additional model-visible tools:

- collaboration.followup_task
- collaboration.interrupt_agent
- collaboration.list_agents
- collaboration.send_message
- collaboration.spawn_agent
- collaboration.wait_agent
- functions.exec
- functions.request_user_input
- functions.request_user_input_async
- functions.send_message_to_user_async
- functions.wait

Inventory SHA-256: 9ca37acc19ba39f269598f835db01d4120b0979e5c26d1fc83f7ecd867f727aa

The inventory is NOT empty. These host-injected tools remain visible despite 29 disabled feature flags and zero configured MCP servers. In particular, functions.exec advertises nested tool orchestration, and collaboration.spawn_agent exposes agent creation. The exact downstream nested-tool capability set has not been independently bounded.

The prompt-input parser identifies additional_tools but does not prove that every possible native or host tool has been enumerated. Therefore additionalPromptToolsAbsent=false and toolInventoryVerified=false. This invalidates any assumption that the fixed synthetic turn has no model-callable tools. The development-pilot entry is blocked before a transient service is started; worker and inner execution paths also reject the mode. Legacy unsigned JSON approval receipts are explicitly rejected. No inference was run.

## Updated decision

Keep model execution NO-GO. A future pilot requires an execution environment whose actual prompt-input tool inventory is empty or independently constrained to a separately reviewed allowlist, plus cryptographically authenticated reviewer approval and verified billing controls. Disabling CLI feature flags or configuring zero MCP servers is not sufficient.

## Department and academy rehearsal — 2026-11-27

Three isolated, deterministic simulations were added and passed:
- Eight role candidates passed synthetic fixture reviews for common academy stages 1–5, completed eight cross-department consultation checks, and unlocked stage-6 role practice. They remained candidates with zero activation, grants, tools, or runs.
- B-R001 and C-R004 synthetic active workers executed two independently approved sample-summary local-tool plans through three management cycles under the WIP cap. Two tool receipts and two draft artifacts were captured; zero artifact reviews, decisions, provider reservations, model calls, external effects, or paid spend occurred.

- An eight-department end-to-end simulation across A, B, C, D, H, J, M and N used eight synthetic active workers, eight independently approved local tool plans, eight receipts, eight draft artifacts, eight fixture reviews and eight fixture final decisions under WIP=2. Provider reservations, model calls, external effects and additional spend remained zero.

These are control-plane simulations only. They do not change the actual v1-rehearsal workspace and do not establish real AI competence. See DEV-v1-department-autonomy-simulation-2026-11-27.md.
