# Codex B — 공급·알림 담당 (D25)

> **이력 문서 (D28, 2026-12-04).** 현재 기준은 [CODEX.md](CODEX.md)와 [../PLAN.md](../PLAN.md)다. 아래 §8 기록은 지난 상태를 참고할 때 쓴다.


이 문서는 이전 대화를 기억하지 못해도 바로 일을 시작할 수 있게 썼다. Codex A와는 독립적으로 일한다. 공통 규칙은 [README.md](README.md)에 있다. 2026-12-03 PM(Claude) 작성.

## 0. 너는 누구인가

- **제품:** 메인 제품은 제브리스다. 학생이 공모전·장학금을 찾고 준비하도록 돕는 개인 비서다. 구인윤은 백엔드이고, 이설(공고 수집·Discord)은 지금 구인윤 `apps/discord`에 들어 있다.
- **목표:** P5-A를 완성한다. P5-A는 공고 → 준비 요청 → 기획안 비교 → 승인 → Discord 알림으로 이어지는 흐름이다. 흐름 본체는 Codex A가 만든다.
- **너의 일:** 흐름에 공고와 알림을 공급하는 부품을 만든다. Discord 발송 outbox, 준비 일정·서류 체크리스트, 중복 공고 정리, 수집 상태, Discord 입력 개선이 여기에 해당한다.
- **진행 방식:** 만들고, 검증하고, `develop`에 올리는 것까지 직접 한다. A를 기다리지 않는다.

## 1. 시작할 때 읽을 것 (이 순서로)

1. 이 문서 전체와 [README.md](README.md): 소유 범위와 통합·push 절차
2. [A.md](A.md) §8: 상대가 최근에 한 일, "상대에게"로 남긴 메모
3. 구인윤 `AGENTS.md`의 "세션 분담" 절
4. `docs/program/HANDOVER.md`
   - §2 결정과 §6 승인 범위
   - §4.1은 2026-12-03 시점 기록이므로 참고만 한다.
5. `docs/program/WORKFLOW.md` §4 커밋 규칙, §6 완료의 정의, §8 코드 규칙
6. `docs/program/PRACTICE.md`
7. 작업할 항목의 `docs/program/feature-list.json` 항목: acceptance, owns, risk
8. 필요할 때 읽는다: `API.md`(`/v1` 형태), `apps/discord/README.md`, `contracts/v1/`

## 2. 네 범위

- **담당 ID:** X-1, F-7, F-7b, F-9, F-10b, F-12, P1-F, P1-J, X-9, X-10
- **소유 코드:** README §1 표의 B 열
- **작업 폴더:** `GUINYOON/.worktrees/career-on-<ID>`
  - 새 작업은 README §2 절차대로 만든다.
  - 예: `git -C GUINYOON/career-on-codex worktree add ../.worktrees/career-on-F-12 -b feat/F-12-source-board origin/develop`
  - 만든 뒤 그 폴더에서 `npm ci --ignore-scripts`를 실행한다.
- **제브리스 저장소는 건드리지 않는다.** 제브리스 화면 연결이 필요하면 §8 "상대에게"에 적는다.

## 3. 할 일 순서

진행 중인 브랜치는 2개까지만 둔다. 하나를 `develop`에 올린 뒤 다음을 시작한다. 각 브랜치를 시작할 때 먼저 `git fetch origin && git rebase origin/develop`을 실행한다.

| 순서 | 작업 | 폴더 · 브랜치 · 커밋 | 남은 일 | risk |
|---|---|---|---|---|
| 1 | **X-1** Discord 웹훅 outbox | `career-on-X-1` · `feat/X-1-discord-outbox` · `1d655f4` | `/v1/events` 피드 → outbox → 발송 작업자 연결, 재시도 상한, 중복 0. 테스트는 가짜 서버만 쓴다. **실제 웹훅 발송 금지 (승인 대상)** | external-effect |
| 2 | **F-7** 마감 역산 준비 일정 | `career-on-F-7` · `bd19989` | rebase, 검증, 출력 경로 연결. 연결 줄은 README §1 규칙대로 `server.mjs`·`routes.mjs`에 더할 수 있다 | — |
| 2 | **F-9** 서류 체크리스트 | `career-on-F-9` · `39373e8` | 위와 같다. 확인 안 된 조건은 `unknown`으로 둔다 | — |
| 3 | **P1-F** 중복 후보 그룹 | `career-on-P1-F` · `28173d6` | 독립 최종 리뷰(diff를 다른 관점으로 다시 읽기) 후 통합 | — |
| 4 | **F-10b** 공모전 심사 기준 구조화 | `career-on-F-10b` · `feat/F-10b-judging-criteria` | **미커밋 작업이 있다** (`src/contest-workflow.mjs`, 테스트). 먼저 확인하고 커밋한다 | — |
| 5 | **P1-J** 현장실습·인턴·대외활동 피드 | `career-on-P1-J` · `88bc3f2` | 규칙 분류(AI 0회)와 테스트를 마무리한다 | — |
| 6 | **X-10** Discord 날짜·스크럼 입력 | `career-on-X-10` · `d258141` | develop보다 38커밋 뒤에 있어 rebase한다. 운영 반영(`register:prod`)은 승인 대상 | external-effect, security |
| 7 | **X-9** Discord 프로젝트 입력 | `feat/X-9-discord-project-ux` · `f7754c1` | 공개 저장소만 허용(2026-12-03 창업자 결정). develop push 승인 | external-effect, security |
| 8 | **F-12** 수집 상태판 (새로 시작) | 새 worktree | 관리자 포털에 출처별 상태를 보여 주고, 실패하면 경보를 X-1 outbox로 보낸다 | — |
| 9 | **F-7b** 내부 마일스톤 (새로 시작) | 새 worktree | F-7이 `develop`에 들어간 뒤 시작한다 | — |

**P5-A 뒤** (A.md §8에 "P5-A 통과"가 기록되면 동결 해제). 위에서부터 순서대로 한다. 의존 작업이 아직 `develop`에 없으면 건너뛰고 나중에 돌아온다.

