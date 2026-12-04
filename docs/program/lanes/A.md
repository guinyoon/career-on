# Codex A — 핵심 흐름 담당 (D25)

> **이력 문서 (D28, 2026-12-04).** 현재 기준은 [CODEX.md](CODEX.md)와 [../PLAN.md](../PLAN.md)다. 아래 §8 기록은 지난 상태를 참고할 때 쓴다.


이 문서는 이전 대화를 기억하지 못해도 바로 일을 시작할 수 있게 썼다. Codex B와는 독립적으로 일한다. 공통 규칙은 [README.md](README.md)에 있다. 2026-12-03 PM(Claude) 작성.

## 0. 너는 누구인가

- 제품: 메인 제품은 **제브리스**다. 학생이 공모전·장학금을 찾고 준비하도록 돕는 개인 비서다.
  - 구인윤은 백엔드다.
  - 이설은 공고 수집과 Discord를 맡으며, 지금은 구인윤 `apps/discord`에 들어 있다.
- 목표는 **P5-A**다. 장학금 1건과 SW 대회 1건이 아래 흐름을 끝까지 통과해야 한다.
  1. 제브리스 알림함에서 공고를 본다.
  2. 준비를 요청한다 (P2-H).
  3. 기획안을 비교한다 (P3-B).
  4. 승인한다. 이때 개발 업무가 정확히 1개 생겨야 한다 (P3-C).
  5. Discord 알림을 보낸다.
- 너는 1~4와 P5-A 검수를 맡는다. 5번 Discord 발송(X-1)은 Codex B가 만든다. 기다리지 말고, B의 기능이 `develop`에 들어오면 그때 연결한다.

## 1. 시작할 때 읽을 것 (이 순서로)

1. 이 문서 전체와 [README.md](README.md) (소유 범위, 통합·push 절차)
2. [B.md](B.md) §8: 상대가 최근에 한 일과 "상대에게"로 남긴 메모
3. 구인윤 `AGENTS.md`의 "세션 분담" 절, 제브리스 `AGENTS.md` 전체 (Java Servlet/JSP 규칙, 배포 가드)
4. `docs/program/HANDOVER.md`: §2 결정(D1~D25), §6 승인 범위. §4.1은 2026-12-03 시점 기록이므로 참고만 한다.
5. `docs/program/WORKFLOW.md` §6 완료의 정의, §7 증거와 보고, `docs/program/PRACTICE.md`
6. 작업할 항목의 `docs/program/feature-list.json` (acceptance, owns, risk)
7. 필요할 때 읽는다: `API.md`(`/v1`), `FLOWS.md`, `ROADMAP.md` 맨 위 "제품 방향"

## 2. 네 범위

- 담당 ID: P2-H, P3-A, P3-B, P3-C, P5-A. P5-A가 끝나면 S0-02·S0-03·S0-04·S0-05, S0-11, S0-12, P3-D, P3-E, F-10, S0-18도 맡는다.
- 소유 코드: 제브리스 저장소 전체. 구인윤 쪽은 README §1 표의 A 열이다.
- 작업 폴더: `.worktrees/career-on-P2-H`, `.worktrees/career-on-P3-C`, `.worktrees/jebris-P2-H`. 새 작업은 README §2 절차대로 만든다.

## 3. 할 일 순서

### 3.1 정리

- **로컬 develop 동기화**
  - 기준 worktree의 로컬 `develop`이 원격보다 앞서 있다.
    - 구인윤 `career-on-codex`: PM 문서 커밋들 (`git log origin/develop..develop`으로 확인)
    - 제브리스 `jebris`: `ab5ecbc` P4-C와 AGENTS 문서 커밋들
  - 각 폴더에서 `git pull --rebase origin develop`을 실행한 뒤 push한다. push는 승인이 필요하다.
  - 이후 이 두 폴더에는 직접 커밋하지 않는다 (README §2).
- **브랜치 삭제** (모두 develop에 통합되었고 worktree는 제거됨)
  - 구인윤 `feat/P4-A-aihub-adapter`, `feat/P4-C-ai-usage`, `feat/P3-A-proposal-drafts`
    - P3-A는 `src/proposal-drafts.mjs`가 P2-H와 같다. PM이 확인했다.
  - 제브리스 `feat/P4-C-ai-usage`
- **판단 후 정리:** `keep/prep-integration-check`(`6e01782`, preparation ledger 격리 수정). P2-H에 같은 수정이 있으면 지운다.

### 3.2 P2-H 준비 요청 (risk:external-effect)

- 구인윤 `.worktrees/career-on-P2-H` · `feat/P2-H-preparation-api` `8378563`
  - develop보다 6커밋 뒤처져 있다.
  - rebase하면 `router.mjs`·`server.mjs`에서 충돌이 난다. develop에 이미 들어간 AI 사용량·ICS 연결 줄은 그대로 두고, P2-H의 연결 줄을 더한다.
- 제브리스 `feat/P2-H-preparation-client` `9a9ae7d`
- README §2 절차로 통합한다. 창업자 확인 → push 순서다.
- 남는 일: WorkStore 업무 생성, 승인된 공고 공급, Tomcat 실연동. P5-A 전에 해결한다.

### 3.3 P3-C 승인 멱등·버전 검증

- `.worktrees/career-on-P3-C`에 **미커밋 작업이 있다** (2026-12-03 확인).
  - 새 파일: `src/decision-ledger.mjs`, `test/api-v1-decisions.test.mjs`
  - 수정: `preparation.mjs`, `errors.mjs`, `proposal-drafts.mjs`, `API.md`
  - 먼저 읽고 커밋한 뒤 이어서 한다.
- `.worktrees/jebris-P2-H`(`feat/P3-C-decision-client`)에도 미커밋 작업이 있다: Servlet, `PreparationClient`, `inbox.js`.
  - 이 브랜치는 P2-H 클라이언트 → P3-B → P3-C 순서로 쌓여 있다. P2-H를 통합한 뒤 rebase한다.
- acceptance (모두 충족해야 한다)
  - A 보완이나 B 거절 → 개발 업무 0개
  - A 새 버전 승인 → 개발 업무 정확히 1개
  - 다른 사용자, 잘못된 버전, 재전송 → 거부 또는 멱등

### 3.4 P3-B 기획안 비교 화면 (제브리스 `feat/P3-B-proposal-comparison` `a1968be`)

- Tomcat 실화면을 확인한다.
- 실제 카메라·마이크 확인은 창업자에게 요청한다.

### 3.5 P5-A 통합 검수

1. 합성 fixture로 흐름 전 구간을 통과시킨다.
2. 그다음 공개 원문으로 통과시킨다.

- 장애, 재시작, 중복, 권한 시나리오를 포함한다.
- Discord 알림 구간은 B의 X-1이 `develop`에 있을 때 연결한다. 없으면 나머지 구간을 먼저 통과시키고, §8에 "X-1 들어오면 연결"이라고 적는다.

### 3.6 P5-A 뒤 (A.md §8에 "P5-A 통과"가 기록되면 동결 해제)

위에서부터 순서대로 한다. 의존 작업이 아직 `develop`에 없으면 그 항목은 건너뛰고 나중에 돌아온다.

