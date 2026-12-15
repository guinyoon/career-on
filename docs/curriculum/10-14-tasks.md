# 개발 교본 10~14

검토안. 위치 힌트는 기존 코드 및 신규 제안이며 작업 착수 시 최신 SHA/파일/계약을 재검증한다. 실제 승인 범위를 변경하지 않는다. 모든 신규 task는 PROPOSED. 기존 기능이 이미 충족하면 증거로 매핑하고 중복 구현하지 않는다. [실행 규칙](README.md), [기계 판독 원본](task-plan.json).

## 10. Figma 디자인 엔진
상위 작업: BP-21 BP-22 BP-23. 상세 설계: [10-DESIGN-ENGINE-ACCEPTANCE.md](../blueprint/10-DESIGN-ENGINE-ACCEPTANCE.md), [13-SCREEN-SPEC.md](../blueprint/13-SCREEN-SPEC.md).

### CU-10-01 — 실제 페이지 inventory/스캐너
- 선행: CU-00-04, CU-07-01
- 구현 위치/탐색: web/; apps/discord/src/services/figma.ts; 제안 scanner
- 진행: 기존 route/component/CSS/DOM/accessible structure 390/768/1440, 합성 fixture; 원본保존
- 수용 테스트: DS-01, 실제 screenshot+tree, 개인정보 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 접근 불가 route 별도
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-02 — 사용자 흐름과 디자인 brief
- 선행: CU-10-01
- 구현 위치/탐색: 13 screen spec; Figma sandbox 계획
- 진행: 사용자 과제 5개, 두 wireframe 대안, 정보위계/콘텐츠/반응형·상태 선택, 사용자 검증
- 수용 테스트: DS-02, UX-01/02, 선택 근거와 수정
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 사용성 실패 재설계
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-03 — DesignSpec/토큰 컴파일러
- 선행: CU-10-02, CU-01-01
- 구현 위치/탐색: 제안 DesignSpec schema/tokens.json; Style Dictionary 후보
- 진행: semantic token/alias/type/state/reference, CSS/TS 변환, stable IDs, schema invalid fixture
- 수용 테스트: IT-06, wrong alias/type/cycle; deterministic output
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 작은 자체 compiler 필요시
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-04 — native Figma capability probe
- 선행: CU-10-03
- 구현 위치/탐색: 공식 remote MCP; Figma Plugin API fallback
- 진행: 승인된 sandbox에서 create native frame/variable/component/reopen/modify, actual client/seat/cost; code-to-canvas 별도
- 수용 테스트: IT-04/05, editable nodes; 캡처만 PASS 아님
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 권한 부족 BLOCKED 또는 bounded plugin PoC
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-05 — 컴포넌트·레이아웃 구현
- 선행: CU-10-04
- 구현 위치/탐색: 제안 Figma writer/bridge; 10 DS-03~08
- 진행: variables/styles→Auto Layout→Variants→instances→390/768/1440 frames; stable node binding, idempotent upsert
- 수용 테스트: DS-03/04/05/08/12; main component 변경 instance 전파, duplicate 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 부분 생성 reconcile; 무제한 JS 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-06 — 프로토타입·코드 매핑
- 선행: CU-10-05
- 구현 위치/탐색: 10 component mapper; code component/story paths
- 진행: 실제 prototype 연결(지원 범위), token→CSS/node→component mapping, sync preview, 승인된 방향 변경
- 수용 테스트: DS-06/07; conflict·revoke, stable IDs
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미지원 기능 명시; 자동 덮어쓰기 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-10-07 — 디자인 QA 및 실제 웹 비교
- 선행: CU-10-06, CU-11-02
- 구현 위치/탐색: Playwright; Storybook 조건부; 13 UX
- 진행: 동일 fixture/font/viewport render, screenshot diff+keyboard+contrast+overflow, 독립 visual review
- 수용 테스트: DS-09/10/11, UX-05, 5개 사용자 과제; 실제 기능 동작
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 원인 node/component만 수정, 기준 낮추지 않음
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 11. 개발 엔진
상위 작업: BP-24 BP-25. 상세 설계: [04-DESIGN-DEV-OUTSOURCE.md](../blueprint/04-DESIGN-DEV-OUTSOURCE.md), [10-DESIGN-ENGINE-ACCEPTANCE.md](../blueprint/10-DESIGN-ENGINE-ACCEPTANCE.md).