| 순서 | 작업 | 의존 | risk |
|---|---|---|---|
| 10 | S0-19 `apps/discord` 의존성 보안 경고 점검 | — | security |
| 11 | F-1 활동 기록 원장 (GitHub·Figma) + 포트폴리오 | — | — |
| 12 | F-3 스크럼 자동 초안 | F-1 | — |
| 13 | F-2 팀원별 기여 기록 | F-1 | privacy |
| 14 | F-4 AI 사용 증빙 | F-1 | ai-call |
| 15 | X-4 GitHub Action: 제출·AI 규정 점검 | F-4 | external-effect |
| 16 | X-5 Figma 플러그인 | F-1 | — |
| 17 | F-5 회고 → 지식·아카데미 교재 | — | — |
| 18 | X-7 브라우저 확장: 공고 후보 접수 | — | — |
| 19 | F-13 팀원 모집 | — | privacy |
| 20 | P1-L GitHub 웹훅 unknown·pending 처리 | — | external-effect |
| 21 | P1-K2 이설 `data/*.json` → WorkStore 이전 (운영 데이터 이전은 승인) | — | data-migration |
| 22 | S0-16 부서 이름 표기 통일 | — | — |
| D27-1 | PS-I2 증빙 내보내기 `GET /v1/portfolio/evidence` (활동 F-1·기여 F-2·AI 증빙 F-4, 읽기 전용, scope `portfolio:read`, AI 0회). `PORTFOLIO-STUDIO.md` §4 | A의 PS-I1 계약 (없으면 fixture로 먼저) | privacy |
| D26-1 | F-18 승인 시 채널·저장소 각 1회 자동 생성·실패 단계 재개 (기본 비활성, 합성만, 실제 생성은 GO-LIVE 승인 전 금지) | A의 F-18a 계약·A.md §8 인계. F-19·F-20·계약은 A 소유 | external-effect, security |

**막혔을 때 (승인·결정·실기기 확인 대기)**

- 멈추지 않는다.
- 자기 §8에 "창업자 대기: <무엇을, 왜>"를 적는다.
- 표에서 다음 항목으로 넘어간다.
- 진행 중 브랜치 2개 제한에는 대기 항목도 포함된다. 대기가 2개 쌓이면 새 항목을 시작하지 않는다. 대신 이미 진행 중인 작업의 테스트·문서·리뷰를 보강한다.

**끝**

- 표가 모두 끝나면 §8에 "레인 완료"를 적고 멈춘다.
- 표에 없는 새 기능은 만들지 않는다. 필요해 보이면 §8에 [제안]으로만 적는다.

risk가 있는 작업은 push 전에 창업자에게 직접 확인을 받는다. 확인을 받으면 `evidence.founderConfirmed`에 기록한다.

## 4. 명령

- `npm run verify`
  - 2026-12-03 기준선: 921개 중 909 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34
  - 직접 다시 측정한 수치만 보고한다.
- Discord: `npm run typecheck:discord`, `npm run test:discord` (토큰 없이 실행)
  - Discord 브랜치끼리는 `apps/discord/package.json`의 테스트 목록이 충돌하기 쉽다. 충돌하면 양쪽 목록을 모두 남기고 전체를 다시 실행한다.
- `node scripts/check-feature-list.mjs`
- `git diff --check`
- 승인과 금지 사항은 README §4와 HANDOVER §6을 따른다.

## 8. 진행 기록 (최신이 위, B만 고친다)

항목 형식은 `### 날짜 · 작업 ID · develop 커밋`이다. 그 아래에 한 일, 검증 수치, 남은 일을 적는다. 상대에게 할 말은 "상대에게:" 줄에 적는다.

### 2026-12-04 · F-4 · AI 사용 증빙 로컬 후보

- 계획은 docs/program/plans/2026-12-04-F-4-ai-usage-evidence.md에 기록했다. F-1의 immutable commit·Figma design_version 선언을 재사용하는 읽기 전용 증빙표를 만들었다. aiAssisted true·false·unknown, 원본 digest와 URL, 미확인 비율을 반환한다. 기존 비용 원장·AI 호출로 저작 사실을 추정하지 않는다.
- 현재 프로젝트 버전의 승인·활성 주체·공식 출처·digest 검사에는 ContestWorkflow의 기존 currentBrief를 그대로 재사용하는 읽기 projection을 추가했다. 마감 경과 규정은 참고로 표시하며 기존 실행 게이트는 차단한다. activity:read 프로젝트 grant에 같은 프로젝트 승인 AI 규정 메타데이터 조회가 포함됨을 API.md §2.2.8에 적었다.
- 규정의 application AI 허용을 산출물 전체 허용으로 확장하지 않는다. 자유 서술 규정과 산출물별 제한은 사람이 검토해야 하므로 needs_review와 complianceVerified/outputPermissionVerified/submissionAuthorized false를 반환한다. F-4 상태는 in_progress다. 네이티브 draft_artifact의 개별 AI 선언·실제 제출 파일 바인딩·제브리스 표시는 후속이다.
- 미구현 경로 404로 합성 회귀의 실패를 먼저 확인했다. 구현 뒤 집중 명령 node --test test/ai-usage-evidence.test.mjs test/activity-api.test.mjs test/activity-contribution.test.mjs test/contest-workflow.test.mjs는 40개 중 39 통과·0 실패·1 건너뜀이다. 권한·삼중값·중복·공식 근거 격리·승인 회수·프로젝트 버전 변경·개인정보 규정·업무 이동·변조·행/입력/응답 상한과 마감 실행 차단을 검사했다.
- 독립 리뷰에서 응답 크기 검사 전에 큰 원장 본문을 로드할 수 있음을 발견해 보완했다. 같은 SQLite snapshot에서 1,000행·입력 body 128 KiB를 SQL로 먼저 검사하고 JSON 응답은 64 KiB로 제한한다. 초과하면 503으로 실패하며 부분 표를 반환하지 않는다. 원장 데이터는 변경하지 않는다.
- 최초 단일 140,000자 합성 URL 입력 검사는 통과했으나 집중 전체가 약 65초 걸렸다. 입력 검증의 이메일 정규식이 긴 공백 없는 문자열에서 느려지는 것으로 추정한다. 같은 총 바이트 상한을 90개 정상 크기 URL로 검사한 집중 실행은 약 3.5초였다. 제품 원인 수정이나 성능 보장을 하지 않았으며 원래 대형 입력 관측은 후속 점검 사항이다.
- 실패 시 복구는 경로 비활성화 또는 코드 revert이며 기존 활동 원장을 보존한다. 실제 AI Hub·GitHub·Figma 호출, 실제 데이터·운영 설정·발송·배포는 실행하지 않았다. risk ai-call 태그를 유지하고 founderConfirmed는 기록하지 않았다.
- 최종 검증: npm.cmd run verify 종료 0. 본체 1047개 중 1035 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 독립 node --test test/ai-usage-evidence.test.mjs 14/14와 재검토에서 차단 문제 없음. node scripts/check-feature-list.mjs와 git diff --check 종료 0.
- 창업자 대기: 검증·독립 리뷰를 마친 F-4 후보의 develop push 확인. X-4는 F-4 완료 의존으로 아직 착수하지 않는다.
- 상대에게: 승인 뒤 GET /v1/projects/{id}/ai-usage-evidence를 제브리스 증빙표에 연결할 수 있다. coverage와 규정 scope, needs_review와 미확인 비율을 함께 표시한다. src/api-v1/personal-data.mjs의 이메일 검사에서 긴 URL 처리 시간은 별도 입력 상한/선형 검사 검토가 필요하다.