| 순서 | 작업 | 의존 | risk |
|---|---|---|---|
| 1 | P3-D 장학금·연습 트랙과 트랙별 게이트 | P3-A | — |
| 2 | P3-E 공모전 프로토타입 ↔ 개발 프로젝트 연결 | P3-A | — |
| 3 | F-10 심사 기준 자가 점검 | P3-A, B의 F-10b | — |
| 4 | P1-H 공식 첨부 수집·SSRF 방어 | — | security |
| 5 | S0-18 제브리스 포크·upstream 동기화 세팅 | — | — |
| 6 | S0-02·S0-03·S0-04·S0-05, S0-11, S0-12 문서 검수 (현재 코드와 맞추기) | — | — |
| 7 | P2-F2 대화 기록 일정 제목 최소화 (실호출 검증은 승인 뒤) | — | privacy, ai-call |
| 8 | P2-E Web Push/PWA | — | external-effect, privacy |
| 9 | P4-B 승인 업무 격리 실행 (ADR-010 차단 해제는 창업자 결정) | P3-C | ai-call, security |
| 10 | X-6 VS Code 확장 (X-3 MCP 재사용) | — | — |
| 11 | F-15 공고 포스터 촬영 → 후보 접수 | — | privacy, ai-call |
| 12 | F-14 통합 질의 | B의 F-1 | — |
| 13 | F-8 나이스 학사일정 (막힘, 외부 연동 결정 필요) | — | external-effect |
| D26-1 | F-18a 승인 프로젝트 생성 이벤트 계약 | P3-C | — |
| D26-2 | F-19 기능별 오픈소스 부품 선정·공고 규정 대조 (AI 0회) | P3-A, F-18a | — |
| D26-3 | F-20 개발 커리큘럼 → 승인 업무 하위 단계 | P3-C, F-18a | — |
| D27-1 | PS-I1 Studio 경계 계약 v1 (`portfolio-evidence`, `experience-candidate`, Studio 도구 응답) + fixture. `PORTFOLIO-STUDIO.md` §4 | — | — |
| D27-2 | PS-I3 `GET /v1/opportunities` 목록 + 공식 원문 스냅숏 참조. MCP·CLI "공고 목록 미제공"도 채움 | — | — |
| D27-3 | PS-I4 `project.completed` 이벤트 (공모전 프로젝트 완료 → Studio 경험 후보) | PS-I1 | — |
| D27-4 | PS-I5 제브리스 확장 "포트폴리오" (기본 비활성, Studio 도구 API 호출). C 로그의 PS-M1 진행 확인 후 | PS-I1, C의 PS-M1 | privacy |

**막혔을 때 (승인·결정·실기기 확인 대기)**

- 멈추지 않는다.
- 자기 §8에 "창업자 대기: <무엇을, 왜>"를 적는다.
- 표에서 다음 항목으로 넘어간다.
- 진행 중 브랜치 2개 제한에는 대기 항목도 포함된다. 대기가 2개 쌓이면 새 항목을 시작하지 않는다. 대신 이미 진행 중인 작업의 테스트·문서·리뷰를 보강한다.

**끝**

- 표가 모두 끝나면 §8에 "레인 완료"를 적고 멈춘다.
- 표에 없는 새 기능은 만들지 않는다. 필요해 보이면 §8에 [제안]으로만 적는다.

## 4. 진행 방식

- 진행 중인 브랜치는 2개까지다.
- 하나를 `develop`에 올린 뒤 다음을 시작한다.

## 5. 명령

- **구인윤:** `npm run verify`
  - 2026-12-03 기준선: 921개 중 909 통과, 0 실패, 12 건너뜀. MCP 24/24, CLI 34/34.
  - 직접 다시 측정한 수치만 보고한다.
- **feature-list 검사:** `node scripts/check-feature-list.mjs`
  - `risk`는 비어 있지 않은 배열이어야 한다. 없으면 키를 빼고, 빈 배열로 두지 않는다.
  - risk 항목을 done으로 바꾸려면 `evidence.founderConfirmed`가 필요하다.
- **제브리스:**
  ```
  JEBRIS_REQUIRE_NODE=1 JEBRIS_CONTRACTS_DIR='C:\Users\user\Documents\GUINYOON\career-on-codex\contracts\v1' bash tools/run-tests.sh --fetch-servlet-api
  ```
  - 경로는 `contracts\v1`까지 적는다.
- **승인과 금지:** README §4, HANDOVER §6을 따른다.

## 8. 진행 기록 (최신이 위, A만 고친다)

형식: `### 날짜 · 작업 ID · develop 커밋` 아래에 한 일, 검증 수치, 남은 일을 적는다. 상대에게 할 말은 "상대에게:" 줄에 적는다.

### 2026-12-04 · F-19·F-20 · 창업자 요청으로 로컬 커밋 후 중단

- 창업자가 "지금 작업 커밋하고 멈춰"라고 지시했다. 현재 변경만 로컬 작업 브랜치에 보존하며 develop 통합·push는 하지 않는다. 기준은 D26 계약 `c3460fa`다.
- 구인윤 `GUINYOON/.worktrees/career-on-F19-F20`의 `feat/F19-F20-planning`: 공개 검색·라이선스/활동/별 규칙·규정 대조·기획안 planningKit, 커리큘럼의 승인 업무 복제, 재시작·영수증 실패 복구와 불변 스냅숏을 구현 중이다. 공고 원장의 submissionRules 보존/규정만 변경된 revision 생성, 기존 만료 공고 422 응답과 검색 대기 시각 단조성 보강까지 포함한다.
- 확인한 검사: 기존 준비·결정·기획·계약 집중 25/25. 부품·커리큘럼·P5-A 회귀 `node --test test/planning-components.test.mjs test/planning-curriculum.test.mjs test/e2e/p5-synthetic-services.test.mjs` 13/13. 공개 검색 실제 GET 1회에서 MIT 후보 react-hook-form/react-hook-form, 별 44933 확인(메타데이터 시각 2026-12-04T01:17:19.872Z), 공식 규정 미확인 상태 needs_review. 인증·쓰기·AI 0회. 최신 전체 verify와 보강 후 최종 독립 재검토는 미완이다.
- 제브리스 `GUINYOON/.worktrees/jebris-D26`의 `feat/D26-planning-client`: PlanningKit 검증/표시·커리큘럼 목록·승인 시 D26 자동 생성 동의 안내·DOM 안전 표시 테스트를 로컬 보존한다. `node src/test/js/planning-kit.cjs` 통과. 중단 요청 시 Git Bash 전체 검사는 진행 중이었으므로 최종 종료 결과를 확인 전 통과로 간주하지 않는다. Tomcat·Oracle 실화면은 미검증이다.
- 중단 정리 중 수신한 제브리스 전체 검사 종료 결과는 1이다. 85 소스 컴파일, 클래스 37 통과·1 실패(`InboxSourceTest`의 Node logic test), 배포 가드 30/30이다. 실패 로그는 `%TEMP%/jebris-D26-client-verify.log`에 보존했고 사용자 중단 지시에 따라 원인 조사·수정은 하지 않았다. 제브리스 로컬 보존 커밋은 `c4864e0`다.
- 재개 시 현재 두 브랜치의 diff·로그를 먼저 확인하고, UI 계약/승인 연결을 재검토한 뒤 전체 검증·독립 검토·feature-list 증거 갱신을 마친다. 아직 F-19·F-20 완료 처리하지 않았다. 외부 자원 생성·발송·운영 DB/SQL·배포·AI Hub·NEIS 호출은 하지 않는다.

### 2026-12-04 · D26 · 신규 배정과 이벤트 인계

