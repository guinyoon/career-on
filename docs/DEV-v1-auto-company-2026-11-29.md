# GUINYOON V1 automatic company cycle

Date: 2026-11-29 KST
Scope: isolated local .enterprise-staging / v1-rehearsal
Status: scheduled deterministic automation; not production or autonomous AI.

## What runs automatically

1. Existing transaction-backed management cycle every five minutes.
2. Reconciliation of expired leases and duplicate-safe admission of only existing independently granted tasks.
3. At most one bounded deterministic code-only task dispatch per cycle, and only when a current qualified worker, exact grant and approved tool plan already exist.
4. Idempotent candidate academy request preparation. A request is never a model execution grant or an assessment.
5. Once per KST day, fixed-catalogue read-only official notice GET capture for the conservative under19 working band. Raw captures are content-addressed and changed bytes are marked for review.
6. One public Google Trends Korea RSS GET per KST six-hour bucket. The feed is capped at 64 KiB and 10 items, redirects are rejected, and raw bytes are retained with a SHA-256 digest. A deterministic keyword tagger produces review hints only.
7. A deterministic opportunity radar creates local HOLD-only research candidates for medium/high relevance signals. It never creates projects, tasks, grants, user contacts or market-validation claims.
8. A local management brief is regenerated with staffing blockers, open issues, contest evidence review, source changes, trend candidates and opportunity candidates.
9. A separate deterministic service-worker framework is available for non-employee local tool execution. It requires a founder-provisioned runtime:worker identity, role/tool allowlist, independently approved tool plan and exact time-limited grant. No service worker is provisioned yet.

## Windows schedule

Task name: GUINYOON-V1-AutoCompany

- Current interactive Windows user; least privilege
- Logon trigger plus five-minute repetition
- AC power required; stops if switched to battery
- Does not wake the machine
- Does not replay missed runs (StartWhenAvailable=false)
- Overlapping instances ignored
- Four-minute hard execution limit
- No automatic restart after an unknown or interrupted daily source capture or six-hour trend capture

Install and inspect:

    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/v1-auto-company.ps1 -Mode install
    npm run company:auto:status

Run a single cycle manually:

    npm run company:auto:run

Remove the scheduled task:

    npm run company:auto:uninstall

Audit:
- .enterprise-staging/automation/company-cycle.jsonl
- .enterprise-staging/automation/scheduler-state.json
- .enterprise-staging/automation/daily-brief-latest.md
- .enterprise-staging/trend-monitor/YYYY-MM-DD-HH-HH/report.json and feed.xml

The JSONL log contains only bounded counts/status, not credentials, candidate response bodies, source bodies or personal data. It rotates at 5 MiB with one previous copy.

## Current rehearsal observation

- 10 projects, 10 tasks, 8 candidate records.
- All eight candidate records remain candidate; zero active workers and no worker roster.
- Eight stage-1 submissions await independent human review; active assessor count is zero.
- The management cycle currently records 17 open issues, 0 queued runs and 0 running runs.
- A daily intake snapshot captured five source pages whose bytes changed; all five require independent review. Three entries were skipped (one source not allowlisted, one candidate deadline elapsed, one excluded by the under19 working band).
- The intake report explicitly sets officialFactsVerifiedBySystem=false, submissionAuthorized=false, modelCalled=false and additional spend to zero.
- The first Google Trends Korea RSS snapshot captured 10 search items from one source; repeat observations are 0, source independence is false and market demand is not validated. The first sample is dominated by sports/entertainment queries and is not treated as a business opportunity.
- The first trend snapshot used the pre-v2 tagger and therefore produced no opportunity candidates. New six-hour snapshots use deterministic relevance tags; only medium/high relevance items can become HOLD-only research candidates.
- The current daily management brief is written to .enterprise-staging/automation/daily-brief-latest.md and refreshed on each successful company cycle.

## What this does not do

No AI provider call, no local Qwen inference, no paid fallback, no account creation, no hiring/employee activation, no task grant, no independent review, no organizer contact, no contest submission, no payment, no production deployment and no public posting.

The current worker and model admission gates remain blocked. Passing local tests or running a management cycle does not certify actual staff competence or release AI execution.

## Latest post-migration observation (2026-11-29 01:40 KST)

- The staging database was explicitly migrated from schema V8 to V9 after an online SQLite snapshot was created and verified. Existing workspace counts remained 10 projects, 10 tasks and 8 candidate records; the new service-worker schema is empty. See docs/DEV-v1-staging-schema-v9-migration-2026-11-29.md.
- The scheduled task was re-enabled and repeated scheduled-task invocations completed with LastTaskResult=0. The latest company-cycle JSONL record is completed at 01:40:01 KST.
- Latest cycle: 0 queued, 17 open issues, 0 configured workers, 0 available workers, 5 intake items requiring review, 10 single-source trend observations, 0 opportunity candidates.
- No service worker was provisioned. All eight candidate records remain unactivated and eight academy submissions await independent human review; no eligible assessor is currently registered.