### 2026-12-04 · X-5 · 사용자 요청으로 작업 저장 후 중단

- 사용자 지시로 현재 로컬 작업을 커밋하고 중단한다. 작업 폴더는 GUINYOON/.worktrees/career-on-X-5, 브랜치는 feat/X-5-figma-plugin, 기준은 develop c42e1c8이다. F-4 후보 8652ac1은 별도 career-on-F-4 worktree에 clean 커밋으로 있으며 risk push 승인 대기를 유지한다. 이번 계속 진행 문장을 risk 승인으로 해석하지 않았다.
- X-5는 apps/figma-plugin/PLAN.md와 src/core.mjs, test/core.test.mjs, test/bridge.test.mjs까지만 작성했다. 수동 브리프 파싱·길이/날짜 검증, 실제 fileKey 바인딩, 명시적 버전 저장 컨트롤러, 실패/null/중복 동작 차단과 마지막 영수증 복구를 구현했다. 실제 Figma 실행·설치·게시·외부 호출은 하지 않았다.
- 확인한 검증: node --test apps/figma-plugin/test/core.test.mjs 종료 0, 6/6 통과. 이어서 작성한 node --test apps/figma-plugin/test/bridge.test.mjs는 종료 1이며 아직 없는 src/runtime.mjs import의 ERR_MODULE_NOT_FOUND로 1건 실패했다. 이 실패 테스트는 UI 연결·오프라인 빌드·실제 F-1 원장 합성 연동의 다음 구현을 위한 RED 상태다. 전체 verify·실제 Figma smoke·최종 독립 리뷰는 X-5에 대해 실행하지 않았다.
- 다음 재개 시 src/runtime.mjs의 UI 메시지 연결, 텍스트 전용 ui.html, deterministic build.mjs와 private/dev manifest.template, README를 구현한다. Figma가 할당한 ID와 enablePrivatePluginApi, documentAccess dynamic-page, networkAccess allowedDomains none을 사용한다. fileKey가 없거나 다르면 기록을 막고, 실제 저장 실패/결과 미확인 시 성공 영수증을 만들지 않는다. 자동 HTTP POST·토큰·프로필 읽기·캔버스 변경은 계획에 없다.
- 가져온 approved/digest는 사용자 제공 주장으로 최신성과 승인을 플러그인이 검증하지 못한다. 표시에는 imported/unverified 경계를 남긴다. Figma 버전 저장은 모든 최근 변경 포함을 보장하지 않는 공식 API 제약을 README에 기록한다.
- 위임 구현·리뷰 에이전트가 사용량 제한으로 중단되어 root가 파일 상태와 6/6 회귀를 확인하고 bridge RED를 추가했다. 독립 최종 리뷰는 미완료다. X-5는 in_progress이며 push하지 않았다. 활성 브랜치는 F-4와 X-5 두 개다.


### 2026-12-04 · B 레인 정리 · 승인 작업 통합 후

- 창업자 승인 후보 S0-19 f2c0c2f와 F-2 2bd34cd를 최신 develop에 rebase하고 각각 c0fe143, a9cfddd로 통합했다. 두 evidence.founderConfirmed는 2026-12-04다. 잔여 중간 5건의 googleapis 상위 버전 재점검과 F-2 동기 전체 조회의 행 수·응답 크기 상한은 아래 후속 기록에 남겼다.
- 미커밋 변경이 없는 B 소유 worktree 14개를 제거했다. F-10b, F-7, F-9, P1-F, P1-J, X-1, X-10, X-9, F-12, F-7b, F-1, F-3, S0-19, F-2다. ignored 경로는 설치된 node_modules와 파일 없는 Discord data 디렉터리만 허용했다.
- 각 브랜치 tip을 로컬 refs/archive/codex-B/2026-12-04/<기존 브랜치명>에 보존하고 SHA 일치를 확인한 뒤 삭제했다. worktree 없는 feat/F-12-collection-status도 포함해 브랜치 15개다. 별도로 approved-candidates/S0-19와 approved-candidates/F-2에 승인 입력 SHA를 보존해 archive는 총 17개다. 원격에 archive를 push하지 않았다. 복원은 git branch <새이름> refs/archive/codex-B/2026-12-04/<기존 브랜치명>으로 한다.
- 일반 항목은 origin/develop 조상임을 확인했다. X-9 f7754c1은 squash 통합되어 조상이 아니므로 6c9aaa5의 apps/discord tree와 정확히 일치하는지 확인하고 원본 tip 보존 뒤 삭제했다. 관련 메타데이터는 후속 통합 기록으로 대체돼 있다.
- 최초 검사에서 NUL exclude 설정 오류가 나서 삭제 전에 멈췄고 정상 status 검사로 재실행했다. Windows git worktree remove 뒤 남은 npm workspace junction은 대상이 같은 worktree 내부의 이미 없는 apps 경로임을 확인해 링크만 해제했다. 일반 파일이나 다른 reparse 항목이 없는지 재확인한 뒤 잔여 빈 디렉터리를 제거했다.
- .worktrees 루트 로그는 직접 작성 이력이 확인된 f7b-baseline.log, f7b-verify.log, f7b-focused.log, f7b-final.log, f7b-final-repeat.log 5개만 삭제했다. 앞으로 로그는 각 worktree 내부 또는 임시 폴더에 둔다.
- 최종 확인에서 대상 14개 경로와 15개 브랜치는 없고 archive 17개가 존재했다. 다른 레인의 archive·브랜치·로그와 PR 연결 브랜치는 정리 대상에 넣지 않았다. 실제 현재 등록 worktree는 기준 develop뿐인 상태에서 F-4 독립 worktree를 새로 만들었다. A의 F-14는 그 사이 311f4c1로 통합됐다.
- 검증: npm.cmd ci --ignore-scripts --offline 종료 0, npm.cmd run verify 종료 0, 본체 1033개 중 1021 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. node scripts/check-feature-list.mjs와 git diff --check 종료 0. 독립 읽기 전용 검토에서 대상 경로·archive·브랜치·로그와 기록의 일치를 확인했다.
- 다음 작업은 GUINYOON/.worktrees/career-on-F-4의 feat/F-4-ai-usage-evidence다. F-4 risk ai-call은 유지하고 합성 데이터로 검증하며 push 전 창업자 확인을 받는다.

