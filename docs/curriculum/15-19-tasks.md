# 개발 교본 15~19

검토안. 위치 힌트는 기존 코드 및 신규 제안이며 작업 착수 시 최신 SHA/파일/계약을 재검증한다. 실제 승인 범위를 변경하지 않는다. 모든 신규 task는 PROPOSED. 기존 기능이 이미 충족하면 증거로 매핑하고 중복 구현하지 않는다. [실행 규칙](README.md), [기계 판독 원본](task-plan.json).

## 15. 채용·문서·지원 기록
상위 작업: BP-42 BP-43 BP-44. 상세 설계: [05-CAREER-STUDIO.md](../blueprint/05-CAREER-STUDIO.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-15-01 — 채용 수집 및 기업 dossier
- 선행: CU-04-01, CU-14-01
- 구현 위치/탐색: apps/discord/src/services/job-feed.ts; existing opportunity ledger
- 진행: 공식 API/허용 source, 기업·직무·학력·고졸·인턴·공공기관/자격·공식 revision/마감/문항; eligibility hard gate
- 수용 테스트: IT-16, 공고 정정·withdraw·429·unknown eligibility, no mass apply
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 수동 공식 URL
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-15-02 — 공고↔경험 매칭
- 선행: CU-15-01, CU-14-03
- 구현 위치/탐색: 제안 job_requirement/match; private Career engine
- 진행: must/preferred/role/question vs verified claim, rationale/missing evidence, company-specific strategy, blind rule
- 수용 테스트: 두 synthetic roles, 적합 근거·부족 역량, 허위 경력 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미확인 요건 검토 대기
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-15-03 — 문서 에디터 및 제출 패키지
- 선행: CU-15-02, CU-06-02, CU-06-03, CU-09-01
- 구현 위치/탐색: 기존 Studio/Puck 후보; JSON Resume export; UI-14
- 진행: master→기업별 resume/cover/portfolio, claim refs, 질문 원문/길이, PDF/DOCX/HWPX, immutable submission package
- 수용 테스트: IT-13, NA-01/09, 한글 렌더/블라인드/근거, 두 직무 문서
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 기존 원본 불변; 수정은 새 revision
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-15-04 — 지원 화면·면접·결과
- 선행: CU-15-03, CU-07-04
- 구현 위치/탐색: 13 UI-11/12/15; 12 archive
- 진행: 관심/지원/전형/결과 timeline, 정확한 제출본 확인/회차, 면접 자료·후속 일정, 공식 receipt
- 수용 테스트: NA-01/02/11, UI usability, mock submission; 개인 승인
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 불명확 receipt unknown
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-15-05 — Notion 통합 및 개인 실제 pilot
- 선행: CU-15-04, CU-09-05, CU-07-03
- 구현 위치/탐색: 12 personal roots; Career vault
- 진행: 지원/기업/면접/경험·공모전 Notion projection; mock E2E 후 사용자 지정 실제 지원 별도 승인
- 수용 테스트: NA-12, 실제 문서 bytes, 개인/회사 격리, 결과 확인
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 외부 제출 미승인 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 16. 개인 웹 업무
상위 작업: BP-45. 상세 설계: [06-BROWSER.md](../blueprint/06-BROWSER.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-16-01 — 일반 업무 template
- 선행: CU-07-04, CU-09-01
- 구현 위치/탐색: 제안 personal task catalog
- 진행: 행사/교육/근무 신청 목적·자격·시간/비용·개인정보·공식 링크; allowed action/destination
- 수용 테스트: 3 synthetic forms, 불명확 자격/조건 차단
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실제 지원 의사 확인
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-16-02 — 허용 사이트 adapter
- 선행: CU-16-01, CU-07-03
- 구현 위치/탐색: browser agent/extension
- 진행: 실제 공식 경로/약관 read-only 검증; 쿠팡 등 사용자 지정 근무 조건, no access bypass
- 수용 테스트: read-only approved site, dynamic forms; consent/age/eligibility
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 사이트 미지원 manual
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-16-03 — 승인·접수·기록
- 선행: CU-16-02
- 구현 위치/탐색: submission archive; private task list
- 진행: 승인 exact fields/attachments → submit once → receipt/next schedule; 일반 신청도 history
- 수용 테스트: mock receipt, timeout, duplicate, notification; real only explicit approval
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: uncertain reconcile
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 17. 운영·보안
상위 작업: BP-03 BP-11 BP-25 BP-35. 상세 설계: [02-ARCHITECTURE-DATA.md](../blueprint/02-ARCHITECTURE-DATA.md), [07-TEST-RELEASE.md](../blueprint/07-TEST-RELEASE.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-17-01 — 관측성 및 알림
- 선행: CU-01-03, CU-02-03
- 구현 위치/탐색: existing operations/queue; 13 UI-08
- 진행: latency/traffic/errors/saturation, source health, worker heartbeat, sync lag, approval wait, costs, redacted logs
- 수용 테스트: fault injection, no secrets, 0 vs failed; initial SLO baseline
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: alert not auto fix
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-17-02 — 백업·복구
- 선행: CU-01-02, CU-01-04
- 구현 위치/탐색: 기존 scripts/recovery.mjs; GO-LIVE.md
- 진행: synthetic backup/checksum/restore to isolated DB; blob completeness, cursor/event replay no external effect
- 수용 테스트: restore FK/integrity, revoke grants, old lease rejection; RTO 실측
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 운영 overwrite 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-17-03 — 위협 모델·운영 게이트
- 선행: CU-17-01, CU-17-02
- 구현 위치/탐색: existing AGENTS/GO-LIVE; 07
- 진행: tenant/role/tool/secret/prompt injection, storage ACL, backup privacy, dependency license, release manifest
- 수용 테스트: cross-tenant/expired token/egress/old digest deny; kill switch
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: block critical defects
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-17-04 — 장애 runbook·실제 운영 검증
- 선행: CU-17-03, CU-03-04
- 구현 위치/탐색: docs/curriculum/runbooks.md; existing PROGRESS
- 진행: source failure/worker crash/Notion drift/unknown submission 대응; 운영 approved SHA 확인 및 독립 회고
- 수용 테스트: staging drill, actual logs and recovery time, rollback proof
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 운영 접근/배포 미승인 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 18. 자체 기술 R&D
상위 작업: BP-00 BP-23 BP-45. 상세 설계: [09-TOOL-ADOPTION.md](../blueprint/09-TOOL-ADOPTION.md), [11-INTEGRATION-PROOFS.md](../blueprint/11-INTEGRATION-PROOFS.md), [14-PRACTICE-RESEARCH.md](../blueprint/14-PRACTICE-RESEARCH.md).

### CU-18-01 — 반복 실패→개선 backlog
- 선행: CU-17-01, CU-08-04
- 구현 위치/탐색: knowledge/incident ledger; ADR
- 진행: manual steps, failure frequency/cause/impact, alternatives, evidence; measurable objective
- 수용 테스트: 반복 오류와 단발 실패 구분; evidence linked
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 자료 부족 research
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-18-02 — 오픈소스/공식 기술 비교
- 선행: CU-18-01
- 구현 위치/탐색: 09 adoption registry; 11 IT cases
- 진행: version/SHA/license/transitive/security/actual cost/permission check; same fixture A/B PoC
- 수용 테스트: pinned tool, real output, fail/blocked distinct
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: unapproved license no install
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-18-03 — 최소 자체 도구
- 선행: CU-18-02
- 구현 위치/탐색: proposed adapter/bridge/plugin; existing code first
- 진행: 부족 capability only; contract, scoped operations, tests, integration+rollback; avoid full fork
- 수용 테스트: 실패 fixture 해결/기존 regression/독립 review
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 외부 권한 확장 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-18-04 — 검증된 개선 반영
- 선행: CU-18-03, CU-17-03
- 구현 위치/탐색: existing feature ledger; release gate
- 진행: 실측 improvement/manual intervention comparison, approval, docs/test/rollback, monitor
- 수용 테스트: 실제 quality/reliability improvement; no hidden dependencies
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: revert if regression
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 19. 최종 통합 검증
상위 작업: BP-15 BP-25 BP-35 BP-44 BP-45. 상세 설계: [07-TEST-RELEASE.md](../blueprint/07-TEST-RELEASE.md), [11-INTEGRATION-PROOFS.md](../blueprint/11-INTEGRATION-PROOFS.md), [13-SCREEN-SPEC.md](../blueprint/13-SCREEN-SPEC.md).

### CU-19-01 — 전체 기능 traceability
- 선행: CU-08-01, CU-09-06, CU-12-04, CU-13-04, CU-15-04, CU-16-03, CU-17-03
- 구현 위치/탐색: existing feature-list; curriculum/task-plan.json
- 진행: req→task→test→artifact→review→deployment; report L0~L5, unresolved/blocked, privacy
- 수용 테스트: 모든 활성 요구 evidence 또는 명시 NOT_RUN/BLOCKED; 문서 점수와 제품 구분
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미확인 완료 취소 제안
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-19-02 — 독립 품질/UX 검증
- 선행: CU-19-01, CU-10-07
- 구현 위치/탐색: 03 holdout; 13 UX; 07
- 진행: 공모전 blind quality, 디자인 사용자 과제, 코드/문서 truth, 외주 고객 flow, 채용 archive; no cherry-pick
- 수용 테스트: 실제 결과와 비용/개입/성공/최저 품질, critical 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 새 결함 regression
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-19-03 — 실환경 수직 pilot
- 선행: CU-19-02, CU-08-03, CU-13-05, CU-15-05, CU-17-04
- 구현 위치/탐색: existing approval/GO-LIVE; 07
- 진행: 승인된 실제 공모전/외주/개인 지원/일반 신청 각각 별도 evidence; 실제 결과/승인/비용/개인정보
- 수용 테스트: L5 성공은 실제 receipt/납품 확인; blocked를 PASS 금지
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 외부 승인 불가시 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-19-04 — 출시 및 다음 목표
- 선행: CU-19-03
- 구현 위치/탐색: README; AGENTS; feature-list; PROGRESS
- 진행: 조율자 evidence 기반 상태 갱신, 문서 권위 정합, 배포/rollback 승인, 다음 R&D backlog
- 수용 테스트: founder review, active scope, release SHA, verified evidence
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미충족 gate release 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.