- 창업자 결정 D26을 HANDOVER §2, feature-list와 양쪽 레인 작업표·공통 소유 표에 기록한다. F-18(자동 Discord 채널·GitHub 저장소)은 B, F-18a(계약)·F-19(부품 선정)·F-20(커리큘럼)은 A다. B.md는 창업자가 요청한 작업표 행만 추가하며 B의 §8은 수정하지 않는다.
- 상대에게: F-18은 `project.provision_requested` 계약을 사용한다. envelope는 schemaVersion/eventId/sequence/type/subjectRef(kind=task,id=taskId)/occurredAt/payload이며, payload는 schemaVersion=1, taskId, decisionId, proposalId, proposalVersion, proposalDigest, projectName, components, curriculum, consent(policy=D26, grantedByApproval=true, approvedAt), activationPolicy=go-live-required다. `components`는 featureId/repository/license/reason/attribution/sourceUrl/checkedAt/stars/lastPushedAt/ruleReview를, `curriculum`은 단계 id/title과 checklist(id/text) 목록을 승인 digest에 고정한다. `contracts/v1/project-provision-request.schema.json`, `planning-kit.schema.json`, `src/planning-provision.mjs`의 `buildProjectProvisionRequest({workspace, task, sequence})`를 제공한다. sequence는 작업공간별 큐가 발급한다.
- 상대에게: taskId를 외부 자원 생성의 안정된 멱등 기준으로 삼고, 승인된 제안 digest·업무 귀속을 큐에서 다시 검증한다. 본문에 개인 프로필·일정·대화·토큰을 넣지 않는다. 프로젝트명·기획 내용을 포함하므로 기존 공용 이벤트 피드에는 싣지 않고 작업공간별 큐/범위 인증을 적용한다. 외부 성공 뒤 로컬 기록 실패·결과 불명은 외부 자원 확인 전 재생성하지 않는다. 기본 비활성·합성 실행기만 검증하며 실제 채널·저장소 생성은 GO-LIVE 승인 전 금지다.
- 상대에게: 소비 시 `validateProjectProvisionRequest(event)`를 함께 호출한다. schema만으로 표현하지 못하는 업무 ID/승인 시각의 일치, 정규 GitHub URL과 repository 일치, 단계·체크 ID 유일성과 개인정보를 검사한다. 이 함수 통과도 실제 승인/업무 귀속 검증을 대신하지 않는다.
- 이어서 A는 F-18a 계약을 먼저 고정한 뒤 F-19 → F-20을 진행한다. 제출 규정이 없으면 허용으로 추정하지 않고 확인 필요로 표시하며, 공개 검색에는 고정된 기술 기능 키워드만 보내고 개인·프로젝트 원문은 보내지 않는다. 기존 운영 DB·SQL·배포·실제 발송·AI Hub·NEIS 금지는 유지한다.
- F-18a 계약·공유 fixture·이벤트 집중57/57, 최종 `npm run verify` 종료0(1,042개 중1,030통과·실패0·건너뜀12, MCP24/24·CLI34/34). 초기 전체의 event enum/계약 레지스트리 2실패는 새 enum과 유효/무효 fixture를 등록해 수정했다. 제브리스84소스·37/37클래스·배포가드30/30과 독립 검토·URL/교차조건 보강 재검토를 통과했다. DB 스키마 변경과 외부 효과는 없다.

### 2026-12-04 · F-14 · 토큰 없는 공개 GitHub 읽기

- 창업자 허용(2026-12-04)은 공개 저장소 PR·head SHA·CI 상태 GET만이다. `evidence.founderConfirmed=2026-12-04`로 기록한다. 쓰기·코멘트·머지·토큰 사용은 금지이며 AI Hub·NEIS·실제 발송·운영 DB·배포 금지도 유지한다.
- 공개 읽기 어댑터는 고정 api.github.com에 GET만 생성한다. env의 GitHub 토큰·인증 CLI를 사용하지 않고 Authorization/Cookie·리다이렉트·외부 응답 URL을 따라가지 않는다. F-1 source/repo/URL과 사용자/workspace 권한을 확인하고 비동기 조회 뒤 다시 권한·digest를 확인한다. DB 읽기 트랜잭션 밖에서 네트워크를 기다린다. 기존 write API의 동기 멱등 규칙은 유지한다.
- 프로세스 공유 60 GET/시간, 조회당 12 GET·2.3초, 요청당 1.5초 상한이다. GitHub remaining/reset·Retry-After·403/429를 따라 멈추고 반복 제한에는 지수 대기를 적용한다. 같은 요청을 합치되 각 호출자의 시간 상한을 지킨다. 256개 최소 필드 캐시의 신선도는 30초이고 한도·조회 예산 대기 때만 최대 10분의 이전 공개 확인 결과를 시각과 함께 표시한다. 캐시가 없거나 오래됐으면 대기한다. repo 비공개/404는 해당 repo 캐시를 폐기한다.
- PR 작성자·open/closed/merged·head SHA와 그 SHA의 commit status/check-runs, CI 실행 status/conclusion/head SHA만 추출한다. CI만 실패해도 PR 사실은 유지하고 CI를 미확인으로 분리한다. 검사 없음·일부 페이지는 성공으로 추측하지 않는다. PR/CI 시각을 따로 표시하고 음성 세부 안내는 앞 3건임을 밝힌다. 실제 요약 모델은 연결하지 않았다.
- 실제 읽기 검증은 `node --use-system-ca --input-type=module`에서 `createPublicGitHubReader().read(url, {deadline: Date.now()+8000, requests:{left:6}})`와 같은 공개 읽기 경로를 사용했다. 공개 PR 목록 GET 1회 뒤 octocat/Hello-World PR 11849의 open, head `051acf026f1b20724b7aef364a9d572b1b528b54`를 확인했다(어댑터 GET 4회). CI 검사 없음은 unknown으로 표시했고 반복 조회는 추가 GET 0회였다. 공개 guinyoon/career-on 실행 47224449386은 GET 2회로 completed/success, head `691c46c95f1e501ccaeefcc2dc69066006d8da3b`를 확인했다. 실제 합계 GET 7회, 인증·쓰기·AI 호출 0회다. 한도 소진은 실제로 유발하지 않았다.
- 합성 집중 검사는 `node --test test/devlog-github.test.mjs test/devlog.test.mjs test/devlog-api.test.mjs` 23/23이다. 독립 검토에서 CI 부분 실패 시 PR 보존·공유 요청의 호출자 시간 상한·CI 캐시 시각 혼동을 보강했고 재검토를 통과했다. 60/h·캐시·403/429·공개 여부/404·head별 CI·권한/출처 불일치·인증된 읽기 전용 HTTP·개인정보 차단을 검사했다.
- B의 `a9cfddd` 위로 rebase한 최종 `npm run verify` 종료 0. 본체 1,033개 중 1,021 통과·실패 0·건너뜀 12, MCP 24/24, CLI 34/34. 제브리스 README도 조건부 공개 읽기로 맞췄고 Git Bash 전체 검사 종료 0, 84 소스·37/37 클래스·배포 가드 30/30이다. `node scripts/check-feature-list.mjs`, 양쪽 `git diff --check`와 최종 독립 검토를 통과했다.
- `CAREERON_V1_DEVLOG_GITHUB_PUBLIC=true`일 때만 연결하며 기본 비활성이다. 로컬 허용 읽기 검증 외에 운영 설정·활성화·배포는 실행하지 않았다. Tomcat·Oracle 실화면·AI Hub 검증 미완으로 F-14는 in_progress다. 복구는 플래그를 끄고 호환 앱으로 돌아가는 방식이며 기존 데이터는 보존한다.
- 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-F-14-github`와 `.worktrees\jebris-F-14-github`다. 통합 후 archive를 보존하고 정리한다. 상대에게: F-14 실제 공개 읽기의 조건·한도·응답·복구는 API.md §2.2.10과 GO-LIVE §5에 기록했다. §3.6의 F-8 실호출·sql/06 대기와 기존 Tomcat·Oracle 실화면 대기는 유지한다.

### 2026-12-04 · F-14 · F-1 연결 및 합성 검증

- B의 F-1 `a343af1`과 F-3 `13cda81`을 받은 별도 worktree에서 진행했다. 제브리스 devlog의 최근 PR·이번 주 팀 활동·공모전 진행·디자인 변경·남은 업무·CI 기록 6종을 `POST /v1/ext/devlog`에 연결했다. 회원 이름·개인 일정·대화·원 발화 없이 로컬 의도와 명시적 프로젝트 ID만 보낸다. 여러 프로젝트는 후보 ID를 되묻는다.
- 기존 F-1 활동 조회와 업무 조회의 권한 검증을 재사용한다. 사용자 연결에 workspace를 고정하고 두 grant가 같은 범위임을 확인한다. 읽기 전용 POST는 JSON만 읽고 쓰기 영수증이나 멱등 캐시에 사실을 저장하지 않는다. 원장 장애 때 지난 성공·빈 결과로 대신하지 않는다.
- KST 월요일부터 집계하고, PR·CI는 최근 7일을 조회한다. 현재 프로젝트 버전의 단계별 완료 수, 가장 가까운 오늘 이후 업무 마감까지의 미완료·기한 초과·마감 미확인 수를 구분한다. 디자인 확인 상태는 128개 한도 메모리이며 재시작·퇴거 뒤 첫 확인임을 밝힌다. 늦게 접수된 과거 버전도 확인한다. 페이지는 같은 읽기 snapshot에서 모으며 1,000건·60 KiB·음성 1,300자 상한 초과 시 불완전한 전체 수치 대신 실패한다.
- F-1에는 PR 작성자·상태·head SHA와 CI 실패 단계·로그가 없어 unknown으로 답한다. 활동 actorRef를 PR 작성자로 추정하지 않는다. 가짜 동기 포트로만 검증된 head SHA·상태·digest·의도·사용자/프로젝트 범위 캐시와 요약 변조 폐기를 검증했다. 실제 provider·모델·요약 포트는 운영에 연결하지 않았고 기본 AI 0회다. F-14는 `in_progress`를 유지한다.
- 집중 `node --test test/devlog.test.mjs test/devlog-api.test.mjs` 12/12 통과. 혼합 workspace 거부, 1,001건의 무관한 과거 활동, 어순이 바뀐 팀 활동 질문의 개인 일정/모델 경로 진입을 독립 검토에서 찾아 보강했다. 재검토에서 차단 문제 없음을 확인했다. 제브리스 Git Bash 전체 검사 종료 0, 84 소스·클래스 37/37·배포 가드 30/30. 실제 Tomcat 화면은 미검증이다.
- 최종 `npm run verify` 종료 0, 본체 1,020개 중 1,008 통과·실패 0·건너뜀 12, MCP 24/24, CLI 34/34. `node scripts/check-feature-list.mjs`, 양쪽 `git diff --check` 종료 0. 읽기 snapshot 보강 후 독립 재실행 12/12와 최종 재검토도 통과했다.
- 제브리스 연결 커밋은 `62e6015`다. 구인윤과 제브리스의 develop만 상시 승인 범위로 통합하며 main·upstream·PR·운영 활성화는 진행하지 않는다.
- 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-F-14`, `.worktrees\jebris-F-14`다. 기존 운영 DB·Oracle SQL·실제 GitHub/Figma/NEIS/AI Hub 호출·발송·배포·확장 활성화는 수행하지 않았다. 복구는 devlog manifest/연결 비활성화와 이전 호환 앱으로 되돌리는 방식이며 F-1·업무 데이터는 보존한다.
- 상대에게: `CAREERON_V1_DEVLOG_BINDINGS`와 같은 workspace의 활동·업무 grant가 있어야 연결된다(API.md §2.2.10). 실제 PR/CI 원천 자료 제공은 별도 후속이 필요하다. F-3 제브리스 표시 요청은 F-14 작업에 합치지 않았다. §3.6 다음 항목 F-8은 합성 구현이 통합되어 있고 NEIS 키·실호출·sql/06 승인을 기다리는 상태다. 창업자 대기: Tomcat·Oracle 환경에서 제브리스 비교→승인 실화면 확인.