### 2026-12-04 · F-2 · 창업자 승인 반영

- 창업자가 2026-12-04에 후보 2bd34cd의 develop push를 승인했다. evidence.founderConfirmed를 2026-12-04로 기록하고 최신 승인 S0-19 c0fe143 위의 전체 검증을 통과했다.
- 후속 항목으로 전체 이력 동기 조회의 행 수·응답 크기 상한과 초과 시 응답 계약을 정의한다. 합성 대용량으로 처리 시간·메모리·응답 크기를 측정해 적용 범위를 정한다. 현재 조회 방식의 상한은 아직 적용 전이다.

- 계획은 읽기 전용 프로젝트·actor 기록 집계 → 100건 초과·자연 중복·권한·변조 회귀 → 전체 검증과 독립 리뷰 → 개인정보 risk 확인 후 통합 순서다.
- 활동 전체를 스트리밍 검증해 GitHub commit과 Figma design_version 기록을 actorRef별로 집계한다. 기존 전용 원장·프로젝트 grant·scope를 재사용한다. 결과는 기록 수이며 AI 호출 0회다.
- 위험 검토에서 actorRef의 개인 연결 가능성과 집계 가시성을 확인했다. 현재 프로젝트·업무 소속과 모든 저장 행의 계약·digest를 확인하며 오류 시 부분 집계를 반환하지 않는다. 반환값은 actorRef와 두 기록 수로 한정하고 캐시는 no-store다.
- 처리 시간은 전체 이력 수, 메모리와 응답 규모는 actor 수에 따라 증가한다. 동기 전체 조회의 행 수·처리 시간·응답 상한은 없다. 대규모 처리 성능은 미측정이다.
- 실패 회귀는 미구현 경로 404로 확인했다. 구현 후 합성 123건의 전체 집계, 중복·충돌 제외, 작업공간·scope·프로젝트 격리, 업무 이동과 기록 변조 차단을 포함해 `node --test test/activity-contribution.test.mjs test/activity-api.test.mjs test/activity-scrum-draft.test.mjs` 11/11 통과했다. 독립 리뷰에서 차단 결함 없음. 전체 검증은 아래 결과와 같다.
- 복구는 이 기능을 비활성화한 뒤 코드 revert로 수행하며 활동 원장은 보존한다. 검증은 합성 데이터와 읽기 전용 SQL로 수행했다.
- 최종 검증: `npm.cmd run verify` 종료 0, 본체 1022개 중 1010 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 집중 11/11, 독립 리뷰에서 차단 결함 없음. `node scripts/check-feature-list.mjs`와 커밋 전체 `git diff --check`로 기록을 확인한다. 개인정보 risk develop push 승인을 받아 반영 절차를 진행한다.
- 상대에게: 확인 뒤 GET /v1/projects/{id}/activity-contributions의 actors와 totals를 사용할 수 있다. API.md §2.2.8에 기록 수의 의미와 조회 범위를 남겼다. F-3 제브리스 화면은 A의 인계 항목을 참조한다.

### 2026-12-04 · S0-19 · 창업자 승인 반영

- 창업자가 후보 f2c0c2f의 develop push를 승인했다. evidence.founderConfirmed는 2026-12-04로 기록했다. 최신 develop에 rebase했고 691c46c의 devlog 변경 뒤 전체 검증을 다시 통과했다.
- 후속 점검은 googleapis 상위 버전이 제공될 때 수행한다. googleapis-common의 중첩 gaxios 고정, rimraf·glob·minimatch 경로, 공식 audit과 실제 호출 경로를 다시 확인하고 호환성 검증 뒤 잔여 중간 5건의 처리 방안을 정한다.
- §8 형식 안내 문장 안에 끼어든 기존 기록은 내용을 보존하고 각 날짜 제목으로 분리했다.

- 승인 후 재검증은 npm.cmd ci --ignore-scripts --offline, npm.cmd run typecheck:discord, npm.cmd run test:discord, npm.cmd run verify 종료 0이다. 본체 1020개 중 1008 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34, 이설 293/293. 공식 npm audit는 잔여 중간 5건으로 종료 1이며 높음·치명은 0건이다.

### 2026-12-04 · F-3 · 활동 기반 스크럼 초안 통합 후보

