# V1 operating snapshot - 2026-11-28 20:06 KST

Read-only snapshot of .enterprise-staging / v1-rehearsal. No staging writes or scheduled-task changes were made.

## Company control plane

- Founder portal check: portalReady=true.
- Configured candidates: 8; configured active workers: 0.
- operationStarted=false; company management reports modelCalled=false and no provider task dispatch. Separate synthetic CLI/local-model smoke tests are documented independently; they were not company work assignments.
- Last durable management cycle: 2026-11-27 20:58:33 KST; not recent at snapshot time.
- Queued runs: 0; running runs: 0; accepted artifacts: 0.
- Open management issues: 17.
- Security release: NO-GO with 10 unresolved gates; independent review required.

## Staffing and academy

- Eight first-role candidates exist; all remain candidate.
- Eight stage-1 attempts are awaiting independent review.
- Eligible active assessors: 0; attempts without an eligible assessor: 8.
- Active task-grant approvers: 0.
- Active artifact reviewers: 0.
- Active final approvers: 0.
- Actual reviewer independence is not verified.
- One candidate's existing credential is active as an identity, but this is not employee activation or work authorization.

## Staffing gap

D-R004 - 참가 적격성 담당 (Gatekeeper, target L3) - is missing for eight intake tasks:
IN-002, IN-004, IN-005, IN-006, IN-007, IN-008, IN-009, IN-010.

Additional current actions: one H-R002 qualification requirement and one project hold for IN-003. No candidate or credential was created.

## Intake priority and evidence gaps

| Project | Candidate deadline | Missing evidence |
|---|---|---|
| IN-009 2026 서울관광 프롬프톤 | 2026-11-29 23:59 KST | age eligibility, AI policy, attendance confirmation, rights terms |
| IN-008 제2회 Nitto Open Innovation Challenge | 2026-11-30 (exact time unknown) | official notice, exact deadline time, AI policy, original form, rights terms |
| IN-007 한국체육산업개발 공공데이터 활용 경진대회 | 2026-12-01 18:00 KST | official attachment, AI policy, original form, finals confirmation |
| IN-005 재정교육 아이디어 공모전 | candidate date elapsed 2026-11-27 | official attachment, exact time, AI policy, original form |
| IN-010 FiPA 3S 아이디어 공모전 | 2026-12-03 (exact time unknown) | official attachment, exact time, AI policy, original form |
| IN-004 힐링충남 관광 정책 아이디어 공모전 | 2026-12-04 18:00 KST | full official rules, AI policy, original form, originality terms |
| IN-006 국가시범도시 AI 아이디어·기술 공모전 | 2026-12-14 18:00 KST | AI policy details, field length limits, original form, awards attendance |
| IN-002 사랑의열매 배분사업 아이디어 공모전 | 2027-01-15 (exact time unknown) | official attachment, official deadline, exact time, AI policy, original form |

All entries remain PENDING_INDEPENDENT_REVIEW. Candidate dates are not approval to submit. Missing evidence must be resolved from official sources; no deadline or eligibility may be inferred.

## Scheduler and resource watch

Read-only Task Scheduler observation:
- GUINYOON-V1-CompanyManagement: Disabled; last run 2026-11-27 14:30 KST; last result 0x00000000.
- GUINYOON-V1-ResourceWatch: Disabled; user-logon trigger; last run 2026-11-26 03:42:22 KST; last result 0xC000013A (interrupted/terminated). It observes resources and writes a local status snapshot.
- The disabled state is intentional: the existing founder-portal decision requires manual operation and no work while asleep. Do not re-enable either task under the current operating policy.
- CompanyManagement is configured for a five-minute repeat, a two-minute execution limit, AC power and StartWhenAvailable, but remains disabled.
- The Task Scheduler Operational event log is disabled, so the exact actor and time of the disable action cannot be recovered from that log. Neither task was enabled, edited, or restarted.

Latest local resource sample (2026-11-28 20:06:56 KST):
- AC power: true.
- CPU: 6.3%.
- Free RAM: 1,806 MiB of 15,964 MiB.
- Free disk: 43,287 MiB.
- CPU temperature: unavailable.
- Idle time: 405.5 seconds.
- LibreHardwareMonitor is installed but not running; its latest CSV log is stale (last write 03:03:50 KST). Windows ACPI thermal WMI access was denied. The last stale log row parsed as 73 C CPU Package / 74 C Core Max; this is not current telemetry and is close to the 75 C stop threshold. No sensor process was started.

## Local model admission

- Qwen 0.5B: model file, pinned image and local engine present. Its development gate is blocked by unknown CPU temperature. The stricter general resource policy also reports low capacity and insufficient idle time.
- Qwen 1.5B: SHA-256 verified; model file, pinned image and local engine present. Its development gate is blocked by unknown CPU temperature and free RAM below the 4,096 MiB minimum.
- No inference was attempted during this check.

## Next work order

1. Obtain an independent assessor for the eight real stage-1 submissions; do not self-review or fabricate PASS.
2. Resolve D-R004 staffing through a separately approved recruitment/enrollment decision.
3. Verify official contest rules and missing evidence in deadline order; keep submission disabled.
4. Complete the ten security release gates and independent review before any Codex/company model dispatch.
5. Preserve manual-only operation; do not re-enable background tasks without a new founder decision.
6. Continue code-first development and deterministic tests; keep external provider calls behind an explicit cost and release gate.

No candidate was promoted, no task grant was issued, no external contact or submission was made, and no schedule or account permission was changed.