### 2026-12-04 · A 레인 통합 worktree 정리

- 창업자 지시에 따라 A 소유 12개 worktree를 정리했다. 각 HEAD가 해당 저장소 `origin/develop`의 조상인지 `git merge-base --is-ancestor`로 확인하고, `git status --porcelain=v1 --untracked-files=all`이 비었을 때만 일반 `git worktree remove`를 실행했다. 제브리스의 ignored `build/`에는 생성된 class·테스트 JAR만 있었다. 강제 제거·reset·clean은 사용하지 않았다.
- 구인윤 제거 7개: `career-on-F-10`, `career-on-F-12-events`, `career-on-P1-H`, `career-on-P2-approvals`, `career-on-P4-B`, `career-on-S0-doc-audit`, `career-on-X-6`.
- 제브리스 제거 5개: `jebris-F-15`, `jebris-F-8`, `jebris-P2-E`, `jebris-P2-F2`, `jebris-preparation-details`. 제브리스는 기준 `jebris` worktree만 남았다.
- 제거 전 각 브랜치 HEAD를 **각 저장소 로컬** `refs/archive/codex-A/2026-12-04/<기존 브랜치명>`에 보존하고 SHA 일치를 확인한 뒤 브랜치를 `git branch -d`로 삭제했다. 부착 worktree가 없는 통합 브랜치 `feat/P4-B-disabled-adapters`와 제브리스 `feat/P2-F2-history-minimization`도 같은 방식으로 보존·삭제했다. 합계 구인윤 8개·제브리스 6개 브랜치다. refs/archive는 원격에 push하지 않았다.
- 구인윤 보존 SHA: `feat/F-10-judging-self-check=e13e2be`, `feat/F-12-collection-failure-events=c4dd542`, `feat/P1-H-official-attachments=81606cf`, `docs/P2-push-approvals=3dbbc07`, `docs/F-15-F-8-candidates=2e567b3`, `docs/S0-reference-audit=dcec1ca`, `feat/X-6-vscode-status=53a86ff`, `feat/P4-B-disabled-adapters=c300b47`.
- 제브리스 보존 SHA: `feat/F-15-poster-candidates=5ecc766`, `feat/F-8-neis-calendar=3a36527`, `feat/P2-E-web-push=f34e234`, `feat/P2-F2-schedule-title-history=1101bba`, `feat/F-7-F-9-inbox-preparation=d31d052`, `feat/P2-F2-history-minimization=fed21eb`. 복원하려면 해당 저장소에서 `git branch <새-브랜치명> refs/archive/codex-A/2026-12-04/<기존-브랜치명>`을 사용한다.
- `.worktrees`의 로그는 이번 세션에서 직접 만든 사실이 확인되는 `go-live-jebris-review.log`, `go-live-v16-rehearsal.log`, `go-live-verify.log` 3개만 삭제했다. 나머지 41개는 작성 세션을 확정하지 못해 보존했다. 이름이나 기능 ID만으로 소유를 추정하지 않았다.
- B의 worktree·브랜치, 기준 develop·main, 기존 archive는 보존했다. 제브리스 `feat/P3-B-proposal-comparison`은 HEAD가 원격 develop의 조상이 아니어서 삭제하지 않았다. 이는 현재 코드의 P3-B 기능 미통합 판정이 아니라 해당 옛 브랜치의 삭제 근거 부족이다.
- 이번 기록용 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-A-cleanup`이다. 문서 통합 후 이 브랜치도 동일한 archive 규칙으로 보존하고 worktree를 제거한다. 운영 DB·SQL·배포·외부 발송·실호출은 수행하지 않았다.
- 검증: 14개 archive의 commit 존재·develop 포함·기존 브랜치 부재를 재확인했다. 독립 검토에서 archive 이름·SHA, 제거된 12개 폴더, 남은 B 작업·로그 41개와 문서 일치를 확인했다. `npm run verify` 종료 0, 본체 996개 중 984 통과·실패 0·건너뜀 12, MCP 24/24, CLI 34/34. `node scripts/check-feature-list.mjs`, `git diff --check` 종료 0.
- F-1은 원격 develop `604a7bb`에서 아직 todo다. 상대에게: F-1이 원격 develop에 들어오면 F-14를 진행한다. 기존 실환경·활성화 승인 대기는 유지한다.

### 2026-12-04 · 운영 반영 준비 · GO-LIVE

- `docs/program/GO-LIVE.md`에 V16 → sql/05·06 → 배포·운영 명령 등록 → Tomcat·Oracle 실화면 → NEIS 키·실호출·브라우저 구독·푸시·웹훅·AI Hub의 승인 단계, 실제 명령 템플릿, 확인 결과와 복구 범위를 정리했다. 운영 단계는 전부 승인 대기이며 이번 작업은 문서와 합성 검증이다.
- V16 스크립트는 F-12 `c4dd542`에 이미 포함되어 있어 그 구현으로 재리허설했다. `node --test test/migrate-enterprise-data-v16.test.mjs test/schema-migration.test.mjs test/collection-failure-events.test.mjs` 종료 0, 44/44. 기존 행 보존·백업·재실행·거부·롤백과 격리 복구를 확인했다. 운영 DB는 열거나 이전하지 않았다.
- 제브리스 sql/05·06의 키·제약·회원 범위와 DAO·Servlet을 정적으로 대조했다. Oracle DDL은 암묵적으로 커밋하므로 기능 비활성·앱 복구와 데이터 보존을 기본 복구로 적었다. Oracle SQL 실행·실제 잠금·제약 검증은 미확인이다. 기본 bash는 WSL 디스크 경로 오류로 시작에 실패하여 Git Bash를 명시했다. `JEBRIS_REQUIRE_NODE=1`, 공유 `contracts/v1` 경로로 `C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api` 종료 0, 전체 83 소스·클래스 36/36·배포 가드 30/30.
- `npm run verify` 종료 0. 본체 996개 중 984 통과·실패 0·건너뜀 12, MCP 24/24, CLI 34/34. `node scripts/check-feature-list.mjs`, `git diff --check` 종료 0. 독립 문서 검토에서 DB 절대 경로 확인·plan/apply 분리, 업로드 JDBC·배포 가드, 준비 runner 미확정, 봇 시작 부수효과와 개별 활성화 승인을 보강했다.
- 현재 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-GO-LIVE`이며 제브리스 합성 검사는 `.worktrees\jebris-F-8`에서 수행했다. sql/05·06 실행, 운영 DB·배포·register:prod·NEIS·AI Hub 실호출·실제 푸시/웹훅 발송은 수행하지 않았다. 기존 `founderConfirmed=2026-12-03` 승인 날짜는 유지했다.
- 창업자 대기: Tomcat·Oracle 환경에서 제브리스 비교→승인 실화면 확인
- 상대에게: GO-LIVE §3·5에 준비 업무 생성용 운영 runner, F-12 작업공간별 outbox와 실제 worker 시작 명령의 미확정을 적었다. 기본 `node src/server.mjs`에는 `preparationWork`와 웹훅 전송 함수가 없으므로 단순 시작으로 운영 연결 완료 처리하지 않는다. F-1은 원격 develop `b98939e`에서 아직 todo여서 F-14는 들어오면 진행한다.