- 계획은 actor별 전날 KST 읽기 전용 API → 명시적 Discord 매핑과 제한 전송 → 기존 모달 두 진입점 연결 → 사용자 권한·수동 입력·시간 제한·근거 보존 회귀 → 전체 검증과 독립 리뷰 → 완료 범위 통합 순서다.
- 전용 활동 원장과 기존 프로젝트 grant를 재사용하고 actor grant를 추가한다. 스키마 변경 없이 전날 범위의 commit·pr·design_version을 최대 20건 읽어 근거와 부분 결과 여부를 반환한다. 모델·공급자 호출은 0회다.
- 기존 /scrum write 및 전날 TODO 선택 뒤 다음 경로에 빈 DID 초안을 연결했다. 수동 DID·TODO를 보존하고 조회 실패는 수동 모달로 돌아간다. 조회 뒤 권한이 회수되면 모달을 표시하지 않는다. 저장·채널 발송은 기존 명시적 제출 단계에서만 발생한다.
- 실패 회귀는 미구현 HTTP 404, 미구현 서비스 import, 두 모달의 미채움, URL 쉼표 분리로 확인했다. 구현 후 Discord 집중 24/24와 타입 검사 종료 0, 백엔드 초안과 F-1 API 묶음 9/9를 확인했다. 최초 모달 집중 실행에서 모든 주장 22건은 통과했으나 임시 디렉터리 정리 EBUSY가 발생했다. 변경 없는 재실행 22/22와 추가 권한 회수·복귀 검사까지 최종 24/24 통과했다.
- 독립 리뷰에서 차단 문제 없음. 400ms는 초안 조회·본문 읽기 제한이며 채널 권한 조회를 포함한 전체 모달 3초 응답 보장은 아니다. 실제 Discord·제브리스 화면·운영 설정은 검증하지 않았다. 전체 검증은 아래 결과와 같다.
- 최종 검증: `npm.cmd run verify` 종료 0, 본체 1008개 중 996 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `npm.cmd run test:discord` 293/293, `npm.cmd run typecheck:discord` 종료 0. 독립 리뷰에서 차단 문제 없음, 조회 중 권한 회수·수동 복귀 검사도 실제 모달에서 통과했다. 제브리스 표시가 남아 in_progress로 유지한다.
- 상대에게: 제브리스 F-3 표시는 API.md §2.2.8의 GET /v1/projects/{id}/scrum-draft를 사용한다. sourceDate, did의 text·citations, truncated를 편집 가능한 초안으로 표시하고 로그인 사용자·프로젝트 멤버십에서 actorRef를 서버가 결정한다. A의 화면 연결·검증이 남아 F-3는 in_progress로 유지한다.
- 복구는 매핑·actor 설정을 비활성화한 뒤 코드 revert로 수행한다. 활동 원장·기존 스크럼 기록은 보존한다. 운영 슬래시 명령 재등록과 실제 발송은 실행하지 않았다.
- 창업자 대기: S0-19 보안 후보 f2c0c2f의 develop push 확인. F-3 통합 뒤 F-2 개인정보 risk 후보를 준비하며 risk 항목은 push 전에 확인받는다.

### 2026-12-04 · F-1 · 활동 원장과 근거 인용 포트폴리오 통합 후보

- 계획은 전용 SQLite 원장 → 인증된 수집·타임라인 → 규칙 기반 인용 포트폴리오 → 정상 HTTP·재시작·격리·롤백 검사 → 독립 검토와 전체 검증 → develop 통합 순서다.
- 전용 실제 절대 디렉터리의 activity.sqlite를 사용하고 기존 Enterprise·Personal DB는 변경하지 않는다. 서버에 최소 연결 줄을 추가하며 기존 extraRoutes와 인증 파이프라인을 유지한다. 활동 기록과 요청 영수증을 같은 트랜잭션에 저장하고 권한을 재시도 전에 확인한다.
- 초기 HTTP 회귀는 미구현 경로의 404로 실패했다. 구현 후 합성 10건의 재시작·시간순 타임라인·요청 재시도·자연 키 충돌·작업공간 격리·근거 인용을 확인했다. 영수증 저장 실패를 주입해 활동도 롤백하고 재시도가 성공함을 확인했다.
- 집중 `node --test test/activity.test.mjs test/activity-api.test.mjs test/activity-source.test.mjs` 최종 10/10을 확인했다. 롤백 검사의 보조 연결 정리 순서로 EBUSY가 한 차례 발생해 연결 종료를 finally로 앞당겼고 재실행 5/5가 통과했다.
- 최종 검증: `npm.cmd run verify` 종료 0, 본체 1006개 중 994 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 집중 10/10, 독립 리뷰와 보완 재검토에서 차단 문제 없음. 비종료 서버 오류 뒤 원장 종료 문제를 실패 회귀로 확인해 수정했고, 초기화 중단의 미표식 파일 보존·복구 절차를 API.md에 기록했다. 최신 원격의 운영 리허설·정리 문서 변경을 받아 충돌 없이 rebase했다. 제품 코드 변경은 없다.
- 상대에게: F-14는 GET `/v1/projects/{projectId}/activity`와 `/portfolio`를 사용한다. 계약 필드, digest, 현재 확인된 stage 또는 unknown, 페이지 커서를 제공한다. 포트폴리오는 sentences의 text·citations(activityId,url)·aiAssisted·stage를 표시한다. API.md §2.2.8에 scope와 설정을 기록했다. 실제 GitHub·Figma 수집기 및 제브리스 화면 연결은 해당 후속 기능에서 합성 데이터로 검증한다.
- 실패·복구는 전용 설정이 잘못되면 503으로 닫고, 저장 실패는 전체 트랜잭션을 롤백한다. 코드 rollback 전에 이 기능을 비활성화하고 전용 DB는 보존한다. 배포·운영 principal·실데이터 연결은 실행하지 않았다.


### 2026-12-03 · F-7b · develop c4dd542 · 검증 후보 b1f0784

