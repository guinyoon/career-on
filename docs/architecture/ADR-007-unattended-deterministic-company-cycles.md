# ADR-007: Unattended deterministic internal company cycles

Status: accepted for the isolated V1 rehearsal only
Date: 2026-11-29 KST
Supersedes: ADR-002 only for the scheduled deterministic internal cycle; the founder portal remains manually controlled.

## Context

The founder explicitly requested that GUINYOON operate as an automatically progressing company rather than requiring a browser session for every internal management tick. The previous manual-only decision remains valid for the founder portal and high-risk actions, but it is too restrictive for low-risk, deterministic maintenance.

## Decision

Install one separate Windows Scheduled Task, GUINYOON-V1-AutoCompany, scoped only to .enterprise-staging / v1-rehearsal.

The task:
- runs as the current Windows user with an interactive, least-privilege token;
- starts on that user's logon and repeats every five minutes;
- requires AC power and stops if the device switches to battery;
- does not wake the device;
- has StartWhenAvailable=false, so missed cycles are not replayed;
- ignores overlapping instances and has a four-minute execution limit;
- writes a bounded local JSONL audit record;
- runs the existing deterministic management cycle, prepares only currently valid academy request files, performs the fixed-catalogue daily public GET notice capture, captures one fixed Google Trends Korea RSS snapshot per KST six-hour bucket, creates HOLD-only opportunity research candidates from sufficiently relevant signals, and regenerates a local management brief;
- never creates employee identities, assessments, task grants, approvals, approved projects, customer contacts, or submissions. Opportunity candidates are local research prompts only and always remain HOLD.

The company cycle may automatically dispatch only existing tasks that already have current independent grants and pass the existing code-only allowlist. No worker roster currently exists, so this path remains idle until separately qualified staff and grants exist.

## Non-goals and hard fences

This is not autonomous AI inference. The ten model/host-tool/security release gates remain NO-GO. No Codex, Claude, Qwen or paid provider is invoked. No automatic fallback, payment, external contact, contest submission, account mutation, public deployment or founder notification is enabled.

The daily intake monitor is a bounded public read-only GET over the existing fixed official-source catalogue. The trend radar performs one bounded GET to Google's public Korea Trending RSS per KST six-hour bucket. Captured bytes are evidence candidates only: changed bytes require review and do not prove official facts. Trend labels are deterministic keyword hints; a single feed cannot validate market demand, willingness to pay or causality. An incomplete run is not retried automatically.

The existing manual founder portal still requires explicit Start/Stop and its Windows awake-clock and browser-heartbeat leases. The legacy GUINYOON-V1-CompanyManagement, GUINYOON-V1-IntakeEvidence, GUINYOON-V1-ManagementCycle and GUINYOON-V1-ResourceWatch tasks remain disabled. The new task is independently registered and does not alter them.

## Consequences

- Deterministic housekeeping and daily source capture can progress while the user is logged in, the device is awake and on AC power.
- Sleep, shutdown, logoff, battery state or missed intervals pause work; the device is never woken and missed work is not replayed.
- The task does not make the company productive by itself. The current rehearsal workspace has eight candidates, zero active workers, zero worker credentials, eight education attempts awaiting independent review and zero active assessors.
- Real project execution remains blocked until genuine staffing, task grants, independent reviews and model security admission are completed.

## Rollback

Run scripts/v1-auto-company.ps1 -Mode uninstall or npm run company:auto:uninstall. This removes only the task owned by this installer. It does not delete audit records, intake evidence or the staging database.