### 2026-12-03 · F-12 수집 실패 이벤트 · 구인윤 통합 후보

- 실패 후보 배치가 저장되는 트랜잭션에서 collection.failed와 영수증을 함께 기록한다. workspace·producer·observedMs 유일 키의 영수증은 이벤트 보존 삭제 뒤에도 유지된다. 이벤트에는 불투명 ID·해당 작업공간 순번·UTC 관측 시각·빈 최소 payload만 담는다.
- 일반 이벤트 피드에는 실패 이벤트를 기록하지 않는다. `/v1/events?types=collection.failed`는 `event:read`와 `CAREERON_V1_COLLECTION_EVENT_BINDINGS=[{principalId,workspace}]`가 적용된 별도 작업공간 스트림이다. 기존 일반 피드 커서와 혼합하지 않는다.
- 상대에게: B는 `src/events/collection-failures.mjs`의 `CollectionFailureLog(db, workspace)`를 F-12 전용 outbox에 넘길 수 있다. 작업공간마다 outbox DB·커서를 별도로 둔다. `WebhookOutbox`의 기본 설정은 실패를 대기열에 넣고 실제 발송은 차단한다. 실제 실패 배치를 HTTP로 접수한 뒤 같은 이벤트를 조회하는 연결, 원자적 롤백·재접수·재시작·보존 삭제 후 중복 방지를 합성 검증했다.
- 상대에게: Enterprise V16의 3개 테이블이 필요하다. 운영 마이그레이션은 별도 승인 후 `scripts/migrate-enterprise-data-v16.mjs`로 수행한다. 이 작업에서는 임시 합성 DB만 사용했다. 기존 V15 배치의 과거 실패는 자동으로 소급 발행하지 않는다.
- 독립 검토에서 페이지 조회 중 새 기록이 생길 때의 상한 순번 문제를 수정했다. 현재 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-F-12-events`다.
- B의 `6b48d74` 위에서 `npm run verify` 종료 0. 본체 993개 중 981 통과, 실패 0, 건너뜀 12. MCP 24/24, CLI 34/34. 별도 이벤트·복구·명시적 마이그레이션 대상 검사 36/36도 통과했다. ERD는 114개 테이블·117개 외래키로 재생성했다.
- §3.6 다음 F-14는 B의 F-1이 아직 develop에서 todo이므로 대기한다. F-8·F-15·P4-B 등의 실환경 확인·실호출·활성화 금지는 유지한다.

### 2026-12-03 · F-15·F-8 develop push 승인

- 창업자 확인(2026-12-03): F-15 `5ecc766`과 F-8 검증 후보 `26823cc`의 develop push. 통합 rebase 후 F-8은 `3a36527`이다. README와 테스트 진입점의 양쪽 변경을 보존했다.
- 통합 후보에서 공유 계약 디렉터리와 `JEBRIS_REQUIRE_NODE=1`을 지정한 전체 검사 종료 0. 83개 소스 컴파일, 테스트 클래스 36/36, 배포 가드 30/30.
- `evidence.founderConfirmed=2026-12-03`으로 기록한다. 실기기·실환경 검증 미완으로 두 항목은 `in_progress`를 유지한다.
- `sql/06` 실행, NEIS·AI Hub 실호출은 금지다. 창업자가 키를 env에 넣은 후 별도 지시할 때까지 실제 NEIS 호출을 하지 않는다.
- F-14는 원격 develop에 F-1이 아직 todo이므로 대기한다. 나머지 §3.6 항목의 실환경 검증·활성화 대기도 유지한다.

### 2026-12-03 · F-15·F-8 합성 후보 · 제브리스 로컬

- P4-B는 `c300b47`로 develop에 반영됐고 CI가 통과했다. `founderConfirmed=2026-12-03`, `in_progress`를 유지한다. 실제 Codex·Claude 호출과 활성화는 금지다.
- F-15 `5ecc766`: 사진을 기기에서 QR·인쇄 URL로 읽고, 검토된 호스트의 HTTPS 링크만 후보로 접수한다. 감지기가 없는 기기는 URL을 직접 입력한다. AI 인식은 비활성이다. 감지기·전송 대역 합성 검사와 전체 클래스 35/35, 배포 가드 30/30 통과. 실제 사진 디코딩·감지기 인식률은 미검증이다.
- F-8 `26823cc`: 창업자 연동 승인(2026-12-03)을 반영했다. 키가 없으면 꺼지고, 학교는 회원이 켤 때만 저장·끌 때 삭제한다. 시험일에는 일상 브리핑만 보류한다. 조회 대기 중에도 중요·긴급 알림은 처리하고, 메인·전용 브리핑 화면은 nextCheckAt에 다시 조회하며 중요 알림을 표시한다. 합성 파서·브리핑 및 전체 클래스 35/35, 배포 가드 30/30, 화면 재확인 대역 검사와 독립 재검토를 통과했다.
- 창업자 대기: F-15·F-8의 risk 코드 develop push 확인. 실제 NEIS 호출·Oracle 적용·실기기 인식은 미검증이며 AI Hub 호출은 금지다. NEIS 키 발급은 창업자가 직접 수행하고 env `NEIS_API_KEY`에만 둔다.
- F-14는 F-1이 develop에 들어오면 연결한다. F-8 외부 연동 결정 대기는 창업자 승인으로 해소됐다.
- 실제 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\jebris-F-15`와 `C:\Users\user\Documents\GUINYOON\.worktrees\jebris-F-8`다.

