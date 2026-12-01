# V1 provider CLI smoke checks - 2026-11-28

## Claude Code

Observed local installation and authentication:
- CLI version: 2.1.332.
- claude auth status --json: logged in, authMethod=claude.ai, subscriptionType=team, apiProvider=firstParty.
- A fixed synthetic one-token prompt completed successfully in one turn and returned exactly GUINYOON_CLAUDE_PILOT_OK.
- The run used --tools empty, --restricted, --safe-mode, --strict-mcp-config, --no-chrome, --no-session-persistence, and --disable-slash-commands. Working directory was the OS temp directory. No project source, credentials, files, or private user data were sent.
- This verifies a narrow CLI authentication/inference path only. It does not qualify Claude as a company worker or independent reviewer.

A separate structured-output probe returned the expected JSON, but the CLI reported num_turns=2; the strict one-turn contract therefore rejected it. The CLI also reported total_cost_usd=0.025028. This is a reported usage-cost value, not proof of a direct account charge; whether it was covered by Team included usage is unverified. No further Claude calls are authorized by this test record until the founder explicitly accepts the usage/billing basis.

## Codex CLI

- CLI version observed: 0.172.0.
- codex login status: authenticated.
- No Codex model turn was run.
- The local feature inventory showed enabled app/browser/computer-use/code-mode-host features. This does not prove the exact model-visible tool inventory for a future session. The existing independent security review remains NO-GO, so no Codex turn or company dispatch is permitted.

## Provider admission

- Claude remains protocol_contract_only in the company plan; the synthetic smoke result is not a production connection.
- Codex remains NO-GO pending the independent security review and effective tool-surface proof.
- No provider is automatically selected as fallback.
- No account credentials are copied into the repository or shared between providers.
- No provider output is allowed to approve academy, employee activation, task grants, artifact reviews, finance, or external submissions.
- additionalSpendAuthorizedKrw=0; any usage-cost ambiguity blocks further provider calls.