- 계획: [x] 기준선 검증; [x] 실패 회귀 확인; [x] 불변 브리프·업무·실행 검증 연결; [x] 기존 digest·달력·전체 단계 실행 확인; [x] 전체 검증 및 독립 리뷰; [x] Task F-7b 단일 커밋. push는 하지 않는다.
- 결정: 선택 필드 `stageDueDays`로 생성 단계별 내부 날짜를 승인 브리프에 고정한다. F-7 역산값 등을 검토해 입력한다. 생략하면 기존 본문·digest와 공식 마감일 기본값을 유지한다. 모든 날짜는 유효한 달력 날짜이자 공식 KST 마감일 이하이며, 기본값을 포함한 선행 날짜는 후행 날짜 이하여야 한다. 내부 목표일은 실행 만료 시각이 아니며 공식 마감·독립 검수는 유지한다.
- 24개 상한 유지 근거: 공모전 생성 단계는 최대 10개(조사·기획·산출물 6개·감사·패키지)라 하나의 분석과 기존 Discord 25개 필드 안에 들어간다. 더 큰 작업은 24개 이하 하위 계획과 요약 DAG를 별도 검토한다. 요약 기간은 하위 임계경로를 포함하고, 하위 계획을 가로지르는 모든 의존 관계를 요약 DAG에 보존하며 순환을 거부해야 한다. 숨은 의존 관계가 있으면 단순 독립 분할하거나 잘라내지 않고 계획 미확인 상태로 남긴다. 자동 분할기는 추가하지 않는다.
- 달력·자원 결정: 기존 업무 달력은 내부 목표일을, 승인 브리프 투영은 정확한 공식 마감 시각을 각각 보여준다. 일정 분석은 연속 경과시간·제한 없는 병렬 자원 추정이다(`calendarModeled:false`, `resourceCapacityModeled:false`, `actualDurationVerified:false`). 휴일·근무시간·실제 직원 배정·자동 재계획은 반영하지 않는다.
- 실패·롤백: 알 수 없는 단계, 잘못된 날짜, 공식 마감 초과와 역전 의존 날짜는 저장 전에 거부한다. 승인 후 변경하려면 새 프로젝트 버전과 재승인이 필요하다. 기존 코드는 새 필드를 읽지 못하므로 롤백 전 해당 브리프를 종료하거나 후속 버전으로 교체해야 한다. 스키마·실제 데이터·외부 호출·배포 변경 없음.
- 검증: 기준선 `npm run verify` 종료 0(989개 중 977 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34). 수정 전 `node --test --test-name-pattern='milestone' test/contest-workflow.test.mjs`의 두 회귀가 `invalid contest brief`로 실패했다. 구현 후 `node --test test/contest-workflow.test.mjs test/schedule-analysis.test.mjs test/prep-plan.test.mjs test/work.test.mjs` 종료 0(40개 중 39 통과·0 실패·선택 렌더 1 건너뜀). 독립 리뷰에서 실행 차단 결함 없음, 직접 호출의 Date 맵은 실패 회귀 후 일반 객체만 허용하도록 보강했다. 조율자 독립 재실행 `node --test test/contest-workflow.test.mjs test/schedule-analysis.test.mjs` 종료 0(20개 중 19 통과·0 실패·1 건너뜀). rebase 후 첫 `npm run verify`는 996개 중 983 통과·1 실패·12 건너뜀: `V1 founder portal starts with separated command principals and serves the persistent calendar`에서 `founder portal exited before readiness`. 같은 후보에서 `node --test test/v1-founder-portal.startup.test.mjs`는 2/2 통과. 원인은 미확인이며 관련 코드는 변경하지 않았다. 최종 `npm run verify` 재실행 종료 0(996개 중 984 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34). `git diff --check` 및 `node scripts/check-feature-list.mjs` 종료 0. 원격 c4dd542에 충돌 없이 rebase했고, 이후 제품 코드 변경은 없다.
- 상대에게: `stageDueDays` 필드와 기본값·의존 순서 규칙은 API.md의 F-7b 설명에서 확인할 수 있다.


### 2026-12-03 · S0-19 · 로컬 후보, 창업자 확인 대기

- origin/develop 6b48d74에서 전용 worktree/브랜치를 만들고 c4dd542로 rebase했다. 공식 npm 도구로 기존 범위 안의 취약 의존성만 갱신했다. manifest·제품 코드·테스트는 바꾸지 않았다. sharp 0.35.6, zod 4.6.7, undici 6.29.1, ws 8.23.1, qs 6.17.1, cross-spawn 7.1.2, brace-expansion 2.1.8 및 sharp 필수 semver/바이너리만 변경한다.
- 공식 npm audit --workspace apps/discord --json --registry=https://registry.npmjs.org 결과: 12건(중간 6·높음 5·치명 1) → 5건(중간 5·높음 0·치명 0), 잔여 경고로 종료 1. googleapis-common 8.x의 gaxios 7.1.3 고정으로 남은 gaxios·glob·googleapis-common·minimatch·rimraf는 설치된 production 의존성이다. 검토한 gaxios 런타임·캘린더/OAuth 경로에서 rimraf 호출을 찾지 못했으며 전체 도달 불가를 보장하지 않는다. 강제 업그레이드·override 대신 잔여 위험과 재검토 조건을 TECH-STACK §8.4에 기록했다.
- npm.cmd ci --ignore-scripts --registry=https://registry.npmjs.org, npm.cmd run typecheck:discord, npm.cmd run test:discord, npm.cmd run verify 종료 0. 최종 이설 283/283, 본체 993개 중 981 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 최초 패치 이설 실행은 ux-time-flows after-hook의 Windows 임시 디렉터리 EBUSY 정리 실패 1건; 같은 파일 독립 재실행 10/10과 최종 전체 283/283 통과, 테스트 변경 없음. node scripts/check-feature-list.mjs와 git diff --check 종료 0.
- 실제 renderGitHubGrass 합성 하루 native smoke: PNG 30×138, 218 bytes, sharp 0.35.6/libvips 8.18.8, Node 22.23.2 Windows x64 통과. 변경 패키지 라이선스·Node 엔진과 sharp LGPL notices 확인. win32-ia32 Node 20 한정, 다른 플랫폼·악성 HEIF/SVG·운영은 미검증이다. 실토큰·개인 데이터·외부 발송·배포·운영 이전 없음.
- 창업자 대기: security risk 후보와 중간 5건 잔여 위험 확인. founderConfirmed를 기록하지 않았으며 통합·push하지 않았다. F-7b 뒤 조율자가 독립 검토/확인 후 통합한다.
- 상대에게: 핵심 src 외부 의존성 0 유지. 후속 F-1 활동 원장 우선순위는 조율자가 진행한다.

### 2026-12-03 · F-12 후속 · 상태 조회 후보 본문 생략

- 계획 및 결정: 기존 export 기본 동작을 유지하고, 관리자 상태판만 `includeCandidates: false`로 후보 본문 로딩·JSON 파싱·중복 그룹 계산을 생략한다. 출처별 후보 수와 시각은 기존 집계를 재사용한다. 최초 관측 메타데이터 집계는 계속 수행하며 실행 시간 개선 폭은 미측정이다.
- 회귀 검사: 합성 후보 JSON을 손상시키면 변경 전 상태 조회가 실패했다. 변경 후 상태와 양수 후보 수는 보존되고 기본 전체 export는 오류를 계속 감지한다.
- 검증: `npm.cmd run verify` 종료 0, 본체 990개 중 978 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `node --test test/collection-status.test.mjs test/intake-candidates-ledger.test.mjs test/intake-source-health.test.mjs` 36/36, 독립 리뷰 후 상태판 3/3 재통과. `git diff --check` 종료 0. 독립 리뷰에서 차단 문제 없음.
- 실패 모드와 복구: 접수 메타데이터 조회 실패는 기존 503 처리한다. 이 커밋을 revert하면 전체 후보 로딩 경로로 복구된다. 실제 실패 이벤트 발행 연결은 A 계약 이후 후속 작업이다.
- 다음: F-7b → S0-19 점검 → F-1 우선(F-14 의존). risk 항목 push 전 창업자 확인.

