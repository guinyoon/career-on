# GUINYOON V1 local operations runbook

Date: 2026-11-28
Environment: Windows local development / isolated V1 staging workspace
Status: operational rehearsal only; not a production runbook.

## 1. Operating principles

- The company web service and founder portal are separate local services.
- The founder portal starts stopped. Company operation begins only after an explicit founder Start action.
- Do not run company work while the founder is asleep or the machine may be suspended.
- Do not re-enable GUINYOON-V1-CompanyManagement or GUINYOON-V1-ResourceWatch scheduled tasks under the current manual-only policy.
- Deterministic code handles fixed workflows. External AI/model execution remains NO-GO.
- No paid provider calls, external contest submissions, public deployment, payments or account changes are authorized.
- Preserve uncertain outcomes. Reconcile before any retry; never assume a timeout means failure.

## 2. Before opening a session

1. Confirm the correct repository and branch.
2. Confirm the company web service at 127.0.0.1:5186 is the intended local instance.
3. Run the founder portal configuration check:

       .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal -Check

4. Confirm portalReady=true, awakeClockReady=true, operationStarted=false and modelCalled=false.
5. Confirm both GUINYOON V1 scheduled tasks remain disabled.
6. Inspect the current founder technical panel for NO-GO gates, open issues, staffing gaps, unreviewed education, contest deadlines and model resource blockers.
7. Do not proceed if the staging workspace, identity or expected database is ambiguous.

## 3. Start the local founder portal

Run from the repository root in Windows PowerShell:

    & .\scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal

Enter the local administrator password at the prompt. Do not paste credentials into chat, Git, logs or documentation.

Open http://127.0.0.1:5190. Authenticate as the founder. The portal uses a separate listener and does not replace the company web service.

Review:
- security release status and all unresolved gates;
- 14 department charters and the human staffing/recruitment pack;
- department counts and employee education progress;
- missing roles and assessor/reviewer capacity;
- current provider plan and spend ceiling;
- contest evidence gaps and candidate deadlines;
- architecture decisions, system-design templates and release action plan.

## 4. Start and stop company operation

The founder must explicitly press Start. The local session:
- starts stopped;
- runs deterministic management cycles at five-minute intervals;
- expires after eight hours;
- stops on a detected backward clock movement, event-loop gap greater than five seconds, founder browser heartbeat gap greater than five seconds, or wall-clock versus Windows unbiased interrupt-time divergence greater than 750 milliseconds;
- does not catch up missed cycles automatically.

The portal runs a local PowerShell helper that samples QueryUnbiasedInterruptTime, which excludes time spent in sleep/hibernate, and compares it with wall-clock elapsed time. A missing, stale or non-monotonic helper sample stops the session. The helper is exercised against the real Windows API in the full test suite, but a physical suspend/resume cycle has not been forced during validation; do not describe this as a tested sleep event.

The authenticated founder browser polls the admin endpoint every two seconds. If the browser closes, loses connectivity or stops polling for more than five seconds, the server stops the operation. Logout and pagehide also send a best-effort immediate Stop request. This is an additional fail-closed lease, not a replacement for the Stop control.

To stop:
1. Press Stop in the founder portal.
2. Confirm operationStarted=false in the status view.
3. Log out of the portal; logout sends an additional Stop request.
4. If ending the local portal process, use Ctrl+C in the PowerShell window.
5. Confirm the scheduled tasks remain disabled.

Closing the browser or logging out requests a stop; if the request is lost, the authenticated founder heartbeat lease expires within five seconds. Use the Stop control and verify the stopped state whenever possible.

## 5. After sleep, resume or unexpected interruption

1. Treat any long heartbeat gap, clock rollback, reboot or unknown process exit as a stop.
2. Do not restart the session automatically.
3. Read the durable management cycle and run records.
4. Inspect queued, running, result-ready, unknown and expired runs.
5. Reconcile unknown outcomes using existing receipts and evidence.
6. Check whether any lease, task grant, source grant or approval expired or was revoked.
7. Re-run the read-only portal configuration check.
8. Require an explicit founder Start action after the inspection.

## 6. Contest intake and delivery

For each project:
1. Treat aggregator links as discovery hints only.
2. Obtain the latest official notice, amendments, FAQ and original application form.
3. Record exact source URL, title, version, publication time and retrieval time.
4. Verify applicant age/status, team rules, region, previous awards, attendance, AI policy, copyright and required signatures.
5. Verify the exact local deadline time and timezone. A date-only listing is not an exact deadline.
6. Keep unresolved or conflicting requirements in HOLD.
7. Prepare drafts only inside the approved staging scope.
8. Inspect generated files, formats, hashes, page counts and package structure.
9. Obtain independent content review and founder approval.
10. Do not contact organizers, sign declarations, upload or submit without a separate explicit authorization.

The five-format synthetic delivery test is a tooling rehearsal. It is not proof that a real competition accepts those formats or that an application is eligible.

## 7. Employees, academy and authority

- Candidate status is not employment activation.
- A recorded PASS is not valid if its source content or reviewer independence is invalidated.
- Training specifications are not proof of competence.
- Task grants must be current, scoped to the exact task/project version, and independently approved.
- Artifact review and final approval must be performed by distinct eligible identities.
- Do not create or promote candidates to fill D-R004 or assessor vacancies without an explicit founder decision and independent evidence.

Current staging blockers: eight synthetic candidate records with unreviewed GPT-6.2 role-prompt stage-1 drafts, zero eligible assessors, zero active grant approvers/reviewers/final approvers, and D-R004 missing for eight intake tasks.

