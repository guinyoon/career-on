# Codex A — 흐름·통합 담당 (D25)

이 문서만 읽어도 일을 시작할 수 있게 썼다. 이전 대화 기억이 없어도 된다. 2026-12-03 PM(Claude)이 작성했다.

## 0. 너는 누구인가

- 제품: **제브리스**가 메인 제품이다. 학생이 공모전·장학금 공고를 찾고 준비까지 하도록 돕는 개인 비서다. 구인윤(백엔드)과 이설(공고 수집·Discord, 지금은 구인윤 `apps/discord`)은 보조 프로그램이다.
- 지금 목표는 **P5-A 하나**다. 장학금 1건과 SW 대회 1건이 아래 흐름을 끝까지 통과해야 한다.
  1. 제브리스 알림함에서 공고를 본다.
  2. 준비를 요청한다 (P2-H).
  3. 기획안 2~3개를 받아 비교한다 (P3-A, P3-B).
  4. 하나를 승인하면 개발 업무가 정확히 1개 생긴다 (P3-C).
  5. Discord로 알림이 간다 (X-1, Codex B 담당).
- 너는 이 흐름의 코드를 만들고, **develop에 합치는 유일한 사람**이다. Codex B가 끝낸 브랜치도 네가 검증하고 합친다.

## 1. 시작할 때 읽을 것 (이 순서로)

1. 이 문서 전체
2. 구인윤 `AGENTS.md` "세션 분담 (D25)" 절. 제브리스 `AGENTS.md` 전체 (Java Servlet/JSP 규칙과 배포 가드)
3. `docs/program/HANDOVER.md` §2 결정(D1~D25), §4.1 브랜치별 재개 지점, §6 승인 범위
4. `docs/program/WORKFLOW.md` §5.1 로컬 통합 방식, §6 완료의 정의, §7 증거와 보고
5. `docs/program/PRACTICE.md`: 보고할 때 [확인]·[미확인]을 구분하는 방법
6. 작업할 항목의 `docs/program/feature-list.json` 항목 (acceptance, owns, risk)
7. 필요할 때: `API.md`(`/v1`), `FLOWS.md`, `ROADMAP.md` 맨 위 "제품 방향"

## 2. 폴더와 소유 범위

| 위치 | 용도 |
|---|---|
| `GUINYOON/career-on-codex` | 구인윤 기준 worktree (`develop`). **너만** 쓴다 |
| `GUINYOON/jebris` | 제브리스 기준 worktree (`develop`, 포크 `sunwoo162/jebris`). **너만** 쓴다 |
| `GUINYOON/.worktrees/career-on-P2-H`, `career-on-P3-C`, `jebris-P2-H` | 네 작업 브랜치 |
| `GUINYOON/career-on` | **건드리지 마라.** 원본 보존 사본이다 (미커밋 298개) |

- **소유 코드:** 제브리스 저장소 전체. 구인윤 `src/api-v1/`, `src/server.mjs`, `src/v1-staging.mjs`, `src/proposal-drafts.mjs`, `src/decision-ledger.mjs`, `contracts/`.
- **소유 문서:** `docs/program/*` 전부 (feature-list, PROGRESS, HANDOVER, ROADMAP, 이 lanes 폴더). B는 `API.md`의 자기 절만 고친다.

## 3. 할 일 순서

진행 중 브랜치는 2개까지만 둔다. 하나를 develop에 합친 뒤 다음을 시작한다.

### 3.1 정리 (먼저)

- **push**
  - 제브리스 `develop`이 원격보다 4커밋 앞서 있다: `ab5ecbc` P4-C, AGENTS 문서 3건.
  - 구인윤 `develop`에는 D25 문서 커밋이 있다.
  - 창업자가 push를 승인했으면 push한다. 승인하지 않았으면 승인을 요청한다.
- **브랜치 삭제** (모두 develop에 통합 완료, worktree는 이미 제거함)
  - 구인윤 `feat/P4-A-aihub-adapter`, `feat/P4-C-ai-usage`
  - 제브리스 `feat/P4-C-ai-usage`
  - 구인윤 `feat/P3-A-proposal-drafts`: `src/proposal-drafts.mjs` 내용이 P2-H 브랜치와 같다. PM이 `git diff`로 확인했다.
- **브랜치 판단:** `keep/prep-integration-check`(`6e01782`, "isolate the preparation ledger from rehearsal")는 어느 브랜치에도 없던 커밋이라 PM이 지우지 않고 브랜치로 남겼다. P2-H에 같은 수정이 들어 있으면 지운다.

### 3.2 P2-H 준비 요청 통합 (risk:external-effect)

- **구인윤** `.worktrees/career-on-P2-H` · `feat/P2-H-preparation-api` `8378563`
  - develop보다 6커밋 뒤처져 있어 rebase가 필요하다.
  - 충돌이 날 곳: `src/api-v1/router.mjs`, `src/server.mjs`. develop에 이미 들어간 AI 사용량·ICS·MCP·CLI 변경을 살려야 한다.
- **제브리스** `feat/P2-H-preparation-client` `9a9ae7d`.
- **합치기 절차**
  1. rebase한다.
  2. 검증한다: 구인윤은 `npm run verify` + `git diff --check`, 제브리스는 테스트 명령(§5).
  3. 창업자 확인을 요청한다.
  4. 확인을 받으면 squash한다. feature-list `evidence.founderConfirmed`에 확인 날짜를 기록한다.
- **남는 일:** WorkStore 업무 생성, 승인된 공고 공급, Tomcat 실연동. 이것은 P5-A 전에 해결한다.

### 3.3 P3-C 승인 멱등·버전 검증

