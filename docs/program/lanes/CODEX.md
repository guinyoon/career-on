### 2026-12-13 · BOT-03 진단 경로 개인정보 보정 · PR #92 업데이트

- [리뷰 반영] 독립 리뷰에서 Zod 동적 path key가 오류 코드에 저장될 수 있음을 확인했다. 문자열 경로는 고정 schema 필드 허용 목록으로 제한하고 나머지는 일반 필드명으로 대체한다. segment당 32자, 최대 8개로 자르고 비정상 속성 접근은 `step_failed`로 안전하게 접는다.
- [검증/다음] 동적 키·긴 경로·malformed getter·workflow 소스 위치·민감 값 미저장 회귀를 추가했고 집중 workflow 테스트 24/24, 전체 앱 테스트 526/526, typecheck/build, feature-list 및 diff 검사 통과. 독립 재검토 Ready to merge 및 직전 커밋 CI 통과. 최종 formatter 변경을 push해 CI 재확인 후 Iseol 서버에 반영한다. BOT-03은 `in_progress`.

### 2026-12-13 · BOT-03 재개 실패 안전 진단 · PR 준비

- [관찰] PR #91 반영 후 오너 이어하기로 workflow v373이 다시 `step_failed`로 멈췄다. 이전 단계의 이설·구인윤 역할 작업은 정상 완료됐다. 저장된 입력으로 planning handler 및 임시 DB 단계 전이를 재현했지만 둘 다 성공해 실제 원인은 아직 확인하지 못했다.
- [수정] worker의 예외 분류를 보강해 검증 오류의 정규화된 필드 경로와 제한된 workflow 파일 위치만 기록한다. 예외 메시지 및 임의 provider `code`는 저장하지 않는다. 민감한 오류 값이 ledger에 남지 않는 회귀 검사를 추가했다.
- [검증/다음] 보안 회귀를 포함한 최종 전체 검증 523/523, typecheck/build, feature-list 일관성, diff 검사 통과. 변경은 PR·독립 검토·최신 CI를 거친 뒤 Iseol에만 배포하고, Discord의 버전 결속 오너 버튼으로 재현한다. BOT-03은 `in_progress`; 계획 승인 전 개발·제출·최종 게시 없음.
# Codex 단일 레인 (D28·D29, 2026-12-04)

이 문서는 이전 대화 기억이 없어도 바로 시작할 수 있게 썼다. 이제 **Codex 한 명이 모든 작업을 한다.** 예전 A.md, B.md, C.md는 이력으로만 남긴다. 그 문서들의 §8 기록은 지난 상태를 확인할 때 참고한다. 작성은 2026-12-04 PM(Claude)이 했다.

## 0. 너는 누구인가

- 통합 프로그램 전체를 개발하고, 검증하고, 통합하고, 기록하는 유일한 담당자다.
- 무엇을 만드는지와 최종 로직은 [../PLAN.md](../PLAN.md)를 기준으로 한다. 이 문서를 가장 먼저 읽는다.
- 제품은 두 개다. ①제브리스는 반드시 독립적으로 완결되는 개인 비서다. ②워크스페이스(구인윤+이설+Studio)는 창업자가 직접 쓰는 도구다. 둘은 **명령 카탈로그**로만 잇는다. 로직은 워크스페이스에 두고, 제브리스는 명령을 고르고 부르기만 한다.

## 1. 시작할 때 읽을 것 (이 순서로)

1. 이 문서 전체
2. [../PLAN.md](../PLAN.md): 두 제품, 최종 로직(한 기능·한 명령·여러 입구), 원칙, 완성 순서
3. 이 문서 §8 최신 기록. 처음 시작한다면 A.md, B.md 각 §8의 최근 3개 항목을 읽는다.
4. 구인윤 `AGENTS.md` "세션 분담"과 제브리스 `AGENTS.md` 전체 (Servlet/JSP 규칙, 배포 가드)
5. `../HANDOVER.md` §2 결정(D1~D28)과 §6 승인 범위, `../GO-LIVE.md`
6. `../WORKFLOW.md` §6 완료의 정의, §7 증거와 보고, `../PRACTICE.md`
7. 작업할 항목의 `../feature-list.json` 항목
8. 필요할 때만 읽는다: `../API.md`, `../PORTFOLIO-STUDIO.md` (Studio 작업 시), `../FLOWS.md`

## 2. 범위와 폴더

| 대상 | 위치 | 비고 |
|---|---|---|
| 구인윤 | 기준 `GUINYOON/career-on-codex` (`develop`) | 원격 `guinyoon/career-on` |
| 제브리스 | 기준 `GUINYOON/jebris` (`develop`) | 포크 `sunwoo162/jebris`. upstream 반영은 PR이며 매번 승인을 받는다 |
| 작업 폴더 | `GUINYOON/.worktrees/<저장소>-<ID>` | 작업마다 하나씩 만든다. 이 밖에서 작업하지 않는다 (샌드박스 복사본 금지) |
| Portfolio Studio | `C:\Users\user\Documents\portfolio-studio` | 로컬 비공개 Git만 쓴다. 원격 생성·push 금지 (D27). 기준 브랜치는 `main`이고 작업 브랜치는 `feat/PS-<ID>`이다 |
| 건드리지 않음 | `GUINYOON/career-on` (보존 사본), Studio 원본 데이터, `upstream-research/` | |

- **오픈소스를 적극 가져다 쓴다 (D30).** 구인윤 핵심 `src/`도 예외가 아니다. 직접 만들기 전에 GitHub에서 검증된 구현을 먼저 찾는다. 조건은 다음과 같다.
  - 라이선스는 MIT·Apache-2.0·BSD만 쓴다. GPL·AGPL은 쓰지 않는다.
  - 버전을 고정하고 lockfile을 커밋한다.
  - 원본 URL·SHA·라이선스를 기록하고, 코드를 복사했으면 출처를 표기한다.
  - 추가할 때 `npm audit` 결과를 확인한다.
  - 작은 기능 하나 때문에 큰 프레임워크를 끌어오지 않는다.
  - 기존 테스트는 그대로 통과해야 한다.
  - `scripts/verify-project.mjs`의 핵심 의존성 경계 검사(`src/`는 `node:`·`src/`만 import)는 처음 외부 패키지를 넣을 때 "허용 패키지 목록" 방식으로 바꾼다. 목록 밖 import는 계속 실패해야 한다.

## 3. 할 일 순서 (PLAN.md §5를 세분화)

진행 중인 브랜치는 2개까지만 둔다. 하나를 통합한 뒤 다음을 시작한다. 의존 작업이 아직 없으면 건너뛰고 나중에 돌아온다. "제품" 열은 ①제브리스, ②워크스페이스다.

| 순서 | 제품 | 작업 | 메모 | risk |
|---|---|---|---|---|
| 0-1 | ② ① | F-19·F-20 체크포인트: 구인윤 `.worktrees/career-on-F19-F20` `05ba340`, 제브리스 `.worktrees/jebris-D26` `c4864e0` | 커밋된 미완성 체크포인트(push 안 함). 제브리스 검사 1건 실패. A.md §8 최근 기록을 읽고 묶음 2에서 이어감 | — |
| 0-2 | ② | X-5 체크포인트 `.worktrees/career-on-X-5` `90361fe` | core 6/6, bridge runtime 미구현으로 실패. B.md §8 재개 내용대로 묶음 4에서 이어감 | — |
| 0-3 | ② | F-4 `.worktrees/career-on-F-4` `8652ac1` (검증 완료, 미통합) | push 승인 요청 | ai-call |
| 0-4 | 공통 | `.worktrees/career-on-D27` 브랜치 `docs/D27-portfolio-studio` | PM 문서(D27~D29). rebase → check-feature-list → push(문서) → worktree 정리 | — |
| 0-5 | ① | `.worktrees/jebris-D28` 브랜치 `docs/D28-single-lane` | PM의 AGENTS 수정. rebase → push → 정리. 제브리스 develop 미push 커밋도 함께 확인 | — |
| 1-1 | ② | **W-3** 명령 카탈로그 (`contracts/v1/commands`) | 기능마다 이름·입력·scope·확인 필요 여부·결과 형식. 카탈로그에서 제브리스 manifest, MCP 도구, CLI 명령 목록을 생성하거나 검사. 기존 MCP·CLI·devlog 확장을 카탈로그에 맞춤 | — |
| 1-2 | ② | **W-1** 창립자 포털 통합 홈 | 포털에서 공고 목록·준비 요청·일정·서류·기획안 비교·승인·업무·팀 현황을 직접 처리. 기존 `/v1` 재사용, 로그인·CSRF 유지 | — |
| 2-1 | ② | **F-19** 기능별 오픈소스 부품 선정·제출 규정 대조 (AI 0회) | 공개 GitHub 읽기만 | — |
| 2-2 | ② | **F-20** 개발 커리큘럼 → 승인 업무 하위 단계 | | — |
| 2-3 | ② | **F-18** 승인 시 Discord 채널·GitHub 저장소를 각 1회 자동 생성 | 기본 비활성, 합성만 | external-effect, security |
| 2-4 | ② | **F-12** 실제 수집 실패 → `collection.failed` 연결 | 이벤트는 c4dd542 | — |
| 3-1 | ① | **J-1** 제브리스 명령 확장 (opportunity·prep·proposal·team·devlog·company) | 카탈로그 기반. 규칙 라우팅 우선. 승인·생성 등 위험 명령은 "실행할까요?" 확인 후 실행. 확장 장애 시 본체 정상 | external-effect |
| 3-2 | ① | **J-2** 워크스페이스 없이 독립 동작 검증 | 워크스페이스 꺼짐·느림·오류 상태에서 일정·대화·브리핑·알림함이 정상인지, 명령은 "지금 못 함"으로 안내하는지 | — |
| 4-1 | ② | **F-4** AI 사용 증빙 (0-3 이어서) | | ai-call |
| 4-2 | ② | **F-3** 스크럼 초안 마무리 | | — |
| 4-3 | ② | **X-4** GitHub Action 제출·AI 규정 점검 | 기존 Action부터 찾기 | external-effect |
| 4-4 | ② | **X-5** Figma 플러그인 | 공식 템플릿 | — |
| 5-1 | ② | **PS-M0** Studio 로컬 git init·원본 보존·백업 복원 | `PORTFOLIO-STUDIO.md`, Studio README | — |
| 5-2 | ② | **PS-I1** Studio 경계 계약 + fixture (명령 카탈로그에 `portfolio.*` 포함) | | — |
| 5-3 | ② | **PS-M1** Studio 서버·SQLite·Claim/Evidence·도구 API | | privacy |
| 5-4 | ② | **PS-I2** 증빙 내보내기 → Studio 가져오기, **PS-I3** 공고 목록, **PS-I4** 완료 프로젝트 → 경험 후보 | | privacy |
| 5-5 | ② | **W-2** 포털에서 Studio 열기 (링크·로컬 인증 연결, 데이터는 Studio에만) | | privacy |
| 5-6 | ② | **PS-M2** 편집기 → **PS-M3** 공고·매칭 | | — |
| 5-7 | ① | **PS-I5** 제브리스 `portfolio` 명령 (J-1 방식, 기본 비활성) | | privacy |
| 5-8 | ② | **PS-M4** 검수·PDF·공개 URL 승인 게이트 → **PS-M5** 안정화 | 게시·제출은 매번 승인 | external-effect, privacy, security |
| 6-1 | ② | **X-7** 브라우저 확장 공고 접수 | 확장 프레임워크 검토 | — |
| 6-2 | ② | **F-5** 회고 → 지식·교재 | | — |
| 6-3 | ② | **F-13** 팀원 모집 | | privacy |
| 6-4 | ② | **P1-L** GitHub 웹훅 unknown·pending 처리 | | external-effect |
| 6-5 | ② | **P1-K2** 이설 `data/*.json` → WorkStore (운영 이전은 승인) | | data-migration |
| 6-6 | ② | **S0-16** 부서 이름 표기 통일 | | — |

**승인·실환경 대기 항목:** P2-E, P2-F2, P2-H, P3-B, P4-B, F-8, F-14, F-15 등 in_progress로 남은 것들이다. 코드 작업이 아니라 GO-LIVE나 실환경 확인이 필요해서 남은 경우, 새로 개발하지 않는다. 남은 이유만 §8에 정리한다.

**막혔을 때:** 승인, 결정, 키, 실기기 확인을 기다려야 하면 §8에 "창업자 대기: <무엇을, 왜>"를 적고 다음 항목으로 넘어간다. 진행 중 브랜치 2개 제한에는 대기 중인 것도 포함한다.
선행 작업이 실환경 검수·승인 때문에만 in_progress이고 필요한 코드/API가 develop에 있으면 의존성은 충족된 것으로 보고 진행한다.

**끝:** 표를 다 끝내면 §8에 "레인 완료"를 적고 멈춘다. 표에 없는 새 기능은 만들지 않는다. 필요해 보이면 [제안]으로만 적는다.

## 4. 통합과 push 절차

1. worktree에서 작업한다.
   - 의미 있는 단계마다, 늦어도 30분마다 작업 브랜치에 체크포인트 커밋을 남긴다.
2. `git fetch origin && git rebase origin/develop`
3. 검증한다.
   - 구인윤: `npm run verify`. `apps/discord`를 바꿨으면 `typecheck:discord`와 `test:discord`도 돌린다. `node scripts/check-feature-list.mjs`, `git diff --check`
   - 제브리스: `JEBRIS_REQUIRE_NODE=1 JEBRIS_CONTRACTS_DIR='C:\Users\user\Documents\GUINYOON\career-on-codex\contracts\v1' bash tools/run-tests.sh --fetch-servlet-api`
   - Studio: `studio-app`에서 `npm run build`, `npm test`, `node verify-drag.mjs`를 순서대로 실행한다. 병렬로 돌리지 않는다.
4. 기록을 같은 브랜치에 넣는다: feature-list의 status·evidence, 이 문서 §8. Studio 작업이면 Studio README와 검수 JSON도 갱신한다.
5. `git reset --soft origin/develop` 후 커밋 1개로 만든다. 메시지에 `Task: <ID>`를 넣는다.
6. risk 항목이면 이 시점에 창업자 확인을 받고 `evidence.founderConfirmed`를 기록한다.
7. `git push origin HEAD:develop`. 거부되면 2번부터 다시 한다. 강제 push는 금지한다. Studio는 로컬 `main`에 병합만 한다.
8. 기준 worktree에서 `git pull --ff-only origin develop`을 실행하고, 작업 worktree와 로그를 정리한다. 브랜치는 `refs/archive`에 보존한 뒤 삭제한다. 로그는 worktree 안이나 임시 폴더에 둔다.

**push 승인:** 창업자가 "develop push 상시 승인"을 주면 develop push는 매번 묻지 않는다. main, upstream, PR, Studio 원격에는 이 승인이 적용되지 않는다.

## 5. 절대 규칙

- **매번 창업자 승인이 필요한 일:** HANDOVER §6과 GO-LIVE의 모든 항목
  - 외부 발송·생성·게시·제출
  - 배포, 운영 DB와 SQL 실행, V16
  - 봇 명령 등록, 운영 env와 principal 설정
  - AI Hub와 유료 실호출, P4-B 활성화
  - 키 발급 (키는 창업자가 직접 발급한다)
  - Figma 원본 쓰기, Studio 원격 생성
- **절대 하지 않는 일:**
  - `reset --hard`, `clean`, `--no-verify`, 강제 push
  - `git add -A`, `git add .`
  - 테스트에 실제 토큰을 넣는 것
  - 미커밋 작업을 덮어쓰는 것
  - 원본 데이터를 삭제하는 것
- **기록에 남기지 않는 것:** 비밀값은 Git, 프롬프트, 대화, 로그 어디에도 남기지 않는다.
- **AI 사용:** 규칙이나 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다 (D8).
- **보고:** [확인]과 [미확인]을 구분한다. 직접 실행해서 얻은 수치만 보고한다.

## 8. 진행 기록 (최신이 위)

### 2026-12-13 · BOT-03 상호검토 구조 복구

- [운영 상태 확인] 이설 workflow SQLite를 read-only로 조회했다. `0a4c67c1-6727-42b2-a9d5-905aba922756` v385는 `paused`, 자동 모드 꺼짐이었다. v384 이설 리뷰 응답에 `blockingIssues`가 없어서 `planning_peer_review_invalid`로 멈췄다. 운영 DB는 수정하지 않았다.
- [변경] 리뷰 JSON의 필수 배열을 명시적으로 다시 생성하는 bounded schema repair를 추가했다. 누락을 blocker 0개로 간주하지 않는다. schema/rubric 재시도에 시도 번호를 포함해 ledger idempotency collision을 막는다. 수리 한도 뒤에도 불량이면 중단한다.
- [검증/리뷰] 집중 테스트 13/13, 전체 앱 테스트 527/527, typecheck/build 통과. 독립 리뷰에서 재시도 idempotency key 충돌을 찾아 시도 번호를 넣었고, 재검토에서 확인했다. 세 번 모두 불량한 리뷰 응답은 fail-closed하는 회귀도 포함한다. PR/CI·운영 적용·Discord 재개는 아직 남았으며 BOT-03=`in_progress`.

### 2026-12-13 · BOT-03 상호평가 응답 경계 버그 수정 · 로컬 후보

- [원인] 운영 워크플로 `0a4c67c1-6727-42b2-a9d5-905aba922756`가 v371에서 `planning_peer_review_failed:planning_peer_review_invalid`로 정지했다. 읽기 전용 작업 원장에서 두 봇의 정상 JSON 응답을 확인했고, 한 응답의 피드백 9개가 parser의 8개 상한을 넘은 것이 원인이다. 평가 항목·인용은 정상이며 검토 결과를 저장하지 못했다.
- [수정/검증] 피드백 허용 범위와 요청 문구를 12개로 맞추고 9개 회귀 사례를 추가했다. 새 테스트는 수정 전 `planning_peer_review_invalid`로 실패한 뒤 통과했다. `apps/discord` 폴더에서 전체 테스트 520/520, typecheck 및 build 종료0.
- [상태/다음] 이설 서버는 온라인이고 워크플로는 v371 paused, autoMode=false다. 코드 후보의 PR·독립 검토·CI·배포 후 Discord 이어하기를 한 번 실행해 계속 검증한다. 제출·최종 게시·개발 승인 없음. BOT-03=`in_progress`.

### 2026-12-12 · BOT-03 기획 보정 배포와 실제 실행 대기 · `1ab5858`

- [통합] PR #57 최신 후보 `4cfb0e4`의 독립 보안 재검토 및 최신 CI `48925538164` 성공(Discord typecheck/test, progress consistency)을 확인하고 develop squash merge `1ab5858` 완료.
- [배포] Iseol 24160과 GUINYOON 24136에 기존 데이터/환경파일은 외부 경로 symlink로 보존하고 새 release worktree를 만들었다. 각 앱 디렉터리에서 npm ci --ignore-scripts와 npm audit 종료0/0 vulnerabilities. 이설 원격 typecheck/build 종료0; 구인윤 build 산출물 timestamp 확인 및 npm audit 종료0. 새 PM2 script 경로 둘 다 online, restart 0; PM2 save 성공.
- [상태] read-only SQLite 조회에서 `0a4c67c1-6727-42b2-a9d5-905aba922756`가 paused/debate, version 6, `planning_draft_failed:planning_rubric_source_missing`, autoMode=false임을 재확인했다. 오류를 고친 코드는 배포됐지만 실제 재개 버튼은 누르지 않았고 모델 호출 및 plan 게시는 0건.
- [보안/한계] 패치 URL 검증은 창업자 입력 URL과 출처 일치, 양 역할 연구·문서 근거 연결, HTTPS 공개 호스트/credential 유사 패턴 방어를 검사한다. 외부 페이지의 HTTP 상태/본문 진실성 검증은 하지 않는다. 독립 리뷰에서 GitHub PAT query/fragment 및 generic underscore 토큰 패턴을 회귀 확인했다.
- [차단/다음] Discord 창은 최소화 상태였고 UI 활성화 도구가 두 번 실패했으며 브라우저 연결도 제공되지 않아 버전 바인딩된 이어하기 버튼 및 역할별 결과를 확인하지 못했다. 수동 DB/API 우회 없이 화면 사용 가능 상태에서 같은 워크플로를 재개하고 두 기획안·90점 게이트·근거/미확인을 검수해야 한다. BOT-03=`in_progress`.

### 2026-12-12 · BOT-03 출처 연결 보정 재시도 · 로컬 후보

- [확인] Discord에서 새로 시작한 `0a4c67c1-6727-42b2-a9d5-905aba922756` 워크플로가 조사 뒤 기획 초안 단계에서 `planning_rubric_source_missing`으로 안전 정지했다. 읽기 전용 role-task 조회 결과 구인윤 기준 한 평가 항목의 evidence URL은 공식 PDF의 `smartcity-ai.kr` 호스트였고, 기획서 출처 목록에는 같은 PDF의 `smartcity.go.kr` 주소만 있어 동일 URL로 입증되지 않았다. 기존 검증은 올바르게 통과를 막았다.
- [구현] 작성 초안/수정안과 상대평가에서 이 검증 오류만 발생하면 1회 별도 idempotency key로 자동 보정한다. 작성자는 실제 본문 출처와 평가 근거를 일치시키고, 평가자는 대상 문서에 실제 있는 URL만 인용한다. 없는 출처를 만들지 않고 보정 후에도 검증 실패면 기존 fail-closed 동작으로 멈춘다.
- [보안 보강] 독립 검토에서 문서와 채점 JSON에 임의로 같은 URL을 넣으면 통과할 수 있다는 문제를 확인했다. 이제 각 rubric 근거 URL은 문서와 이설·구인윤 각각의 조사 section에 있어야 한다. 공모전 공식 rubric 출처는 창업자 제공 source URL과 canonical URL까지 일치해야 하며 두 독립 조사에서 기준·배점도 일치해야 공식 기준으로 처리한다. URL은 HTTPS, 문법상 공용 DNS 호스트여야 하고 예약/로컬 호스트, IP literal, credential·민감 query/fragment, 비밀 형태 path segment를 거부한다. URL 존재·상호 일치는 서버가 페이지의 실제 HTTP 상태나 내용을 조회해 검증했다는 뜻은 아니다.
- [검증] `apps/discord`에서 `node --import tsx --test tests/project-workflow-planning.test.ts` 6/6, `npm test` 510/510, `npm run typecheck` 종료0, `npm run build` 종료0, `npm audit --audit-level=moderate` 취약점 0. feature-list 125개 일치. 회귀 테스트는 수정 보정 성공, 한 역할에만 있는 URL, 잘못된/예약·비공개 URL, 공식 source 불일치, 보정 후 승인 산출물 부재를 확인한다. Studio·원본·백업은 건드리지 않았다.
- [다음/경계] PR #57의 이전 CI는 현재 코드보다 앞선 커밋을 확인했다. 새 커밋을 push한 뒤 독립 검토와 CI를 다시 받고, 통과한 뒤에만 두 봇 서버 반영과 workflow 재개를 한다. 제출·게시·개발 승인은 수행하지 않는다. BOT-03은 `in_progress`.

### 2026-12-12 · BOT-03 두 기획안 점수 게이트·추가 작성 · 로컬 후보 `93eab9f`

- [구현] 한 번의 기획 workflow에서 이설·구인윤이 각자 상대 초안을 보지 않고 전체 조사자료로 독립 기획서를 병렬 작성한다. 이후 서로 상대 안을 rubric으로 평가하고 저자가 반론에 답해 최대 3회 수정한 뒤 두 별도 문서를 `기획안` 채널에 각 역할 계정으로 게시한다. 작성·평가·수정 기록은 조사/토론 산출물에 남긴다.
- [품질 게이트] 5개 고정 항목(문제 증거, 목적·수요 적합성, 독창성, 실현·운영성, 검증·위험)을 각 20%로 계산한다. 각 항목의 rubric 근거 URL이 본문 출처 목록과 실제 일치해야 하고, 문서 누락·blocking 지적이 있거나 자체/상대 점수 중 하나라도 90 미만이면 `검토 중`으로 표시하고 기획 승인을 제공하지 않는다. 오너의 버전 바인딩 `더 작성하기`는 기존 자료·문서를 보존한 채 서로 다른 새 기획서 2개 쌍을 다시 만든다.
- [검증] `apps/discord` 작업 폴더에서 `npm test` 종료0·507/507, `npm run typecheck` 종료0, `npm run build` 종료0. 대상 workflow 24/24, 변경 rubric URL 연결 실패 회귀 테스트는 수정 전 의도대로 실패 후 통과. `node scripts/check-feature-list.mjs` 125개 일치, `git diff --check` 통과.
- [한계/다음] 점수는 고정 rubric에 근거 URL 연결을 강제하되, 내용의 사실성이나 AI가 부여한 개별 점수 자체를 외부 검증기관처럼 보증하지 않는다. 오프라인 mocked Codex만 사용했으며 실제 모델 호출·Discord 게시·서버 릴리스/재시작은 없다. `BOT-03`은 실운영 UI·계정 및 배포 검수가 남아 `in_progress`. 로컬 코드 후보 `93eab9f`; AI 호출 risk에 대한 별도 founder-confirmed push 절차 전에는 push하지 않는다.

### 2026-12-12 · BOT-03 두 봇 동등 공동기획 · 로컬 후보

- [설계/구현] 기존 흐름은 구인윤만 조사·최종작성하고 이설은 검수 중심이라 창업자가 정한 “둘 다 기획자” 기준에 못 미쳤다. `기획-v4.1.zip`은 추출/수정하지 않고 실행 시 읽어 원문 방법론을 양쪽 Codex worker에 별도 제한 필드로 전달한다(현재 로컬 파일에서 master 47,804자 확인). 가이드 내용은 기획 형식만 정하고 기존 read-only·외부쓰기 금지를 변경하지 못하게 worker 경계를 추가했다.
- [공동 작업] 이설과 구인윤이 같은 원자료를 놓고 서로 독립적으로 병렬 조사하고, 두 결과를 각각 역할 이름으로 조사 채널에 기록한다. 다음엔 앞선 안을 공유하지 않은 채 두 봇이 각자 초안을 병렬 작성하고, 이설이 두 안 모두를 읽어 근거 기반 반박 및 재설계를 작성하며, 구인윤이 수정안·반론 처리·미해결 이견을 포함해 최종안을 통합한다. 모두 역할별 독립 Codex 로그인 경로를 유지한다.
- [기획 품질] evidence ledger와 반대 근거, 현행 여정·이해관계자, 비AI/현행 대안, 운영 주체·데이터 권한, 위험·중단 조건, MVP·검증 지표를 완성도 게이트에 추가했다. 공모전은 공식 양식 6영역과 G0~G4 각각 PASS/HOLD 및 남은 증거 조건을 최종 초안에 요구한다. 글자 수를 확인하지 못한 경우 대기로 기록하고, 제출·실증 완료를 가장하거나 개인 식별 정보를 쓰지 못하게 했다. 최종안 누락은 1회 보완 후에도 부족하면 fail closed.
- [검증] 수정 전 테스트는 이중 연구 호출이 없어 실패했다. 최종 `apps/discord` 폴더에서 `npm test` 504/504, `npm run typecheck`, `npm run build` 모두 종료0. `node scripts/check-feature-list.mjs` 125개 일치, `git diff --check` 통과.
- [경계/다음] 오프라인 mocked Codex 테스트만 수행했으며 실제 모델 호출, Discord 채널 게시, 새 서버 릴리스/재시작은 없다. 이 변경은 작업 브랜치에만 남기고 BOT-03 `in_progress` 유지. 운영에서 사용하려면 두 역할 서버에 동일 코드와 planning ZIP 비공개 배치, 출시 승인 및 UI 검수가 별도 필요하다.