## 8. AI and provider execution

Codex first-call readiness remains NO-GO. The effective host-injected tool surface is not fully bounded. The Windows native sandbox lacks a complete positive allowed-read control. Provider billing enforcement and installed-release integrity remain unverified.

Claude CLI and local Qwen smoke tests are not production worker authorization. The latest Qwen resource sample is below the required free-RAM threshold and lacks a fresh temperature reading.

Never:
- bypass the provider or host-tool gate;
- use an automatic paid fallback;
- infer billing safety from an account login or usage snapshot;
- promote a synthetic Docker worker test into proof of model isolation;
- lower CPU/RAM/temperature thresholds to force a pass.

## 9. Verification and change control

Baseline:
    npm test

Syntax, architecture and baseline suite:
    npm run verify

Full local integration suite:
    powershell -ExecutionPolicy Bypass -File ./scripts/verify-all.ps1

The full script checks local prerequisites, does not pull images, and enables synthetic Chrome, PDF, five-format delivery, offline Docker and the real Windows unbiased interrupt-time helper test.

Before merging or release:
- inspect the complete diff and worktree;
- run the relevant tests and full verification;
- record exact commands, results and limitations;
- obtain independent review;
- preserve unrelated work and staging evidence;
- do not commit, push, deploy or publish mixed/unreviewed changes.

## 10. Emergency stop and recovery

If unexpected external access, spend, credential exposure, cross-workspace data, unbounded execution or unexplained process activity is observed:
1. Press Stop if the portal is available.
2. Terminate only the exact known local worker process or container; do not kill unrelated user applications.
3. Preserve logs, run IDs, hashes and timestamps.
4. Revoke the affected task/source grant through the approved workflow.
5. Do not retry unknown work.
6. Isolate the affected staging workspace and obtain independent security review.
7. Restore only from a verified snapshot into a separate recovery target.
8. Require a new founder decision before resuming.

## 11. Current operational decision

Manual local rehearsal is allowed. External model execution, production deployment, public publication and external contest submission remain NO-GO. Passing local tests do not override this decision.

## 12. Windows sleep clock implementation

The founder portal launches scripts/v1-awake-clock.ps1 as a bounded local helper. It calls kernel32 QueryUnbiasedInterruptTime and emits monotonic milliseconds; the Node parent rejects stale, malformed, non-monotonic or unavailable samples. ManualOperation compares elapsed wall time to elapsed unbiased interrupt time and stops on more than 750 ms divergence. It also retains the five-second heartbeat gap and wall-clock rollback checks. The Windows API documentation states that unbiased interrupt time is not biased by sleep/hibernation: https://learn.microsoft.com/en-us/windows/win32/sysinfo/interrupt-time.

The manual operation lease also requires an authenticated founder browser heartbeat at least every five seconds. A stale or absent heartbeat stops the cycle even if the machine remains awake. The browser sends a best-effort Stop on logout/pagehide, and the server-side lease covers browser crash or network loss.

## 13. Independent academy review packet

The current development-draft packet is at .enterprise-staging/reviewer-packets/stage1-2026-11-28-v2. Run npm run verify:academy-review before transferring it. Use an approved secure channel and a genuinely independent human assessor; SHA-256 is integrity evidence, not recipient authentication or encryption.


## 14. Automatic deterministic company cycle (ADR-007, 2026-11-29)

The founder explicitly requested automatic internal company progress. This supersedes the blanket manual-only restriction only for the new deterministic staging cycle; the founder portal and all high-risk actions remain manually controlled.

Task: GUINYOON-V1-AutoCompany. It is separate from the four legacy disabled tasks.

- Runs as the current logged-in Windows user, least privilege.
- Starts at logon and repeats every five minutes.
- Requires AC power and stops on battery.
- Never wakes the computer.
- StartWhenAvailable=false; missed cycles are not replayed.
- MultipleInstances=IgnoreNew; maximum run time four minutes.
- Targets only .enterprise-staging / v1-rehearsal.
- Runs management reconciliation, existing-grant deterministic code-only dispatch, idempotent academy request preparation, and one daily read-only fixed-catalogue public notice capture.
- Captures the fixed Google Trends Korea RSS feed once per KST six-hour bucket (64 KiB / 10 item limits, no redirects), creates only HOLD-only research candidates for medium/high relevance signals, and generates a local management brief every cycle.
- Opportunity candidates never create projects, tasks, grants, user contacts or market-validation claims.
- Non-employee deterministic service workers are a separate restricted identity. Provisioning and task grants require founder scopes, an approved role/tool allowlist, an independently approved tool plan and a time-limited exact grant. No service worker is currently provisioned. See ADR-008.
- Trend tags and approximate traffic buckets are review hints from one source only; they do not establish demand, causality, willingness to pay or market validation.
- No model inference, provider call, paid fallback, employee activation, grant creation, external contact, contest submission, payment, account mutation or public deployment.

Commands:
    npm run company:auto:install
    npm run company:auto:status
    npm run company:auto:run
    npm run company:auto:uninstall

Audit:
    .enterprise-staging/automation/company-cycle.jsonl
    .enterprise-staging/automation/scheduler-state.json

The task does not make unqualified candidates into employees. Current blockers remain eight independent education reviews, zero active assessors, zero active workers and zero worker credentials. The fixed-source daily intake report may contain changed bytes; these are review candidates, not verified official facts. If a daily run is incomplete, it is not retried automatically.