### 2026-12-03 · F-12 · 관리자 상태판과 경보 수신 검증

- 최신 develop `c300b47`에 rebase한 뒤 `npm.cmd run verify` 종료 0. 본체 989개 중 977 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `node --test test/collection-status.test.mjs test/webhook-discord-outbox.test.mjs` 13/13, `node scripts/check-feature-list.mjs`와 `git diff --check` 종료 0. 독립 리뷰의 작업공간 피드·영속 발행 영수증 선행 조건과 중복 ID 회귀 테스트를 반영했다. 전체 후보를 읽는 상태 조회 비용은 후속 개선 사항이다.

- 지정 작업트리 `GUINYOON/.worktrees/career-on-F-12`의 `feat/F-12-collection-status`로 샌드박스 구현 `5f5fcfc`와 검증 기록 `84e8c62`를 옮겼다. `npm.cmd run verify` 종료 0, 본체 985개 중 973 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `git diff --check` 종료 0. 실제 실패 이벤트 발행 연결은 후속 작업이며 F-12 상태는 `in_progress`로 유지한다.

- 관리자 포털 공고 화면에서 출처별 완료·부분 성공·실패·미실행·기록 없음, 마지막 시도·성공, 페이지와 후보 수를 표시한다. 접수 원장에 페이지 수가 없으면 미확인으로 표시한다. 원장 조회 실패는 503으로 반환한다.
- X-1 outbox는 합성 `collection.failed` 이벤트를 중복 없이 대기열에 넣는다. 기본 설정에서는 해당 이벤트를 발송하지 않는다. 테스트는 주입한 가짜 전송 함수만 사용했다.
- X-9 반영본 `6c9aaa5` 기준 `npm run verify` 종료 0. 본체 985개 중 973 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 화면 스크립트 구문과 관리자 HTTP 경로를 검증했다. 운영 명령 재등록과 실제 발송은 금지 상태다.
- 상대에게: A가 `contracts/v1/event.schema.json`과 `/v1/events`에 `collection.failed`를 추가한다. 필수 필드는 `schemaVersion: 1`, `type: "collection.failed"`, `eventId`(같은 실패 실행을 재처리해도 동일한 불투명 ID), `sequence`(해당 작업공간 피드의 증가 순번), `occurredAt`(실행의 `observedAt`을 UTC ISO 8601로 정규화), `subjectRef: {kind: "collection_run", id: "<불투명 실행 ID>"}`, `payload: {schemaVersion: 1}`이다. 작업공간은 피드 범위로 적용한다. 이벤트 본문에는 출처 식별자·배치 ID·URL·오류 원문·개인정보를 넣지 않는다.
  - 발행 연결의 선행 조건은 인증된 작업공간에 한정된 피드 접근이다. 현재 DB 공용 피드에는 작업공간 필터가 없으므로 A는 작업공간별 저장소·피드 격리 또는 서버 권한 필터를 먼저 구현하고 타 작업공간의 실패 시각 노출을 차단한다. 발행 영수증의 `(workspace, producer, observedMs)` 유일 키는 이벤트 보존 삭제 뒤에도 유지하여 늦은 배치와 재접수의 재발행을 막는다.
  - 실제 수집 실패 → 경보 연결은 A의 계약과 발행 구현 뒤 연결한다. 후보 원장에 `sourceHealth: "failed"`인 접수를 저장하는 트랜잭션에서만 `(workspace, producer, Date.parse(observedAt))`당 이벤트 한 건을 원자적으로 기록한다. 재접수와 같은 실행의 여러 실패 배치는 같은 이벤트로 처리한다. 합성 접수로 중복 제거, 작업공간 격리, 기본 발송 차단을 검증한다.

### 2026-12-03 · F-12 · develop 44fdb72에서 착수

- 독립 작업공간을 만들고 npm ci --ignore-scripts --offline을 종료 0으로 마쳤다. 수집 상태는 기존 candidate-source-health 계산을 재사용하고, 관리자 포털의 권한 검사 뒤에 연결한다.
- X-1의 현재 이벤트 소비 목록에는 수집 경보가 없다. 수집 경보 이벤트 계약과 연결이 남아 있다. 작성 시 이벤트 중복과 운영 발송 비활성 상태를 합성 데이터로 검증한다.
- 상대에게: 수집 경보 이벤트 계약 변경이 필요하면 A 소유 계약 파일과 겹치므로 먼저 작업 경계를 맞춘다.

### 2026-12-03 · X-9 · develop e13e2be 기준 조율 검증

- 선택 메뉴에는 공개 조직 저장소만 표시한다. 직접 입력과 선택 모두 프로젝트를 만들기 전에 인증 토큰 없이 GitHub 저장소의 공개 상태와 이름을 확인한다. 비공개·내부·이름 변경·조회 실패는 생성 전 중단한다.
- `npm run typecheck:discord`, `npm run test:discord`, `npm run verify`, `git diff --check` 종료 0. 본체 979개 중 967 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34, 이설 283/283. 운영 명령 재등록과 실제 Discord 발송은 하지 않았다.
- 공개 저장소만 허용(2026-12-03 창업자 결정). 창업자가 X-9의 develop push를 승인했다. 운영 명령 재등록과 실제 발송은 계속 금지한다.

### 2026-12-03 · X-10 · develop 44fdb72

- 날짜·시간 빠른 선택과 스크럼 변경을 최신 develop에 rebase했다. 운영 명령은 등록하지 않았다.
- npm run typecheck:discord, npm run test:discord, npm run verify 종료 0. 본체 977개 중 965 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34, 이설 246/246, 타입 검사 종료 0. 날짜·스크럼 집중 38/38. F-7과 P1-J를 함께 검증했다.
- 2026-12-03 창업자가 develop push를 승인했다. 운영 명령 재등록과 실제 발송은 금지다.

### 2026-12-03 · F-7 · c901483 검증