### 2026-12-12 · BOT-03 기획 자료조사·완성도 게이트 · 로컬 후보

- [구현] `project-workflow-planning.ts` 조사 프롬프트를 `기획.md v4.1` G0~G1/STEP 1~5에 맞췄다. 공고·최신 정정·Q&A·양식·공식 서비스 상세를 우선 확인하고, 주장별 분류·출처 URL·날짜·범위·한계·반대 근거, 사용자 문제, 기존 대안/유사 사례, 후보 3개 및 비AI 대안을 요구한다. 이설의 독립 근거 감사 → 구인윤 대안 비교 → 이설 레드팀 → 구인윤 양식 맞춤 최종안 순서는 유지했다.
- [완성도] 최종안에 핵심 항목과 실제 URL 3개가 없으면 단 한 번 보완하고, 공모전은 서비스 번호·도시·평가기준·양식 매핑과 2개 도메인을 추가로 확인한다. 재시도 후에도 불완전하면 `planning_artifact_incomplete`로 승인 대기 진입을 막는다.
- [검증] Discord 앱 폴더에서 `node --import tsx --test --test-name-pattern="workflow planning routes|planning artifact completeness" tests/project-workflow-planning.test.ts` 2/2, `npm run typecheck` 종료0, `git diff --check` 통과. 공식 공모요강·가이드·공개 서비스 JS 데이터 read-only 확인. 모델 호출·실 Discord·서버 배포는 없음.
- [다음/경계] 로컬 변경만 있다. BOT-03은 운영 릴리스/실제 UI·계정 검수가 남아 `in_progress`. owner 승인 전 push·release·재시작하지 않는다.

### 2026-12-11 · BOT-03 persona Codex queue role validation · 작업 브랜치

- [재현] 독립 검토에서 `role-task-codex-workflow-router`는 이설 persona를 `iseol`로 enqueue하지만 `role-task-ledger`가 모든 `codex.*`를 `guinyoon` 전용으로 검증해 큐 등록이 실패했다. 회귀 테스트는 수정 전에 해당 `codex_tasks_require_guinyoon_role` 오류로 실패했다.
- [수정] `codex.workflow`는 task role과 payload persona가 일치할 때만 양 역할을 허용한다. ledger와 worker handler가 persona 불일치를 각각 거부하고 `codex.development` 등은 구인윤 전용으로 유지한다.
- [검증] `apps/discord`에서 `npm test` 500/500, `npm run typecheck`, `npm run build` 종료0. `node scripts/check-feature-list.mjs`, `git diff --check` 통과. 변경 전체 독립 재검토 통과.
- [서버 확인] 두 서버 Codex CLI가 ChatGPT 로그인 상태다. 이설 PM2 `iseol-bot-release-e5f8556`, 구인윤 `guinyoon-bot-release-b8cca06`은 온라인이지만 새 역할 라우터를 포함하지 않는다.
- [경계] PR #53 CI는 이전 커밋에서 통과했고 현재 수정 후 재실행 전이다. 새 릴리스·운영 플래그·재시작·Discord 실사용·모델 호출은 없다. BOT-03은 `in_progress` 유지.

### 2026-12-11 · BOT-03 별도 Codex 계정별 workflow 라우팅 · 후보 `feat/BOT-03-codex-persona-accounts`

- [구현] 공모전 workflow의 조사·기획·역할 검수는 persona와 같은 role worker로 라우팅한다. 이설 관점은 이설 서버의 독립 로그인, 구인윤 관점과 개발 handoff는 구인윤 서버 로그인에 결속한다. 양쪽 Codex CLI는 `gpt-6-luna`와 `medium`으로 고정한다. 조사에서만 `web_search="live"`를 요청하며 planning/review는 입력된 근거를 쓴다. `/gpt` 직접 명령은 그대로 둔다.
- [안전] 이설 worker는 `CODEX_WORKFLOW_ENABLED=true`일 때만 자체 Codex planning handler를 등록하며, 이설 서버의 `CODEX_EXECUTION_ENABLED`는 꺼 둔다. 코드 구현은 계속 구인윤 worker에 보내고, plan approval·read-only planning·외부 쓰기 금지·실패 시 GPT fallback 없음은 유지한다.
- [검증] 새 분리 worktree에서 앱 경로를 확인한 뒤 `npm ci --ignore-scripts`, `npm run typecheck`, `npm run build`를 실행해 모두 종료0. install 경고: 5 moderate advisory (자동 수정 안 함). 테스트는 실행하지 않았다.
- [경계/다음] 구인윤 CLI `codex login status`는 ChatGPT 로그인으로 확인했다. 실제 모델 호출 0. 이설 독립 계정 로그인, 두 서버 새 릴리스 적용·설정·재시작, Discord 실사용과 코드 독립 리뷰가 남아 BOT-03은 `in_progress`다.

### 2026-12-11 · BOT-03 이메일 공고 상세 카드와 `/목록` · 후보 브랜치

- [구현] 창업자가 보내는 `[커리온] [D-n] 공고명 | 마감 YYYY-MM-DD` 메일과 기존 `[공고 접수]` 제목을 지원한다. 라벨 본문에서 주최기관, 접수 기간, 정확한 마감, 자격, 개인·팀 조건, 시상, 주제, 제출 방법/물, 추천 이유, 공식 URL을 파싱해 기존 공고 카드와 `기획 시작` 버튼에 기록한다. `/목록` 슬래시 명령은 남은 공고를 마감시각 오름차순으로 한 줄씩 표시한다. Codex CLI 모델은 `gpt-6-luna`, `medium`으로 고정했다.
- [검증] 지정 worktree `career-on-CONTEST-GMAIL-CARDS`, 앱 폴더 경로 확인 후 `npm run typecheck` 0, `npm run build` 0, `git diff --check` 0. PR #50 CI run 48699348755 통과. 로컬 테스트는 실행하지 않았다.
- [경계] Gmail OAuth 동의·허용 발신자 미설정으로 수신기는 disabled. 실메일/Discord 게시, Discord slash command 등록, 서버 재시작/배포는 수행하지 않았다. 다음: 독립 검토 후 승인 게이트를 확인하고, Gmail OAuth 설정 및 `/목록` 등록/운영 검수로 진행한다.

형식: `### 날짜 · 작업 ID · 커밋` 제목 아래에 한 일, 검증 수치, 남은 일을 적는다.

### 2026-12-11 · BOT-03 수동 Gmail 공고 접수 · 로컬 후보

- [구현] `hello.guinyoon@gmail.com` 수신용 Gmail read-only polling, 허용 발신자 필터, 계정 프로필 일치 검사, 이메일 ID 해시 중복 방지, 공식 HTTPS URL 기준 기존 이설 공고 카드/목록 게시 경로를 추가했다. 원문 메일·첨부는 저장하지 않고 모델에도 보내지 않는다. 자동 포털 collector는 opt-in 환경변수로 바꿨다. OAuth 토큰은 `CHATGPT_PLAN_STORAGE_KEY`에서 HKDF로 파생한 전용 키로 암호화한다. OAuth loopback callback은 `127.0.0.1:53682`에만 바인딩하는 one-time CLI를 추가했다.
- [검증] `apps/discord` 디렉터리 경로를 확인한 뒤 `npm run typecheck`, `npm run build` 통과. `git diff --check` 통과. 자동 테스트는 실행하지 않았다.
- [미완/창업자 대기] 실제 Gmail credentials/`gmail.readonly` OAuth 동의와 허용 발신자, Iseol server deploy/restart는 하지 않았다. 두 서버 `.env` key 목록에서 Gmail OAuth credentials를 확인하지 못했다. Gmail scope는 Google restricted scope이므로 승인 전 앱 모드/검수 요구를 확인해야 한다. 이메일 계정 프로필·발신자 제한·실 Discord 게시·OAuth token 동작은 미검증. `BOT-03`은 `in_progress` 유지.

### 2026-12-11 · BOT-01/BOT-02 role GPT 라우팅 회귀 보강 · 작업 worktree

- `apps/discord/src/index.ts`가 `/gpt`, 프로젝트 workflow, dual-bot debate에서 같은 `ChatGPTPlanClient`를 사용한다. `/gpt plan`·`/gpt research`는 Discord application ID로 profile을 고르며 unknown app은 거부한다. 이설 contest button은 Iseol profile로 고정했다. debate 기본/선택 모델 호출은 봇별 `iseol`·`guinyoon` OAuth profile로 분리했고 연결은 매 요청 확인한다. 기본 모델 slug를 양쪽 공유할 수 있게 해 accountRef만 분리 유지한다. debate purpose는 web search/tool을 붙이지 않고 untrusted 문맥과 JSON turn contract를 적용한다.
- RED 재현: 기존 `tests/project-workflow-planning.test.ts`가 최근 worker binding gate 이후 category/control card 없이 workflow를 claim하려 해 `idle`로 실패. 테스트 fixture에 실제 Discord project binding을 넣고 회귀 통과.
- 앱 작업폴더 `C:\Users\user\Documents\GUINYOON\.worktrees\career-on-BOT-01-model-adapter\apps\discord`: model/debate focused 6/6; planning+router focused 16/16; GPT command focused 2/2; `npm test` 종료 0, 490/490; `npm run typecheck` 종료 0; `npm run build` 종료 0.
- 루트 `node scripts/check-feature-list.mjs` 종료 0 (125 items); `git diff --check` 종료 0. feature-list notes와 PROGRESS를 동기화. 가짜 adapter만 사용; OpenAI/Discord/Codex 네트워크 호출·login·command registration·배포 없음. 두 프로필의 실제 로그인과 live Discord 검증은 미완료라 BOT-01/BOT-02 `in_progress`.
- 다음: 자동 workflow/GitHub 안전 게이트 전체 교차 검토 후 로컬 checkpoint commit. 변경은 현재 worktree에만 있으며 push는 하지 않는다.

### 2026-12-11 · BOT-01 공모전 기획 시작 버튼 · 로컬 후보

- [확인] 구인윤·이설 공모전 신규 카드와 기존 카드의 과반수 투표 CTA를 **기획 시작**으로 바꿨다. 기존 카드는 다음 성공한 feed sync에서 `contest_vote:` 버튼을 찾아 마이그레이션한다. 버튼 클릭은 참여 대상만 처리하고 공고 URL·수집된 자격·마감·첨부를 GPT 기획 요청에 넣는다. 기획-v4.1의 G0 공식 공고·접수 양식 확인부터 초안을 만들고 공모전별 `아이디어` 채널에 기록한다. 외부 제출·연락은 하지 않는다. 처리 상태·중복 클릭 차단·실패 재시도·15분 후 stale 실행 재개를 포함한다.
- [확인] 사용자가 제공한 `기획-v4.1.zip`의 master 47,804자·lite 1,938자 및 수집 v1.2 master/lite를 읽기 전용 확인했다. Ubuntu에서 기존 기획 ZIP 판독기가 Windows PowerShell 전용임을 발견해 Node 표준 ZIP 판독으로 교체했다. 압축 해제·ZIP 수정은 없다.
- [검증] `apps/discord`에서 build 종료0, typecheck 종료0, npm test 444/444. 첫 전체 테스트 실행은 기존 `ux-scrum.test.ts` Windows temp 정리 EBUSY로 실패했고 재실행 444/444 통과. 실제 제공 기획 ZIP master/lite 로드 확인, 수집 ZIP v1.2 로드 확인, `git diff --check` 및 feature-list 검사는 문서 반영 후 재실행 대기.
- [확인] 승인된 호스트·포트로 읽기 전용 SSH/PM2 조회: 구인윤 24136 online, restart 0, uptime 약 3h; 이설 24160 online, restart 1, uptime 약 2h. 이는 프로세스 supervisor 상태이며 Discord gateway·계정별 GPT 응답까지 검증한 것은 아니다. 실제 GPT 호출·Discord 버튼 클릭·토큰 출력은 하지 않았다.
- [미완/창업자 대기] 봇은 상대 봇의 slash command를 직접 호출할 수 없다. 봇간 호출은 mention/message bridge 또는 backend event가 필요하다. 현재 로컬 후보는 미push·미배포라 실제 Discord 카드/기능에는 미반영이다. 실 GPT 연결·이설 서버의 기획 ZIP/Profile 배치·새 버튼 클릭·두 봇 교차 응답은 미검증. 운영 배포·재시작은 별도 승인 뒤 진행한다. BOT-01은 `in_progress` 유지.

### 2026-12-10 · BOT-01/02 OAuth 연결 실패 진단 코드 · 작업 브랜치

- `/gpt connect` 실패 때 OAuth 단계별 안전 코드만 ephemeral 응답과 콘솔에 표시한다. OAuth provider 원문 응답·토큰·인증 코드는 노출하지 않고, ID token 검증·암호 저장 오류도 분리한다.
- `apps/discord` typecheck/build 통과. GUINYOON runtime 재시작 및 1개 서버 online 확인. 실제 로그인 재시도는 창업자 Discord 조작 대기.

### 2026-12-10 · BOT-01/02 GPT 연결 브라우저 fallback · 작업 브랜치

- `/gpt connect` 오류 원인은 OAuth URL이 Discord 버튼의 512자 한도를 넘어 interaction 응답 갱신이 실패한 것이었다. 버튼 대신 ephemeral 메시지 content에 같은 PC용 주소를 표시하고 자동 브라우저 열기 실패도 인증 대기를 유지한다. 주소에 ID token을 넣지 않으며 callback subject 검증을 유지한다.
- `apps/discord` `npm run typecheck`, `npm run build` 통과. GUINYOON runtime을 재시작해 1개 서버 연결 및 Codex allowlist 1개 상태를 확인했다. 로그인 동의·GPT 응답·Codex 작업은 실행하지 않았다.

### 2026-12-10 · BOT-01/02 standalone GPT 기획·조사 연결 · 작업 브랜치

- 신규 GUINYOON runtime에 `/gpt connect|status|models|plan|research`와 `/codex request|status|cancel`을 연결했다. GPT 연결은 OpenAI Sign in with ChatGPT 로컬 OAuth를 쓰며 ChatGPT access/refresh/ID token을 Windows CurrentUser DPAPI로 `%LOCALAPPDATA%\GUINYOON`에 암호화한다. refresh 응답 ID token은 원래 subject와 검증한다. `/gpt plan`은 기획, `/gpt research`는 web search 조사이며 명령 호출 시에만 inference한다. Codex는 기존 Codex CLI 로그인 세션을 쓰며 별도 개발 작업으로 실행한다.
- 현재 무시되는 로컬 `apps/discord/.env`에는 `CODEX_EXECUTION_ENABLED=true`와 이 작업 worktree 한 개만 allowlist로 설정했다. 구현/테스트는 지정 worktree sandbox 안에서만 할 수 있다. 서비스 기동 시 allowlist 1개, GUINYOON 봇 1개 서버 online을 확인했으며 실제 Codex job은 제출하지 않았다.
- `apps/discord`에서 `npm run typecheck`, `npm run build`, `git diff --check` 통과. `npm audit`는 기존 Google API 전이 dependency의 moderate 5건(glob/minimatch 계열)을 보고했고 추가한 `jose@6.3.1`, `@primno/dpapi@2.0.1`은 보고에 포함되지 않았다. 자동 audit fix는 하지 않았다. 자동 테스트는 실행하지 않았다.
- Discord `/gpt` 명령 등록 성공, GUINYOON bot은 1개 서버에서 online. ChatGPT 계정 로그인/동의, inference 요청, Codex 실행은 하지 않았다. Iseol 기존 runtime은 이 adapter에 미연결이며 BOT-01은 `in_progress` 유지.

### 2026-12-10 · BOT-02 local Codex 실행기 연결 · 작업 브랜치

- `/codex` host에서 owner allowlist, SQLite job service, 순차 worker 및 사용자 로그인된 Codex CLI를 연결했다. CLI 경로는 host config allowlist의 named workspace만 허용하고, review는 read-only, implement/test는 workspace-write sandbox와 network disabled config로 제한한다. CLI session은 ephemeral이며 command는 commit/push/deploy/external contact를 금지한다. 결과 요약은 owner의 `/codex status`에서 읽는다.
- 작업은 `CODEX_EXECUTION_ENABLED=true`가 명시됐을 때만 활성이다. 환경변수로 owner ID와 절대 workspace 경로 JSON을 설정해야 한다. `CODEX_MODEL_WORKSPACE`를 allowlist ID로 지정하면 `/model Codex`도 같은 local CLI로 read-only 응답을 한다. 기본 GPT 경로와 Discord 두 번째 bot 토론은 변경하지 않았다.
- focused Codex/config tests 32/32 및 `apps/discord` 전체 `npm test` 432/432, `npm run typecheck`, `npm run build` 통과. feature-list 123항목 검사·`git diff --check`도 통과했다. `codex login status`는 ChatGPT 로그인됨을 확인했지만 모델 호출·Discord login·slash REST registration은 하지 않았다.
- 실사용을 위해 사용자가 local `.env` 설정·봇 재시작 후 명시 `/codex request`를 내야 한다. `BOT-02`는 GPT provider 연결과 두 명령의 실제 Discord 검수가 남아 `in_progress`다.

### 2026-12-10 · BOT-01 Discord 수동 GPT 버튼·응답 제출 · 작업 브랜치

- `/debate`에 이설/구인윤 역할별 GPT prompt 버튼과 오너 전용 JSON modal 제출을 추가했다. 각 차례는 분리된 accountRef/model 표식, 현재 세션 pending event와 expected kind에 결속한다. 응답은 SQLite debate state에 기록하고 그 역할의 Discord client publication outbox를 통해 발행한다.
- discord.js 공식 buttons/modals 패턴을 따르고 owner authorization을 클릭·제출 양쪽에서 검사한다. synthetic manual-flow tests 2개와 controller turn tests 8개 통과, 앱 전체 424 tests 및 typecheck 통과. 실제 Discord·GPT·Codex 호출과 토큰 사용은 없었다.
- GPT 기능은 ChatGPT Plus 수동 복사/붙여넣기다. accountRef는 안내 표식이라 실제 계정 세션을 자동 선택하지 않으며, 봇의 자동 모델 대화는 GPT provider 연결 전까지 불가하다. Codex 개발 실행은 별도 명령/adapter 작업으로 남고 BOT-01은 `in_progress`.

### 2026-12-10 · BOT-01 role GPT adapter + default-off host wiring · 작업 브랜치

- Added role-specific `DebateAgent` routing over `ModelRequestRouter`, stable event request IDs, and strict JSON turn validation. `index.ts` now creates a second Discord client only behind exact `DUAL_BOT_DEBATE_ENABLED=true`, verifies both app identities before starting listeners, and cleans up the secondary client after partial startup failure.
- Focused adapter/host tests passed 4/4 each; `apps/discord` `npm test` passed 423/423, typecheck and build passed. Root `npm run verify` exited 0: 1185 core tests, 1172 pass / 0 fail / 13 skip; MCP 26/26, CLI 35/35, browser extension 34/34. Feature-list check and `git diff --check` passed.
- Tests used synthetic clients only. No Discord login/command registration, GPT provider call, Codex CLI, token, or runtime activation occurred. The in-house GPT callback remains disconnected, so BOT-01 stays `in_progress` and live discussion is not ready.

### 2026-12-10 · BOT-01 두 앱 명령 등록 계획 · `824d6a7`

- `DUAL_BOT_DEBATE_COMMANDS_ENABLED` 기본 비활성. 활성 계획은 이설·구인윤의 서로 다른 token과 application ID를 모두 검증한 다음 이설의 기존 명령+`/debate`, 구인윤의 `/debate`만 생성한다. `register-commands.ts`에서 이 plan을 사용하도록 했다. 실제 REST 등록은 호출하지 않았다.
- `apps/discord`: focused config/plan 15/15, 전체 `npm test` 415/415, `npm run build`, `git diff --check` 통과. 첫 전체 실행의 기존 `ux-time-flows.test.ts` Windows temp cleanup `EBUSY`는 단독 10/10 및 전체 재실행으로 재현되지 않았다. 독립 검토 blocker 0.
- 두 앱 원격 등록은 원자적이지 않아 한쪽만 성공할 수 있다는 복구 경계를 README에 기록했다. 로그인·등록·provider/AI 연결, BOT-01 runtime app entry wiring은 미완료라 `in_progress`.

### 2026-12-10 · MRO-02 relay shutdown fencing · PR #46 · `582ed6a`

- Host stop이 진행 중 heartbeat/claim 요청을 abort한다. 이미 command를 claim한 뒤에는 실행 전 취소만 handler를 막고, 이미 시작된 operation과 결과 ack는 기다린다. 합성 runtime 회귀 테스트를 추가했다.
- `apps/discord` 전체 411/411, typecheck/build 검증과 독립 검토 blocker 0. PR #46 CI `48431060645` 통과, develop merge `582ed6ac6626d1834186c6e323aa8088c5ff077a`.
- 실제 local factory control API가 없어 pause/resume/stop/status operation은 미연결이다. relay 설정·토큰·worker·실제 operation은 실행하지 않았고 MRO-02는 `in_progress`.

### 2026-12-10 · BOT-01 identity guard 통합 · PR #45 · `896a2b2`

- 두 client/account 매핑을 동결하고 startup·interaction·mention·publication 경계마다 Discord client ID를 재검증한다. 변경·불일치 시 listener/runtime을 정지한다. 회귀 테스트는 양쪽 bot의 불일치/미인증 케이스를 포함한다.
- `apps/discord` `npm test` 410/410, typecheck 및 PR #45 CI `48428732020` 통과 후 `896a2b22615e88f1e5bc8d281f7d115bbf29e387`로 squash 병합.
- 실제 계정 로그인, 명령 등록/provider 연결, 두 계정 runtime wiring과 device 검수는 하지 않았다. BOT-01은 `in_progress`.

### 2026-12-10 · BOT-01 debate client identity guard · `6e0dd07` / `501070f`

- `DualBotDebateApplication` checks both already-authenticated clients against their configured account IDs before attaching listeners. The follow-up snapshots and freezes the role/client/account mappings, then rechecks identities before interaction handling, mention processing, and publication. A missing or changed identity stops listeners/runtime and fails closed.
- Independent review found the first guard only ran at `start()`; the follow-up addresses that finding with snapshots and checks at each handling/publication boundary.
- Commits: `6e0dd07ca5dce11526191b495f5d20ffac577659`, `501070f6a0081c3035a1831df56b97daa1b9ce7c`. Later verification: `npm test` 410/410, `npm run typecheck`, and CI `48428732020`; PR #45 merged as `896a2b22615e88f1e5bc8d281f7d115bbf29e387`.
- App entry-point wiring is still absent (the current entry point creates one client); two-account runtime configuration, real agent/provider adapters, slash command REST registration, default-off startup integration, and live-device verification remain. No login, command registration, provider call, or runtime activation occurred. BOT-01 remains `in_progress`.

### 2026-12-10 · F-4 공유 증빙 응답 fixture · `7a5d77c`