### 2026-12-03 · P4-B 승인 및 후속 대기

- 창업자 확인(2026-12-03): 검증 후보 `d2959bb`의 develop push. OS 격리 검증·활성화 미완으로 `in_progress`를 유지한다. 실제 Codex·Claude 호출과 활성화는 금지다.
- F-15는 합성 이미지로만 진행하고 AI Hub 실호출은 금지한다.
- 상대에게: F-14는 B의 F-1이 develop에 들어오면 연결한다.
- 창업자 대기: F-8 외부 연동 결정.

### 2026-12-03 · P4-B · 비활성 어댑터 합성 검증

- 창업자 지시에 따라 ADR-010 차단을 유지한다. 현재 승인된 개발 build 단계, 프로젝트·업무 버전, 브리프 digest, 저장소·base commit, 작업자 lease를 기존 원장으로 확인한다. 같은 lease generation은 한 번만 시험하고 시작·종료 상태와 결과 digest를 run_log에 기록한다.
- 가짜 실행기에는 고정된 합성 입력과 격리 정책만 전달한다. 비용 상한은 0원이며 모델 호출·외부 작업·큰 출력의 성공 응답을 거부한다. 성공·실패·취소·재작업·승인 철회·시간 제한을 합성으로 검사한다.
- 격리 정책의 OS 강제 적용과 실제 프로세스 종료는 미검증이다. 가짜 실행기는 같은 프로세스에서 동작하며 취소는 협력 방식이다. 실제 Codex·Claude 호출과 활성화는 금지 상태다.
- `npm run verify` 종료 0. 본체 987개 중 975 통과, 실패 0, 건너뜀 12. MCP 24/24, CLI 34/34. 독립 검토에서 비활성 합성 계약 범위를 확인했다.
- 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-P4-B`다. 창업자 대기: 비활성 합성 어댑터 후보의 develop push 승인.

### 2026-12-03 · X-6 업무 API 및 MCP·CLI 연결 · develop 통합 후보

- 프로젝트별 토큰 권한을 적용한 읽기 전용 업무 API를 만들고 X-3 MCP·X-8 CLI·VS Code를 연결했다. 본문·검수 증거는 반환하지 않으며 알려진 이메일·전화번호 형태가 포함된 제목은 null이다.
- `npm run verify` 종료 0. 본체 984개 중 972 통과, 실패 0, 건너뜀 12. MCP 24/24, CLI 34/34. VS Code 합성 4/4, 독립 검토 대상 29/29.
- 현재 업무는 진행 중인 업무, 열린 업무 순으로 선택한다. 실제 확장 호스트 화면은 미검증이다. 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-X-6`다.

### 2026-12-03 · X-6 · 구인윤 로컬 `deb5b17`