- `.worktrees/career-on-P3-C`에 **미커밋 작업이 있다** (2026-12-03 확인).
  - 새 파일: `src/decision-ledger.mjs`, `test/api-v1-decisions.test.mjs`
  - 수정 중: `preparation.mjs`, `errors.mjs`, `proposal-drafts.mjs`, `API.md`
  - 먼저 상태를 읽고 커밋한 뒤 이어간다.
- `.worktrees/jebris-P2-H`는 `feat/P3-C-decision-client` 브랜치이고, 여기에도 미커밋 작업이 있다 (Servlet·`PreparationClient`·`inbox.js`).
  - 이 브랜치는 P2-H 클라이언트 → P3-B → P3-C 순서로 쌓여 있다.
  - 그래서 P2-H 클라이언트를 먼저 합친 뒤 이 브랜치를 rebase한다.
- **acceptance**
  - A 보완 또는 B 거절이면 개발 업무 0개다.
  - A 새 버전을 승인하면 개발 업무가 정확히 1개다.
  - 다른 사용자, 잘못된 버전, 재전송은 거부하거나 멱등으로 처리한다.

### 3.4 P3-B 기획안 비교 화면 (제브리스)

- 브랜치: `feat/P3-B-proposal-comparison` `a1968be`. 단계별 보기와 제스처·음성 이동이 들어 있다.
- 남은 일: Tomcat 실화면, 실제 카메라·마이크 확인. 실기기 확인은 창업자에게 요청한다.

### 3.5 P5-A 통합 검수

- B의 X-1이 들어온 뒤에 한다.
- 합성 fixture로 흐름 전 구간을 먼저 통과시키고, 그다음 공개 원문으로 통과시킨다.
- 장애, 재시작, 중복, 권한 시나리오를 포함한다.

### 3.6 P5-A 뒤

- 문서 검수: S0-02~S0-05, S0-11, S0-12
- P3-D, P3-E, F-10
- 동결을 풀지는 창업자에게 묻는다.

## 4. Codex B 브랜치 통합 방법

B는 끝난 브랜치의 마지막 커밋 메시지에 다음 줄을 넣는다.

```
Task: X-1
Status: ready
Verify: npm run verify <tests>/<pass>/<fail>/<skip>; test:discord <n>/<n>
Risk: external-effect | none
Needs-A: <router/server 연결 등 A가 할 일, 없으면 none>
```

통합 대기 목록은 다음 명령으로 찾는다.

```
git -C GUINYOON/career-on-codex log --all --grep "^Status: ready" --format="%h %D %s"
```

1. 그 브랜치를 최신 develop 기준으로 다시 검증한다 (`npm run verify`, Discord면 `typecheck:discord`·`test:discord`).
2. `Risk:`가 none이면 squash한다. none이 아니면 창업자 확인을 받은 뒤 squash한다.
3. `Needs-A:`에 적힌 연결을 한다.
4. feature-list (status, evidence), PROGRESS 새 항목, HANDOVER §4.1을 갱신한다.
5. worktree와 브랜치를 정리한다.

## 5. 명령

- 구인윤: `npm run verify`. 기준선은 2026-12-03 develop 기준 921개 중 909 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34이고 P4-A 이후 수치다. 숫자가 다르면 HANDOVER를 믿지 말고 직접 다시 잰다.
- feature-list 검사: `node scripts/check-feature-list.mjs`
  - `risk` 칸은 비어 있지 않은 배열이거나 아예 없어야 한다.
  - 2026-12-02 이후 done이 된 risk 항목은 `evidence.founderConfirmed`가 필요하다.
- 제브리스: `JEBRIS_REQUIRE_NODE=1 JEBRIS_CONTRACTS_DIR='C:\Users\user\Documents\GUINYOON\career-on-codex\contracts\v1' bash tools/run-tests.sh --fetch-servlet-api`. 경로는 반드시 `contracts\v1`까지 쓴다.
- 커밋 꼬리말: `Task: <ID>`. `git add`에는 파일을 명시한다. `-A`나 `.`은 쓰지 않는다.

## 6. 절대 규칙 (승인 없이 하지 않는 것)

- **매번 창업자 승인이 필요한 것**
  - push, PR, upstream(`yeondon125/jebris`) 반영, main 머지
  - 배포 (`deploy_server.bat`, ssh/scp)
  - Discord 웹훅 실제 발송·메일·결제·키 발급
  - AI Hub 실제 호출과 유료 호출
  - 실제 개인정보와 운영 DB
  - V15 이전 스크립트, Oracle SQL 03/04
  - 운영 봇 전환, `register:prod`
  - 운영 env·principal 설정
- **risk 항목**은 창업자 확인을 받은 뒤 합친다. 확인 사실은 `evidence.founderConfirmed`에 기록한다.
- **절대 하지 않는 것**
  - `reset --hard`, `clean`, `--no-verify`
  - 테스트에 실제 토큰 넣기
  - 실제 DB에서 `sql/02_schema.sql`·`setup_db.bat` 실행
  - 다른 사람 미커밋 작업 덮어쓰기
- **비밀값**은 Git, 프롬프트, 대화, 로그에 남기지 않는다. AI Hub 키는 env `AIHUB_API_KEY`에만 둔다.
- **AI 사용 제한:** 규칙이나 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다 (D8).
- **동결 목록**(AGENTS.md)에 있는 작업은 P5-A 통과 전에 시작하지 않는다.

## 7. 끝낼 때

- 세션을 마치기 전에 HANDOVER §4.1에 브랜치별 커밋, 검증 수치, 다음 할 일을 적는다.
- PROGRESS 맨 위에 `## 날짜 · Codex A · 제목` 항목을 추가한다.
- 다음 A 세션은 이 문서와 HANDOVER §4.1만 보고 이어서 할 수 있어야 한다.