- [완료 범위] `evidence.ai_usage` 입력·응답을 `command-io.schema.json`의 typed contract로 연결하고, 미선언 네이티브 산출물의 합성 GET 응답 fixture를 추가했다. F-4 catalog 갱신기와 generated surfaces도 동기화했다. feature-list는 `in_progress` 유지 및 2026-12-10 근거 갱신.
- [증거] catalog/surfaces 생성 성공, `git diff --check` 통과. PR [#44](https://github.com/guinyoon/career-on/pull/44) CI run `48340337481` 통과 및 `80389fb`로 develop squash 병합. automated tests는 로컬에서 실행하지 않았다. 제브리스에서는 PR #2·#3가 각각 `c9e21df`·`9b62f78`로 fork develop에 병합돼 입력/UI와 API adapter가 연결됐다.
- [경계/다음] 이 fixture는 합성 구조 일치만 설명하며 실제 artifact 사실성·파일 byte hash·대회 규정 준수·제출 권한을 증명하지 않는다. 운영 API/token/grant·AI 호출은 없다. F-4는 직접 포털 연결 및 별도 실환경 정책 검수가 남아 `in_progress`다.

### 2026-12-10 · F-4 제출 증빙 바인딩 · `9b62f78`

- [완료 범위] 제브리스에 `evidence.bind_submission` 수동 manifest 입력을 연결했다. 입력은 project/submission/version, file ID·선언 digest, 기존 artifact/activity 참조만 받고, 현재 증빙 원장과 비교한다. 확인은 submission ID·manifest digest에 묶이며, API가 현재 project version·artifact 단계·참조 digest를 다시 검사한다. 응답과 확인 카드는 파일 해시 검증 및 제출 승인이 아님을 표시한다.
- [증거] Jebris 포크 PR [#3](https://github.com/sunwoo162/jebris/pull/3) CI `48338296284` 통과, fork `develop`에 `9b62f78`로 squash 병합 후 기준 checkout fast-forward 동기화. Java 17 servlet-free compile, JS syntax check, diff check도 통과. 로컬 테스트 suite는 실행하지 않았다.
- [경계] 제출 파일 업로드·실제 grant/token 설정·증빙 API 호출·AI 호출은 없다. F-4는 정책/실환경 검수와 구인윤 포털 연결이 남아 `in_progress`다.

### 2026-12-10 · F-4 제브리스 산출물 선언 입력 · `c9e21df`

- [완료 범위] Jebris가 공유 `evidence.declare_artifact` 계약을 소비하도록 연결했다. 현재 프로젝트 문맥의 미선언 artifact와 digest만 확인하며, 명시적 확인 후 `activity:ingest`로 기록한다. 확인 문구는 artifact·digest·선언값에 묶고, 응답 불명 시 같은 값의 멱등 재시도만 허용한다. 기존 선언은 덮어쓰지 않는다. 제브리스 카드에 값·해시·확인/취소 입력 버튼을 표시한다.
- [증거] Jebris 포크 PR [#2](https://github.com/sunwoo162/jebris/pull/2)은 `c9e21df`로 `develop`에 병합됐다. CI `48336119444` 통과. Java 17 servlet-free 컴파일, 프론트 JS 구문 검사, `git diff --check` 통과. CI 최초 실패는 합성 명령 projection 및 고정 개수 누락이었고 fixture를 공유 계약 `3680f4b` 기준으로 동기화해 해결했다.
- [미완/다음] F-4는 submission 바인딩·정책/실환경 검수가 남아 `in_progress` 유지. 원본 Jebris `main`은 포크 `develop`보다 42개 커밋 뒤라, 이번 기능만 분리되지 않는 원본 PR은 만들지 않았다. 토큰·grant 설정·운영 활성화·실제 증빙 API 호출·AI 호출은 하지 않았다.

### 2026-12-09 · MRO-02 default-off relay runtime composition · `b276324`

- Added a runtime composition that starts the HTTPS relay only when the trusted host explicitly sets `CAREERON_REMOTE_WORKER_ENABLED=true` and injects local factory operations plus a target-version reader. The loop is not connected to the Discord app entry point; its stop handle aborts and awaits shutdown.
- In `apps/discord`, `npm ci --ignore-scripts` used the project lockfile; `npm run typecheck` passed. `node scripts/check-feature-list.mjs` and `git diff --check` passed. Automated tests were not run. Install output reported five moderate advisories; no audit fix was run.
- No env, token, API, worker, or factory operation was activated. Local operation adapters and relay host remain unconnected, so MRO-02 stays `in_progress`.
- PR #41 CI run `48236726110` passed and merged to develop as `3ae632a94a88e7e617658386e0dcf81f9318e00d`. Runtime remains unconnected to app startup and disabled.

### 2026-12-09 · BOT-02 prompt cancellation settlement · `aac47ee`

- The Codex job service now races executor completion against cancellation. An injected executor that ignores abort can no longer leave the ledger running until the full timeout; cancellation settles as `cancelled`, while timeout remains `executor_timeout`.
- In `apps/discord`, `npm ci --ignore-scripts` restored locked dependencies and `npm run typecheck` passed. Automated tests were not run. Install output reported five moderate advisories; no audit fix was run.
- This does not terminate an underlying process that ignores abort. No Codex CLI, token, or AI call is connected; BOT-02 remains `in_progress`.
- PR #40 CI run `48236060406` passed and merged to develop as `69efed82cf3c5777f5435135bacd57272ddb4ceb`.

### 2026-12-09 · F-4 persisted metadata identity check · `becfd00`

- `artifactId` and `submissionId` inside persisted AI evidence metadata must match the SQLite key used to retrieve each row. A mismatch now fails with `contract_violation`.
- `node --check src/ai-usage-evidence-ledger.mjs`, `node scripts/check-feature-list.mjs`, and `git diff --check` passed. Automated tests were not run.
- F-4 remains `in_progress`; declaration editing UI/API, shared response fixtures, and real artifact/policy verification remain. No AI call, operating activation, or real grant creation.

### 2026-12-09 · BOT-02 model request timeout boundary · 작업 브랜치

- `/model` catalog lookup defers its ephemeral Discord response before waiting, then edits with the catalog or timeout result. Custom model catalog lookup and GPT/Codex/custom adapter calls receive an `AbortSignal`, with a default 90-second request timeout configurable from 1–120 seconds. Timeout returns `request_timeout`; it never silently falls back to GPT. Codex job executions have a default 15-minute, configurable 1-second–60-minute hard timeout and persist `executor_timeout`.
- PR #35 CI `48232096143` passed; merge `c3b5c9695c4295b1b3410db86770763b6f146b47`. PR #36 CI `48232860854` passed; merge `96bb2a2a97764265bba98fa6f9287e6826728275`. Cancellation depends on the injected adapter/executor honoring the signal; the outer job still times out if it does not, but the underlying external process could continue. Providers/accounts/tokens remain unconnected.

### 2026-12-09 · BOT-02 Discord output safety · 작업 브랜치

- Model catalog/results and Codex job/log output are clipped to 1,850 characters for Discord. Model result `@` tokens are neutralized; other dynamic replies disable mention parsing. Truncation avoids ending on a high surrogate.
- Independent review found and closed one omitted mention-disable path in the no-request custom model label reply. PR #34 CI `48230999214` passed; merge commit `04fcb2f7561a923222d4199b8525d8f23ba0fd45` (first run failed on the mock's string `editReply` contract, fixed before pass). No router, account, token, provider, or Codex executor connection changed. No model/Codex call.

### 2026-12-09 · BOT-01 mention claim fencing · PR #33 `e06c7fa`

- Added a per-claim token to the durable mention inbox. When a stale processing row is reclaimed, the old handler can no longer complete or release the new claim, and cannot return a duplicate reply. Existing SQLite files gain a nullable token column.
- Recheck after `ALTER TABLE` handles another process winning the nullable-column migration race. The old callback itself is not cancelled, so external callback work may overlap after lease expiry; token fences persistence and reply delivery only. No Discord/AI execution. Independent review and CI `48229809694` passed; merge commit `e06c7fadc01c360dae7e74e1cb3592bcc3c2204f`. BOT-01 remains `in_progress` for app entry/login/provider integration.

### 2026-12-09 · MRO-03 approval target display · 작업 브랜치

- Approval request, pending approval list, confirmation, and status cards now display the stored task ID and expected version; task identifiers are escaped for Discord inline-code rendering. Factory-wide commands show “대상 공장 전체.”
- Independent review found no blocking issue; feature-list consistency and `git diff --check` passed. Display-only change; no command payload or stored target changes. Tests/typecheck not run.

### 2026-12-09 · MRO-03 Discord result status button · PR #31 `cef40d9`

- Added a read-only “결과 확인” button after owner approval. Its custom ID carries the command ID and catalog version; the handler rechecks the clicking principal, command ownership, and catalog version before rendering current status.
- Independent review and CI `48227732296` passed; merge commit `cef40d9f8fe6c54b021b1bf55ec9ec3de37ea813`. Discord registration/login, worker/relay, AI calls, and tokens remain untouched. MRO-03 stays `in_progress` for real-account/device verification and completed result routing.

### 2026-12-09 · MRO-02 outbound relay response bound · 작업 브랜치

- Replaced full-body `response.text()` buffering with a stream reader that retains at most 32 KiB and cancels an oversized response before JSON parsing.
- Independent review found no blocking issue; `git diff --check` passed. Tests/typecheck were not run. No relay, worker, factory operation, token, or operational setting was activated. MRO-02 remains `in_progress` pending a real factory operation model and default-off runtime composition.

### 2026-12-09 · MRO-02 fixed factory handler port · PR #28 `60ef254`

- Added a fixed handler map for `factory.status`, `factory.pause`, `task.resume`, and `task.stop`. It validates command/payload/target identity, passes the durable command ID plus expected task version to explicitly injected local operations, and validates bounded status/count responses.
- PR #28 CI `48225017763` passed and merge commit is `60ef2542650a1542346a79c1e6c8ffae6cd78d08`; independent review found no blocking issue. No local tests/typecheck were run. Actual operation implementation, worker startup, relay token, and server setting remain unconnected.

### 2026-12-09 · MRO-01 worker lease clock consistency · PR #26 `016ccad`

- Fixed `MobileCommandWorker.processOne()` to settle completion/failure using the supplied operation time plus actual elapsed wall time. A caller using a synthetic timestamp no longer compares its lease with the machine's unrelated epoch.
- PR #26 CI `48099888438` passed and merge commit is `016ccad27790ca29a8317205f92cc9ee44c69be8`. No local tests/typecheck were run and no test files were changed; MRO-01 remains `in_progress` for API/client integration.

### 2026-12-09 · BOT-01 application bundle synthetic walkthrough · PR #24 `cf94506`

- `debate:transport-demo` now instantiates `DualBotDebateApplication` through the explicit startup gate, sends a synthetic `/debate start` interaction, then routes an owner mention through its inbox, fixed agents, per-role outbox, and summary reply. Stores are in-memory and clients are local EventEmitters.
- PR #24 CI `48098146145` passed and merge commit is `cf945067504f6cc86ab754a5941fd464d31dc310`. No local test/typecheck or demo execution was run. `index.ts`, command registration, real clients, providers, and tokens remain untouched.

### 2026-12-09 · BOT-01 default-off app startup gate · PR #22 `34e71a3`

- `DUAL_BOT_DEBATE_ENABLED` is true only for the exact string `true`; `startDualBotDebateIfEnabled()` does not call the factory in the disabled case. Existing command registry and `index.ts` remain untouched, so this does not register commands or log in clients.
- PR #22 CI `48096137143` passed and merge commit is `34e71a33478c550eedfa76098e59787232a2b20c`. No local test/typecheck was run. Actual clients/provider adapters and an enabled host startup remain unconfigured and unauthorized.

### 2026-12-09 · BOT-01 synthetic transport demo · PR #20 `bb6b046`

- Added `npm run debate:transport-demo`, an in-process owner mention → durable inbox → two fixed synthetic agents → per-role outbox dispatch → owner summary walkthrough using memory SQLite and fake Discord clients.
- PR #20 CI run `48094200667` passed (`verify`, Discord typecheck/tests, and progress tracker); squash merge `bb6b0460cbfe0ded8005202d52617b045944eb4b`. No local tests/typecheck were run. The demo performs no network, login, provider call, command registration, or file-backed database write.
- BOT-01 remains `in_progress`; command registration, default-disabled app startup wiring, real account/provider configuration, and live-device verification remain separate unfinished work.

### 2026-12-08 · BOT-01 app bundle 통합 · PR #18 `7cbeb4b`

- First CI `48053490517` failed Discord typecheck because `botUserIds` was not passed to the adapter; fix `e437f1b` was pushed. Rerun `48053939236` passed verify, Discord typecheck/test, and progress tracker. PR #18 merged as `7cbeb4b543fbb2bdfba50c2e932483b83f71fa0e`.
- Full bundle is in develop but remains dormant and is not instantiated in `index.ts`; no login, command registration, provider, or live operation.

### 2026-12-08 · BOT-01 application composition bundle · 작업 브랜치

- `DualBotDebateApplication` composes injected clients/agents with durable stores, owner controller, command adapter, mention runtime and turn dispatcher. It validates account mapping and only attaches listeners on explicit `start()`; it never logs in/registers commands.
- Not instantiated; no DB or external activity. PR #18 CI rerun `48053939236` passed verify/typecheck/test. Local typecheck/test not run; feature-list/JSON/whitespace checks passed.

### 2026-12-08 · BOT-01 publication recovery · PR #17 통합

- PR #17 CI `48052589788` passed and merge commit is `76f7e3bca81b2714c9627788aa7a2a4ad11479f8`. Owner can inspect publication states and explicitly requeue one uncertain item; no message send from the button.

### 2026-12-08 · BOT-01 explicit uncertain publication retry · 작업 브랜치

- Owner-only result now summarizes pending/delivered/uncertain publication counts and exposes per-event retry buttons for uncertain items. Owner controller verifies session ownership; outbox state transition only accepts the matching uncertain row.
- PR #17 CI `48052589788` passed. Retry button warns that the prior Discord send may already have succeeded; it only requeues and does not send. Dispatcher remains uncalled.

### 2026-12-08 · BOT-01 publication outbox 통합 · PR #16

- PR #16 CI `48051808114` 통과 후 merge `c1904bc3f5dc84f65c634e4da3e2dbdc71410332`. Outbox and per-role dispatcher code are in develop, but not connected to production app/login.

### 2026-12-08 · BOT-01 turn publication outbox · 작업 브랜치

- Debate runner의 idempotent turn callback 재생과 per-role Discord client 발행용 SQLite outbox/dispatcher를 추가했다. Content는 debate store에만 두고 receipt만 별도 DB에 저장한다. expired claim과 불명확 send는 `uncertain`으로 종료해 자동 duplicate-send를 피한다.
- PR #16 CI `48051808114`에서 typecheck/test 통과. dispatcher는 호출하지 않았고 app wiring도 없다.

### 2026-12-08 · BOT-01 `/debate` adapter·owner controller 통합 · `34f81b3` / `330362a`

- PR #13·14·15 CI runs `48048903293`, `48049795807`, `48050618984` 모두 verify, Discord typecheck/test, progress tracker 성공. Owner mention context, transaction-bound decision controller, slash adapter/builder를 develop에 반영했다.
- Slash adapter는 app/registration 미연결이다. 운영 계정/token/provider/실기기 확인 금지 상태 유지.

### 2026-12-08 · BOT-01 slash command adapter · 작업 브랜치

- `/debate start`와 `/debate result`, owner-only decision buttons를 만드는 adapter/builder를 추가했다. PR #15 CI `48050618984` 통과. Builder와 adapter는 아직 index/registration에 연결하지 않았고 실제 Discord write/API는 실행하지 않았다.

### 2026-12-08 · BOT-01 owner session controller · PR #14 통합

- PR #14 CI `48049795807` 통과 후 merge `34f81b3f16c5183cc870c400a928815cd3a8008f`. Owner-only start/read/decision API와 transaction 안 pendingEventId 재확인이 develop에 있다.

### 2026-12-08 · BOT-01 owner controller · 작업 브랜치

- Owner allowlist controller가 토론 start/read/decision API를 감싼다. Decision requires exact pending event ID and checks under the same SQLite debate transaction, so stale buttons are rejected. No slash command is registered or app-wired.
- PR #14 CI `48049795807`에서 typecheck/test 통과. No account/login/provider call.

### 2026-12-08 · BOT-01 owner mention context · 작업 브랜치

- Debate runner에 optional ownerPrompt context를 전달하고, 명시적으로 선택 시 bounded debate 결과를 mention callback용으로 요약하는 processor factory를 추가했다.
- 앱 entry point와 실제 agent/provider에 연결하지 않았다. 모델 호출은 없다. per-role turn publication/outbox와 owner session command는 다음 단계다. CI 전 미검증.

### 2026-12-08 · BOT-01 runtime composition + binding resolver 통합 · `4c203ca` / `e2e03df`

- PR #10 (`48046052467`)과 #11 (`48046815627`)의 verify, Discord typecheck/test, progress tracker가 모두 성공하고 squash merge되었다. 런타임 composition은 explicit start만 지원하고, binding은 unique active guild/channel/root session에 한정한다.
- production index/login/provider에는 연결하지 않았다. 실계정·token·command registration·AI/Codex 호출·기기 검수는 미실시. BOT-01은 계속 `in_progress`; 다음은 owner session interaction과 injected turn/publish 계약이다.

### 2026-12-08 · BOT-01 active session binding resolver · 작업 브랜치

- DebateStore에 정확한 guild/channel/root를 가진 활성 session 조회를 넣고, runtime 기본 resolver는 결과가 1개일 때만 binding을 반환한다. task/revision/actor는 inbox가 재확인한다. SQLite query는 파라미터 바인딩이다.
- PR #11 CI `48046815627`에서 typecheck·tests 통과. 실제 token/login/provider 호출 없음.

### 2026-12-08 · BOT-01 mention runtime composition · 작업 브랜치

- `createDualBotDebateRuntime`가 두 client + durable inbox + session binding + processor를 묶되 명시적인 `start()` 전에는 listener를 연결하지 않도록 구현했다. 같은 client 객체를 두 역할에 재사용하면 생성 실패한다. 앱 entry point에는 아직 연결하지 않았다.
- 실제 계정·토큰·login·AI/provider·등록은 호출하지 않는다. 테스트/typecheck는 아직 실행하지 않았으므로 CI 전에는 미검증이다. 다음: PR CI 결과 확인 후 opt-in runtime config와 binding index.

### 2026-12-08 · MRO-03/BOT-01 PR 통합 · `b6976cb` / `4b19a89`

- Career On PR #8 CI run `48043763908`과 Jebris PR #1 CI run `48043810006`이 성공하고 양쪽 `develop`에 병합됐다. Career On merge `b6976cbb5ca692b623108d2a09fbe531f69d3fcf`; Jebris merge `4b19a8905fe7f8b258c439dd352c6c6aed215dab`.
- MRO-03은 공통 catalog payload parity와 Jebris `company.status`/`opportunity.search`를 반영했다. BOT-01은 SQLite mention inbox의 중복·재시도 경계와 두 클라이언트 bridge adapter를 추가했다. Inbox callback은 아직 production composition root에 연결되지 않았다.
- 둘 다 `in_progress`: 실제 계정·토큰·명령 등록·provider 연결·실기기 검수는 하지 않았다. Jebris의 세 기존 dirty fixture는 보존했다. 다음은 tokenless 합성 검증이 가능한 runtime composition이며 실제 로그인/API 호출은 금지 상태다.

### 2026-12-08 · MRO-03 입력 parity + BOT-01 mention inbox · Career On/Jebris

- [구현] 공통 모바일 ledger 8개 command 이름과 payload 예시·타입을 Career On 카탈로그 테스트에서 대조한다. Jebris 규칙 라우터에 `company.status`, `opportunity.search`를 추가해 `{}`를 공통 entry로 제출하며, 고정 gateway의 집계 현황과 최대 5개 열린 공고 제목만 돌려준다. Career On Jebris ingress에는 `work:read`와 `opportunity:read`만 보태고 승인 scope는 계속 제외했다.
- [구현/한계] mention inbox는 영속 SQLite receipt, event ID 멱등, exact debate binding, stale claim reclaim, retry-after-callback-failure를 제공한다. 완료 중복은 응답 재전송을 막는 at-most-once 정책이다. processor는 주입형이며 Discord 실제 listener·두 모델 adapter에 아직 연결되지 않았다.
- [검증] Career On focused 22/22·Discord typecheck, Jebris 96소스·49/49 테스트 클래스. 실계정/API/model 호출 0. 기존 Jebris fixture 3개는 기존 변경 그대로 보존한다.
- [남음] 기능들은 로컬 브랜치에서 커밋/PR 후 dependency order대로 통합한다. MRO-03/BOT-01은 계속 `in_progress`; token·등록·provider·운영 활성화·실기기 확인은 미실시.

### 2026-12-08 · MRO-03 포털·CLI·MCP 공통 모바일 입구 · Career On 작업 브랜치

- [구현] 포털은 창업자 인증 뒤 server-only 별도 token으로 공통 entry에 submit/status를 전달한다. CLI·MCP는 기존 GET-only API client와 분리된 별도 HTTPS/loopback client를 사용하고 각각 기본 비활성·별도 token opt-in이다. 재시도 idempotency key, allowlist, TTL, status ID 검증을 적용했다. MCP submit은 queued write로 표시하며 원장 접수만 한다.
- [계약/경계] 공통 envelope와 transport client는 `src/mobile-entry-client.mjs`에 두어 zero-dependency core import 규칙을 지킨다. CLI `mobile`과 MCP `careeron_mobile_*`는 domain command가 아니라 명시적으로 catalog parity 검사되는 entry transport utility이며, 실제 command/payload 판정은 기존 shared mobile catalog/API가 맡는다. 입력 catalog 차이가 남은 `opportunity.search`는 제브리스 경로에 새로 허용하지 않았다.
- [검증] 루트 `npm run verify` 종료0: syntax·core dependency·architecture, 39 command catalog, core·MCP·CLI·browser-extension suites 통과. Discord focused 21/21 및 typecheck, CLI 35/35, MCP 26/26, portal/mobile client 13개와 합성 Chromium 통합 흐름 통과. 이전 승인 재시도 화면 검증은 실제 pending work intent 안내문에 맞췄다.
- [검증/남음] PR #7 CI run `48032959586` success(verify, Discord typecheck/test, progress tracker). MRO-03은 `in_progress`; 실 token/owner/worker/proxy와 Discord 등록·두 실제 앱·전화기·실환경 확인은 하지 않았다. 실제 AI/model/Codex 실행, 운영 연결, 외부 효과, merge/deploy도 없다.

### 2026-12-08 · MRO-03 Jebris 공통 모바일 명령 입구 · Jebris `6aa2005`

- [구인윤] `POST /v1/mobile/entry`를 source-bound `CommonCommandEntryAdapter`에 연결했다. Jebris token의 principal은 설정 시 `jebris` source와 `factory:read`, `team:read`, `review:read`, `task:control`, `factory:control`만 받으며 승인 scope는 없다. 같은 owner subject·intent key를 Jebris/portal이 재사용하면 원장 작업 하나에 합쳐지고, Jebris 단독 token은 owner 승인 identity가 없거나 Discord owner가 둘 이상인데 별도 owner API token이 없으면 시작을 거부한다.
- [제브리스] 모바일 명령 client와 규칙 라우터를 AssistantService에 연결했다. HTTPS 고정 경로 `/v1/mobile/entry` 및 상태 조회만 쓰고, owner member ID allowlist와 기본 off를 적용한다. 공장 상태/일시정지, 팀 업무 목록, 검수 결과, 버전이 명시된 작업 재개/중지, 요청 상태 확인을 처리한다. 재개·중지·공장 변경은 owner 승인을 안내하고, Jebris는 승인할 수 없다. member ID·대화·일정은 백엔드로 보내지 않고, 규칙 명령은 AI 호출 경로보다 먼저 끝난다. 신규 OSS 패키지 없이 JDK HttpClient와 기존 JSON 유틸을 재사용한다.
- [검증] Discord workspace `npm run typecheck` 종료0, `npm test` 406/406. `npm run program:check` 123개 항목과 명령 카탈로그 39개 parity 통과. 제브리스 전체 96 Java 소스 compile + 49/49 테스트를 공유 contracts 지정/standalone 두 모드에서 통과했고, CI run `48026846117`도 성공했다. pinned projection은 Jebris가 소비하는 W-3/Studio/mobile 명령 18개와 input schema를 포함하며 shared-source drift를 비교한다. JDK17 Servlet API 6.0.0은 프로젝트 SHA256 검증 downloader로 빌드 캐시에만 받았다. Discord API 경로는 합성 bearer와 127.0.0.1, Java caller는 주입 transport로만 검사했다.
- [남은 일/금지] W-3 전체 catalog와 mobile ledger의 payload parity, `opportunity.search` 기존 J-1 입력 계약 차이, 포털/CLI/MCP caller, 모바일 UI/실기기·실환경 확인은 남아 MRO-03은 in_progress다. `MOBILE_OPS_JEBRIS_API_TOKEN`, owner ID/member allowlist, HTTPS proxy, Discord login/명령 등록, worker 실행·AI 호출은 전혀 설정하지 않았다. 기존 J-1 및 J-2 상태는 바꾸지 않는다. Jebris commit `6aa2005`은 PR #1, Career On commit `05c03e8`은 PR #7에 있다. 두 PR은 open 상태이며 merge/deploy하지 않았다.

### 2026-12-08 · 모바일/Discord 상호 연결 계약 · `feat/CONTEST-AUTO-14-contest-lifecycle`

- [확인] 창업자 지시에 따라 동일 worktree에서 읽기·쓰기 경계를 분리해 Codex 작업 원장과 공통 명령 입구를 병렬 구현했다. `03e8a71` 공통 어댑터는 새 카탈로그를 복제하지 않고 기존 `mobileCommandCatalog`·`MobileCommandLedger`를 주입받아 Discord/포털/제브리스/CLI/MCP 공통 요청 envelope, scope·payload·멱등성·만료·오류 변환을 제공한다. `5834810`/`543b082`/`08e191e` Codex 개발 작업 도메인은 SQLite 영속화, allowlist·scope·멱등 제출·원자 worker claim·취소·재시작 복구·로그/결과 상한과 주입 실행기 경계를 만든다. 새 `/codex request|status|cancel` 명령은 작업 원장으로 연결되나 host worker가 없으면 비활성이다. `/remote`는 공통 어댑터를 통과하도록 연결했다.
- [GPT 경계] 기존 GUINYOON GPT는 자동 API 호출이 아니라 작업별 ChatGPT Plus 수동 handoff다. handoff에는 employee/task/version과 `work:write`, `agent-account:manage`가 필요하고 Discord 사용자에서 founder principal로 가는 승인된 identity path가 없다. 그래서 Discord 자유 문장을 GPT handoff에 직접 연결하지 않고 `/model`의 기본 GPT도 미연결로 표시하도록 수정했다. Codex 계정 로그인/실행 및 provider 호출은 하지 않았다.
- [검증] 최신 `apps/discord` typecheck 통과; 전체 404/404 통과. 첫 병렬 실행은 기존 `ux-time-flows` 임시 폴더 정리 `EBUSY` 1건이 있었고, 그 파일 단독 10/10 및 전체 재실행 404/404 통과. 루트 `npm run verify` 종료0: syntax 568, core dependency 876 imports 허용, architecture 214 modules/0 missing/0 cycles, catalog 39 parity; core/MCP/CLI/browser extension 전부 통과, browser-extension 34/34. feature-list 123개 consistency와 `git diff --check` 통과. 변경은 PR #7에 push 전이다.
- [남은 일] `/remote` Discord 외 portal/Jebris/CLI/MCP 실제 호출, mobile API/outbound relay 운영 adapter, 두 Discord 계정 런타임·두 번째 앱 명령 등록·공동 토론 provider 연결, GPT handoff를 위한 별도 승인된 Discord→founder principal과 task-aware UI, Codex 작업자/실행기 활성화 및 `recoverInterruptedJobs()` startup hook, 사용자 모델 계정 카탈로그, 실기기·실환경 검수가 남아 있다. `MODEL_OWNER_DISCORD_IDS`, 두 번째 app ID는 비어 있다. 실제 Discord 로그인·등록·owner ID 설정·토큰/모델 호출·Codex 실행·production/relay activation은 하지 않는다. 전체 MRO/BOT 항목은 in_progress다.

### 2026-12-08 · 모바일 원격 운영 + 두 봇 프로토타입 · `feat/CONTEST-AUTO-14-contest-lifecycle`

- [구현] 공모전 포털 버튼의 기획 시작/개발 시작 동작·결과 표시, 이설/구인윤 토론 상태 엔진·SQLite 트랜잭션·별도 계정 mock runner·로컬 역할 입력 시뮬레이터·명시 멘션 Discord bridge adapter, 모바일 command ledger/HTTP handler/HTTPS outbound PC client, 버전 검증, Discord `/remote request|approvals|status|factory`와 버전 묶인 owner 확인 버튼을 추가했다. HTTP handler는 listener를 열지 않고 모바일 제출·오너 확인·승인대기 목록·상태조회와 worker heartbeat/claim/result를 한 원장에 연결한다. `/remote`는 `MOBILE_OPS_OWNER_DISCORD_IDS`가 비어 있으면 꺼져 있다. 공통 catalog planned 항목 5개와 generated surfaces, 요구사항 MRO-001~012 및 MRO/BOT feature 추적을 기록했다.
- [검증] 최신 `apps/discord` typecheck 0, test 373/373, catalog checker 39 commands/offline parity, feature-list 123항목 consistent, 로컬 토론 CLI 합성 완료. API 통합 테스트는 가짜 인증으로 127.0.0.1 임시 포트를 사용했다. Root `npm run verify`는 이번 변경 전 실행에서 종료0: 1184/1171 통과/0 실패/13 skip, MCP24/24, CLI34/34, browser-extension34/34. 실AI·Discord 로그인·봇 등록·외부 relay·Codex 실행 0.
- [모델 선택 갱신] `/model` slash command와 요청 단위 provider 선택 경계 구현. 기본 GPT는 봇별 별도 accountRef로 기존 GUINYOON GPT 프로그램에 위임하도록 두었고, `codex` 및 연결 목록에 등록된 custom model ID를 명시 선택할 수 있다. GPT API 직접 호출 없음. Discord host runtime에는 GPT program/Codex/custom 실행 어댑터가 아직 주입되지 않아 실제 요청은 fail-closed이며 모델 목록 확인만 가능하다. BOT-02는 in_progress로 갱신. `apps/discord` typecheck와 379 tests 통과, feature-list 검사·diff check 통과.
- [남은 일] PR #7에 커밋 push 완료, merge/deploy는 안 했다. owner Discord/API token과 PC worker token은 예시 환경 변수만 문서화했으며 실제 값은 입력하지 않았다. mention bridge에 두 실제 Discord client와 agent callback 연결, PC relay factory action handler, HTTPS reverse proxy 구성, 제브리스·포털·CLI/MCP adapters, 모바일 실기기 검수, 두 Discord 앱/토큰 설정, 실제 GPT 프로그램 adapter·Codex executor·custom model 계정 카탈로그는 미연결이다. MRO-01/02/03, BOT-01/02는 in_progress, 나머지 새 항목은 todo. localhost:7790/9333 공개·운영 활성화 금지 유지.

### 2026-12-06 · 묶음 6 위험 항목 4건 통합 · Claude(창업자 확인)

- [한 일] 창업자 확인("ㅇㅇ 진행해", 추천 정책대로, 2026-12-06) 후 P1-L → P1-K2 → X-7 → F-13 순서로 최신 develop 위에 rebase·재검증·squash·push. 각 항목 `evidence.founderConfirmed: 2026-12-06`.
- [검증] 마지막(F-13) 기준 verify 1171 pass/0 fail/13 skip, MCP 24/24, CLI 34/34, 확장 34/34, typecheck:discord 0, test:discord 337/337, 명령 카탈로그 34, feature-list 일치, diff --check 0.
- [충돌 정리] `apps/discord/package.json` 테스트 목록은 양쪽을 모두 남기고, §8 기록도 양쪽을 모두 남겼다.
- [운영에서 따로 승인] P1-L 실제 재처리·삭제, P1-K2 V17 운영 적용과 실제 data/ 이전, X-7 허용 목록 설정과 principal 발급, F-13 `/recruit` 명령 등록·계정 매핑·팀원 추가 API(데이터 구조 변경).

### 2026-12-06 · F-13 팀원 모집 · feat/F-13-team-recruit (Claude 단건, 미push)

- [구현] `apps/discord/src/services/team-recruit.ts`(순수 상태 전이+`data/team-recruit.json` 0600 저장, 손상 시 fail-closed), `team-recruit-backend.ts`(백엔드 확인·actorRef), `team-recruit-discord.ts`(`/recruit open|mine|forget`, 모집 글 버튼, 역할 선택, 소개 모달, 리드 검토 패널, 5분 마감·보존 점검). index·register-commands·guild-reset 연결.
- [흐름] 리드(프로젝트 카테고리 채널 관리 권한)가 프로젝트 채널에서 역할·기술·마감·인원·백엔드 프로젝트 id로 글을 올림 → 팀원이 [지원하기]로 역할+소개(선택) → 리드만 ephemeral 검토 화면에서 수락/거절 → 수락은 멱등, 프로젝트당 팀원 기록 1건, 인원이 차면 마감.
- [개인정보] 저장 신원은 Discord 사용자 id뿐(프로필·DM·메시지 미수집). 소개는 리드 ephemeral에만, 결정 시 삭제. 공개 글은 수만, 멘션 없음. 본인 지원 취소=삭제, `/recruit forget` 전체 삭제, 마감 30일 뒤 자동 삭제, 서버 초기화 시 삭제. 이메일·전화번호 거부. 백엔드로 Discord id 미전송(F-3처럼 운영자 매핑 `TEAM_RECRUIT_ACTOR_BINDINGS`의 불투명 actorRef만).
- [백엔드] 기존 `GET /v1/projects/{id}/tasks?limit=1`(team:read)로 프로젝트 확인(404면 게시 거부). /v1 팀원 쓰기 경로 없음 → 로컬 `needs_backend`/`needs_actor_binding`로 기록, 아무것도 보내지 않음. 제안 경로는 API.md F-13 절.
- [검증] npm run verify 종료0: 본체 1172/1159통과/실패0/skip13·MCP24/24·CLI34/34·카탈로그33. typecheck:discord 0, test:discord 318/318(신규 21). check-feature-list·git diff --check 0. 합성 id만, 토큰·Discord 로그인·실메시지 0.
- [남음] 창업자 대기: risk privacy라 push 확인 필요(founder push confirmation pending). /v1 팀원 쓰기 경로+스키마(data-migration), 실제 actorRef 매핑·principal·`recruit` 명령 등록 승인, 실 Discord 왕복 검증, 합류자 프로젝트 채널 권한 부여는 범위 밖.

### 2026-12-06 · X-7 라우터 Origin 예외 후보 · feat/X-7-browser-extension (push 안 함, 창업자 확인 대기)

- [한 일] `src/api-v1/router.mjs`: Origin 헤더가 있는 요청은 계속 403 `forbidden`이고, 예외는 (1) `Origin`이 `CAREERON_V1_EXTENSION_ORIGINS`(쉼표 구분 `[a-p]{32}` 최대 8개, 기본 비어 있음, 형식 오류 하나면 전체 불허)의 `chrome-extension://<id>`와 정확히 일치 (2) `POST /v1/candidates/batches` (3) 주체 `plugin:browser-extension`을 모두 만족할 때뿐이다. (1)(2)는 인증 전, (3)은 인증 직후 라우트 조회 전에 검사한다. CORS 헤더·OPTIONS 처리 없음(호스트 권한 받은 확장 페이지는 CORS 대상 아님). `extensionOrigins()` 상태 노출.
- [테스트] `test/api-v1-extension-origin.test.mjs` 4건: 허용 1건(201·재생·access-control 헤더 0), 조건별 단독 실패(다른 ID·대소문자·끝 슬래시·moz-extension·https·null·빈 값, 다른 candidate:ingest 주체, health·principal·배치 조회·원장·OPTIONS·GET·prep-requests·끝 슬래시 경로·없는 경로) 모두 403, 미설정·빈 값·형식 오류·중복 allowlist 403, env 경로 동작. 확장 `backend.test.mjs`는 기본 403과 allowlist 시 검증 대기 접수를 브라우저 Origin으로 확인.
- [문서] API.md §2.1.3, GO-LIVE §5(운영 allowlist·principal·토큰은 승인), 확장 README, feature-list X-7 → in_progress·risk security·founder push confirmation pending(founderConfirmed 없음).
- [검증] `npm run verify` 종료 0: 본체 1167/1154 통과/실패 0/건너뜀 13, MCP 24/24, CLI 34/34, 브라우저 확장 34/34. `check-command-catalog` 34개 일치, `check-feature-list` 일치, `git diff --check` 0.
- [창업자 대기] 보안 정책 변경이라 이 예외의 develop push 여부, 운영 `CAREERON_V1_EXTENSION_ORIGINS` 값, 확장 ID 고정 방식(manifest `key` 또는 스토어), principal·토큰 발급. 실제 Chrome·Edge 확인 [미확인].

### 2026-12-05 · X-7 브라우저 확장 공고 후보 접수 · feat/X-7-browser-extension (push 안 함)

- [한 일] `apps/browser-extension/` 워크스페이스. 순수 MV3(Chrome·Edge), 외부 패키지 0. WXT(MIT)를 검토했으나 페이지 2개·요청 1종에 빌드 체인이 과해 채택하지 않았다(README 기록). 팝업이 현재 탭 주소·제목·선택 텍스트만 읽고(activeTab+scripting 고정 함수 1개), 확인 화면에서 "후보로 접수"를 누를 때만 후보 1건 배치를 `POST /v1/candidates/batches`로 보낸다. producer `careeron.browser-extension@0.1.0`, sourceHealth `partial`, listingId `url:sha256:…`, Idempotency-Key=batchId, 재시도는 같은 배치 재전송. 결과는 항상 검증 대기이고 검증 표시는 없다.
- [보안] 권한 activeTab·scripting·storage, 호스트 권한은 옵션 저장 때 설정한 백엔드 호스트 하나만 optional로 요청. content script·백그라운드·원격 코드 없음, 엄격 CSP. https(루프백만 http), 리다이렉트 거부, 응답·요청 64 KiB, 10초. 토큰은 사용자가 옵션에서 입력해 storage.local에만 두고 표시·로그 0. 페이지 값은 제어·bidi·폭0 문자 제거, 길이 상한, http(s)만, 사용자 정보 URL 거부, fragment·토큰류 query 제거.
- [카탈로그] `candidate.ingest`(write, confirmation required, candidate:ingest) 추가, 새 binding `browserExtension`과 parity 검사(`lib/commands.js` ↔ 카탈로그). surfaces.json 재생성. 카탈로그 34개.
- [검증] `npm run verify` 종료 0: 본체 1163/1150 통과/실패 0/건너뜀 13, MCP 24/24, CLI 34/34, 브라우저 확장 33/33(가짜 chrome·127.0.0.1 가짜 서버, 실제 /v1 라우터+후보 원장 메모리 SQLite, 실행마다 합성 토큰). `check-feature-list` 일치, `git diff --check` 0.
- [창업자 대기 → blocked] `/v1` 라우터는 Origin 헤더가 있는 요청을 모두 403 `forbidden`으로 거부한다(`src/api-v1/router.mjs`). 브라우저는 확장 POST에 `Origin: chrome-extension://<id>`를 붙이므로 실제 브라우저 접수는 지금 403이다. 확장 출처를 허용할지(예: 등록한 확장 ID만, `plugin:` 주체·candidate:ingest 경로 한정)는 보안 정책 결정이라 만들지 않았다. 테스트가 현재 거부 동작을 고정한다. 브라우저가 Origin을 붙인다는 점과 실제 Chrome·Edge 로드는 [미확인]. 운영 principal·토큰 발급도 창업자 승인 사항.

### 2026-12-05 · P1-K2 이설 data/*.json → WorkStore 이전 · feat/P1-K2-discord-state (미push)

- [한 일] erd/iseol.md §2 배치대로 스키마 V17(`src/discord-state-schema.mjs`: integration_hook·integration_source·source_cursor·external_link·team_vote·team_vote_ballot·scrum_entry·review_run·calendar_sync + 영수증 2표)을 추가했다. PROJECT·PROJECT_TASK는 기존 `project`·`task`(+`work_history`, outbox 없음)로 같은 ID를 유지해 옮긴다. `src/discord-state.mjs`·`scripts/migrate-discord-state.mjs`: `--plan`(읽기 전용, 메모리 리허설)·`--apply`(백업 후 1트랜잭션, 투영 digest 검증 뒤 COMMIT, 영수증)·`--verify`·`--rollback`(바뀐 행이 없을 때만 영수증 행 정확히 삭제). 설치별 1회: 같은 원본 재실행은 변경 없음, 바뀐 원본은 거부. `scripts/migrate-enterprise-data-v17.mjs`가 V16 스크립트를 대체한다.
- [유지·비밀] Discord 채널·메시지·길드 ID, 스크럼 알림 날짜, 공모전 피드, GitHub 사용자 연결, 음악·음성은 apps/discord JSON에 그대로 둔다. 원본 JSON은 읽기만 한다. `google-oauth.json`·`.enc`는 열지 않고 존재 여부만 보고한다. 보고서는 필드 위치·개수·digest만 담고 값은 담지 않는다.
- [봇] `ISEOL_STATE_SOURCE=workstore`(+`ISEOL_WORKSTORE_DB`, `ISEOL_WORKSTORE_WORKSPACE`)일 때만 프로젝트·업무를 DB에서 읽기 전용으로 읽고 Discord 필드는 JSON에서 합친다. 이 모드에서는 projects.json·project-tasks.json 쓰기를 거부한다. 기본값(미설정/json)은 동작 변화 없음.
- [검증] 합성 데이터·임시 DB만. `npm run verify` 종료 0: 1169/1156/0/13, MCP 24/24, CLI 34/34. `npm run typecheck:discord` 0, `npm run test:discord` 302/302. `node scripts/check-feature-list.mjs` 0, `git diff --check` 0. 리허설: plan ready 36행, 8개 파일 투영 digest 일치, 재실행 무변경, rollback 36행 삭제 후 전체 표 이전 상태와 동일, 원본 바이트 불변, 합성 비밀 표식 DB·출력 부재.
- [대기·남은 일] risk:data-migration 창업자 확인 전이라 feature-list는 `blocked`(founderConfirmed 미기입). 실제 data/ 이전·V17 운영 적용은 각각 별도 승인. 소유 밖 수정(store.mjs·schema-migration.mjs, 스키마 버전 테스트, apps/discord 2개 서비스, ERD 재생성, API.md·GO-LIVE.md 안내)은 통합 때 조율자 확인 필요. 남은 일: 나머지 엔티티 봇 읽기 전환, 쓰기 API 전환, 봇 전용 저장소(discord_binding), team_vote의 opportunity revision 연결.

### 2026-12-05 · P1-L 웹훅 unknown·pending 운영 처리 로컬 후보 · 코드 4ea74e5

- [한 일] 브랜치 `feat/P1-L-webhook-pending`(origin/develop 98a1a5c 기준). `GitHubDeliveryStore`가 서명 확인된 원문·이벤트를 저장하고, P1-C 이전 표는 그 자리에서 열을 추가한다. 봇 호스트 전용 CLI `npm run github:deliveries[:prod] -- list|show|reprocess|resolve|purge`(`apps/discord/src/services/github-webhook-cli.ts`). Discord 명령으로 열지 않은 이유: 여러 서버가 기록을 공유하므로 서버 관리자 권한으로는 경계가 맞지 않는다. 관리자 경계는 호스트 셸·`data/` 접근이고, 변경 명령은 `GITHUB_DELIVERY_OPERATOR` 이름을 기록에 남긴다.
- [재처리] `--confirm <id>`가 있어야 실행한다. 같은 ID는 원자적 claim으로 한 번만 재처리한다. 실패하면 unknown으로 남고 자동 재시도는 없다. 받은 지 30분 안 된 pending은 처리 중으로 보고 거절한다. GitHub redeliver API는 호출하지 않는다(같은 delivery ID라 중복으로 무시됨, README에 수동 절차).
- [보존] 30일 확정(`GITHUB_DELIVERY_RETENTION_DAYS`, 7~365, 잘못된 값이면 시작 실패). 새 배달을 받을 때 자동 삭제하고, `purge`는 기본 dry-run이며 `--apply --confirm purge`와 운영자 이름이 있어야 지운다. 정책은 `apps/discord/README.md` "웹훅 배달 기록 운영"과 GO-LIVE §5에 적었다.
- [검증] `npm run verify` 종료 0: 1162/1149 통과/실패 0/skip 13, MCP 24/24, CLI 34/34. `npm run typecheck:discord` 종료 0. `npm run test:discord` 토큰 없이 311/311(기존 297 + 새 14). `node scripts/check-feature-list.mjs` 종료 0. `git diff --check` 종료 0. 변이 확인: 재처리 claim 조건을 빼면 동시 claim 테스트가 실패했다(복원함). 합성 DB와 주입 dispatcher만 썼다.
- [남은 일] 창업자 push 확인 대기. risk:external-effect라 founderConfirmed를 적지 않았고, check-feature-list 규칙상 확인 전까지 status는 done이 아닌 in_progress다. 실제 재처리, 운영 DB 조회·삭제, Docker 안에서의 CLI 실행, Discord 로그인은 하지 않았다. 운영 재처리와 `purge --apply`는 건마다 별도 승인 대상이다.

### 2026-12-05 · F-5 회고 → 지식·교재 후보 · feat/F-5-retro-knowledge (Claude 단건)

- [구현] `src/knowledge.mjs`에 F-11 ResultTrackingStore의 지원·결과(수동 입력)와 사람이 입력한 심사평을 `knowledge_record`(recordType result_retrospective)로 만드는 규칙 전용 경로를 추가했다. 심사평 원문 그대로+SHA-256, 출처(resultId·opportunityId·지원/최신 revision·결과 입력자/시각/증빙·심사평 입력자/일자) 보존, 고정 키워드 표 태그(주제 언급, verified false), 요약 null(사람 몫), AI 0회. resultId 멱등·변경 시 revision+1·이전 보존. JSON 데이터 루트 `knowledge/retrospectives.json`(0600·원자적 rename·손상/해시·사슬 불일치 fail-closed). 기존 SQLite knowledge_record·captureKnowledge·163직무 구조 변경 0.
- [경로] 내부 /api에 기존 scope로 GET/POST `/api/knowledge/retrospectives`, GET `/api/knowledge/retrospective?opportunityId=`, GET `/api/academy/material-candidates`(교재 후보, needs_person_review·published false). workspace/입력자는 principal에서만. 미설정 503. 명령 카탈로그 검사는 추가를 요구하지 않아 등록하지 않았다. API.md에 절 추가.
- [검증] npm run verify 종료0: 본체 1172/1159통과/실패0/skip13·MCP24/24·CLI34/34·카탈로그33. 집중 10/10. check-feature-list 118 일관·git diff --check 0. 합성 데이터만. 로그 TEMP/f5-verify-final.log.
- [남음] F-11 지원·결과 입력 HTTP 경로 없음(현재 라이브러리 입력만), 교재 게시/직무 배정·아카데미 화면 연결, 실제 사용자 데이터 검증, push/통합은 승인 대기.

### 2026-12-05 · S0-16 · Claude(창업자 지시로 묶음 6 수행)

- `src/department-operating-model.mjs`의 B·J 부서명을 `department-expertise.json` 기준(경영전략·운영실, 독립감사실)으로 맞추고 `npm run docs:departments`로 `docs/department-operating-model.md`를 재생성했다. 14개 부서명 불일치 0.
- 직책명 "독립 감사실장"(role-slots, professional-contracts)은 조직 데이터라 바꾸지 않았다(D3). 필요하면 별도 결정.
- 검증: verify 1162 중 1149 통과·0 실패·13 건너뜀, MCP 24/24, CLI 34/34.
- 묶음 6의 X-7·F-5·P1-L·P1-K2는 Claude 작업자가 각 worktree에서 진행 중, F-13은 P1-L 뒤.

### 2026-12-05 · W-2 승인 통합 / PS-M4·M5 집계 승인

- 창업자가W-2후보446f54c·M4/M5집계b39cae0 develop push를명시승인했다. W-2는승인메타만더한c6a34b0으로develop push·기준ff-only동기화. W-2done은로컬코드/합성수용범위, founderConfirmed2026-12-05. CI47499847957 completed/success를직접확인했다.
- M4/M5 evidence.founderConfirmed=2026-12-05를기록했다. blocked는실규정/실제공개·제출/URL이력/배포금지·실제독해/개방결정대기때문이며,집계push승인이이를해소하지않는다. 실제게시·제출·배포·운영연결·token/설정/principal/actorgrant·학교서버/학생공개0·금지유지.
- 최신develop에rebase하며충돌은진행기록2곳만정리하고W-2와M4/M5의승인/검증/대기기록을모두보존했다. 제품코드/계약/lock변경0·집계3문서뿐. 공개경계/독립문서검토·전체재검증후단일승인집계커밋push·기준ff-only·CI확인결과를Studio재개기록에도남긴다.
- Documents상위lock은사용자지시대로그대로두고접근/수정/복원하지않는다. 모든npm실행전Get-Location의절대경로와npm prefix가해당projectroot인지확인한다. Studio원본/기존backup/upstream·개인runtime/Studio원격은변경하지않는다.
- [승인후 재검증] 최신develop(c6a34b0) 위 전체verify종료0:1162/1149통과/실패0/skip13·MCP24/CLI34. feature-list118/diff0·독립승인메타/rebase문서Important0·개인PR/credential/private본문패턴0·제품/계약/lock변경0·집계3문서. 로그TEMP/ps-m4-m5-approved-verify.log. 승인후단일집계커밋push·기준동기화하고CI관측결과는Studio재개기록에남긴다.


### 2026-12-05 · PS-M4 게이트·PS-M5 로컬 검증 / 창업자 실검수 대기

- [인계] Studio에서 M4/M5 PROGRESS를먼저만들고기능별작은커밋/현재단계갱신을유지해로컬main d1e5ebe로ff-only인계했다. M4구현631192b/인계844cd1a, M5제품27e897d/문서seal9e179f9. Studio원격0·보호원본/기존backup/upstream/개인runtime보존. 공개저장소에는Studio코드/DB/manifest/원본/개인프로젝트명/PR링크/경험내용을복사하지않고집계3문서만남긴다.
- [M4 범위] 정확snapshot/대상/가시성로컬승인의사·내용변경무효·DRAFT PDF/정적HTML/문항body-only text·관련block/근거검수·이력복원사본/로컬철회. 실제게시/제출/외부배포는422차단만,실행0. M4=7PASS/3REVIEW/1BLOCKED이며실제공고전체정책/공개snapshot·제출/URL이력·배포금지때문에전체milestone blocked. 승인게이트검증을실제공개권한/실제제출검수로승격하지않는다.
- [M5 범위] 네폭390/768/1024/1440핵심편집/검수·Puck모바일메뉴재사용·본문skip/focus/모션·범위한정본문대비15.01:1·권한/입력·hash/version/전체파생DB새파일복원·기존네트워크/재시작복구. M5=7PASS/1REVIEW,실제외부독해0/학생·다중사용자개방결정대기로blocked. 전체55조건47PASS/6REVIEW/2BLOCKED/0NOT_RUN. fullWCAG/모든기기/실운영장애복구인증은아니다.
- [최신 검증] Studio제품27e897d 최종2 build→test→drag→M4browser→M5browser→실규모성능→hash/복원종료0:core72/72·backup7·M1browser8·M2browser11·M3browser7·smoke7·M4browser9·M5browser6. 합성PDF4page A4/한글선택text/임베딩font/각page DRAFT·문항본문정확비교. 보호/backup1864 SHA256일치·60/12/47/13/85·공개0. 독립Important1(sidecar검사)보완후0/직접집중4/4·최종문서Important0. 로그TEMP/ps-m5-final2-*.log·ps-m4-final2-*.log.
- [관측/실패] 현재장비의실제자료규모60/12에서검색50표본median0.45/p950.69ms·편집피드백62.72ms/저장382.57ms·60blockPDF761.60ms. 단일로컬관측이며성능향상/보장주장0. 기존포커스타이머경합을실제Tab RED→GREEN으로보완했고초기검증실패도보존했다. 별도dependency명령의작업위치오류로범위밖lock메타갱신가능성/이전내용미대조를사용자에게고지하고Studio기록에남겼다. 보호대상쓰기는0이며이부수효과를숨기지않는다. 새dependencyversion변경0·Nodefloor22.16/lock이름·engine메타만·Studioaudit0.
- [승인/재개] W-2 446f54c는별도privacy push확인대기이며아직develop에없다. 이M4/M5집계후보도risk최종확인전미push·founderConfirmed미기입. 상태blocked는실제검수/결정대기일뿐로컬코드개발을되풀이하지않는다. M2 in_progress/Figma입력대기는그대로이며중복owns검사를약화하지않았다. 실제token/설정/운영연결/principal/actorgrant·AI/PR쓰기/학교서버/학생공개/게시·제출·외부배포/Studio원격0·계속금지. 승인후정확후보만재검증/통합하고actualreader/실공고·공개권한은창업자입력대기로남긴다.
- [집계 후보 검증] 구인윤 npm.cmd run verify 종료0:본체1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff0·독립집계문서Important0·추가줄개인PR/credential/private본문패턴0. delta집계3문서뿐이며제품/계약/package/lock변경0,기존설치5moderate는수정하지않음. 로그TEMP/ps-m4-m5-careeron-verify.log.

### 2026-12-05 · W-2 develop push 승인 · 후보446f54c

- 창업자가 W-2 후보446f54c와 별도 M4/M5 집계b39cae0의 develop push를 명시승인했다. W-2 evidence.founderConfirmed=2026-12-05·done(코드/합성 로컬진입 수용) 기록. 원본후보archive보존, 제품변경0·실제토큰/설정/운영연결/게시·제출·배포권한확대0.
- Documents 상위 lock은 사용자의 지시에 따라 그대로 두고 읽기/복원/수정하지 않는다. 향후 npm 명령은 현재절대경로/Get-Location 및 npm prefix가 해당 프로젝트 루트와 일치하는지 확인한 후에만 실행한다. 이 절차는 실제운영설정을 바꾸지 않는다.
- 승인후재검증/독립문서확인→단일승인커밋push→기준ff-only·CI확인. M4/M5집계는 W-2 통합 후 최신develop에rebase하며 기존기록/금지/대기상태를보존한다. Studio원격/원본·backup·upstream은변경하지않는다.
- [승인후검증] 전체verify 종료0:1162/1149통과/실패0/skip13·MCP24/CLI34, feature-list118/diff0·독립승인문서Important0. 로그TEMP/w2-approved-verify.log. 제품/설정변경0이며승인후단일커밋으로push한다.


### 2026-12-05 · W-2 로컬 후보 / PS-I5 승인 CI 완료

- [PS-I5 통합] 구인윤d3486ea·제브리스ff19038 develop push/기준ff-only 완료. founderConfirmed2026-12-05·기본disabled·배치미확인/in_progress. 구인윤CI47495195540success를직접확인. 실제토큰/설정/운영연결금지는유지한다.
- [W-2] 창립자포털의로컬Studio별도탭메뉴. 정확한127.0.0.1:port 루트만, 주소메모리/로그아웃초기화,noopener/noreferrer/no-referrer. token/데이터proxy/postMessage/자동실행/자동점검0. Studio자체same-origin세션. 실제브라우저에서발견한루트탐색403은사용자클릭정적첫화면에만한정해보완했고API/세션/Origin/Host검사는유지한다.
- [검증] 구인윤verify1162/1149통과/실패0/skip13·MCP24·CLI34, 단위2 RED→GREEN. Studio새순차build→test→drag→실제포털/Studio합성browser6→hash/복원종료0: core62/62·backup7·M1browser8·M2browser11·M3browser7·smoke7·원본/backup1864/hash일치·60/12/47/13/85·공개0. 보안집중HTTP2·독립코드/수정검토Important0. 로그TEMP/w2-final-*.log·w2-careeron-verify.log. 초기harness실패/루트거부는Studio재개기록에보존.
- [경계/재개] Studio W-2 PROGRESS먼저/단계별커밋. 개인프로젝트명/PR링크/경험내용/Studio코드/DB/manifest는공개저장소에복사하지않고집계만남긴다. W-2 in_progress·privacy/develop push 최종확인대기·founderConfirmed미기입. 실제token/설정/principal/actorgrant/운영연결·AI/PR쓰기/게시/제출/외부배포·원본/backup/upstream·Studio원격0. 다음M4는승인게이트까지만,그다음M5. 각Studio PROGRESS/작은커밋유지.


### 2026-12-05 · PS-I5 privacy 후보 승인

- 창업자가 제브리스08b8f9c·구인윤집계a3761c2의 develop push를 명시승인했다. evidence.founderConfirmed=2026-12-05 기록. 후보 archive 보존 후 승인메타만 추가, 재검증/독립검토 후 push한다.
- 기본 비활성·실제 token/설정/운영연결/principal/actorgrant 금지는 유지한다. 운영배치 미확인으로 PS-I5 in_progress. W-2 → PS-M4(승인 게이트만) → PS-M5를 Studio PROGRESS/작은 단계별커밋으로 이어간다. 실제 게시·제출·외부배포/Studio원격/원본·backup·upstream 수정0 유지.
- [승인후 재검증/통합] 제브리스46 classes/실패0·Servlet94·배포가드30/30 종료0, ff19038 develop push·기준ff-only 동기화. 구인윤 전체verify1160/1147통과/실패0/skip13·MCP24·CLI34 종료0. 독립 승인문서 Important0, 제품변경0. 로그 TEMP/ps-i5-approved-{careeron,jebris}-verify.log. 실제 토큰/설정/운영 연결은 계속금지.


### 2026-12-05 · PS-M3 승인 push 완료 / PS-I5 로컬 후보 · 08b8f9c

- [승인 통합] 창업자가 개인자료 미포함을 확인한 집계 f7f7855를 develop push/기준 ff-only 동기화했고 CI47493194883 completed/success를 직접 확인했다. 기존 집계3문서만, Studio 코드/DB/원본/개인 프로젝트명/PR 링크/경험내용 복사0.
- [PS-I5] 별도 Studio manifest/공유 catalog 검사·기본 disabled·정확한 loopback127.0.0.1 HTTP·별도 명시 회원/Studio scoped token·redirect금지/3초/64KiB. 기존 검색/비공개 빈 draft/preview 계약 재사용. 내용과 기업별 패키지 편집은 Studio에서 한다. 응답은 건수/상태뿐이며 본문/URL/서버오류를 버린다. AI/대화저장/외부 음성 전에 규칙 라우팅, 생성 전 세션 확인·결과 불명은 같은 멱등키 명시 재확인만 제공한다.
- [검증] 제브리스46 classes/실패0·Servlet94소스 컴파일·배포가드30/30·집중59·실제 합성 HTTP search/redirect/body-limit. 독립 Important1(공유 입력 경계) 수정 후0. Studio 새 순차 build→test→drag→실제 Java/Studio 합성SQLite7검사→원본hash/복원 종료0: core61/61·backup7·M1browser8·M2browser11·M3browser7·smoke7·원본/기존backup1864 일치·60/12/47/13/85·공개0. 새 패키지/lock변경0·audit0. 로그 TEMP/ps-i5-jebris-{baseline,test1,test2}.log·ps-i5-studio-{build,test,drag,roundtrip,private}.log.
- [인계/제한] Studio PROGRESS 먼저/작은 단계별 커밋을 로컬main1cf5a58로 ff-only 인계했다. 제브리스 체크포인트 archive 후 단일후보08b8f9c. 학교서버↔개인PC 배치/실제연결 미확인·catalog planned·PS-I5 in_progress. privacy/develop push 창업자 확인 대기, founderConfirmed 미기입. 원본/백업/upstream/개인runtime·실제token/principal/actorgrant/운영설정·AI/PR쓰기/게시·제출/외부배포/Studio원격 변경0.
- [재개] 창업자 지정 W-2 → PS-M4(승인 게이트까지만) → PS-M5. 각각 Studio PROGRESS를 먼저 커밋한다. 현재 제브리스/구인윤 후보2개이며 대기 포함 브랜치 제한을 지킨다. 승인 후에만 push/통합하고 다음 작업 브랜치를 만든다. 실제 운영 배치는 별도 결정이며 이 후보 승인으로 활성화하지 않는다.
- [집계 후보 최종검사] 구인윤 npm.cmd run verify 종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff0·독립 집계문서 Important0·추가줄 개인PR/credential/합성private본문 패턴0. delta는집계3문서뿐이며제품/계약/package/lock변경0. 로그 TEMP/ps-i5-careeron-verify.log. 설치기존5moderate는수정하지않았다.


### 2026-12-05 · PS-M3 로컬 수용 검증 · Studio b4e6e5c

- [구현/범위] 기존I3공고사본·owner/records/history/workspace·claim을재사용해불변공고버전/원문앵커·직무적용확인·자격근거/조건범위·공식/추론/미확인·제한된어휘매칭/미완료계획·기업별독립패키지/문항·비공개동결/새공고차이를구현했다. AI/외부제출/개인기여자동검증없음. 공개저장소에는Studio코드/원본/개인프로젝트명/PR링크/경험내용/DB/manifest를복사하지않고집계만남긴다.
- [최신 검증] 제품b4e6e5c에서Studio build→test→drag→실제공개참조→기존양쪽연동→원본hash/복원순차종료0:core61/61·backup7·M1browser8·M2browser11·M3browser7·smoke7·실제공개참조4·기존연동4. 보호1864/기존backup1864 SHA256일치·60/12/47/13/85·공개0. 최신독립코드/문서22/22·Important0(첨부순서회귀포함). 로그TEMP/ps-m3-final3-{build,test,drag,reference,roundtrip,private}.log.
- [판정] PS-M3의JOB8은실제마감공개공고+합성개인자료기능수용범위PASS·done. DOC-09는실제명시공백/문자제한을적용하고미명시줄바꿈/바이트를REVIEW로남기는수용범위PASS. 실제개인적격/의미적기여/현접수/지원서제출/기관계수기대조완료는아니다. 전체55조건33PASS/2REVIEW/1BLOCKED/19NOT_RUN.
- [M2/창업자 대기] TPL-01~03실제Figma양식/토큰입력대기·M2in_progress유지(12PASS/2REVIEW/1BLOCKED). 테스트async조건조기종료를수정해M2/M3를새로검증했고이결과가이전M2비동기대기주장보다우선한다. 실제데이터유실없음. 승인M2집계42f5eae·CI47488243516success,메타05f4f8a·CI47488734629success/기준동기화완료.
- [금지/인계] 원본/기존backup/upstream/개인runtime·실제principal발급/actorgrant설정/토큰/운영활성화·AI/PR쓰기/게시/제출/Figma원본쓰기/Studio원격변경0·계속금지. Studio docs/PS-M3-PROGRESS.md에작은커밋/재개·실제수용범위를기록했다. 새M3집계후보는로컬만,이번M2승인으로push하지않는다. 다음마일스톤은시작하지않는다.

- [집계 후보 검증] 구인윤 작업worktree에서 npm.cmd run verify 최종종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff종료0·독립코드/문서22/22/Important0·공개delta집계3파일만확인. 제품/계약/테스트변경0·개인PRURL/credential/원본내용패턴0. 로그TEMP/ps-m3-careeron-final-verify.log. 설치기존5moderate·package/lock변경0.
- [검증 한계 기록] 첫구인윤전체실행에서기존합성이벤트테스트1건이개인정보가드에거부됐다. 동일파일집중11/11·최종전체재실행은통과했다. 생성UUID형합성ID에서도전화패턴오탐가능경로를별도합성값으로확인했으며보호규칙/제품/테스트를완화·변경하지않았다. 실패로그TEMP/ps-m3-careeron-verify.log·집중ps-m3-careeron-events-recheck.log보존,기존ID/가드안정화는별도후속제안으로남긴다.

### 2026-12-05 · PS-M2 집계 승인 통합·CI 완료 · 42f5eae

- [승인/개인자료 검사] 창업자가42f5eae집계기록의개인자료미포함확인후develop push를명시승인했다. 추가delta3집계문서만·개인PRURL/credential/원본내용패턴0·Studio코드/DB/manifest복사0. 후보는기존독립문서Important0확인본이며제품코드변경0이다.
- [검증/통합] 승인후 npm.cmd run verify종료0:1160/1147통과/실패0/skip13·MCP24·CLI34. feature-list118·diff종료0. 최신origin재확인/rebase무변경후42f5eae를develop push·기준ff-only동기화했고CI47488243516success를직접확인했다. 승인원본archive보존.
- [창업자 대기/다음] TPL-01~03실제Figma양식/토큰대기·DOC-09는PS-M3실제공고정책으로해결,PS-M2in_progress유지. PS-M3개발은새재개기록과작은커밋으로진행하되이push승인을새후보에확장하지않는다. 실제principal발급/actorgrant설정/운영활성화·Studio원격·AI/실제토큰·PR쓰기/게시·제출은계속금지다.

### 2026-12-05 · PS-M2 내부 편집기 검증 · Studio 83a6226

- [구현/확인] Studio에 재개 기록을 먼저 커밋하고 기존 Puck의 블록/조작/history/Render를 재사용했다. 파생 문서 편집·키보드·체크포인트·SQLite workspace revision/409 diff·복구 보존·내부 양식 snapshot/slot/캐시·세 문서 미리보기를 작은 커밋으로 검증했다. 공개 저장소에는 Studio 코드/개인 자료를 복사하지 않고 집계만 남긴다.
- [검증] 최신 순차 build→test→drag→원본hash/복원 종료0: core49/49·backup7·M1browser8·M2browser11·smoke7(실제drag). 보호1864/기존backup1864 SHA256일치·기존집계60/12/47/13/85·공개승인0. 독립집중25/25·Important이상0. 로그TEMP/ps-m2-final2-{build,test,drag,private}.log. 추가패키지/lock변경0·audit취약점0.
- [문서 검증] 제품코드무변경인기준0f63686에서 npm.cmd run verify 종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. 집계작업worktree에서feature-list118·diff종료0,독립문서Important0·추가줄개인PRURL/credential패턴0·공개delta집계3파일만확인. 로그TEMP/ps-m2-careeron-verify.log.
- [판정/대기] M2 15조건11PASS(내부/합성)·3REVIEW·1BLOCKED, PS-M2 in_progress. 실제 Figma 파일/읽기권한·실제 캐시/필드/시각대조 및 실제 공고 글자정책은 미검증이다. 토큰이 없어 내부 양식으로 진행하라는 창업자 지시를 따랐고 실제연동/전체완료로 올리지 않았다.
- [경계/인계] 원본/기존백업/upstream/실제개인runtime·실제토큰/AI/PR쓰기/게시/배포·Studio원격/Figma원본쓰기 변경0. 실제Studio principal 발급·actor grant 설정·운영활성화는 계속금지. Studio 로컬main 인계 및 docs/PS-M2-PROGRESS.md를 재개점으로 삼는다. 이번 새 집계 문서는 로컬 후보이며 이전 I2~I4 push승인을 확장하지 않는다.

### 2026-12-05 · PS-I2~I4 승인 통합·CI 완료 · e828ce4

- [통합] 승인원본3719ec5에서제품코드변경없이확인일/완료/금지/재검증문서만더해e828ce4를origin/develop push·기준ff-only동기화했다. I2~I4done·founderConfirmed2026-12-05·CI47462603635success(verify·Discord typecheck/test·프로그램검사). source/검증/통합tip은refs/archive/codex/2026-12-05에보존했다.
- [경계/인계] 실제Studioprincipal발급·actorgrant실제설정·운영활성화는계속금지다. 실제token/grant/개인runtime·원본/백업/upstream·AI/PR쓰기·게시/제출·Studio원격변경0. 공개기록은코드/계약/합성검사/집계뿐이며개인자료는Studio에만둔다. Studio PS-I-PROGRESS에CI/재개결과를기록한다. 후속기능/운영연결에는착수하지않는다.

### 2026-12-05 · PS-I2~I4 privacy 최종 확인·develop push 승인 · 후보3719ec5

- [승인] 창업자가3719ec5 묶음의privacy확인과develop push를명시승인했다. 실제clock으로KST2026-12-05확인, I2~I4 done·evidence.founderConfirmed=2026-12-05를기록했다. 제품코드/수용범위변경0이며원본후보는refs/archive/codex/2026-12-05/PS-I2-I4-approved-source에보존했다.
- [금지 유지] Studio principal 실제발급·actor grant 실제설정·운영활성화는계속금지다. connector기본disabled·실제토큰/실제grant파일/AI/PR쓰기/게시·제출/Studio원격0. 원본/백업/upstream과개인runtime을변경하지않는다. 구인윤에는코드·계약·합성fixture·집계만, 개인프로젝트명/PR링크/경험내용/Studio코드/DB/manifest는보내지않는다.
- [승인후 재검증] npm.cmd run verify종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34, feature-list118항목·diff검사종료0. 독립승인문서검토Important이상0. Studio읽기전용원본보존1864/backup1864일치, 승인후제품코드변경0. 로그TEMP/ps-i-approved-verify.log. 추가줄credential/개인PRURL패턴0·개인Studio파일0.
- [범위/진행] done은코드·합성수용이며실제기여/판단/성과/AI비율/공개권한미확인은유지한다. 승인후전체verify·프로그램/diff·독립문서검토후단일승인커밋으로push·기준ff-only·CI확인한다. 새로운운영연결/후속기능은시작하지않는다.

### 2026-12-05 · PS-I2~I4 로컬 수용 후보 · 코드9ce7a93 / Studio a2fa509

- [구현] I2 Studio principal의 portfolio:read와 기존프로젝트/actor grant로 활동출처·digest·AI선언을private/unreviewed로내보내고Studio에가져온다. 원장에없는성과·AI비율을생성하지않고actor귀속없는native artifact는합산하지않는다. I3 기존목록kind/since/query-boundcursor·공식source/revision/digest·MCP/CLI목록과Studio불변공고사본을연결했다. I4 기존완료transaction+work_outbox로scoped project.completed1회·Studio draft/unknown/private후보만생성한다.
- [검증] npm.cmd run verify종료0:본체1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. Studio새순차build→test→drag→양쪽합성roundtrip→hash/복원모두종료0:core30/30·backup7·M1browser8·smoke7·실제양쪽합성HTTP/browser/SQLite재시작4. 보호원본/기존백업1864/1864 SHA256일치·집계60/12/47/13/85·공개승인0유지. 로그TEMP/ps-i-careeron-finalverify.log·ps-i-final2-*.log.
- [리뷰] 독립Important2(키순서에따른충돌·header멱등키무시)를RED재현후canonicaldigest·요청receipt/nestedtransaction으로보완했다. URL안전sourceId통일, 타owner/actor·중간충돌rollback·cursor보존·필수계약·private/unknown검사. 옛페이지cursor회귀추가RED→GREEN후최종독립Important이상0·별도Studio12/12·구인윤5/5·양쪽diff종료0. 공유schema8개는양쪽byte일치다. 기존M0/M1수용13PASS/나머지42NOT_RUN 유지.
- [경계] 실제토큰발급/연결·운영grant/env·개인런타임접근·원격활성화·AI·실제grant파일·PR쓰기·외부게시/발송0. connector기본disabled·주입형loopbackGET·redirect금지·10초/1MiB. 개인project명/PR링크/경험내용/Studio코드/DB/manifest는구인윤에복사하지않았다. 실제기여·판단·수치·AI비율·공개권한미확인은그대로다. 구인윤에는합성fixture·코드·계약·집계만둔다.
- [최종 확인 대기] I2privacy를포함한양쪽묶음은코드/검수/문서후보만고정했고아직push하지않았다. I2~I4=in_progress·founderConfirmed미기록. Studio재개기록docs/PS-I-PROGRESS.md를작은단계마다같은커밋에갱신했다. 독립문서검토/프로그램검사후정확SHA로최종통합확인을받는다. 승인후done/확인일·단일커밋develop push·CI/기준동기화. 실제운영연결은별도승인이다.

### 2026-12-04 · PS-M1 승인 통합·CI 완료 · 5ce35c3

- [통합] 승인원본cb82370에서 제품코드 변경 없이 승인일/완료상태/집계기록 경계를 더해 5ce35c3을 origin/develop push·기준 ff-only 동기화했다. PS-M1 done·evidence.founderConfirmed=2026-12-04, CI47352498116 success(본체 verify·Discord typecheck/test·프로그램 검사). 검증/승인원본/통합 tip은 refs/archive/codex/2026-12-04에 보존했다.
- [경계] 구인윤에는 앞으로도 Studio 집계 수치/검증 메타데이터만 기록하며 개인 프로젝트명·PR 링크·경험 내용은 넣지 않는다. 판단·성과수치·AI비율 unknown 유지. Studio 원격·원본/백업/upstream·실제토큰·실제AI·운영활성화·PR쓰기·게시/제출 변경0이다. Studio 소스/DB/manifest를 공개 저장소로 복사하지 않았다.
- [인계] Studio 로컬 진행 기록에 결과를 남기고, 개인 데이터가 있는 개발 worktree/runtime은 삭제하지 않고 보존한다. 프로그램 문서 worktree는 clean·ignored 의존성만 확인해 일반 Git 명령으로 정리한다. 이 추가 변경은 CI 성공 메타데이터뿐이며 새로운 기능에 착수하지 않는다.

### 2026-12-04 · PS-M1 privacy 최종 확인·develop push 승인 · 후보 cb82370

- [승인] 창업자가 후보cb82370의 완료 기록 develop push와 privacy 최종 확인을 명시 승인했다. KST 오늘2026-12-04를 확인해 evidence.founderConfirmed=2026-12-04·PS-M1=done으로 기록했다. Studio 제품코드/검증 범위는 그대로이며 승인 문서만 바꾼다.
- [기록 경계] 앞으로도 구인윤에는 Studio 집계 수치와 검증 메타데이터만 기록한다. 개인 프로젝트명·PR 링크·경험 내용은 넣지 않는다. 원본/초안/DB/manifest/Studio 코드도 복사하지 않는다. 대표 확인은 기록 근거 범위이며 판단·성과 수치·AI 작성 비율 unknown을 유지한다.
- [보존] 승인 원본cb82370은 refs/archive/codex/2026-12-04/PS-M1-approved-source에 보존했다. 실제 AI/운영활성화/실제grant/실제토큰/PR쓰기/게시·제출/Studio 원격은 계속0·금지다. 원본/기존백업/upstream은 변경하지 않는다. F-4=in_progress·X-4 api/record-activity 금지를 유지한다.
- [승인 후 재검증] npm.cmd run verify 종료0:1155/1142통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118항목·diff검사종료0·독립 승인문서/지속규칙 리뷰 Important이상0. 로그 TEMP/ps-m1-approved-verify.log. Studio 읽기전용 보존 재검사1864/1864·60/12/47/13/85 일치. 승인 이후 제품코드변경0.
- [진행] 승인 후 문서 검사와 전체 검증을 다시 실행한 뒤 단일 승인 커밋으로 정리해 develop push·기준 ff-only·CI를 확인한다. 개인 데이터가 있는 Studio worktree/runtime은 삭제하지 않는다.

### 2026-12-04 · PS-M1 로컬 수용 완료·privacy 통합 확인 후보 · Studio 7e49abe

- [구현] 기존 코드를 유지하며 127.0.0.1 Node/SQLite·원본/파생 분리·owner/권한/Origin/Host/CSRF·revision/멱등/승인 digest·이력을 추가했다. 사건/주장/증빙/직접·팀·AI 역할·문장 파생·검수 UI와 도구 API 골격을 연결했다. 기존 편집기/localStorage는 보존하며 전체 편집기 DB 이전은 M2다. Studio docs/PS-M1-PROGRESS.md에 작은 단계별 커밋과 재개 지점을 남겼다.
- [창업자 결정] 대표 경험은 사용자가 지정한 기록 근거 수준으로 확인한다. 기존 감사 자료의 작성544/병합515를 전부 Evidence로 가져왔고 계정 작성/병합/날짜/저장소 및 구조화 규모/리뷰/명시AI표기만 기록 사실로 취급한다. 설계 판단·본문성과 수치·AI작성 비율은 unknown이며 실제 개인 기여 검증으로 승격하지 않는다. 대표1개 기록 claim3개와 최신 public snapshot1개(2 GET)를 대조했다. 이 결정에 따라 Studio EXP-07 포함 M1 8조건 PASS, M0 포함13 PASS·나머지42 NOT_RUN이다.
- [검증] 최종 코드d036544에서 build→npm test→verify-drag→읽기전용 원본/복원 검사를 새 순차실행, 모두 종료0. core22/22·backup browser7·M1 browser8·기존스모크7(실제 pointer drag 포함). 보호파일1864/기존백업1864 hash 일치·60/12/47/13/85·공개승인0 유지. 새 로컬 DB 인계 hash/quick_check 일치·public 요청 예약2 보존·인증 후 프로젝트60/사건12 조회 종료0. 로그 TEMP/ps-m1-final3-*.log.
- [리뷰/회귀] 독립 Important4(scope 경로 분류·cache완료/snapshot 원자성·invalidBearer+cookie 가드·owning draft 입력 계약)을 각각 RED→GREEN으로 수정했고 최종22/22·Important 이상0. runtime DB/저널 링크를 열기 전 거부하며 하드링크 합성 회귀 통과. posting/template 참조 유실과 owning /drafts 필수6필드/버전/추가필드 조건도 RED→GREEN으로 보완했다. 정본 입력 schema 추출본을 실제 POST에 적용하고 unknown/unreviewed 상태를 유지한다. Puck 큰chunk/use-client·SQLite experimental 경고는 남는다.
- [경계/미완] 공개GET은 수동 batch1~10·persisted rolling60/h·provider remaining/reset/retry-after·24h캐시·상세/리뷰 페이지 이어받기다. public533개 최신조회는 아직 대기이며 비공개는 기존자료만 사용한다. 토큰 env 읽기/AI/PR쓰기/운영활성화/실제grant/게시·제출/Studio원격0. Studio 코드·원본·초안·DB·manifest는 이 공개 저장소에 복사하지 않는다. F-4=in_progress·X-4 api/record-activity/실제토큰 금지는 유지한다.
- [문서 검증] career-on npm.cmd run verify 종료0:1155/1142통과/실패0/skip13·MCP24/24·CLI34/34, feature-list118항목·diff검사종료0. 독립 최종 Studio22/22·Important이상0, 집계 문서만3파일이다. 로그 TEMP/ps-m1-careeron-verify.log.
- [최종 확인 대기] 로컬 구현/검수는 구체화됐다. privacy 항목이므로 CODEX §4.6에 따른 창업자 최종 통합 확인 전 PS-M1 status=in_progress·founderConfirmed 미기록·이 후보 미push 유지. 대표 조건 확인을 다시 요구하는 것이 아니다. 승인 후 문서 상태/확인일만 기록해 develop push·CI·기준 동기화한다. PS-I1은3cf46dd·CI47344572873 success로 완료다. 다음 개발은 승인 통합 뒤 PS-I2~I4이며 현재 착수하지 않는다.

### 2026-12-04 · PS-I1 경계 계약 완료 · 20c03ea

- [확인] portfolio-evidence·portfolio-experience-candidate·portfolio-tool schema와 정상/부정 합성 fixture를 추가하고 양쪽 소비자 검증을 실행했다. source private/unreviewed·candidate draft/unknown·owner 주입 금지, /v1 schemaVersion/correlationId/error 봉투와 scope/멱등409 관례를 맞췄다. portfolio.* 33개 총 카탈로그는 planned·adapter 비활성 유지다.
- [검증] 집중93/93·Studio 소비자6/6·npm.cmd run verify 종료0. 본체1155/1142통과/실패0/skip13·MCP24/24·CLI34/34. 프로그램/diff 검사 종료0. 독립 Important2(소유 상태 기대값, 봉투 통일 시 private DRAFT projection 소실)를 실패 재현 후 보완, 재검토 Important 이상0. 로그 TEMP/ps-i1-reviewed-verify.log·focused-final.log·projection-red.log. 설치 기존5moderate·패키지/lock 변경0.
- [경계/다음] Studio 코드/개인 원본/초안/manifest 미복사. 실제AI/운영활성화/토큰/실제grant/Studio 원격/PR 쓰기0. 검증 tip archive 후 승인된 develop 통합·기준 동기화. 이어서 PS-M1을 로컬 SQLite/HTTP 작은 단계로 진행하며 Studio docs/PS-M1-PROGRESS.md에서 재개한다. 실제 대표사례는 창업자 변경 기준: PR 기록으로 증명된 항목만 record 확인, 판단·수치·AI비율 미확인 유지. 기존 감사 자료 읽기 전용이며 공개GET 캐시/시간당60한도 외의 실호출 없음.

### 2026-12-04 · PS-M0 로컬 보존·전체 초안 복원 완료 · Studio d6dea3e

- [확인] 중단 시 HEAD b31768e와 결과4개 미커밋 상태를 먼저 대조했다. 기존 결과를 증거로 사용하지 않고 build → npm test → verify-drag → 복원 검사를 순서대로 다시 실행해 모두 종료0. 단위6/6·격리 백업 브라우저7개·기존 스모크7개(실제 포인터 드래그 포함) 통과. 새 결과9598c56, 검수/README d6dea3e. 로그 TEMP/ps-m0-resume-build.log·resume-test.log·resume-drag.log.
- [보존] 로컬 main Git·원격0·비공개 원본 추적0. 보호파일1864개 SHA256이 기존 읽기 전용 백업과 전부 일치했고 60/12/47/13/85·공개승인0·제외3을 유지했다. 기존 백업의 핵심 JSON3개를 새 OS 임시 폴더에 복구해 수치/ID/제외 digest를 대조하고 생성한 복제본만 정리했다. 원본/기존 백업/upstream 쓰기0.
- [구현/검토] 전체 packs/세 문서/root/content/zones/ID/추가 JSON 메타데이터를 version1·SHA256으로 내보내고 명시 확인 후 전용 키 전체 교체 복원한다. 중복 복원 추가 쓰기0, 손상·유효checksum의 잘못된 렌더 속성·stale preview 거부, 손상 원문 보존/다운로드를 검증했다. 독립 읽기 전용 리뷰 Important 이상0·별도 단위6/6 종료0. 기존 Important1은 이전 RED→GREEN 수정 b31768e에 반영돼 있다.
- [판정/한계] PS-M0=done·IMP-01~05는 현재 로컬 M0 범위 PASS, 나머지50조건 NOT_RUN. 원본 projection 반복 읽기/초안 멱등 복원/제외 후보 경계까지이며 서버 DB importer·추천 엔진·완전한 cross-tab 트랜잭션·실제 사용자 초안은 검증하지 않았다. Puck use-client/큰 chunk 경고 유지, PDF NOT_RUN·publication BLOCKED.
- [문서 검증] career-on npm.cmd run verify 종료0: 본체1136 중1123통과·실패0·skip13, MCP24/24·CLI34/34. check-feature-list118항목·diff 검사 종료0. 독립 문서 리뷰 Important 이상0, 무관한 risk 배열 재포맷은 제외했다. 설치는 npm ci --ignore-scripts이며 기존5moderate·lock 변경0. 로그 TEMP/ps-m0-careeron-verify.log.
- [경계/다음] 이 통합은 문서와 집계 증거만 포함한다. Studio 코드·원본·초안·manifest는 복사하지 않았다. Studio 원격 생성/연결/push·실제AI·운영활성화·실제grant파일·api모드/record-activity/실제토큰 연결0·계속금지. F-4=in_progress 유지. 단계6 문서 검증·독립 리뷰 후 승인된 develop push·기준 ff-only·CI 확인과 Studio 진행 기록 최종 커밋을 한다. 다음 개발 항목은 PS-I1이며 이번 요청에서는 착수하지 않는다.

### 2026-12-04 · X-4 승인 통합·CI 완료 · aeaa1eb

- [통합] 승인원본010174d에서제품코드변경없이승인일/운영금지기록만추가한aeaa1eb를origin/develop push·기준ff-only동기화했다. evidence.founderConfirmed=2026-12-04·X-4=done은코드/합성수용범위다. CI47333909998 success·본체1136실패0·MCP/CLI/Discord/프로그램검사통과, 루트X4wrapper가하위>=14실행을assert하고통과한로그도확인했다.
- [경계] api모드·record-activity활성화·실제토큰연결은계속금지이며README/GO-LIVE에동일하게기록했다. 실제backend기록/Action설치/운영DB/배포/PR코멘트·라벨·머지/AI호출/실제grant파일생성0. 기존snapshot·record=false 기본유지·제품코드변경0. F-4=in_progress·founderConfirmed2026-12-04 유지.
- [보존/정리] refs/archive/codex/2026-12-04/X-4-approved-source·approved-tested·integrated와기존tested/candidate/before-rebase에원본/검증/통합tip을보존했다. 로컬검증로그TEMP/codex-X4-approved-verify.log·approved-focused.log·approved-ci.log/ci-watch.log. clean·ignored node_modules만확인했으며이기록push/기준동기화뒤worktree/브랜치를일반git명령으로정리한다. 다음레인재개는PS-M0이며docs/program/PORTFOLIO-STUDIO.md를읽었다. Studio원격/원본/개인데이터는이번통합에서접근·변경하지않았다.

### 2026-12-04 · X-4 develop push 승인 · 후보010174d

- [승인] 창업자가010174d의develop push를명시승인했다. KST현재일2026-12-04를확인해evidence.founderConfirmed=2026-12-04를기록했다. X-4 done은코드/합성수용범위이며운영검수나실제기록완료가아니다.
- [금지유지] api모드·record-activity활성화·실제토큰연결은계속금지다. snapshot/record=false 기본을유지하며실제workflow설치·backend기록·PR코멘트/라벨/머지·운영DB·배포·실제AI·실제grant파일생성도실행하지않는다. 승인기록/문서외제품코드변경0이다.
- [승인후 재검증] npm.cmd run verify 종료0:1136/1123통과/실패0/skip13·MCP24/24·CLI34/34. 직접집중14/14·catalog30·feature-list/diff검사종료0. 로그 TEMP/codex-X4-approved-verify.log·codex-X4-approved-focused.log. 기존독립검토후제품코드변경0이다.
- [진행] 지정worktree의clean·후보SHA일치·fetch/rebase무변경을확인했다. 필수전체검증후승인기록포함단일커밋develop push→CI확인→기준ff-only동기화→원본/통합tip archive보존·작업worktree정리를진행한다. 다음레인재개위치는PS-M0이며별도범위확인문서를따른다.

### 2026-12-04 · X-4 최종 후보 고정 · 검증ed07377

- [확인] X-5 본체476f4ef·검증연결10a8342 모두develop통합/기준동기화/원본archive/worktree정리 완료. 수정CI47332896143 success이며 이제루트검사가 실제하위>=11실행을assert한다. 최종X5build는TEMP/codex-X5-final-dist에 보존했다.
- [최종검증] X-4를10a8342위로rebase하며검증된코드와apps/src/test/scripts/contracts 차이0을확인했다. 문서충돌은양쪽기록보존, X5wrapper는origin의최종수정유지. 최종본체1136/1123통과/실패0/skip13·MCP24·CLI34, 직접14/14·rootwrapper2/2(하위X5>=11/X4>=14)·독립최종검토 Important0. feature-list/catalog30/diff검사종료0·추가줄credential패턴0·의존성/lock변경0.
- [창업자 대기] risk external-effect인X-4단일후보의develop push확인만남는다. 로컬in_progress·founderConfirmed미기록·push미실행. 실제workflow설치/API기록/AI호출/운영활성화/실제grant파일/PR코멘트·라벨·머지변경은0이며계속금지. 승인후fetch→rebase/검증필요변경확인→승인일기록→develop통합/CI/기준동기화/정리한다. 후보제품코드는읽기·점검/로컬영수증이기본이고backend기록은명시보호ref선택만허용한다.

### 2026-12-04 · X-4 점검·기록 로컬 후보 · 검증c8da1e6

- [선행 통합] 사용자 지시대로 X-5를 먼저476f4ef develop push·기준ff-only 동기화했다. CI47329985201 success. 원본90361fe·검증·통합tip을 refs/archive/codex/2026-12-04/X-5-*에 보존하고 clean/ignored node_modules·dist만 확인했다. dist4파일을 TEMP/codex-X5-dist로 보존한 뒤 worktree/브랜치 정리했다. 최종 승인소스의 재빌드는 TEMP/codex-X5-final-dist에 둔다. CODEX §3의 사용자 지정 의존규칙 한 줄도476f4ef에 포함됐다.
- [범위/구현] 지정career-on-X-4에서 기존 이설 리뷰Action 생성기를 먼저 조사했다. 제출본검사가 없어 기존F4 GET/선택제출본·F1 POST/검증기를 재사용하는 Node24 Action을 추가했다. 명시파일집합/확장자/금지경로/바이트/실제hash·정확한증빙참조/현재문맥/선언집계와 별도CI의 동일head 테스트결과를 대조한다. 테스트코드/설치명령을 자격정보와 함께 실행하지 않는다. 호출테스트결과는 독립 attestation이 아니며 형식은 확장자 검사범위다. 모든 기계검사통과도 needs_review이며 준수/진실/최신성/제출권한은 false다.
- [기본 비활성] 기본snapshot은 자격정보접근0·네트워크0·로컬보고서/CI영수증만 생성한다. API읽기와 backend기록은 각각명시선택, 모든PR은 backend자격/API/기록차단. 기록은 보호push/manual ref·scope/grant가 필요하고 POST 전 immutable보고서저장·동일timestamp/body/key재사용·자동재시도0. PR코멘트/라벨/머지실행자없음. 실행workflow설치없이 .example만 추가했다.
- [검증/리뷰] 집중14/14·실제Node진입점/합성githead·실제격리F4조회→파일대조→F1기록/재전송1건/타workspace차단·default무자격/무네트워크·PR/unsafe-event/redirect/응답상한/반환credential차단 통과. npm.cmd run verify 종료0: 본체1136/1123통과/실패0/skip13·MCP24·CLI34. 독립 최종14/14·Important0, Minor(오래된snapshot마감오해)는 source/freshness=false/declared마감근거로 보완했다. 최초 모듈미구현RED 후GREEN. 통합fixture의 허용되지않는 principal id로503을 받은 것은 plugin:ci/plugin:foreign로 바로잡았고, 실패시에도 서버닫기→임시DB정리 순서가 보장되도록fixture를수정했다. 테스트skip/검사완화없음.
- [최종검증연결] 상속 NODE_TEST_CONTEXT 때문에 하위검사0실행도0종료할수있는 문제를 루트검사수assertion RED로 재현했다. 자식환경만정리·TAP고정·X5>=11/X4>=14assert 후wrapper2/2와전체1136/1123/0/13·MCP24·CLI34를다시통과했다. 비위험X5검사수정은10a8342로별도develop통합했다. 이전CI초록을하위검사실행증거로쓰지않는다. 로그 TEMP/codex-X4-reviewed-verify.log·wrapper-red/green/final.log.
- [판정/대기] X-4=in_progress·risk external-effect 유지. 구현/합성검증은 완료했으나 최종candidate develop push는 CODEX §4.6 창업자확인대기이며 founderConfirmed미기록·push안함. 실제workflow설치/운영API·자격설정/PR쓰기/외부기록/AI호출/운영활성화/실제grant파일생성은0·계속금지다. F-4=in_progress·founderConfirmed2026-12-04 유지. 운영부정확성을 단위검사통과로 대체하지않는다.
- [인계/복구] 로그 TEMP/codex-X4-*.log·apps/github-action/README.md·PLAN.md에 범위와실행조건을남겼다. 공식 actions/javascript-action·GitHub secure-use문서를검토했으며 새패키지/복사코드/lock변경0·기존5moderate유지. 최종검증/archive·단일후보정리뒤 SHA로push확인받는다. 승인후 origin재확인→develop통합→CI/기준동기화/정리. 복구는 Action비활성/코드revert·원장/immutable보고서보존이고 자동삭제없음. 다음표작업은PS-M0지만 이번사용자지정두항목범위를먼저마친다.

### 2026-12-04 · X-5 CI 하위 검사 실행 보정 · 검증e6a8542

- [발견/시정] X-4 최종검수 중 NODE_TEST_CONTEXT 상속으로 하위 node --test가 실제 검사를 실행하지 않고0종료하는 것을 발견했다. X-5 직접집중11/11·합성Chrome검증은 실제실행했으나476f4ef의CI초록을 하위11검사실행의증거로 사용할수없다. 자식stdout검사수 assertion으로RED 재현 후 자식환경에서만NODE_TEST_CONTEXT를제거하고 TAP reporter를고정했다. 테스트skip/검사완화가 아니라 최소11개실행을assert한다.
- [검증] 독립 rootwrapper2/2·직접X5 wrapper1/1(실제하위>=11)·npm.cmd run verify 종료0:1135/1122통과/실패0/skip13·MCP24·CLI34. 제품플러그인코드변경0·독립차단0·diff/feature-list검사종료0. TEMP/codex-X5-wrapper-verify.log·codex-X4-wrapper-red/green/final.log. X-5수용상태done 유지·운영검수미실행·실제AI/Figma호출/활성화/grant생성0.
- [통합/다음] 이비위험검증수정은X-4위험push확인과분리해develop통합/기준동기화/CI확인한다. 원본/수정tip archive보존후임시worktree정리. X-4제품후보는별도로in_progress·founderConfirmed미기록을유지한다.

### 2026-12-04 · X-5 오프라인 플러그인 완료 · 검증07f42f0

- [지시/인수] 창업자가 요청한 의존 예외를 CODEX §3 막혔을 때에 한 줄 추가했다. X-5 원본90361fe를 refs/archive/codex/2026-12-04/X-5-original로 보존하고 최신develop에 rebase했다. B.md 충돌은 양쪽 이력을 모두 보존했다. 이후 순서는 사용자 지시대로 X-5→X-4이며 F-4는 in_progress 유지다.
- [구현] 누락runtime/UI/deterministic build를 완성했다. 가져온 규격·조건·심사기준·KST마감·브리프버전/digest를 문자노드로 표시하며 승인/최신성은 미확인이다. 실제파일키와 명시확인만 버전저장을 허용하고 null/실패/파일변경은 성공영수증을 만들지 않는다. 동일 메시지재전송 차단·메모리 마지막영수증복구·F1 JSON수동내보내기, network none·dynamic-page·할당ID없는 template만 기본생성. HTTP/AI/프로필/토큰/캔버스쓰기/자동activity POST 없음.
- [검증/리뷰] 기존 bridge 모듈누락 RED를 직접 재현했다. 집중11/11·합성 실제Chrome iframe1/1·UI스크린샷 직접확인·F1 메모리원장 ingest/replay/conflict 통과. 최종 npm.cmd run verify 종료0:1135/1122통과/실패0/skip13·MCP24·CLI34. 독립 Important1(전화번호형 연결값으로 저장 후F1거부)을 RED→GREEN으로 수정해 모든 연결필드 저장호출0 확인, 재검토차단0. feature-list/diff 검사 종료0. 설치lock변경0·기존5moderate 유지.
- [한계/다음] X-5 done은 코드·합성 수용범위다. 실제 Figma private설치/계정/파일/버전 smoke와 원본쓰기는 별도승인·미실행. 로그 %TEMP%/codex-X5-*.log·codex-X5-ui.png. 공식 figma/plugin-samples·manifest/API를 읽고 구조를 참고했으나 외부코드복사/패키지추가0. 실제AI0·실제grant파일0·운영활성화0·배포/게시/운영DB0. 검증tip/archive·단일커밋develop통합/기준동기화 후 X-4를 기존F4증빙API 기반 점검/기록으로 진행한다. PR코멘트/라벨/머지 쓰기는 기본 비활성이다.

### 2026-12-04 · F-3 develop 통합·CI 완료 · 구인윤c7d01de / 제브리스a9873f8

- [통합/CI] 검증 트리를 바꾸지 않고 단일 커밋으로 정리해 양쪽 origin/develop push·기준 ff-only 동기화했다. 구인윤CI47327910594 success·제브리스 포크CI47327920123 success(91소스·44클래스실패0·가드30/30). 로컬 전체/독립 검토 결과는 아래 기록과 같다. 원본 검증 tip은 각 refs/archive/codex/2026-12-04/F-3-tested, 통합 tip은 F-3-integrated에 보존했다. 추가줄 credential패턴은 양쪽0건이다.
- [정리] 제브리스 ignored build373파일을 %TEMP%/codex-F3-jebris-build에 복사·파일수 일치를 확인하고 일반 worktree remove·branch -d 완료. 합성 브라우저 검사 스크립트·카드JSON도 보존했다. 구인윤 clean·ignored node_modules만 확인했으며 이 기록 push·기준동기화 뒤 동일하게 정리한다. 실제 AI호출·운영활성화·실제 grant 파일 생성 모두0·계속 금지. F-4=in_progress·founderConfirmed=2026-12-04 유지, 실제 Tomcat/Oracle/Discord 시간 검수는 미실행이다.
- [재개] X-4 depends_on F-4가 in_progress이므로 CODEX §3 의존 규칙에 따라 착수하지 않는다. 기존 Action 파일의 위치만 읽기 확인했으며 작업 브랜치/외부효과는 만들지 않았다. 다음 재개 가능 항목은 X-5: GUINYOON/.worktrees/career-on-X-5·feat/X-5-figma-plugin·90361fe(clean·origin/develop보다14뒤인 조회 시점)이며 기존6/6 core와 bridge RED 체크포인트를 인수해야 한다. 최신 fetch/rebase 뒤 그 후보의 별도 검증부터 시작한다. F-3 구현을 X-5 완료로 주장하지 않는다.

### 2026-12-04 · F-3 스크럼 초안 표시 완료 · 구인윤6e46fb4 / 제브리스97fe480

- [범위] 기준ac94db9/3bd5c6e에서 지정 F-3 worktree만 사용했다. 기존 백엔드/Discord의 전날 KST 활동 조회·actor/project grant·모달 저장/발송 경계를 재사용하고 제브리스가 누락하던 출처일·인용·부분결과/빈기록 표시만 보완했다. 규칙 기반이며 실제 AI호출0·운영활성화0·실제 grant 파일 생성0. F-4=in_progress·founderConfirmed=2026-12-04는 유지한다.
- [구현] 짧은 음성요약과 전체근거 카드를 분리해 긴 URL을 자르지 않는다. 현재 작성일/전날 출처일·AI=false·고정문구·20건·단일인용·중복ID·URL/인코딩연락처·제어문자를 검사한다. 기존 회원 actor 매핑/고정 GET을 유지하며 불명 응답은 로컬 수동 재요청 안내다. 카드는 문자노드만 쓰고 저장/발송하지 않는다. 새 공유 응답 fixture를 실제 HTTP와 대조하고 원본6e46fb4에 고정해 단독 Java CI에도 제공했다.
- [검증] npm.cmd run verify 종료0: 본체1134/1121통과/실패0/skip13·MCP24/24·CLI34/34. Discord typecheck 종료0·최종 test297/297. 집중 HTTP/계약60/60. 제브리스 전체91소스컴파일·44/44클래스·가드30/30, strict 공유경로parity=true 및 환경변수 없는 단독검사 모두 종료0. 합성 Chrome1200/390px 카드1/1·가로넘침0·실행요소0·전체URL보존·스크린샷 직접 확인. catalog30·feature-list·양쪽 diff 검사 종료0.
- [실패/리뷰] 카드누락 Java/DOM RED 재현 후 GREEN. URI getQuery가 디코딩된 값을 주는 테스트 가정은 getRawQuery로 시정했고, Chrome clientWidth의 데스크톱 세로스크롤바15px를 viewport와 혼동한 검사는 innerWidth/실제문서넘침을 분리해 시정했다. Discord 최초 전체는 기능297통과이나 임시폴더정리 EBUSY hook1실패, 코드/검사완화 없이 전체 재실행297/297. 독립 리뷰 집중60/60·Java/DOM·parity검사 통과, Important0·Minor1(인코딩 query/fragment 개인정보)를 RED→GREEN으로 수정 후 재검토0.
- [판정/한계] F-3=done은 전날 활동 초안·Discord/제브리스 합성 표시 수용 범위다. 실제 Tomcat/Oracle/계정연결과 Discord 전체응답시간은 GO-LIVE에 남으며 운영 검수 통과로 보고하지 않는다. 기존 lock 설치5moderate·의존성/lock변경0. 실제AI·운영DB·배포·발송·main/upstream/PR/Studio 원격 변경0. 코드복구는 최종 F-3 통합커밋 revert, 원장/계정설정은 보존한다.
- [인계/다음] 로그 %TEMP%/codex-F3-*.log·스크린샷 codex-F3-desktop.png/mobile.png. 검증/원본 archive 보존·단일후보 정리·develop 통합/CI/기준동기화 뒤 worktree 정리. 다음 CODEX §3 표4-3 X-4: 기존 GitHub Action부터 조사하며 external-effect 위험후보는 최종 창업자 확인 대상. 보고 연습은 기록이 없다는 사실과 실제 일을 안 했다는 추정을 구분하는 것이다.

### 2026-12-04 · F-4 승인 통합 완료 · 구인윤fdebf06 / 제브리스3bd5c6e

- [통합] 승인원본2fc164b/3bd5c6e에서 제품 코드 변경 없이 구인윤 승인기록만 추가한fdebf06과 제브리스3bd5c6e를 origin/develop push·양쪽 기준 ff-only 동기화했다. evidence.founderConfirmed=2026-12-04·F-4=in_progress 유지. 원본/통합tip은 각 refs/archive/codex/2026-12-04/F-4-artifact-approved-source 및 F-4-artifact-integrated에 보존했다.
- [검증/CI] 이번 로컬 전체 구인윤1132/1119통과/실패0/skip13·MCP24/24·CLI34/34·집중22/22, 제브리스 strict 공유경로와 환경변수 없는 단독검사 모두90소스컴파일·43/43클래스·가드30/30·종료0. 구인윤CI47323786117 success, 제브리스 포크CI47323829438 success·90소스·43클래스실패0·가드30/30. CI는 단독fixture이며 parity=false; 로컬 strict 공유경로에서 parity=true를 별도로 확인했다. 기존 선택적 전체공유fixture skip 규칙은 유지한다.
- [정리/인계] 제브리스 ignored build574파일(합성 화면·검사 산출물)을 %TEMP%/codex-F4-approved-jebris-build에 복사하고 파일 수 일치를 확인한 뒤 일반 git worktree remove·branch -d를 완료했다. 구인윤도 clean·ignored node_modules만 확인했으며 이 기록 push·기준 동기화 뒤 같은 절차로 정리한다. X-5 체크포인트와 기존 미등록 career-on-F-4 폴더는 보존한다. 로그 %TEMP%/codex-F4-approved-*.log.
- [한계/다음] F-4 실환경 검수·불변 선언/제출본 수정 버전 API/UI·응답 논리ID 중복검사/잘못된ID조각 엄격성/공유응답fixture 보강은 남아 있다. 실제 AI호출0·운영활성화0·실제 grant 파일 생성0, 계속 금지. 운영DB·배포·발송·실제파일검사·main/upstream/PR/Studio 원격 변경0. 다음 CODEX §3 표4-2 F-3 스크럼 초안 재검토이며 F-4를 done으로 올리지 않는다. 보고 연습: 합성 증빙 조회/바인딩 통합과 운영 검수 대기를 구분해 설명하고, 실제 파일 진실이나 규정 준수를 인증했다고 말하지 않는다.

### 2026-12-04 · F-4 develop push 승인 · 후보2fc164b / 제브리스3bd5c6e

- [승인] 창업자가 두 후보의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04를 기록하고 F-4=in_progress 유지. 실제 AI 호출·운영 활성화·실제 grant 파일 생성은 계속 금지다.
- [확인] 지정 worktree의 SHA·clean 상태를 확인하고 origin fetch/rebase가 변경 없이 종료0이었다. 승인된 제품 코드는 변경하지 않는다. 기존 독립 리뷰·합성 화면 검증과 미완 항목은 아래 후보 기록을 유지한다.
- [재검증] 이번 승인 세션에서 npm.cmd run verify 종료0: 본체1132/1119통과/실패0/skip13·MCP24/24·CLI34/34, 집중22/22. 제브리스 strict 공유경로 전체90소스컴파일·43/43클래스·가드30/30·parity=true 종료0. catalog30·feature-list·양쪽 diff 검사 종료0. 로그 %TEMP%/codex-F4-approved-final-verify.log·codex-F4-approved-focused.log·codex-F4-approved-jebris.log. 실제 AI호출0·운영 활성화0·실제 grant 파일 생성0.
- [진행] 필수 전체 검증 후 승인 기록을 포함한 단일 커밋으로 구인윤 develop에 통합하고, 제브리스3bd5c6e도 develop push한다. 기준 ff-only 동기화·CI 확인·archive 보존 후 생성물만 확인해 작업 worktree를 정리한다. main/upstream/PR/Studio 원격·운영DB·배포·발송·실제파일검사는 범위 밖이다.

### 2026-12-04 · F-4 산출물·제출 증빙 로컬 후보 · 검증19594cc / 제브리스e33be75

- [범위/보존] 기준9eb1bf5/066f53f에서 GUINYOON/.worktrees/career-on-F-4-resume·jebris-F-4만 사용했다. 기존 career-on-F-4의 node_modules만 남은 미등록 폴더와 X-5 체크포인트90361fe는 보존했다. 의미 있는 단계별 체크포인트를 남겼다.
- [구현] 격리 activity SQLite에 산출물별 불변 aiAssisted 선언과 draft 제출본의 파일 식별자/사용자 선언 hash/정확한 증빙 참조를 추가했다. 네이티브 body hash·프로젝트/업무/문맥·독립 승인·현재 버전 재확인, 선언/영수증 원자적 저장·재시작 멱등을 검증했다. 과거 증빙 읽기는 유지하되 변경된 업무/닫힌 프로젝트의 새 바인딩은 차단한다. 파일 바이트는 읽지 않으며 AI 사용·파일 hash 진실이나 규정 준수를 인증하지 않는다.
- [화면/권한] W-3 카탈로그30명령·제브리스 소비9명령. 읽기 카드에 선언 hash·true/false/unknown·미확인 비율·제출파일 집계를 표시하며 규정은 사람 검토·제출권한 false다. 서비스 토큰 외에 회원/프로젝트 정확한 허용 파일을 검사하고 미설정/오류는 전부 차단한다. 실제 설정은 만들지 않았다. 쓰기 메타데이터 명령은 backend_only·확인 required이며 제브리스/CLI/MCP 쓰기 어댑터는 추가하지 않았다.
- [리뷰/회귀] 독립 리뷰 Important4건(활동만 있는 제출본의 프로젝트 상태 누락·활동 ID 동적키 충돌·submission null 직렬화·얕은 응답 타입 검증)을 RED→GREEN으로 수정했다. 추가 업무버전 변조와 연결회원의 타프로젝트 접근도 RED→GREEN. minor3건은 미신뢰 응답의 논리 ID 중복 독립검사·유효 ID 옆 잘못된 ID 조각 엄격성·공유 증빙응답 fixture가 없어 후속 보강으로 남긴다. 불변 선언/제출본 수정 버전 API/UI는 포함하지 않는다.
- [검증] npm.cmd run verify 종료0: 본체1132/1119통과/실패0/skip13·MCP24/24·CLI34/34, 집중 HTTP22/22. 제브리스 전체90소스컴파일·43/43클래스·배포가드30/30, 공유계약 strict parity=true 및 환경변수 없는 단독검사 모두 종료0. 합성 Chrome desktop·실제 CDP390px 카드 폭/scroll390·이미지주입0 확인. 실제 Tomcat/Oracle/계정 연동 검수는 아니다. 로그 %TEMP%/codex-F4-final-verify.log·codex-F4-artifacts-green.log·codex-F4-jebris-member-final.log·codex-F4-jebris-standalone.log, 화면은 ignored build/f4-preview에 둔다.
- [판정/다음] F-4=in_progress, 새 위험 후보의 양쪽 develop push 확인 대기. 과거6e5ea32 승인을 새 코드에 재사용하지 않고 현재 evidence.founderConfirmed는 기록하지 않는다. 실제 AI호출0·계속 금지. 운영활성화·운영DB·키발급·실제파일검사·배포·발송·main/upstream/PR/Studio 원격 변경0. archive 보존·단일 후보 정리 뒤 확정 SHA로 확인받는다.

### 2026-12-04 · J-2 독립동작 합성 검증 · 제브리스066f53f

- [J-1 통합] 창업자가3ef847b/5278641 develop push를 승인했다. evidence.founderConfirmed=2026-12-04·J-1=in_progress·운영활성화 금지를 기록한 구인윤dc68d87와 제브리스3ef847b를 push·기준 ff-only 동기화했다. 원본/검증/승인/통합 tip을 refs/archive/codex/2026-12-04에 보존하고 clean/ignored 생성물만 확인한 J-1 worktree·브랜치를 정리했다. 구인윤CI47301182628 success. J-1 실환경 검수·스크럼 출처일/인용/부분결과 표시는 남아 있다.
- [구현/검증 범위] GUINYOON/.worktrees/career-on-J-2·jebris-J-2에서 disabled/offline/error/slow4상황을 검증했다. 실제 AssistantService/WorkspaceCommands/ExtensionRouter/OpportunityInbox/InboxSyncScheduler/BriefingService와 합성 응답·AI/TTS·메모리DAO를 조합했다. 일정조회/등록·대화/합성음성·저장알림조회/읽음/타회원차단·브리핑/전달1회성, 최소 전송 필드·자동재시도0을 검사했다. command5500ms와 inbox3000ms가 모두 미완료인 상태로 같은세션 본체 동작이2초 안에 끝남을 확인하고 timeout후 경계future 취소를 검사했다.
- [실패/수정] 명시적 재시도 안내 누락을 RED 확인 후 같은 명령 수동 재요청 안내로 수정했다. 독립 읽기리뷰 Important2건은 실제 확장비활성 구성/연결안됨 구분과 동기화 대기 증거 부족이었다. empty-manifest비활성에서 devlog가 모델로 빠지는 RED를 재현하고 알려진 명령 인식만 분리해 로컬 안내하도록 수정했다. 최초 PR라우팅 수정이 기존 최장키워드우선 회귀를 깨뜨린 것은 인식/활성라우팅 분리로 바로잡았다. inbox timeout을100→3000ms로 늘리고 본체 실행 전후 RUNNING/미완료를 함께 검사했다. 활성 manifest 우선순위·불명 쓰기 동일키 재확인 규칙은 유지한다.
- [CI 실패/시정] J-1 제브리스CI47300664260은 계약 경로 미설정으로 PlanningKitTest와 J-1신규3클래스가 실패했다. 로컬에서 동일4실패를 재현했다. 단독체크아웃용8명령 projection·공고/D26합성fixture를 원본dc68d87b33d19010aaff462b3401ab72e4783085에 고정하고 test-only TestContracts·동기화 스크립트/출처를 추가했다. 공유 경로를 명시하면 원본을 그대로 검사하고 snapshot 소비필드/fixture와 비교한다. 잘못된 명시경로는 실패하며 조용히 fallback하지 않음을 확인했다. 테스트 skip이나 assertion 완화 없이 보완했다.
- [검증] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-J-2/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0: 전체88소스컴파일·테스트42/42·공유fixture18·배포가드30/30·shared-source parity=true. 계약환경변수 미설정 전체검사도 종료0·42/42·가드30/30·snapshot검사 통과. 기존 선택적 전체공유fixture의 단독체크아웃 skip규칙은 유지한다. npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13·MCP24/24·CLI34/34. catalog27·feature-list·전체브랜치diff검사 종료0, 추가줄credential패턴0. 기존lock설치5moderate·의존성/lock변경0.
- [통합/복구] 체크포인트47a9bef·ca6e825와 구인윤계획cbec67e를 보존한다. 제브리스066f53f는 검증ca6e825와 동일트리인 단일커밋으로 develop push·기준 ff-only 동기화했다. 깨끗한 Ubuntu CI47308195732 success·42클래스실패0·가드30/30, 신규매트릭스/fixture검사 실제실행. 기존SharedContractTest 및 OpportunityDocumentTest의 전체공유fixture는 CI에서 선택skip이며 로컬 strict경로에서18개 통과했다. 로그 %TEMP%/codex-J2-baseline-jebris.log·codex-J2-final-jebris.log·codex-J2-standalone-ci.log·codex-J2-final-verify.log·codex-J2-invalid-contract-path.log. 코드복구는066f53f revert이며 알림/원장 데이터는 보존한다.
- [판정/한계] J-2=done은 합성 서비스 조합의 독립동작/실패 안내 범위다. 실제 socket의 취소 전파·Tomcat/Oracle/브라우저·실제AI/TTS·live연동과 J-1운영준비를 검증했다고 주장하지 않는다. 사용자 지시로 J-1이실환경대기in_progress인 상태에서 J-2를 진행했으며 J-1을done으로 바꾸지 않는다. 운영활성화·DB·배포·봇등록·외부발송·유료호출·main/upstream/PR/Studio원격 변경0. 다음 §3 표4-1 F-4의 남은 산출물/제출바인딩/화면을 재검토한다.

### 2026-12-04 · J-1 develop push 승인 · 후보3ef847b / 5278641

- [승인] 창업자가 제브리스3ef847b와 구인윤5278641의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04를 기록하고 J-1=in_progress 유지. 실환경 검수·스크럼 출처일/인용/부분결과 표시가 남아 있다. 운영 활성화는 계속 금지다.
- [범위] 승인된 제품 코드는 그대로 유지하고 승인 기록만 추가한다. origin/develop 재확인·필수 검증 후 양쪽 develop push·기준 ff-only 동기화·archive 보존, 다음 §3 표3-2 J-2 워크스페이스 독립동작 검증을 진행한다. main/upstream/PR/Studio 원격·운영 설정·DB·배포·외부 발송·AI 실호출은 포함하지 않는다.

### 2026-12-04 · J-1 복구·합성 검증 및 push 확인 대기 · 제브리스 후보3ef847b

- [복구] CODEX 전체·§1 순서의 문서와 양쪽 AGENTS를 읽고 GUINYOON/.worktrees/career-on-J-1·jebris-J-1에서만 작업했다. status/diff 확인 후 구인윤 미커밋2개를67bb6c7, 제브리스 status14항목/실제15파일을244b65d로 먼저 커밋했다. §4에 의미 있는 단계마다·최소30분마다 체크포인트 규칙을6a66e9d로 추가했다. 수정 체크포인트는제브리스aa05b5a다. 원본과 수정본은 각 저장소 refs/archive/codex/2026-12-04/J-1-recovered 및 J-1-tested에 보존한다.
- [구현] W-3 카탈로그의 경로·scope·확인·인증 영역을 검사하고 공고/준비/기획안/스크럼/회사 명령을 규칙으로 고른다. 기존 PreparationClient의 실제 전송·소유자 확인·멱등 키를 재사용한다. 로그인 회원/서버세션별5분 확인·취소·동시실행 차단·결과불명 시 동일입력 수동 재확인, 전체 기획안 카드/D26 동의를 제공한다. 기존 devlog manifest는 유지, portfolio는 미제공이다. 대화/프로필/개인 일정/기록 원문을 보내지 않는다. 기본 비활성, 회사 Enterprise 토큰·회원 매핑은 v1과 분리한다.
- [리뷰/시정] 읽기 전용 독립 리뷰의 Important3건을 재현하고 수정했다: usr_ 전용 actor 검증으로 opaque:actor-a가 차단됨→활동 계약용 명시 매핑/인코딩; 한국어 보완이 본체로 빠짐→4가지 결정어 동일 처리; 결정 성공 영수증 누락→생성업무/대기intent/새업무없음 구분. 각각 실패 RED 확인 후 집중 GREEN, 전체 재실행40/40. Minor: 스크럼 출처일·인용·부분결과 표시 보강은 보류하고 README에 한계를 적었다. opportunity.get/proposal.get은 준비/비교 내부 조회로 사용하며 직접 선택 명령은 이번 범위 밖이다. 실제 자격 설정·Tomcat/Oracle·실화면·외부운영 동작은 GO-LIVE 별도 검수다.
- [검증] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-J-1/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0: 전체88소스컴파일·테스트클래스40/40·공유fixture18·배포가드30/30. npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13·MCP24/24·CLI34/34. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/.worktrees/jebris-J-1 종료0·27명령. feature-list와 전체브랜치 diff 검사 종료0, 제브리스 추가 줄 credential 패턴0건. 마지막 EOF 공백만 제거했으며 검증 트리와 공백 제외 차이0이다. npm ci --ignore-scripts는 기존lock 설치·기존5moderate이며 의존성/lock 변경0이다.
- [로그/복구] %TEMP%/codex-J1-resume-jebris.log·codex-J1-final-jebris.log·codex-J1-final-verify.log·codex-J1-npm-ci.log. 코드 복구는 최종 J-1 커밋 revert, 명령 비활성·원장/영수증 보존이다. 자동 자원 삭제는 없다.
- [창업자 대기] J-1 external-effect인 기본비활성 합성검증 후보의 양쪽 origin/develop push 확인. founderConfirmed 미기록·J-1=in_progress 유지. 제브리스 단일후보3ef847b, 구인윤은 이 기록/§4 규칙을 같은 J-1 브랜치에 포함한다. 승인 뒤 origin 재확인→승인 기록→develop push→기준 ff-only 동기화, 다음 J-2 독립동작 검증. X-5는 보존한다. 운영설정·배포·키발급·봇등록·외부발송·AI호출·main/upstream/PR/Studio 원격 변경은 하지 않았다.

### 2026-12-04 · F-12 수집 실패 연동 완료 · 검증코드4705bf1

- [확인] F-18 승인2479090에 founderConfirmed=2026-12-04·in_progress·실제 생성/운영 금지를 기록해ca21613 develop push·기준 동기화를 마쳤다. CI run47280321308 success. 승인원본/검증/통합 tip archive 보존, clean·ignored node_modules만 확인 후 F-18 worktree·브랜치를 정리했다.
- [발견/범위] 기존 CandidateLedger.record는 실패 배치와 collection.failed를 같은 트랜잭션에서 발행하고 있었다. 제품 코드를 복제하지 않고 실제 collectOpportunityCandidateBatch 함수의 합성 첫 목록503→계약배치→실제 loopback HTTP API→관리자 상태판/격리 feed→가짜 webhook까지 검증을 추가했다. 이전 성공시각 유지·기본 전송0·명시 가짜전송1·재전송/SQLite 재시작 중복0·원자적 롤백·workspace 커서차단을 검사했다. 실제 출처 장애나 Discord 발송의 증거가 아니다.
- [검증] npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13, MCP24/24·CLI34/34. npm.cmd run typecheck:discord 종료0·test:discord 종료0·297/297. node --test test/collection-failure-events.test.mjs test/collection-status.test.mjs test/webhook-discord-outbox.test.mjs 종료0·16/16. 독립 실제수집기 통합1/1·보존/재시작2/2, 차단 결함0. feature-list·diff 검사 종료0, 추가 줄 credential패턴0건. 로그 %TEMP%/codex-F12-final-verify.log·codex-F12-discord-verify.log.
- [실패/시정] 새 테스트의 재전송200 가정은 기존 라우터가 최초201 응답을 보존하는 계약과 달랐다. 실제 replay 헤더와 이벤트1개를 함께 확인하도록 바로잡았다. assertion 삭제/테스트 skip 없음. 새 worktree lockfile 설치는 기존5moderate 취약점 그대로이며 패키지/lock 변경0이다.
- [결정/다음] F-12 done은 구현/합성 연동 검증 범위다. V16 운영 migration·워크스페이스/토큰설정·스케줄·실제전송은 GO-LIVE 대기, 전체 collector process crash 별도 감시는 범위 밖이다. 단일 커밋 develop 통합/기준 동기화 후 §3 표3-1 J-1 명령 확장으로 진행한다. main/upstream/PR·운영 외부 효과 없음. X-5 체크포인트는 보존한다.

### 2026-12-04 · F-18 develop push 승인 · 후보2479090

- [승인] 창업자가2479090 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04, 실제 생성기 연결 전까지 F-18=in_progress를 유지한다. 실제 채널·저장소 생성·운영 활성화는 계속 금지다.
- [확인] git fetch origin·git rebase origin/develop 종료0, 승인 후보clean과 원격97f5550 기준을 확인했다. 검증코드05eed2a와 제품 코드 차이 없이 승인/인수 기록만 추가한다. 기존 전체1124/1111/0/13·MCP24·CLI34·Discord296·독립18 증거를 유지한다.
- [다음] 승인 기록 포함 단일 커밋을 develop push·기준 ff-only 동기화하고 원본/통합 tip을 archive 보존한다. §3 표2-4 F-12에서 실제 수집 실패 배치→collection.failed→포털/합성 outbox 경로를 확인한다. 실제 발송·운영 설정·DB·배포·main/upstream/PR·Studio 원격 변경 없음.

### 2026-12-04 · F-18 합성 생성/복구 승인 후보 · 검증코드05eed2a

- [확인] F19/F20 구인윤97f5550·제브리스17b0e85 develop push·기준 ff-only 동기화/원본·검증 archive 보존/작업 worktree 정리를 마쳤다. 구인윤CI run47274455678 success. 제브리스 ignored 파일은 생성된 class332·JAR1뿐임을 확인하고 일반 worktree remove했다. X-5 체크포인트90361fe는 보존한다.
- [구현] 고정 workspace/task와 D26 event digest의 전용 SQLite 큐, 영속 last_attempt 공정 처리·generation/lease fencing·단계별 정확한 receipt·생성 전 unknown 저장을 구현했다. lookup 대사 전 blind retry0, unknown+absent는 계속unknown. 큐 DB를 닫고 다시 열어 영수증을 유지하고 미확인/거절/조회실패 작업이 다른 업무를 독점하지 않는다. 실제 Store 권한·project/task 상태·approve 결정·배달 영수증·현재 기획안 digest/version·고정 curriculum·공고 revision을 재확인하는 read-only loader도 제공한다.
- [경계] synthetic mode만 허용, simulationEnabled 기본false. apps/discord의 zod 합성 실행기는 Map 자원뿐이고 SDK·토큰·네트워크·봇 등록·runtime runner·실제 채널/저장소 생성·삭제 없음. 실제 공급자/대사/폴링/운영설정·GO-LIVE가 남아 F-18=in_progress. 공고 본문/기한의 독립 재검토를 했다고 주장하지 않는다.
- [검증] npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13, MCP24/24·CLI34/34. npm.cmd run typecheck:discord 종료0, npm.cmd run test:discord 종료0·296/296·skip0. node --test test/project-provision-worker.test.mjs test/planning-curriculum.test.mjs 종료0·18/18·skip0. 독립 재검토/집중 재실행18/18, 차단 결함0. node scripts/check-feature-list.mjs·git diff --check·명령 카탈로그27개 검사 종료0. 추가 줄 credential 패턴0건. 로그 %TEMP%/codex-F18-final-verify.log·codex-F18-discord-final.log.
- [실패/시정] 최초 module missing RED를 확인했다. loader가 존재하지 않는project.status열을 조회해 positive 회귀가 실패하여 기존 project.data JSON 계약으로 수정했다. 독립 리뷰의 task-ID 정렬 독점 결함을 last_attempt 순번과 두 작업 회귀로 수정했다. 첫 Discord 검사 실패는 새 worktree 의존성 부재였고 npm ci --ignore-scripts로 기존 lock을 설치했다. lockfile/의존성 추가0, 기존 audit5moderate/0high/0critical은 기록했으며 무관한 자동 업그레이드는 하지 않았다.
- [창업자 대기] risk external-effect/security 합성 전용 후보 develop push 확인. founderConfirmed 미기록·push하지 않음. 검증코드05eed2a archive 후 단일 로컬 후보로 고정한다. 복구는 worker 비활성·큐/영수증 보존이며 자원 자동 삭제는 없다. 승인 뒤 develop push·기준 동기화/정리, 다음 §3 표2-4 F-12 실제 수집 실패 이벤트 연결을 확인한다. 운영 활성화는 별도다.
- [로컬 사용 안내] 기준 C:/Users/user/Documents/GUINYOON/career-on-codex/docs/program/W-1-LOCAL-DEMO.md의 PowerShell 명령을 사용한다. 사용자 env CAREERON_DEMO_ADMIN_SECRET만 직접 설정,3개 CAREERON_PORTAL_WORKSPACE_*는 메모리fixture가 구성한다. 로그인→합성 SW 대회→예상 일정→준비안/확인→기획안 비교→개발 범위 승인/확인. 기존 운영포털/DB/토큰을 사용하지 않는다.

### 2026-12-04 · F-19/F-20 완료 · 검증코드 bb25932 / 제브리스17b0e85

- [확인] 승인된 W-1은 founderConfirmed=2026-12-04·done 기록 후4b84b66으로 develop push·기준 ff-only 동기화했다. 원격CI run47272909919 success. 미완 체크포인트414f67e·검증b0cdeab·승인원본e736b2b·통합4b84b66은 refs/archive/codex/2026-12-04에 보존하고 clean/ignored0 확인 후 W-1 worktree·브랜치 정리했다.
- [인수] F19-F20 원본05ba340→최신develop4b84b66 rebase1d54c8d, 제브리스c4864e0→최신023fa3e rebase5beae62. 기존 미커밋0, 원본 체크포인트 보존. 공개 검색·규정 보존·approval snapshot·커리큘럼 생성 코드를 인수하고, 포털 planningKit/동의 표시 누락은 실제Chromium RED 후 보완했다. 제브리스 미해결1실패는 Node 검사의 성공 출력 'logic ok'가 러너 'ok ' 계약과 달라 발생했다. assertion을 유지하고 출력만 수정한 뒤 전체 통과.
- [검증] npm.cmd run verify 종료0: 본체1110/1097통과/실패0/skip13, MCP24/24·CLI34/34. node --test test/planning-components.test.mjs test/planning-curriculum.test.mjs test/planning-contract.test.mjs 종료0,18/18. 실제Chrome GUINYOON_BROWSER_TEST=1·GUINYOON_BROWSER_EXE=<Chrome> node --test test/portal-workspace.browser.test.mjs test/manual-company-portal.browser.test.mjs 종료0,2/2·skip0, 데스크톱·모바일 캡처 확인. 독립 읽기 재검토 및 집중 재실행24/24, 차단 결함0. node scripts/check-feature-list.mjs·git diff --check 종료0, 추가 줄 credential 패턴0건.
- [제브리스] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-F19-F20/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0. 85소스 전체컴파일·38/38클래스·공유fixture18·배포가드30/30. 검증1f7ac06/원본c4864e0 archive 후17b0e85로 develop push·기준 ff-only 동기화했다. main/upstream/PR·배포·Oracle/Tomcat 실화면 없음.
- [범위] 고정 기술 query·토큰 없는 공개GET·쿼터/캐시·429대기·기본 비활성, 규정 금지/미확인·라이선스 allowlist, 기획안 digest의 부품·커리큘럼 고정, 승인 후 업무에 체크리스트1회 복제와 재시작/영수증 실패 복구를 합성 검증했다. F19/F20은 명시된 표의 risk 없음 범위이며 신규 권한·자격 발급·실제 자원 생성 없음. 실제 GitHub 검색은 이번 세션0회, 라이선스 원문/하위 의존성 검수는 후속 사용 시 필요하다.
- [데모] docs/program/W-1-LOCAL-DEMO.md에 요청한 실행 명령·env 이름·클릭 순서를 저장했다. 메모리 fixture의 공고→준비→기획안→승인 HTTP 경로를 실제 실행해 종료0, 비밀값 출력0. 사용자 env CAREERON_DEMO_ADMIN_SECRET만 직접 입력하고, 내부3개 CAREERON_PORTAL_WORKSPACE_*는 fixture가 자동 구성한다. 운영DB/실제토큰/실호출/직원 가동 없음, 종료 시 데이터 소멸.
- [다음] 검증코드·원본 archive 후 구인윤 단일 커밋으로 develop push·기준 동기화/정리하고 §3 표2-3 F-18을 시작한다. F-18은 external-effect/security risk이며 기본 비활성·합성 실행기만 구현, 최종 push 전 창업자 확인이 필요하다. X-5 원본은 보존했다. 로그 %TEMP%/codex-F19-F20-final-verify.log 및 codex-F19-F20-jebris-verify.log.

### 2026-12-04 · W-1 develop push 승인 · 후보 e736b2b

- [승인] 창업자가 후보 e736b2b의 develop push를 명시 승인했다. W-1 evidence.founderConfirmed=2026-12-04, done은 로컬 합성·브라우저 수용 기준과 독립 검토 범위이며 운영 활성화 완료가 아니다.
- [확인] git fetch origin·git rebase origin/develop 종료0, 원격1732f8a·후보e736b2b clean. 기존 검증 제품 코드 변경 없이 승인 기록만 추가한다. 전체 검증·Chromium 결과는 아래 검증코드 b0cdeab 기록과 동일하다.
- [다음] 승인 기록을 포함해 develop push·기준 worktree ff-only 동기화 후 원본/통합 tip을 archive 보존한다. 합성 메모리 fixture로 직접 포털을 여는 명령을 검증해 안내하고, §3 표2-1 F-19·2-2 F-20의 두 원본 체크포인트를 인수한다. 배포·운영 자격 발급·main/upstream/PR·Studio 원격은 승인 범위 밖이다.

### 2026-12-04 · W-1 포털 통합 홈 승인 후보 · 검증코드 b0cdeab

- [확인] CODEX 전체와 §1 순서의 PLAN·최신 기록·양쪽 AGENTS·HANDOVER 결정/승인·GO-LIVE·WORKFLOW 완료/증거·PRACTICE·W-1 항목을 읽고 지정 worktree에서 재개했다. 미커밋21개를414f67e로 먼저 체크포인트했고 archive 참조로 보존했다. 원격1732f8a fetch/rebase 종료0, 최종 ls-remote도1732f8a다.
- [구현] 기존 포털 admin 로그인 뒤 공고 목록·공식 링크·마감·서류·준비 일정·기획안 비교·결정과 업무/캘린더/팀 진입을 제공한다. loopback 고정 action 서버 게이트웨이와 기존 v1 원장을 재사용한다. same Origin/JSON·no-store·고정 owner·서버 전용 서비스 토큰·명시 확인·세션 내 같은 키 수동 재시도, 기본 미설정503. 새 DB/마이그레이션/실행자 없음.
- [검증] npm.cmd run verify 종료0: 본체1097/1084통과/실패0/skip13, MCP24/24·CLI34/34. powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/verify-portal-browser.ps1 종료0, 실제 합성 Chromium2/2, skip0. 홈/데스크톱/390px 모바일 스크린샷 직접 확인. 독립 검토자 집중 재실행 node --test test/portal-workspace.test.mjs test/command-catalog.test.mjs test/command-contracts.test.mjs 종료0,38/38. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris·node scripts/check-feature-list.mjs·git diff --check origin/develop...HEAD 종료0. 추가 줄 credential 패턴0건. 로그 %TEMP%/codex-W1-final-verify.log.
- [실패/시정] 모바일 sidebar 최소 너비로 본문 가로 넘침을 수정했다. 독립 리뷰에서 발견한 저장된 요청의 이전 공고 문맥 잔존·마감 종류/접수 기본값 누락·boolean AI 표시를 실패 회귀 검사 후 수정했다. 테스트 자체의 브라우저 변수 재선언과 설명 문구까지 비교한 assertion도 바로잡았다. 재검토 차단 결함0. 일반 verify의13skip에는 기존 opt-in과 W-1 브라우저가 포함되며 포털2개는 별도로 실제 실행했다. 나머지 opt-in 실환경 검사를 실행했다고 주장하지 않는다.
- [한계/복구] 키는 메모리만 사용한다. 불명확한 쓰기 뒤 reload/logout 시 원장 대사 전 새 요청 생성 금지. 저장 요청 재열기는 연관 공고를 추측하지 않고 이전 선택을 비운다. 기존 work 바인딩이 없으면 승인 결과는 pending intent로 남는다. 운영 설정·토큰 발급·배포·AI 호출·개인 데이터·Studio 원격 변경 없음. 코드 롤백은 최종 W-1 커밋 revert이며 원장은 보존한다.
- [창업자 대기] risk:security develop push 확인. 단일 로컬 후보로 정리하고 W-1=in_progress·founderConfirmed 미기록 유지. 승인 뒤 최신 원격 재확인→승인 기록/상태 갱신→develop push→기준 ff-only 동기화·archive 정리. 다음 기능은 CODEX §3 묶음2 F-19/F-20 원본 체크포인트 재개이며 이 후보 승인 전 새 브랜치를 만들지 않았다.

### 2026-12-04 · W-3 명령 카탈로그 완료 · 검증코드 59eface

- [확인] ba25f6f의 원격 CI run47261776146 success, 기준 develop clean 확인 후 지정 worktree에서 재개했다. 25개 명령의 기존 MCP/CLI/devlog 계약 일치를 유지하고 남은 상세 I/O를7개로 완성했다. proposal.list는 본인 준비 요청의 proposalIds를 조회하고, proposal.get은 userRef·선택 version·정확한 PRP-40hex ID를 요구한다. 미제공 MCP get_proposal의 기존 입력과 available=false는 보존했다.
- [확인] team.scrum_draft는 기존 activity:read GET이다. 회사 현황은 기존 /api/company/readiness의 Enterprise work:read 인증으로 정의했고 v1 서비스 토큰과 혼용하지 않는다. Studio portfolio.build는 draft:write·확인 필수의 비공개 DRAFT 계약으로 구체화했지만 PS-I1용 제안이며 planned/adapterReady=false다. 생성 registry는 이 제안 상태와 선행 PS-I1/M1/I5를 유지한다. 운영 경로·토큰·실행자는 추가하지 않았다.
- [검증] node --test test/command-contracts.test.mjs test/command-catalog.test.mjs test/contracts-fixtures.test.mjs 종료0,73/73. 실제 합성 prep/decision 원장의 재전송·소유자·pending/delivered 결과, scrum 날짜/actor 및 회사 scope를 검증했다. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris 종료0. npm.cmd run verify 종료0: 본체1088 중1076통과·실패0·skip12, MCP24/24·CLI34/34. node scripts/check-feature-list.mjs·git diff --check 종료0, credential 패턴0. 로그 %TEMP%/codex-W3-contracts-locked-verify.log. 검증코드는 refs/archive/codex/2026-12-04/W-3-contracts-tested에 보존했다.
- [실패/시정] 초기 전체검증은 스키마 inventory와 whole-document ref 검사2건 실패했다. command-io를 표준 valid/invalid fixture·schemaVersion1·허용된 기존 로컬 문서 참조 검사에 등록했다. 테스트를 제거하거나 건너뛰지 않았다. 독립 리뷰의 proposal.get 소유자/정확한 ID 입력 및 생성 registry 제안 표시 지적도 실패 회귀 검사 후 수정했다. 재검토에서 W-3 metadata/catalog 수용 기준의 중요한 차단 결함은 없었다. 전체 JSON Schema 표준·모든 응답 분기·운영 실환경 검증을 주장하지 않는다.
- [결정/다음] feature-list W-3=done은 명령 카탈로그·구체 계약·생성·기존 adapter 검사 범위다. W-1/J-1/Studio 제품 구현 완료가 아니다. 기존 develop 승인 절차로 통합·기준 동기화 후 §3 표1-2 W-1 창립자 포털 통합 홈을 다음 재개 지점으로 둔다. F-4는 founderConfirmed=2026-12-04, in_progress를 유지했다. F19-F20·jebris-D26·X-5 원본 체크포인트는 건드리지 않았다. 실제 AI 호출0·계속 금지, 운영 DB·발송·배포·봇 등록·Studio 원격 변경 없음.

### 2026-12-04 · W-3 초기 명령 카탈로그 · 검증코드 70c6009

- [확인] F-4 승인 후보6e5ea32에 승인 기록만 추가한01f022b를 origin/develop push 완료. 원격 SHA·기준 worktree 일치, GitHub ci run47257616142 success. founderConfirmed=2026-12-04와 in_progress 유지, 제품 코드 변경 없음. 원본/통합tip archive 보존 후 F-4 worktree·브랜치 정리 완료.
- [확인] W-3은 지정 worktree career-on-W-3에서 단독 구현했다. contracts/v1/commands에25개 명령 metadata와 MCP/CLI/devlog 생성물·검사기를 추가했다. 기존 앱/서버 실행 코드는 수정하지 않았다. 실제 제브리스 manifest를 읽기 전용 대조하고 13개 키워드를 공유 fixture/생성물에 보존했다. npm verify에 오프라인 계약 검사를 연결했다. 변경3049줄 중 대부분은 카탈로그1714줄과 생성물931줄의 계약 데이터다.
- [확인] 독립 읽기 전용 리뷰에서 입력 옵션·출력 envelope/CSV·write 확인·조건부 scope·CLI 생성물 overwrite를 발견했다. 실패 회귀 테스트를 먼저 기록하고 수정했다. 재검토에서 초기 체크포인트 차단 결함0. 집중17/17, node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris 종료0. npm.cmd run verify 종료0: 본체1073 중1061통과·실패0·skip12, MCP24/24·CLI34/34. node scripts/check-feature-list.mjs·git diff --check 종료0, credential 패턴0건(값 미출력). 로그 %TEMP%/codex-W3-final-verify.log. 검증코드는 refs/archive/codex/2026-12-04/W-3-tested에 보존했다.
- [미완/재개] W-3는 in_progress다. proposal.list·team.scrum_draft·company.status·portfolio.build 입력/결과/scope/transport와 prep.request·proposal.decide 결과 계약을 구체화해야 한다. 아직 W-1로 넘어가지 않는다. 출력 검사는 required-key/adapter projection 검증이며 전면 JSON Schema 검증이 아니다. devlog 조건부 scope는 현행 분기와 대조한 수동 compatibility mapping이다. 초기 구현은 독립 검토를 거쳤으며 기존 develop push 절차로 통합한다. 새 운영 명령·연결·활성화는 추가하지 않는다.
- [경계] 실제 AI 호출0·계속 금지. 운영 DB·개인 데이터·배포·발송·봇 등록·Studio 원격을 변경하지 않았다. F19-F20·jebris-D26·X-5 체크포인트는 보존했다. 개발/증빙 작업의 단독 작성 원칙을 유지했고 별도 검토자는 읽기 전용으로만 검토했다.

### 2026-12-04 · 0-3 F-4 develop push 승인 · 후보 6e5ea32

- [확인] 창업자가 이 대화에서 후보6e5ea32의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04. 산출물·제출 바인딩·화면 연결이 남아 F-4는 in_progress 유지. 실제 AI 호출은 계속 금지하며 이번 호출0회.
- [확인] git fetch origin 종료0, 원격 기준52302e2와 후보6e5ea32 clean 확인. npm.cmd run verify 종료0: 본체1056/1044통과/실패0/skip12, MCP24/24, CLI34/34. 로그 %TEMP%/codex-F4-approved-verify.log. 기존 독립 리뷰 이후 제품 코드는 변경하지 않았다. 승인 날짜와 인계 문서만 덧붙인다.
- [다음] 문서 검사 후 승인된 develop으로 push하고 기준 worktree를 ff-only 동기화한다. 원본 후보는 refs/archive/codex/2026-12-04/F-4-approved-source에 보존했다. 이후 §3 표1-1 W-3 명령 카탈로그를 이어간다. 운영 활성화·배포·외부 발송 없음.

### 2026-12-04 · 0-3 F-4 승인 후보 준비 · 7c82bf4

- [확인] 0-4 PM 문서는 52302e2, 0-5 제브리스 AGENTS는 023fa3e로 각각 origin/develop push 성공. 양쪽 기준 worktree git pull --ff-only origin develop 종료0, clean. 두 PM worktree는 clean·ignored 목록을 확인하고 원본 PM tip과 통합 tip을 refs/archive/codex/2026-12-04 아래에 보존한 뒤 git worktree remove·branch -d로 정리했다. worktree 경로가 없어졌음을 확인했다.
- [확인] F-4는 최신 origin/develop 52302e2 위로 rebase해 7c82bf4. 이전 리뷰 후보 e3448c0에서 제품 코드 변경 없이 PM 문서만 받았다. 독립 리뷰는 auth/workspace/task·digest·승인 회수·상한·실행 게이트·in_progress 문서를 검토했고 차단 결함은 없었다. 실제 환경 성능·공급자·UI·네이티브 artifact 범위는 검증하지 않았다.
- [확인] 최종 npm.cmd run verify 종료0: 본체1056 중1044통과·실패0·skip12, MCP24/24·CLI34/34. 로그 %TEMP%/codex-F4-final-verify.log. node scripts/check-feature-list.mjs와 git diff --check 종료0. 추가 줄 credential 패턴 검사0건(값 미출력). 제품 코드7c82bf4와 feature-list 증거를 고정해 단일 후보 커밋으로 정리한다. 원본8652ac1·검증코드7c82bf4는 refs/archive/codex/2026-12-04에 보존한다.
- 창업자 대기: risk ai-call인 읽기 전용 F-4 부분 구현 후보의 origin/develop push 확인. 실제 AI 호출·운영 활성화·외부 제출 승인은 포함하지 않는다. founderConfirmed는 아직 없고 push하지 않았다. 최종 요청 시 확정 SHA와 결과를 제시한다. F-4는 네이티브 artifact 선언·제출 바인딩·화면이 남아 in_progress다.
- [보존/재개] 미완 F19-F20 05ba340·jebris-D26 c4864e0와 X-5 90361fe는 원래 worktree에 clean 상태로 보존했다. 새 기능 브랜치는 만들지 않았다. F-4 확인 뒤 W-3 순서를 따른다. 원장과 개인 데이터는 열거나 변경하지 않았다.

### 2026-12-04 · 0-1~0-5 인수 · 기준 c3460fa / 023fa3e

- [확인] §1 순서대로 CODEX 전체·PLAN·A/B 최근 기록·양쪽 AGENTS·HANDOVER 결정/승인·GO-LIVE·WORKFLOW 완료/증거·PRACTICE·해당 feature-list를 읽었다. v3.1 00/05/06 원문도 읽었다. 최신 D28/D29/D30을 과거 A/B 레인·무의존성 지침보다 우선한다. 이 세션에서 개발 승인/G0·G1이나 운영 검수를 새로 통과했다고 주장하지 않는다.
- [확인] 0-1: career-on-F19-F20 05ba340, jebris-D26 c4864e0 모두 clean 체크포인트다. A.md 재개 기록과 기존 로그에서 85 소스·37 통과/1 실패(InboxSourceTest), 배포 가드30/30을 확인했다. 이번에 해당 검사를 재실행하거나 원인을 확정하지 않았다. F-19/F-20은 미완이며 묶음2에서 재개한다.
- [확인] 0-2: career-on-X-5 90361fe clean 체크포인트다. B.md에 기록된 core6/6·runtime 미구현 bridge RED를 인수했다. 이번에 X-5 검사를 재실행하지 않았다. 묶음4에서 재개하며 완료로 표시하지 않는다.
- [확인] 0-3: F-4 8652ac1을 origin/develop c3460fa 위로 rebase한 후보 e3448c0. npm.cmd run verify 종료0: 본체1056 중1044통과·실패0·skip12, MCP24/24·CLI34/34. 독립 읽기 전용 리뷰에서 차단 결함 없음. 네이티브 산출물·제출 바인딩·화면은 미구현이며 in_progress 후보로 유지한다. 창업자 대기: risk ai-call 후보의 최종 기록·단일 커밋 정리 후 push 확인을 요청한다. 아직 승인이나 founderConfirmed를 기록하지 않았다.
- [확인] 0-4: PM 문서 후보 ae16f1d rebase 무변경. node scripts/check-feature-list.mjs 종료0(118항목), git diff --check origin/develop...HEAD 종료0. npm.cmd run verify 종료0: 본체1042 중1030통과·실패0·skip12, MCP24/24·CLI34/34. 독립 문서 리뷰에서 차단 결함 없음. 단일 커밋 정리 후 승인된 origin/develop으로 push한다. 원래 PM tip은 refs/archive에 보존한다.
- [확인] 0-5: 제브리스 기준 develop은 origin/develop 139ca02와 동일하여 미push develop 커밋0개. AGENTS 후보8e3d518은 독립 검토 후 023fa3e로 단일 커밋 정리해 origin/develop push 성공. JEBRIS_REQUIRE_NODE=1, JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/career-on-codex/contracts/v1 및 Git Bash tools/run-tests.sh --fetch-servlet-api 종료0: 전체84소스·37/37클래스·배포가드30/30. git diff --check origin/develop...HEAD 종료0. 실제 배포·Oracle/Tomcat 실행은 하지 않았다.
- [범위] 6개 기존 인수 worktree 모두 clean임을 확인했다. 기존 체크포인트를 보존하며 새 기능 브랜치는 만들지 않았다. develop push 상시 승인만 적용한다. main/upstream/PR/Studio 원격, 운영 데이터·발송·배포·AI Hub 호출은 수행하지 않았다. PORTFOLIO-STUDIO.md의 과거 "묶음3" 안내는 PLAN/CODEX의 최신 묶음5를 따른다.
- [로그] %TEMP%/codex-F4-resume-verify.log, codex-D27-docs-verify.log, codex-D28-docs-verify.log. 남은 순서는 PM 문서 push/기준 worktree 동기화·archive 정리 → F-4 최종 후보 확인 → W-3이다. 미완 체크포인트는 해당 묶음에서 재개한다.
### 2026-12-04 · PM 갱신 · 이전 세션 정지 상태

- 이전 A·B 세션은 커밋 후 정지했다. 구인윤 F19-F20 `05ba340`, 제브리스 D26 `c4864e0`(검사 1건 실패), X-5 `90361fe`(bridge 미구현), F-4 `8652ac1`(승인 대기). 모두 push 전이고 미커밋 변경은 없다. 진행 방식은 §3 0-1~0-3을 따른다.

### 2026-12-04 · PM 작성 · 시작 상태

- A·B·C 레인을 이 문서 하나로 합쳤다 (D28).
- 구인윤 develop `c3460fa`, 제브리스 develop `139ca02` 기준이다.
- 미커밋 worktree: F19-F20(16개), X-5(1개). 미통합 커밋: F-4 `8652ac1`, 구인윤 PM 문서 `docs/D27-portfolio-studio`(D27·D28), 제브리스 PM 문서 `docs/D28-single-lane`.
- Studio는 아직 Git 저장소가 아니다 (PS-M0에서 시작).
- 실행 중인 다른 Codex 세션이 있으면 창업자가 먼저 멈춘다. 이 레인만 남긴다.

### 2026-12-12 · BOT-03 공모 기획 품질·반복 개선 재개

- [요구 반영] 창업자 요청에 따라 3회 고정 제한을 제거했다. 공모전은 이설/구인윤의 독립 조사 결과가 공식 심사표의 항목·배점·HTTPS 원문을 서로 일치 확인해야만 공식 배점으로 평가한다. 점수는 서버에서 배점 합으로 정규화하고, 자격·제출·권리·안전은 별도 하드 게이트로 둔다. 심사표 교차 확인 실패는 내부 보조기준/미검증으로 남고 통과할 수 없다.
- [방법] 기획-v4.1 G0–G4·Double Diamond·근거 분류·대안 3개/비AI 비교·불확실성·KPI·운영/권리 검증을 반영한다. 10.2.1의 독립 평가/저자 점수 비노출, 미해결 핵심 지적의 반복 문구 금지 및 핵심 원리 변경·새 근거 비교, 11.2의 검색 정체 시 UNKNOWN/HOLD 원칙을 반영한다. 외부 근거는 공식 주최/접수처 원문과 독립 자료를 우선하고 실제로 확인하지 않은 인터뷰/실험을 만들어내지 않는다.
- [근거 자료] NSF Proposal Processing and Review (https://www.nsf.gov/policies/pappg/23-1/ch-3-proposal-processing-review), NSF Proposal Preparation (https://www.nsf.gov/policies/pappg/24-1/ch-2-proposal-preparation), SBIR proposal evaluation (https://www.sbir.gov/tutorials/preparing-proposal/tutorial-1), KOENV 2026 public-data contest scoring rubric (https://www.kosenv.or.kr/upload/event/20250424_21831924.pdf#page=7), KNOC 2026 contest guidelines (https://m.knoc.co.kr/servlet/Download?bid=DATA5&callback=%2Fsub05%2Fsub05_5_5.jsp&fno=D45C688E67C8B81E0A9528E9DDB516CA&num=456779EC0D895C5A0F317EB0CF856D51&ses=USERSESSION#page=7), Seoul public contest rubric (https://modu.go.kr/front/epilogue/epilogueBbsViewPage.do?bbs_id=8d630a7ac26f49a2a31036c4e3c8c99d). 공식 대회마다 기준과 가중치가 다르므로 고정 5×20은 폐기했다.
- [안전 정지] 3회 수정 한도는 없다. 통과할 때까지 이어가되 오너 stop, 기존 15분 worker timeout, provider 오류, 확인할 수 없는 공식 하드 게이트에서는 멈춘다. 점수는 AI 모의점수이며 실제 심사 결과 보장이 아니다.
- [상태] 코드는 로컬 브랜치 변경만이다. 실서버 릴리스·실제 Codex 호출·Discord 채널 게시/UI 수용 검수는 아직 하지 않았다. 최신 코드를 실환경에서 한 번 실행해 두 봇의 별도 기획안과 근거·평가표를 확인해야 BOT-03의 AI-call/external-effect 게이트를 닫을 수 있다. BOT-03=in_progress 유지.

### 2026-12-12 · BOT-03 배포·재시작 검증 · 화면 테스트 대기

- [배포] 창업자가 승인한 `b42d9d7`을 두 서버의 실행 체크아웃으로 fast-forward했다. 구인윤 `24136` (`guinyoon-bot-release-f07adf2`), 이설 `24160` (`iseol-bot-release-8177c63`). 양쪽 모두 해당 `apps/discord` 폴더에서 `npm ci`와 `npm run build` 통과, PM2 재시작 후 online 확인. 체크아웃의 미추적 `apps/discord/data`와 서버 `.env`는 보존했다.
- [런타임] 두 서버 Codex CLI 로그인 상태를 비밀값 없이 확인했다. 계획 handler는 `gpt-6-luna`/`medium`을 코드에서 고정한다. 이설 coordinator loopback health 200, 구인윤 외부 role-task unauthenticated probe 401 및 설정 worker credential의 빈 claim 200 확인. 재시작 전 로그에 있던 구인윤 claim 502는 재시작 뒤 10초간 증가하지 않았다.
- [기획 기준] `기획-v4.1.zip`은 두 서버에서 같은 SHA-256(`4891765f…c2a23cf6`)임을 확인했다. 이설 기존 경로는 그대로 두고, 파일이 없던 구인윤 서버에는 `/home/ubuntu/Downloads/기획-v4.1.zip`으로 복사했다.
- [기존 작업 보존] 지정 공모전의 기존 workflow 1건은 `awaiting_owner`/`plan_approval`, 구버전 version 10이며 새 `planningQuality` 기록이 없다. 이력·채널·결과를 삭제하거나 초기화하지 않는다. 새 코드의 계획 생성·상호검토는 기존 계획안 카드의 `더 작성하기`로 이어서 확인한다.
- [미완] Discord 창이 최소화되어 CUA가 접근하지 못했다. 실제 Codex 호출과 이설·구인윤 계획안 게시, 내용·근거·평가 결과 검수는 아직 수행하지 않았다. BOT-03은 `in_progress` 유지.

### 2026-12-13 · BOT-03 실기획 재개 원인 진단

- [관찰] 작업 `0a4c67c1-6727-42b2-a9d5-905aba922756`는 Discord에서 `이어하기`를 눌러도 version 350/352에서 빠르게 paused 됐다. 마지막 상태는 `planning_revision_failed:request_failed`; 그 뒤 새로운 역할 작업 행이 없고, Iseol SQLite `quick_check=ok` 및 쓰기/롤백 점검 성공, role relay 인증 claim 200(빈 큐)으로 확인했다. 이전 버전 역할 행은 uncertain 1회였으며 성공 응답/기획 게시/90점 계획은 없다.
- [변경] 실패 메시지에 예외 문구/URL/프롬프트를 노출하지 않고 제한된 시스템 error code 또는 표준 오류 타입만 기록하도록 진단을 추가했다. 안전한 원인을 얻기 전 추측 기반 수정과 연속 재시도는 중단한다.
- [검증] `apps/discord`에서 `npm ci`(감사 취약점 0), `npm test` 519/519, `npm run build`, `npm run typecheck` 통과. 첫 실행은 worktree 의존성 부재로 실패했고, 앱 경로에서 설치 후 재실행해 통과했다.
- [다음] 이 진단 변경 PR/CI와 Iseol 단독 릴리스 배포 후 Discord 이어하기를 한 번 눌러 safe failure code 및 enqueue 경계를 읽는다. 각 봇의 독립 계획안·상호 평가·실제 최종 점수 검수 전까지 BOT-03 `in_progress`, auto mode 및 개발 승인 전환 금지. AI 호출은 사용자가 누르는 계획 실행 버튼에서만 발생한다.

### 2026-12-13 · BOT-03 오류 위치 진단 추가

- [관찰] 안전 진단 배포 후 Discord `이어하기` 한 번을 실행했다. workflow는 version 354에서 pause, error code `planning_revision_failed:type_error`; 새 role task 행이 없어 역할 worker에 전달되기 전 revision 경로에서 실패했다. 결과물·AI 응답·양식 게시 없음.
- [변경] 앱 dist 경로 안의 예외 stack frame에서 파일명과 줄 번호만 오류 코드에 추가한다. 메시지·URL·프롬프트·전체 경로는 노출하지 않는다. 이는 원인 위치 확인 도구이며 기능 수정은 아직 아니다.
- [검증] apps/discord targeted planning suite 12/12, typecheck, build 통과. 전체 CI는 PR에서 수행한다.
- [다음] 오류 위치를 확인한 뒤 그 한 경로를 최소 수정하고 독립 기획·상호 검토·점수가 확인될 때까지 BOT-03 `in_progress`로 둔다.

### 2026-12-13 · BOT-03 리뷰 저장 상한 일치

- [원인] PR #90 이후 version 372에서 이설 리뷰 피드백 10개와 구인윤 리뷰 피드백 6개가 역할 작업 DB에 정상 완료로 기록됐지만, workflow는 version 373 `step_failed`로 일시 정지했다. 저장 스키마의 `feedback`/`repeatedFeedback` 최대 8개가 파서가 허용하는 12개와 달라 완료 체크포인트 저장 시 검증이 거부됐다.
- [수정] planning session 저장 스키마의 두 배열 상한을 12로 맞췄다. 실패한 기존 workflow/DB는 직접 수정하지 않았고, 이어하기는 다음 배포 후 다시 실행한다.
- [검증] 회귀 테스트를 먼저 추가해 8개 초과 입력이 실제로 거부되는 것을 확인한 뒤 수정했다. `apps/discord` targeted workflow 테스트 및 전체 `npm test` 521/521, `npm run typecheck`, `npm run build` 통과.
- [다음] 수정 PR/CI와 Iseol 단독 릴리스 배포 후 version 373에서 owner-bound 이어하기를 실행한다. 봇 결과의 독립 리뷰·90점 통과·기획안 채널 게시를 확인하기 전까지 BOT-03 `in_progress`, 개발 승인과 외부 제출은 시작하지 않는다.

### 2026-12-13 · BOT-03 이전 세션 호환성 수정

- [원인] PR #88 배포 후 version 354 재개에서 화면 오류 코드 `planning_revision_failed:type_error:project-workflow-planning:206`을 확인했다. dist 206행은 반복 개선 프롬프트가 `candidate.repeatedFeedback.length`를 읽는 위치다. 읽기 전용 DB 구조 확인 결과 두 후보 모두 과거 저장 세션에 `repeatedFeedback` 필드가 없었다. 따라서 요청 enqueue와 Codex 호출 전에 TypeError가 발생했다.
- [수정] workflow 저장소의 `get/list/claimNext`가 기존 `planningSession`을 스키마로 hydrate하게 했다. 새로 추가된 반복 피드백/차단지적 배열은 구버전 payload에서 빈 배열로 채운다. 기존 SQLite 데이터는 직접 수정하지 않았다.
- [검증] 구버전 payload 복원 회귀 테스트에서 수정 전 실패, 수정 후 통과. `apps/discord` npm test 520/520, `npm run typecheck`, `npm run build` 통과.
- [실행 상태] BOT-03는 `in_progress`. 수정 PR/CI/배포와 다음 재개 실행이 남았다. 성공적인 양 봇 응답·90점 평가·최종 계획은 아직 확인되지 않았고 자동 모드/개발/제출 승인을 시작하지 않는다.

### 2026-12-13 · BOT-03 기준표 2단계 및 점수 없는 중간 검토 복구

- [결정] 기준표는 초기 약점 진단과 최종 최소 품질 판정에 각각 1회만 쓴다. 중간 토론·수정에는 점수·등급·평가표가 없다. 50/100은 최소선이며 점수 자체를 높이기 위한 반복 목표가 아니다.
- [관찰] 테스트 서버 workflow `0a4c67c1-6727-42b2-a9d5-905aba922756` version 402에서 두 role task가 완료됐으나 `planning_result_json_invalid`로 중단됐다. 작업 기록은 SQLite read-only로 확인했다.
- [수정/검증] 중간 review의 malformed JSON/schema를 점수 없는 feedback 형식으로 보정하고 criteria/score 필드는 거부한다. planning suite 14/14, Discord `npm test` 529/529, typecheck/build, diff check 통과. 새 release와 재개는 아직 안 했다. PR/CI 및 Iseol 재배포 후 다시 확인한다. BOT-03은 `in_progress`; owner 승인·개발·실제 제출은 시작하지 않는다.

### 2026-12-14 · BOT-03 상호검토 필수/선택 분리 · 후보 브랜치

- [운영 관찰] 이설 24160의 `iseol-bot`은 `iseol-bot-release-1a0ee7f`에서 online/restart 0이다. workflow SQLite를 `mode=ro`로 조회했고 `quick_check=ok`; workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 v686, `running/debate`, `revise`, reviewRound 138 / revisionRounds 137, 최근 오류 없음이었다. 기존 데이터는 변경하지 않았다.
- [원인/수정 후보] 중간 review가 모든 `feedback`을 필수 수정으로 보고해 매회 새 개선점이 추가되는 동안 revise/review를 반복한다. 검토 JSON을 필수 수정(requiredRevisions)·선택 메모(optionalNotes)·차단 사유(blockingIssues)로 나누고, 필수 수정·차단·구조 누락만 재작성 조건으로 사용한다. 미해결 필수 차단은 최종 품질 게이트에서 계속 실패한다. 선택 메모는 결과물에 남긴다. 이전 DB 세션의 feedback은 새 검토 전까지 필수 수정으로 승계한다. 고정 라운드 제한은 추가하지 않았다.
- [회귀/검증] 선택 메모만 있을 때 최종 평가·오너 승인 대기 산출물까지 도달하고 메모가 결과에 남는 통합 회귀, 기존 세션 복원 회귀를 추가했다. `apps/discord` `npm test` 533/533, `npm run build` 통과. 실제 서비스 worker 재시작·Codex 호출·Discord 게시는 아직 전이다.
- [경계/다음] 수정은 `fix/BOT-03-feedback-convergence` 후보다. PR/CI·develop 반영·이설 배포 후 기존 v686 작업을 이어받아 두 봇의 독립안과 최종 평가를 확인한다. 결과는 창업자 승인 대기까지만 두며 승인 버튼, 실제 개발, 외부 제출·게시를 누르지 않는다. BOT-03=`in_progress`.

### 2026-12-14 · BOT-03 Iseol 독립 release lockfile 보안 수정 · 후보

- [발견] develop merge 후 이설 서버용 standalone release를 준비하면서 해당 프로젝트 폴더의 `npm audit --audit-level=moderate`가 high 4건을 보고했다. 전체 저장소 workspace lock은 안전 버전을 사용하지만, 별도 배포에 쓰는 `apps/discord/package-lock.json`은 `sharp 0.35.3`, `undici 6.28.0`, `ws 8.21.3`, `zod 4.5.4`를 고정한다.
- [수정 후보] 앱 lockfile에서 선언된 semver 범위 안의 취약 버전을 업데이트했다. 앱 폴더에서 `npm ci --workspaces=false --ignore-scripts`, `npm audit --workspaces=false --audit-level=moderate` 결과 0 vulnerabilities, typecheck/build, 전체 앱 테스트 533/533 통과. `package.json`의 직접 버전 범위는 바꾸지 않았다.
- [경계/다음] 이설 실행 중인 release는 교체하지 않았다. PR/CI와 해당 lockfile이 반영된 `develop` commit을 확인한 뒤 새 release에서 다시 audit/build하고, 기존 data/.env symlink를 유지해 배포한다. BOT-03=`in_progress`.

### 2026-12-14 · BOT-03 기획 게이트 표기 오판 수정

- [운영 원인] 이설 운영 SQLite를 read-only로 조회했다. workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 version 760, running/debate, revise, reviewRound 175 / revisionRounds 174였다. 양쪽 required revisions와 blockers는 0건인데 실제 문서의 `G0 — PASS` 형식 긴 대시를 completeness validator가 인식하지 못해 이설·구인윤 안을 계속 재작성했다. 구인윤 안의 데이터 권한·위험 설명 공백은 별도의 실제 수정 항목으로 남겼다.
- [수정/검증] gate parser가 hyphen/en dash/em dash를 허용하고 회귀 테스트는 두 typographic dash를 검사한다. 수정 전 테스트는 G0~G4 모두 누락으로 실패했다. `apps/discord` 계획 테스트 18/18, 전체 테스트 537/537, typecheck/build, diff check 통과. 독립 read-only 리뷰에서 문제없음.
- [배포/다음] `7eab989`을 push했다. PR/CI, Iseol 새 release 및 기존 DB read-only 검수가 남아 있다. 최종 문서와 오너 승인 대기 단계가 실제로 확인되기 전까지 BOT-03=`in_progress`; 개발·외부 제출·게시 금지.

### 2026-12-14 · BOT-03 심사기준별 누락 표시 · PR 후보

- [관찰] PR #110 (`92a36aa`) Iseol release가 workflow v794, `running/debate/revise`, reviewRound 192 / revisionRounds 191까지 lease를 인계했다. 이설 required revisions 0, 구인윤 2, blocker 양쪽 0이었다. 현재 문서를 테스트된 validator에 대조한 결과 두 안 모두 창의성·독창성 및 국가시범도시 적용성 설명이 실제로 빠져 있었다. 미확인 상태를 억지 PASS 처리하면 안 된다.
- [수정 후보] 공식 rubric completeness gap을 일반 메시지 하나로 뭉치지 않고 누락된 기준명마다 출력한다. `시민 체감도/시민 필요`, `국가시범도시 적용성/도시 적용성`으로만 인정해 무관한 필요성·적용성 단어가 통과시키지 못하게 한다. `실현가능성` 붙여쓰기와 긴 대시 gate 표시도 허용한다.
- [검증/경계] generic false-positive 회귀 포함 planning test 18/18, 전체 앱 test 537/537, typecheck/build, diff check 통과. 독립 리뷰 재검토 문제없음. PR/CI 및 새 release 검증 전이다. 창업자 승인 대기까지만 진행하고 실제 개발·외부 제출은 시작하지 않는다. BOT-03=`in_progress`.

### 2026-12-14 · BOT-03 공식 심사기준별 대응 절 보강 · 로컬 후보

- 수정: 수정 프롬프트에 `공식 심사기준별 대응` 절과 공식 네 기준을 각각 제목으로 요구한다. 각 기준마다 설계·사용 흐름과 본문 근거를 연결하고, 현장 자료가 없으면 가설·미확인으로 표시하며 점수는 쓰지 않는다.
- 검증: 새 regression assertion은 변경 전 실패, 수정 후 통과했다. 앱 테스트 537/537, typecheck/build, diff check 통과. 독립 리뷰 문제 없음.
- 다음: PR/CI 통과 후 Iseol release에 반영하고 같은 workflow를 이어간다. 최종 기획안과 승인 대기는 아직 확인되지 않았다. BOT-03은 `in_progress`; 승인·개발·외부 제출은 금지.