### CU-11-01 — 명세→작업·GitHub adapter
- 선행: CU-01-04, CU-02-03
- 구현 위치/탐색: apps/discord/src/services/project-github*; 기존 P4-B/F-18
- 진행: requirement/revision/acceptance/owns/deps→Issue/task; repo allowlist, App scope/PR draft
- 수용 테스트: IT-08, 잘못된 repo/payload digest/permission 거부
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 권한 미확인 draft only
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-11-02 — 격리 구현 및 UI 기능
- 선행: CU-11-01, CU-10-03
- 구현 위치/탐색: 기존 scoped workspace; web/; approved project repo
- 진행: worktree+OS sandbox/secret/egress, small diff; 승인 design component/route 구현, 실제 user interactions
- 수용 테스트: PR diff, CI, keyboard/responsive/normal/error tests; owns 충돌 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실패 task 중지, 기존 branch 보존
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-11-03 — 독립 코드·보안 리뷰
- 선행: CU-11-02
- 구현 위치/탐색: existing project-github review/actions; CI
- 진행: 요건 추적, 테스트/성능/보안/접근성/유지보수, 증거 위치와 fix condition; 재검수
- 수용 테스트: 새 diff 승인 무효, reviewer != author, 실패 CI merge 금지
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: finding open→수정
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-11-04 — preview/배포/복구
- 선행: CU-11-03, CU-10-07
- 구현 위치/탐색: 기존 release scripts; GitHub environments; 07
- 진행: preview build→UAT→승인 SHA→health/rollback; DB migration separate; plan 제한 시 기존 approval gate
- 수용 테스트: 실제 preview screenshot/기능, rollout 실패 recovery, production 효과 0 in staging
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: rollback 및 incident 기록
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 12. 회사 홈페이지
상위 작업: BP-30. 상세 설계: [13-SCREEN-SPEC.md](../blueprint/13-SCREEN-SPEC.md), [04-DESIGN-DEV-OUTSOURCE.md](../blueprint/04-DESIGN-DEV-OUTSOURCE.md).

### CU-12-01 — 브랜드·콘텐츠·화면 기획
- 선행: CU-10-02, CU-09-02
- 구현 위치/탐색: 13 UI-19/20/21; Notion PRD
- 진행: 공개 서비스/실제 허가된 사례/문의·FAQ; 고객 가치·브랜드·copy·user flow; Figma native design
- 수용 테스트: 실제 사용자 과제, 공개 권한, 허위 성과 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 콘텐츠 승인 대기
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-12-02 — 공개 웹 및 문의
- 선행: CU-12-01, CU-10-05, CU-11-02
- 구현 위치/탐색: 제안 public site (existing web 조사 후 경로 결정)
- 진행: 반응형 홈페이지/문의/validation/attachment limits/consent/spam protection; no internal data
- 수용 테스트: 실제 browser form submit synthetic, accessibility, no data leak
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 공개 게시 별도 승인
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-12-03 — 고객 인증·포털
- 선행: CU-12-02, CU-01-04
- 구현 위치/탐색: 제안 customer portal / client routes
- 진행: customer tenant auth, project ownership, progress/approved design/doc links; no personal vault
- 수용 테스트: 두 synthetic customer cross-access negative; sessions revoke
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: isolate failed tenant
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-12-04 — 홈페이지 E2E
- 선행: CU-12-03, CU-11-04, CU-10-07
- 구현 위치/탐색: UI-19~21; 07
- 진행: Notion PRD→Figma editable→GitHub PR→preview→문의→portal; 독립 QA
- 수용 테스트: DS-13/IT-17, actual screen and code, customer usability
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 결함 단계 수정; 공개 배포 승인
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 13. 외주 상담·납품
상위 작업: BP-31 BP-32 BP-33 BP-34 BP-35. 상세 설계: [04-DESIGN-DEV-OUTSOURCE.md](../blueprint/04-DESIGN-DEV-OUTSOURCE.md).