- X-3의 읽기 클라이언트로 공고 D-day와 서류 체크리스트를 VS Code 상태 표시줄에 연결했다. 합성 `node --test apps/vscode/test/status.test.mjs` 4/4. 체크리스트와 공고의 리비전이 다르면 서류 상태를 표시하지 않는다.
- `git rev-parse --show-toplevel` 확인 경로는 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-X-6`다. 확장 후보는 로컬에 보관한다.
- 상대에게: 현재 X-3의 `list_project_tasks`는 `not_available`을 반환한다. `GET /v1/projects/{projectId}/tasks`와 프로젝트 접근 범위가 연결되면 현재 업무 표시를 실연동 검증한다.

### 2026-12-03 · P2-F2·P2-E 후속 · 제브리스 develop `1101bba`, `f34e234`

- 창업자 확인(2026-12-03): 일정 제목 필터 `1101bba`와 구독 관리 검증 후보 `c00fe31`의 `develop` push. 두 변경을 한 번에 반영하면서 구독 관리 커밋은 `f34e234`가 됐다.
- 통합 후보에서 `JEBRIS_REQUIRE_NODE=1` 및 구인윤 공유 계약으로 `bash tools/run-tests.sh --fetch-servlet-api` 종료 0. 76개 소스 컴파일, 테스트 클래스 34/34, 배포 가드 30/30. 브라우저·서버 구독과 일정 제목 필터는 합성 검증했다. `sql/05` 실행, 실제 푸시 발송과 AI Hub 실호출은 금지 상태다.
- `git rev-parse --show-toplevel`로 확인한 실제 작업 폴더는 `C:\Users\user\Documents\GUINYOON\.worktrees\jebris-P2-F2`, `C:\Users\user\Documents\GUINYOON\.worktrees\jebris-P2-E`, `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-P2-approvals`다. 기준 worktree `jebris`와 `career-on-codex`는 원격 추적용이고, 작업·검증·커밋은 위 작업 폴더에서 했다.
- 창업자 대기: P4-B Codex·Claude 자동 실행의 ADR-010 차단 해제 결정.

### 2026-12-03 · P2-F2 및 P2-E · 제브리스 develop `fed21eb`, `20c38c8`

- 창업자 확인(2026-12-03): 과거 질문별 일정 필터와 PWA manifest·서비스 워커 첫 버전의 `develop` push. 제브리스 클래스 33/33, 배포 가드 30/30을 각 후보에서 확인했다.
- P2-F2는 `그거 다시 설명해줘`에서 일반 대화의 순서를 유지한다. 현재 일정 제목을 과거 답변과 대조하는 후속 변경은 별도 검토·승인 대상이다. AI Hub 실호출은 보류한다.
- P2-E는 브라우저 구독과 서버 구독 관리를 합성으로 검증한다. 실제 발송은 금지다.

### 2026-12-03 · P2-F2 · 제브리스 로컬 재작업

- 창업자가 일정 무관 요청에서 과거 대화 전체를 제외하는 안을 반려했다. 과거 질문에 `isScheduleRelated`를 적용해 해당 턴만 제외하고 일반 대화 맥락을 유지하는 안으로 재검토한다.
- 창업자 대기: 수정안 검토 후 제브리스 `develop` push 승인. AI Hub 실호출을 통한 `{{NAME}}` 확인(B4)은 보류한다.

### 2026-12-03 · P1-H · 구인윤 develop · 검증 후보 `77d535c`

- 운영자가 지정한 링크의 PDF 후보를 검증된 등록 공고 origin에서 한 번 읽어 격리 저장한다. 공개 IPv4 연결 고정, 리다이렉트·압축 차단, 8 MiB 제한, 다운로드 후 격리 루트 재검증을 적용했다.
- 독립 재검토 후 `node --test test/notice-capture.test.mjs test/official-opportunity-discovery.test.mjs` 23/23. `npm run verify` 종료 0. 본체 983개 중 971개 통과, 실패 0, 건너뜀 12. MCP 24/24, CLI 34/34. 실공고 수집은 건너뛰었다. HWP 등 다른 형식은 후속 검토다.
- 창업자 확인(2026-12-03): P1-H 보안 변경의 구인윤 `develop` push.

### 2026-12-03 · F-10 · 구인윤 develop `06df2a9`

- 공식 심사 기준에서 공개 배점과 출처 리비전을 보존하고, 동일 작업 공간의 승인된 기획안·산출물 참조를 항목별로 대조한다.
- 독립 재검토에서 확인한 마감 처리를 통일했다. 마감 전 이전 형식의 브리프는 기준 미확인으로, 마감 이후 모든 점검 요청은 409로 응답한다.
- `npm run verify` 종료 0. 본체 979개 중 967개 통과, 실패 0, 건너뜀 12. MCP 24/24, CLI 34/34. 독립 공모전 워크플로 테스트 14개 통과, 기존 선택 실행 1개 건너뜀.

### 2026-12-03 · F-7·F-9 제브리스 연결 · 제브리스 develop `d31d052`

- 알림함과 기획안 비교 화면에서 현재 공고의 준비 일정과 서류 체크리스트를 읽는다. 개인 일정·회원 참조를 보내지 않고 단계별 소요 시간만으로 역산한다. 리비전 불일치는 패널의 오래된 결과를 지운다.
- 별도 작성자가 독립 검토에서 찾은 공고 식별, 입력 수정 중 409, 정상 일정 렌더링 테스트를 보완했다. `node src/test/js/inbox-preparation.cjs` 및 `JEBRIS_REQUIRE_NODE=1`·공유 계약 디렉터리 지정 후 `bash tools/run-tests.sh --fetch-servlet-api` 종료 0. 전체 73 소스 컴파일, 클래스 33/33, 공유 fixture 18건, 배포 가드 30/30.

### 2026-12-03 · S0 문서 전수 대조와 독립 검토 · 구인윤 develop `61e2b0e` 기준

- 독립 검토에서 확인된 인계 상태, 기술 스택 요약, 제브리스 알림·브리핑 ERD, 공모전 키트 인계 필드의 불일치를 정정했다.
- 화면·템플릿 22개(구인윤 HTML 9, 제브리스 JSP/JSPF 13), Servlet 14개의 메서드/경로 25개, 구인윤 정적 API 경로 110개를 대조했다. 아키텍처 기능·클라이언트 행 45개를 기존 요구사항에 연결했고, 키트 17개 파일과 역할 코드 56개가 존재함을 확인했다.
- `node scripts/generate-erd.mjs` 종료 0, 구인윤 111개 테이블·116개 외래키, 추적 파일과 동일. 운영 서버와 제브리스 Tomcat 실화면은 검수 범위 밖이다.
- F-10b가 `3125310`에 반영됐으므로 다음 기능은 F-10이다.

### 2026-12-03 · P5-A 통과 · 구인윤 develop `c2ad595` 기준

- X-1 `13e33e9`의 공유 이벤트 피드와 승인 원장을 연결했다. 결정마다 하나의 `decision.recorded` 이벤트를 발행하고, 루프백 HTTP 가짜 서버로 각 결정 알림이 한 번만 전달되는지 확인했다. 운영 전송기는 별도 승인 대상이다.
- `node --test test/e2e/p5-synthetic-services.test.mjs test/webhook-discord-outbox.test.mjs` 종료 0, 13/13. 합성 및 공개 원문 재현에서 장학금 승인·보완·거절은 개발 업무 0건, SW 수정안 승인은 1건이었다. 업무 저장과 이벤트 저장 각각 뒤에 원장 기록 실패를 넣어 복구했고, 사용자·버전 불일치 차단과 중복 없음도 확인했다. `npm run verify` 종료 0, 본체 971개 중 959 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34.
- 창업자 대기: Tomcat·Oracle 환경에서 제브리스 비교→승인 실화면 확인
- 다음 F-10은 B의 F-10b가 develop에 반영될 때 진행한다. S0 문서 전수 및 독립 검토의 잔여 항목은 S0 기록을 참조한다.

### 2026-12-03 · P3-E 공모전 프로토타입 인계 · 구인윤 develop `aab271c`

- 공모전 브리프의 선택적 `developmentHandoff`를 같은 작업 공간의 현재 개발 프로젝트와 독립 승인된 handoff digest에 연결했다. 버전 변경·승인 철회로 연결이 무효가 되면 프로토타입 및 그 후속 단계가 차단된다. 기존 브리프는 필드를 생략할 수 있다.
- 개발 baseline에 빈 저장소 초기 커밋과 독립 승인 절차를 안내했다. `node --test test/contest-workflow.test.mjs test/development-workflow.test.mjs` 종료 0, 15개 중 14 통과·0 실패·1 건너뜀. X-1 `13e33e9` 위에서 `npm run verify` 종료 0, 본체 956개 중 944 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34.
- F-10은 B의 F-10b 심사 기준 계약이 develop에 반영되면 진행한다.

### 2026-12-03 · P3-D 장학금·실기 연습 · 구인윤 develop `da8c83f`

- WorkStore에 장학금·실기 연습 유형을 추가했다. 장학금은 자격·서류·추천/자기소개서·제출 준비 검수, 실기는 계획·연습·회고 순서다. 앞 단계 독립 검수 전에는 후속 업무 등록을 막고, 두 트랙을 실행 큐에 넣을 수 없게 했다.
- `node --test test/work.test.mjs test/e2e/p5-synthetic-services.test.mjs` 종료 0, 14/14. `npm run verify` 종료 0, 본체 945개 중 933 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34.

### 2026-12-03 · P5-A 공개 원문 서비스 검수 · 구인윤 develop `ab870e0`

- [수원시장학재단 고등학생 장학생 선발](https://suwon4u.or.kr/?p=14&page=1&reqIdx=202608260849367889&viewMode=view), [KOSA 고등학생 AI·SW 개발 공모전](https://www.sw.or.kr/site/sw/ex/board/View.do?bcIdx=66137&cbIdx=292&searchExt1=)의 공식 게시글을 2026-12-03 확인했다.
- 공고의 확인된 자격과 마감만 직접 매핑해 격리 서비스 시계를 양쪽 접수 기간이 겹친 2026-09-08 10:00 KST로 설정했다. 장학금 0건·SW 승인 1건, 재시작·재시도·타인 차단·이전 버전 차단을 확인했다. 검수 시계를 12월 3일로 되돌리자 새 준비 요청은 양쪽 모두 422로 거부됐다.
- `node --test test/e2e/p5-synthetic-services.test.mjs` 종료 0, 2/2. X-1 들어오면 연결. 사용자 지시에 따라 X-1을 기다리는 동안 동결 목록 밖 §3.6 작업부터 진행한다.

### 2026-12-03 · P5-A 합성 서비스 검수 · 구인윤 develop `050280b`

- P3-C를 구인윤 `050280b`, 제브리스 `1182898`로 develop에 통합했다. 제브리스 커밋에는 승인 화면이 사용하는 기획안 비교 코드도 포함된다.
- `node --test test/e2e/p5-synthetic-services.test.mjs` 종료 0, 1/1. 합성 장학금과 SW 대회를 같은 격리 서버에서 공고 조회 → 준비 → 비교 → 승인 순서로 검수했다. 장학금·보완·거절은 업무 0건, 수정된 SW 기획안은 1건이었다. 다른 사용자와 오래된 버전을 차단했고, WorkStore 저장 직후 준비 원장 장애를 넣어 서버 재시작·동시 재요청 후에도 같은 업무 한 건을 확인했다.
- 창업자 대기: Tomcat·Oracle 환경에서 제브리스 비교→승인 실화면 확인
- X-1 들어오면 연결. 공개 원문 검수와 전체 P5-A 완료 판정은 후속이다.

### 2026-12-03 · P3-C WorkStore 연결 · 구인윤 develop `820f0c0`

- 구인윤 `7d1c4b4`, 제브리스 `4113ed3`. SW 대회 승인당 기존 WorkStore 프로젝트에 업무 한 건을 만들고 실제 ID를 표시한다. 보완·거절·장학금 승인은 개발 업무를 만들지 않는다. 업무 생성 전에 대상 프로젝트를 원장에 고정한다. 업무 저장 후 준비 영수증이 누락되면 같은 WorkStore 결과를 복구하고, 아직 업무가 없는 상태에서 공고가 바뀌면 신규 생성을 차단한다.
- `node --test test/api-v1-decisions.test.mjs` 종료 0, 9/9. `node --test test/api-v1-preparation.test.mjs` 종료 0, 6/6. 일반 서버 HTTP 경로에서 별도 합성 DB 2개로 업무 생성과 서버 재시작 뒤의 재전송을 검증했다. `npm run verify` 종료 0, 본체 942개 중 930 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34.
- 제브리스 `node --check src/main/webapp/js/inbox.js`, `JEBRIS_REQUIRE_NODE=1` 및 공유 계약으로 `bash tools/run-tests.sh --fetch-servlet-api` 종료 0. 전체 72 소스 컴파일, 테스트 클래스 33/33, 공유 fixture 18건, 배포 가드 30/30.
- 창업자 대기: Tomcat·Oracle 환경에서 제브리스 비교→승인 실화면 확인

### 2026-12-03 · P3-C 승인 원장 검증 · 구인윤 develop `820f0c0`

- 양쪽 P3-C 미커밋 작업을 각 작업 브랜치에 커밋하고 P2-H가 반영된 각 `origin/develop` 위로 충돌 없이 rebase했다.
- 구인윤 `node --test test/api-v1-decisions.test.mjs test/api-v1-preparation.test.mjs test/proposal-drafts.test.mjs test/api-v1.test.mjs` 종료 0, 45/45. 제브리스는 결정 테스트 fixture의 URL에 기존 `/v1` 경로를 추가했다(`7ce07ef`). `JEBRIS_REQUIRE_NODE=1` 및 공유 계약 경로로 `bash tools/run-tests.sh --fetch-servlet-api` 재실행, 종료 0, 72 소스·33/33 클래스·공유 fixture 18건·배포 가드 30/30.
- 준비 DB는 SW 대회 승인당 업무 생성 의도 한 건을 저장한다. WorkStore 작업 공간·프로젝트 매핑과 승인 의도를 실제 업무 한 건으로 넘기는 재시도 경계가 남아 있다. 공고 수집은 이 흐름의 범위에서 보류했다.

### 2026-12-03 · S0-18 및 S0 문서 검수 · 구인윤 develop `aab271c`

- 제브리스에서 `git fetch upstream`, `git fetch origin` 종료 0. `git rev-list --left-right --count origin/main...upstream/main`은 0/0(`3197f9c`), `git merge-base --is-ancestor upstream/main origin/develop` 종료 0(`1182898`). upstream push 차단과 12월 2일 창업자 팀 공유 기록을 확인했다.
- S0-02·03·04·05·11·12의 문서 10개, D1~D13, 프로젝트 키트 17개 파일을 확인했다. 준비·기획안·결정 상태, 제브리스 화면·API 목록, CI·Discord 의존성·시험 방식의 오래된 설명을 갱신했다. `node scripts/generate-erd.mjs` 종료 0, 업무 DB 111개 테이블·외래키 116개이고 생성물 diff는 없었다.
- S0 전체 완료 판정을 위해 핸드북 독립 검토, 아키텍처 기능과 요구사항 전수 연결, 전체 화면·API 목록 대조, 운영 기술 근거와 프로젝트 키트 RACI 전수 대조가 남아 있다.

### 2026-12-03 · §3.1 정리 및 P2-H 검증 · 구인윤 develop `d5962a1`

- 구인윤과 제브리스 기준 worktree에서 `git pull --rebase origin develop` 종료 0. 구인윤 D25 문서 7커밋을 `git push origin HEAD:develop`으로 올렸고 CI 성공을 확인했다. 제브리스 P4-C는 2026-12-03 승인 후 `44d1789`에서 `13422d2`로 push했다.
- A.md §3.1 대상 로컬 브랜치 5개를 정리했다. squash 이전 이력과 조합 검증 이력은 각 저장소의 `refs/archive/d25/` 아래에 보존했다. P3-A 생성기와 테스트, 조합 브랜치의 준비 원장 격리 코드와 테스트는 P2-H 사본과 일치했다.
- 구인윤 P2-H를 원격 `d5962a1` 위로 충돌 없이 rebase했다(`9957ff4`). `npm run verify` 종료 0, 로컬 기준선 `d6f1790`은 본체 921개 중 909 통과·0 실패·12 건너뜀. P2-H 후보 `9957ff4` 로컬 실행은 본체 933개 중 921 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. GitHub Linux CI는 기준선 `d5962a1`에서 921개 중 907 통과·0 실패·14 건너뜀, P2-H `2f9f7b9`에서 933개 중 919 통과·0 실패·14 건너뜀. 두 CI 모두 성공했다. `git diff --check origin/develop...HEAD`, `node scripts/check-feature-list.mjs` 종료 0.
- 제브리스는 `JEBRIS_REQUIRE_NODE=1`과 구인윤 `contracts/v1` 경로로 `bash tools/run-tests.sh --fetch-servlet-api`를 실행했다. `13422d2`는 70 소스 컴파일·32/32 클래스·공유 fixture 18건·배포 가드 30/30, P2-H 클라이언트 `9a9ae7d`는 72 소스 컴파일·33/33 클래스·공유 fixture 18건·배포 가드 30/30. 둘 다 종료 0.
- 창업자 확인(2026-12-03): 제브리스 P4-C(`risk:ai-call`)와 양쪽 P2-H(`risk:external-effect`)의 develop push. P2-H는 구인윤 `2f9f7b9`와 제브리스 `387b0e8`로 원격 반영됐고 양쪽 CI가 통과했다. P2-H의 실제 WorkStore 업무 연결, 공고 공급, Tomcat 실연동은 남아 있다. 구인윤·제브리스 P3-C 미커밋 작업은 보존했다.

### 2026-12-03 · PM 작성 · 시작 상태

- 이 문서를 만들었다.
- 진행 중 브랜치: P2-H(구인윤·제브리스), P3-C(미커밋 작업 있음), P3-B
- 상대에게: 없음
