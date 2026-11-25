# DEV-04 continuation — employee lifecycle and authorized execution

## Implementation
- Dedicated worker principal, immutable employee ID, candidate → qualified/blocked → active → suspended. Registration, independent assessment and activation use distinct scopes/principals; all five assessment criteria and evidence required. No automatic real assessment, rank promotion or activation.
- Grants bind an employee to an exact role slot, task version and project version, expire within 24h, and may be revoked. Suspension revokes grants. Audit trail records each change.
- Queue claim checks active employee and matching grant; each generation records its grant ID. Heartbeat/finish recheck that same grant, expiry, worker and current project/task versions. Unqualified workers cannot claim. Existing workspaces retain their old data and scopes; no implicit grants.
- Roster and assignment APIs report active employees and time-limited task authorization. Employee/assessment/grant/suspension APIs enforce separate scopes. No public principal provisioning endpoint.
- Founder instruction 2026-11-25: docs/contest-research-policy.md is injected into the authorized contest work packet. Research and coherent problem/solution design take precedence; official judging requirements are a final compliance check, not an optimization target.

## Verification
- npm test: 31/31 (26 prior + 5 new named tests). Previous isolated queue mechanics tests now explicitly inject a synthetic authorization fixture, with original assertions retained. Existing HTTP test and new People HTTP tests use the production default strict authorization path. Tests cover inactive employee, independent assessment, failed criteria, slot exclusivity, task mismatch, project revision, expiry, revocation, suspension, workspace isolation and the contest policy packet.
- Windows CLI preflight: Codex 0.172.0 installed, ChatGPT login confirmed; Claude Code 2.1.332 installed, claude.ai login confirmed; OpenCode 2.0.18 installed; Orca desktop executable exists, CLI not on PATH. No provider model request made, no credentials or account details recorded. Login does not establish quota or authorization for autonomous company use.
- Provider usage limits, actual permitted account usage, isolated execution environment, live model outputs and independent acceptance remain unverified. No actual staff accounts or project grants issued; no live DB migration, browser UI test or external effects in this slice.

## Next / rollback
- Establish approved provider/usage budget and sandbox; real academy assessment for a small initial cohort, separate reviewer/approver, then one read-only internal task. Integrate artifact review and final approval with task lifecycle; no external submission.
- Use local feature branch only pending independent review. Prior commit c6297f0 is the rollback baseline. Schema additions are non-destructive; no live data migration performed.
