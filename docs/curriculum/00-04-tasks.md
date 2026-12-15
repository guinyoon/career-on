# 개발 교본 00~04

검토안. 위치 힌트는 기존 코드 및 신규 제안이며 작업 착수 시 최신 SHA/파일/계약을 재검증한다. 실제 승인 범위를 변경하지 않는다. 모든 신규 task는 PROPOSED. 기존 기능이 이미 충족하면 증거로 매핑하고 중복 구현하지 않는다. [실행 규칙](README.md), [기계 판독 원본](task-plan.json).

## 00. 기존 시스템 정비
상위 작업: BP-00 BP-01 BP-02 BP-03. 상세 설계: [01-PRODUCT.md](../blueprint/01-PRODUCT.md), [08-DELIVERY-ROADMAP.md](../blueprint/08-DELIVERY-ROADMAP.md).

### CU-00-01 — 기준선 고정
- 선행: 없음 (읽기 기준선)
- 구현 위치/탐색: README.md; AGENTS.md; docs/program/feature-list.json; git worktree
- 진행: 현재 HEAD/브랜치·미커밋 보존; develop과 blueprint diff 및 실제 승인 범위 확인; 상태별 inventory 작성
- 수용 테스트: 각 기존 기능은 코드/합성/실환경/미확인 분리; 실제 배포 SHA는 확인 불가 시 unknown
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 변경 없이 읽기; 불일치시 조율자 확인
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-00-02 — 문서 권위 정합화
- 선행: CU-00-01
- 구현 위치/탐색: README.md; AGENTS.md; docs/GUINYOON-MAP.md; docs/program/PLAN.md; docs/program/lanes/CODEX.md
- 진행: 승인된 제품 범위와 기존 안전 정책을 분리; 과거 제브리스/Studio 실행 지시 비활성 표기; 링크/작업 ID 연결
- 수용 테스트: 서로 다른 지시를 인용한 테스트 에이전트가 같은 다음 작업 선택; 링크/범위 검증
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 승인 전 변경안만 작성; 기존 정책 보존
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-00-03 — 기존 작업 매핑 및 일정
- 선행: CU-00-01, CU-00-02
- 구현 위치/탐색: docs/program/feature-list.json; docs/curriculum/task-plan.json
- 진행: CU→BP→기존 ID/REQ/owns/depends_on 매핑; done 재검증 필요 표시; 기존 작업을 무조건 재실행하지 않음
- 수용 테스트: 기존 125개 상태 보존; orphan/cycle/owns 충돌 0; 새 작업 활성화는 조율자 승인
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미확인 매핑은 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-00-04 — 격리 테스트 환경
- 선행: CU-00-01
- 구현 위치/탐색: package.json; apps/discord/package.json; scripts/; test/
- 진행: Node/lockfile 확인; clean worktree·temp HOME/DB·fake transport·network deny·synthetic data 준비; baseline 명령 실행
- 수용 테스트: npm run verify / typecheck:discord / test:discord / program:check; 실패·skip 이유 및 SHA 저장
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실행 실패 시 baseline 보고; 운영 env 로딩 차단
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 01. 공통 업무 엔진
상위 작업: BP-01 BP-03 BP-16. 상세 설계: [02-ARCHITECTURE-DATA.md](../blueprint/02-ARCHITECTURE-DATA.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-01-01 — 계약 및 도메인 inventory
- 선행: CU-00-03, CU-00-04
- 구현 위치/탐색: contracts/v1/; src/api-v1/; src/store.mjs
- 진행: 기존 entity·scope·ID·error envelope·migration mapping 작성; 누락만 호환 확장
- 수용 테스트: valid/invalid fixtures, unknown/nullable semantics; v1 기존 소비자 테스트
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 호환 불가시 v2 ADR
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-01-02 — SQLite 영속 원장
- 선행: CU-01-01
- 구현 위치/탐색: src/schema-migration.mjs; src/*-schema.mjs; 제안: archive module
- 진행: FK/tenant composite key, version CAS, uniqueness, immutable artifact metadata, migration plan 작성; 테스트 DB에만 적용
- 수용 테스트: rollback, duplicate, wrong owner, backup restore, 기존 row/hash 보존
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: migration 실패 rollback; 운영 DB 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-01-03 — 이벤트·outbox·멱등
- 선행: CU-01-02
- 구현 위치/탐색: 기존 업무/outbox; 제안: shared projection outbox
- 진행: 상태 전이와 event append 원자화; lease claim/fence; at-least-once consumer dedup, uncertain reconcile
- 수용 테스트: 동일 이벤트 3회/동시 claim/재시작/timeout에서 중복 부작용 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: unknown mutation은 조회 후 수동 이관
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-01-04 — 산출물·승인·권한
- 선행: CU-01-02, CU-01-03
- 구현 위치/탐색: src/portfolio-evidence.mjs; contracts/v1/; 기존 승인 API
- 진행: SHA256 blob, immutable manifest, scoped grant; 승인 대상/digest/version/expiry 결속; readback
- 수용 테스트: 바뀐 파일/권한/다른 tenant/만료 grant 차단; secret scan
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 권한 불일치 fail closed; 버전 새 승인
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-01-05 — 일상 활동 기록 초기화
- 선행: CU-01-03, CU-01-04
- 구현 위치/탐색: src/activity-ledger.mjs; contracts/v1/activity.schema.json; src/portfolio-evidence.mjs
- 진행: GitHub/Figma event cursor, actorRef, AI unknown, source revision 보존; project.completed 후보; 개인 import 기본 비활성
- 수용 테스트: 동일 commit/version dedup; 팀/AI 구분; scope portfolio:read/actor grant negative test
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 증거 부족 unreviewed; 개인정보 전송 차단
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 02. 에이전트 실행 엔진
상위 작업: BP-11 BP-12. 상세 설계: [03-CONTEST-AND-BOTS.md](../blueprint/03-CONTEST-AND-BOTS.md), [07-TEST-RELEASE.md](../blueprint/07-TEST-RELEASE.md).

### CU-02-01 — 역할별 실행 capability
- 선행: CU-01-04
- 구현 위치/탐색: apps/discord/src/index.ts; apps/discord/src/guinyoon.ts; role-task ledger
- 진행: 독립 계정/worker identity, provider config/capability, role route 검사; 실제 credential 값 미기록
- 수용 테스트: 두 역할을 fake adapter로 분리, 역할 mismatch 거부, worker status
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 한쪽 미연결 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-02-02 — 작업 계약과 컨텍스트
- 선행: CU-02-01
- 구현 위치/탐색: apps/discord/src/services/codex-workflow-handler.ts; role-task-codex-workflow-router.ts
- 진행: requestKey/role/planVersion/inputDigest/tool scope; 동일 원문 독립 세션; 출력 Zod/JSON 검증
- 수용 테스트: 동일 입력 다른 role result, malformed output, prompt injection fixture
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: schema correction 1회 제안; 전체 기획 재실행 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-02-03 — 시간·비용·재시작
- 선행: CU-02-02, CU-01-03
- 구현 위치/탐색: apps/discord/src/services/project-workflow.ts; worker runtime
- 진행: 기존 timeout/lease/stop/budget 검사; heartbeat, cancel, expired task fence; checkpoint
- 수용 테스트: 강제 restart/late result/429/timeout; old lease settle 거부; stop 뒤 신규 claim 0
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: uncertain 외부 효과 미재실행
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-02-04 — 실제 역할 worker smoke
- 선행: CU-02-03
- 구현 위치/탐색: apps/discord/package.json; 07-TEST-RELEASE.md
- 진행: 승인된 staging에서 양측 provider 실호출 1회씩, role/worker/모델/digest 및 실제 결과 기록
- 수용 테스트: 각 worker 다른 실제 identity; 동일 입력에 별도 결과; 비용/시간 실측
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실계정 미승인시 BLOCKED; mock PASS 별도
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 03. Discord 테스트와 UI
상위 작업: BP-11 BP-03. 상세 설계: [07-TEST-RELEASE.md](../blueprint/07-TEST-RELEASE.md), [03-CONTEST-AND-BOTS.md](../blueprint/03-CONTEST-AND-BOTS.md).

### CU-03-01 — 명령 카탈로그 및 등록 가드
- 선행: CU-00-04, CU-02-01
- 구현 위치/탐색: apps/discord/src/register-commands.ts; register-guinyoon-command.ts; config.ts
- 진행: 기존 global 등록 동작 확인; 제안 staging-only guild 등록 스크립트와 allowlist/dry-run; 운영 token 불가
- 수용 테스트: 테스트 앱/길드만 변경; global/운영 API 호출 0; 명령 diff 출력
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 등록 대상 불일치 즉시 중단
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-03-02 — 프로젝트 UI·권한
- 선행: CU-03-01, CU-01-04
- 구현 위치/탐색: apps/discord/src/services/project-workflow*; tests/project-workflow-discord-controls.test.ts
- 진행: 카드/버튼 version binding·프로젝트 채널 멱등, 긴 의견 chunk + artifact, 실제 bot author
- 수용 테스트: DC-03/07; 두 번 클릭 1 workflow, 다른 guild/actor/stale 버튼 거부
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 채널 권한/메시지 실패 reconcile
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-03-03 — staging synthetic intake
- 선행: CU-03-02, CU-02-03
- 구현 위치/탐색: apps/discord/src/services/contest-feed.ts; 제안 test harness
- 진행: 공식 합성 공고/양식/수집 429 fixture→카드→양 worker→승인; production fixture route fail closed
- 수용 테스트: DC-02/04/05/06/09/10/11; fake와 실제 role 구분
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실제 신규 공고 없어도 테스트 가능; 운영 사용 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-03-04 — 실제 길드 통합 테스트
- 선행: CU-03-03, CU-02-04
- 구현 위치/탐색: 07-TEST-RELEASE.md; docs/curriculum/runbooks.md
- 진행: 승인된 테스트 앱 2개·guild·별도 DB; DC-01~12 실행; message/role/task/digest/exit 기록
- 수용 테스트: 실제 author 2개, 동작·stop/restart·중복/권한 검증, 테스트 증거
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 실환경 접근 없음 BLOCKED; mock으로 승격 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 04. 조사와 기획
상위 작업: BP-10 BP-12. 상세 설계: [03-CONTEST-AND-BOTS.md](../blueprint/03-CONTEST-AND-BOTS.md), [14-PRACTICE-RESEARCH.md](../blueprint/14-PRACTICE-RESEARCH.md).

### CU-04-01 — 공고 원천 및 건강 상태
- 선행: CU-01-01, CU-03-03
- 구현 위치/탐색: apps/discord/src/services/contest-feed.ts; contest-source-health tests
- 진행: 공식/허용 source adapter, revised/dedup, source circuit, deadline precision, 0 vs failed 구분
- 수용 테스트: 429/500/timeout/정정/마감 fixture; 기존 source-health 회귀
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 차단 우회 금지; 출처 unavailable
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-04-02 — 공식 자료 dossier
- 선행: CU-04-01, CU-02-02
- 구현 위치/탐색: apps/discord/src/services/contest-research-outbox.ts; contest-planning*
- 진행: 공식 요강/정정/Q&A/서식/AI 규칙/자격/심사표의 locator·시점·digest; claim과 evidence 분리
- 수용 테스트: 누락/충돌/허위 링크 차단, official rubric unknown 보존
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: source unavailable→확인 필요
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-04-03 — 독립 후보 및 선택
- 선행: CU-04-02
- 구현 위치/탐색: apps/discord/src/services/project-workflow-planning.ts; docs/CONTEST-PLANNING-KNOWLEDGE.md
- 진행: 각 role 별도 조사 및 3개 상이 원리, 비AI 포함; 사용자/운영/비용/데이터 반증, 선정/폐기 기록
- 수용 테스트: 합성 3개 후보, 중복 기존 사업/운영 불가 후보 탈락; C2/C3
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 후보 전제 붕괴시 교체
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-04-04 — 기획 품질 평가
- 선행: CU-04-03
- 구현 위치/탐색: 기존 planning tests; docs/curriculum/prompt-contracts.md
- 진행: 공식 rubric+내부 기준 분리, blind holdout 및 golden, claim/source 검증; 가정과 실측 구분
- 수용 테스트: 미확인 필수 조건·허위 수치·근거 없는 주장 차단; 독립 평가 결과
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 점수만으로 PASS 금지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.
