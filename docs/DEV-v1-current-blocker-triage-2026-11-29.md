# V1 current blocker triage

Date: 2026-11-29 KST
Scope: read-only triage of .enterprise-staging / v1-rehearsal
Status: blockers are intentional fail-closed conditions; no operational data or permissions were changed by this report.

## 1. Current management issue inventory

The staging management dashboard reports 17 open issues. A read-only query of the V1 staging database identifies two categories:

| Issue kind | Count | Meaning | Safe disposition |
|---|---:|---|---|
| verify_deadline | 8 | Eight calendar records for application deadlines remain tentative | Verify each against the organizer's current official notice before changing its status |
| missing_grant | 9 | Nine open intake tasks have no valid active-worker task grant | Keep blocked until the exact role is qualified and an authorized independent grant is issued |
| Total | 17 |  | Do not suppress or auto-resolve |

### 1.1 Tentative application deadlines

All eight are still status=tentative and have no approved evidence. The date-only entries are not exact times; unknown dates remain null. The source list is:

| Project | Calendar title | Discovery source | Stored candidate date | Status |
|---|---|---|---|---|
| IN-004 | 공모전 90395 · 제목 확인 필요 | https://www.allforyoung.com/posts/90395 | Unknown | HOLD |
| IN-007 | 한국체육산업개발 공공데이터 활용 경진대회 | https://linkareer.com/activity/362183 | 2026-12-01 (date only) | HOLD |
| IN-008 | 공모전 89761 · 제목 확인 필요 | https://www.allforyoung.com/posts/89761 | Unknown | HOLD |
| IN-002 | 공모전 90407 · 제목 확인 필요 | https://www.allforyoung.com/posts/90407 | Unknown | HOLD |
| IN-009 | 서울관광 프롬프톤 | https://www.allforyoung.com/posts/90152 | 2026-11-29 (date only) | HOLD |
| IN-006 | 국가시범도시 AI 아이디어·기술 · 식별 후보 | https://www.allforyoung.com/posts/90386 | 2026-12-14 (date only) | HOLD |
| IN-010 | 공모전 90601 · 제목 확인 필요 | https://www.allforyoung.com/posts/90601 | Unknown | HOLD |
| IN-005 | 대국민 재정교육 아이디어 공모전 | https://linkareer.com/activity/361051 | 2026-11-27 (date only) | HOLD |

These are historical intake metadata, not verified current deadlines. Do not use them to promise eligibility, schedule submission, or trigger an external action. The user-directed contest discovery expansion is separately deferred in docs/DEV-v1-contest-discovery-expansion-backlog-2026-11-29.md.

### 1.2 Missing task grants

Nine tasks remain open without a current exact grant:

- IN-001-VERIFY — H-R002, existing project baseline / release-condition review.
- IN-002-VERIFY through IN-010-VERIFY — D-R004, official contest notice, eligibility and intake verification.

No valid grant was found for these tasks. The database records no active service-worker identity and no active task grant. Do not fabricate a grant, promote a candidate, or route around the role requirement.

## 2. Human staffing and review gates

- Eight candidate employee records remain candidates, not active employees.
- Eight stage-one development drafts await genuinely independent human review.
- Eligible assessor count is zero.
- D-R004 remains missing for the contest intake tasks.
- The task-grant approver, independent artifact reviewer and final approver roles remain unfilled.

The immutable reviewer packet exists as review material, but packet integrity is not reviewer identity, reviewer independence, competence evidence, or permission to activate an employee.

## 3. Model and execution gates

The first Codex model turn remains NO-GO. The known blocker is not resolved by an empty configured MCP list or by disabling the 29 known feature flags:

- 11 host-injected prompt-input tools were previously observed, including functions.exec and collaboration tools.
- The nested functions.exec tool surface is not independently bounded.
- 50 additional enabled feature flags remained outside the reviewed blocklist in the prior preflight.
- The prompt-input parser does not prove an exhaustive native and host tool inventory.
- Provider-side auto-recharge and billing enforcement are unverified.
- Production-equivalent egress and installed-release integrity still need independent evidence.
- Signed reviewer key enrollment, revocation and one-use release consumption are not completed.
- The current candidate explicitly blocks every development-pilot inference entry point.

The local Qwen 0.5B smoke inference performed on 2026-11-28 is a separate development experiment. Its output was marked untrusted and did not verify model competence or authorize company work. The autonomous company scheduler itself continues to report modelCalled=false and additional spend 0 KRW.

## 4. Verified engineering state

- Staging schema V8→V9 migration completed after an SQLite online backup; integrity_check and foreign_key_check passed.
- Scheduled deterministic company cycle was re-enabled after migration; last observed scheduler result was 0.
- Latest recorded cycle at the time of migration verification: 0 queued, 17 open issues, 0 configured workers, 0 available workers, 5 intake items awaiting review, 10 single-source trend observations and 0 opportunity candidates.
- Full npm run verify: 346 tests, 339 passed, 0 failed, 7 environment-dependent skips.
- WSL pilot hardening fixtures in Ubuntu-24.04: 11/11 passed.
- Contest regression seed JSON parsed successfully: 9 initial intake records, 2 unmapped Linkareer URLs, 12 later-discussed opportunities and 14 regression scenarios.
- git diff --check passed; only line-ending normalization warnings were reported.

## 5. Next safe actions

1. Keep the official-organizer-site contest discovery enhancement deferred until the contest-module workstream is selected; preserve its backlog and regression seeds.
2. Do not auto-resolve tentative deadlines. When contest work resumes, verify each event against its current official notice, amendments, FAQ and original form.
3. Obtain a genuinely independent human assessor and authorized grant approver before reviewing or activating candidates.
4. Keep D-R004 tasks blocked until a qualified role and exact task-scoped grant exist.
5. Continue deterministic code-only improvements and tests that do not require model inference, new permissions, external contact, payment or submission.
6. Do not run the first Codex model turn until all unresolved security, tool-inventory, billing, egress, reviewer-integrity and release gates have independent evidence and a separate founder decision.

No commit, push, merge, production deployment, model inference or external contest submission was performed as part of this triage.