- 이설 준비 일정 미리보기. 이설의 /contest prep-plan을 읽기 전용 루프백 API에 연결했다. 본인만 결과를 보고 수정된 공고는 최신 리비전으로 다시 입력한다. 제브리스 화면 연결은 남아 있다.
- npm run verify, npm run typecheck:discord, npm run test:discord, node --import tsx --test apps/discord/tests/preparation-preview.test.ts 종료 0. 본체 977개 중 965 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 명령·클라이언트 집중 4/4, 이설 208/208, 이설 타입검사 종료 0. 실제 Discord 발송 및 명령 재등록 없음.
- 상대에게: 제브리스 화면에서는 기존 일정 API의 기본 JSON을 사용한다.

### 2026-12-03 · P1-J · develop 61e2b0e

- 현장실습·인턴·대외활동 피드. 후보 원장 export를 제목 규칙으로 분류하는 오프라인 명령을 연결했다. 외부 API나 AI 호출 없이 목록과 수집 상태를 확인한다.
- npm run verify, npm run typecheck:discord, npm run test:discord, node --import tsx --test apps/discord/tests/job-feed.test.ts 종료 0. 본체 977개 중 965 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 피드 5/5, 이설 204/204, 이설 타입검사 종료 0. Discord 토큰 없이 검증했다.
- 상대에게: 이설 워크스페이스의 job:feed에서 원장 export를 읽을 수 있다.

### 2026-12-03 · F-10b · develop 3125310

- 공모전 심사 기준. 공식 근거 리비전과 배점을 브리프에 연결했다. 미확인은 unknown이다. 기존 개발 인계와 두 선택 필드의 동시 사용을 검증했다.
- npm run verify 및 node --test test/contest-workflow.test.mjs test/development-workflow.test.mjs 종료 0. 본체 977개 중 965 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 공모전·개발 워크플로 17개 중 16 통과·0 실패·1 건너뜀.
- 상대에게: F-10에서 브리프와 작업 단계 문맥의 judgingCriteria를 사용한다.

### 2026-12-03 · P1-F · 8d2cb9f 검증

- 후보 원장 전체 조회의 `possibleDuplicates`에 검토용 그룹을 표시한다. URL의 경로·쿼리·fragment를 유지하고, 주최기관 URL 단서는 직접 확인된 후보가 있을 때 그룹을 보강한다.
- `npm run verify` 종료 0, 본체 975개 중 963 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 후보 원장 집중 19/19. 같은 제목의 별도 공고와 GPT 리드의 공식 근거 변경 방지, 첨부 locator 보존을 다시 검토했다.
- 상대에게: 전체 조회 응답에만 검토용 그룹이 있다. 후보·공식 근거·리비전은 그대로 남는다. 다음 B 항목은 F-10b다.

### 2026-12-03 · F-9 · develop c2ad595

- 읽기 전용 `GET /v1/opportunities/{opportunityId}/preparation-checklist`을 현재 공고 원장에 연결했다. 공식 근거에서 추천서·동의서·증명서와 학교 추천 마감을 읽는다. 미확인 또는 충돌 조건을 `unknown`으로 반환한다.
- `npm run verify` 종료 0, 본체 971개 중 959 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 체크리스트·일정 집중 15/15. 합성 원장으로 작업 공간 격리와 무인증 요청 차단을 확인했다.
- 상대에게: 제브리스 화면에는 일정 API와 체크리스트 API를 연결할 수 있다. 운영 공고 수집에서 자료 검증과 원장 반영은 후속 작업이다.

### 2026-12-03 · F-7 · develop 34ee46b

- 읽기 전용 `GET /v1/opportunities/{opportunityId}/preparation-plan`을 기본 서버에 연결했다. 현재 리비전, 확정 마감, 사용자가 제공한 작업 시간으로 제브리스용 JSON·Discord 미리보기·ICS를 만든다.
- `npm run verify` 종료 0, 본체 963개 중 951 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 계획·일정 집중 9/9. 임시 준비 원장과 루프백 서버로 세 출력의 일치, 무인증·이전 리비전·개인정보가 섞인 요청 차단을 확인했다.
- 상대에게: 제브리스 화면에서 위 API의 기본 JSON을 사용하는 연결이 남아 있다. B의 이설 명령 연결도 남아 있다. 발송·캘린더 등록·원장 변경은 발생하지 않는다. F-9 기존 브랜치 `41d9bee`에서 7/7을 확인했다.

### 2026-12-03 · X-1 · develop 13e33e9

- 구인윤 원격 `aab271c`에 rebase했다. `/v1/events`와 같은 원본 → 영속 큐 → 명시적으로 주입한 발송기를 연결했다. 재시도 상한 5회, 목적지 429 대기, 5xx·유실은 자동 재전송 없이 `unknown`, 원장 세대·시퀀스 공백은 중단한다.
- `node --test test/webhook-discord-outbox.test.mjs` 11/11, 종료 0. 로컬 HTTP 가짜 서버로 발송 한 건을 확인했다. 독립 리뷰에서 확인한 피드 공유·종료 대기·429·보존 공백 문제는 회귀로 검증했다. `npm run verify` 종료 0, 본체 956개 중 944 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 승인 대기 중 F-7을 최신 원격 기준으로 rebase했고 `f99e729`에서 집중 8/8을 확인했다.
- 2026-12-03 창업자가 구인윤 `develop` push를 승인했다. 실제 Discord 발송은 금지 상태다.
- 상대에게: P5-A에서 `makeServer(store, {discordWebhook: {db, send, includeDecisions: true}})`에 테스트용 별도 SQLite와 루프백 전송기를 주입한다. 테스트 시 결정 원장의 `decision.recorded` 발행을 승인 흐름에 연결하고, 같은 이벤트가 한 건만 전송되는지 확인한다. 단독 X-1 검수는 합성 이벤트를 공유 로그에 기록한다. 검수 후 `await server.discordWebhook.stop()`으로 전송을 정리한다.

### 2026-12-03 · PM 작성 · 시작 상태

- 이 문서를 만들었다.
- 진행 중인 브랜치: X-1, F-7, F-9, P1-F, F-10b(미커밋), P1-J, X-10, X-9(막힘). 동시 2개 제한을 넘는 상태로 시작한다. 새 작업(F-12, F-7b)은 이 브랜치들 중 2개 이하만 남았을 때 시작한다.
- 상대에게: 없음
