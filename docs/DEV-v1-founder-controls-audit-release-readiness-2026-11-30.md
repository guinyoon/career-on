# V1 founder controls, audit and release readiness

Date: 2026-11-30 KST
Scope: local Windows V1 founder portal
Implementation status: code and isolated integration verified; live process restart not performed.

## Delivered

### Task lifecycle controls

- Exported the authoritative task state transition map from the work domain.
- Added founder-only POST /api/portal/tasks/:id/transition.
- Mutations require same-origin requests, application/json and a 4 KiB body limit.
- The WorkStore remains the source of truth for project state, task state, version checks, required reasons and evidence.
- Task detail exposes only valid next states. Completed tasks cannot be marked complete through this route; independent review remains the completion gate.
- The founder UI requires a reason for blocked/cancelled transitions and evidence when submitting a task for review.
- Stale writes are rejected by expectedVersion checks.

### Calendar and milestones

- Added a first-class internal project milestone event kind.
- Internal milestones can be confirmed without an external source; official and portal-sourced events retain their separate evidence rules.
- The founder calendar and dashboard preview display milestones with the same source, status and history rules as other events.

### Activity audit

- Added a searchable audit view to Reports.
- Filters cover the last 24 hours, 7 days, 30 days or all retained activity.
- Type filters cover company checks, task execution, founder instructions and employee/permission activity.
- Search is text-only and renders untrusted activity fields with textContent.

### Least-privilege founder principals

- The portal command principal has explicit founder UI scopes.
- The autonomous work principal is a separate identity with only work:read and work:write.
- The autonomous session no longer reuses the broader UI token.
- A dedicated regression test proves the command token is rejected as the autonomous work token.

### Credential and restart safety

- The Windows launcher can protect the existing GUINYOON V1 portal admin secret using DPAPI CurrentUser at `v1-admin-credential.dpapi`.
- This is an application-specific secret, not the Windows sign-in password. It must be 20-128 ASCII letters, digits, underscore or hyphen. On the first controlled restart, the launcher asks for the existing secret and stores only the DPAPI-protected form. Later restarts can reuse it without putting the secret in command-line arguments.
- If the current in-memory secret is unknown and no DPAPI copy exists, do not use `-RotateAdminSecret` against the occupied listener. Prepare a controlled recovery that verifies the operation is stopped before replacing the in-memory secret.
- Added `scripts/restart-v1-founder-portal.ps1`.
- The restart script verifies the exact loopback listener, authenticates against the live portal, refuses to restart while the operation is running/busy, backs up the database directory, restarts the V1 process and verifies both admin and calendar APIs.
- The restart script requires explicit `-ConfirmRestart`. Its dry-run was tested against the actual listener on 127.0.0.1:5190, workspace `v1-rehearsal`; no process was stopped.
- The existing live listener was intentionally left running. Its in-memory route table predates these changes; the new API/UI code is not live until the controlled restart succeeds.

## Verification

- `npm run verify`: 414 tests discovered; 402 passed, 0 failed, 12 environment-dependent skips; exit code 0.
- `npm run verify:portal-browser`: 1 actual Chromium integration test passed, 0 failed.
- `node --test test/v1-founder-portal.startup.test.mjs`: 1 passed, 0 failed. This starts a fresh isolated Windows staging process and exercises the real admin API, task transitions, calendar create/history and separated principals.
- Targeted founder portal API tests: 12 passed, 0 failed.
- Targeted calendar and principal tests passed.
- PowerShell parser checks passed for both launcher and restart scripts.
- DPAPI CurrentUser protect/unprotect round-trip passed using a temporary fixture secret.
- `npm run company:portal:check`: portalReady=true, awakeClockReady=true, sleep detection uses Windows unbiased interrupt time, operationStarted=false, modelCalled=false.
- Live preflight reports 0 configured workers and 8 configured candidates. Candidate records are not treated as qualified employees.
- `git diff --check`: passed; Git only emitted existing LF/CRLF normalization warnings.

## Explicit no-go items

- The live portal has not been restarted or deployed by this pass.
- The live operation remains stopped; no GPT/Codex/Claude model was invoked.
- No external website submission, email, calendar invite, payment or third-party side effect was performed.
- No worker is configured as an active production worker. Eight candidate records do not establish training, role competence or independent-review authority.
- Independent assessor/reviewer identities and approvals must be established before real employee work or production review can be enabled.
- The existing independent security review's unresolved sandbox, network-isolation and spend-control findings remain release blockers.

## Safe activation command

Run locally from the repository PowerShell terminal after confirming the company operation is stopped:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\restart-v1-founder-portal.ps1 -Root .\.enterprise-staging -Workspace v1-rehearsal -Port 5190 -ConfirmRestart
```

The script asks for the existing administrator password locally if no DPAPI credential exists. It does not print or pass the password in the command line. If the live operation is running, the password is incorrect, the listener does not match the expected process, or health checks fail, the script aborts rather than silently claiming success.