### CU-13-01 — 고객 상담·identity
- 선행: CU-12-03, CU-03-01
- 구현 위치/탐색: 기존 Discord.js; 제안 web/customer adapter
- 진행: AI 고지, customer consent/verified channel binding, inbox, attachment isolation, human handoff
- 수용 테스트: IT-14, duplicate message, unrelated customer, injection
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 민감 문의 사람 이관
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-13-02 — 카카오 공식 스킬 PoC
- 선행: CU-13-01
- 구현 위치/탐색: Kakao official channel/skill; 제안 adapter
- 진행: 승인 test channel, request validation, async queue/callback 지원 확인, timeout/rate limit
- 수용 테스트: IT-15, callback/짧은 응답, no private account automation
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 웹/Discord 유지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-13-03 — 요구사항·견적/계약
- 선행: CU-13-01, CU-09-02
- 구현 위치/탐색: 제안 ScopeRevision/Quote/ChangeRequest; Notion PRD
- 진행: 요구 질문→범위/제외/acceptance/추정시간·비용·리스크→two review→founder/customer version agreement
- 수용 테스트: 가격·일정 임의 확정 0; scope change requires reapproval
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 불명확 요구 재질문
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-13-04 — 개발·고객 수락·납품
- 선행: CU-13-03, CU-12-04, CU-11-04
- 구현 위치/탐색: 기존 dev flow; 제안 Delivery manifest
- 진행: scope→Notion/Figma/GitHub→preview→customer feedback/revision→approved artifact/release/doc delivery
- 수용 테스트: synthetic customer full flow, version-linked acceptance, rollback
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미수락 delivery pending
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-13-05 — 유지보수·사업 운영
- 선행: CU-13-04, CU-17-03
- 구현 위치/탐색: 기존 finance/work ledger; support ticket
- 진행: 지원 SLA/비용/실제 계약·정산 증거, incident 및 change request; 사업·법적 조건 별도 검토
- 수용 테스트: mock invoice/support, 실제 pilot 승인 및 검수
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실계약/결제 미승인 BLOCKED
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 14. 개인 경력 데이터
상위 작업: BP-40 BP-41. 상세 설계: [05-CAREER-STUDIO.md](../blueprint/05-CAREER-STUDIO.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-14-01 — 개인 Studio inventory/격리
- 선행: CU-00-01, CU-01-04
- 구현 위치/탐색: docs/program/PORTFOLIO-STUDIO.md; existing /v1/portfolio/evidence
- 진행: 로컬 비공개 Studio 접근 승인 후 read-only schema/data/editor inventory, reuse ADR, vault path/ACL/export plan
- 수용 테스트: 개인 원본 보존/해시, 회사·고객 접근 0; 미확인 접근 blocked
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 별도 repo 승인 없이 수정 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-14-02 — activity import 및 cursor
- 선행: CU-14-01, CU-01-05
- 구현 위치/탐색: contracts/v1/portfolio-evidence.schema.json; src/portfolio-evidence.mjs
- 진행: 승인 actor mapping; GitHub/Figma/Notion/수상/자격/학습 event import; source cursor/dedup
- 수용 테스트: 동일 event 1건, role/aiAssisted unknown, revoke negative
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: source 미확인 draft
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-14-03 — Experience/Claim/Evidence
- 선행: CU-14-02
- 구현 위치/탐색: 05 logical tables; 제안 private vault migration
- 진행: experience→claim↔evidence M:N, attribution self/team/AI/mixed/unknown, metric basis/method/sample, owner approval
- 수용 테스트: 팀 성과 개인 전환 0, 합성 수치 export 차단, contradicted/stale 처리
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미검증 claim 격리
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-14-04 — 경력 검수 UI·회고
- 선행: CU-14-03, CU-10-02
- 구현 위치/탐색: 13 UI-09/13/17; 기존 Puck inventory
- 진행: 수신함·타임라인·근거 inspector, 검증/수정/권한, daily import & weekly review opt-in
- 수용 테스트: 사용자 역할/수치 검수, private export/delete, keyboard
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 개인 자료 외부 모델 전송 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.
