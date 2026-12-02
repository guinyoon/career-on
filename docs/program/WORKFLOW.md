# 개발 작업 규칙 (사람·AI 공통)

목표는 **빠르고 병렬로 진행하되, 다른 사람이 언제든 이어받을 수 있게** 하는 것이다. 규칙은 필요한 만큼만 둔다. 각 규칙에는 이유를 적었다. 이유가 사라진 규칙은 지운다.

---

## 1. 저장소와 검증 명령

| 저장소 | 언어·런타임 | 한 번에 검증 | 현재 기준선 (2026-12-02) |
|---|---|---|---|
| `career-on-codex` | Node ≥22.13 ESM, node:sqlite, 외부 의존성 0 | `npm run verify` | 769개 중 757 통과, 0 실패, 12 skip (develop 794afa2, 스키마 V14). 이설은 `apps/discord`: `npm run typecheck:discord` 통과, `npm run test:discord` 193/193 토큰 없이 |
| `iseol-bot` (→ `career-on/apps/discord`) | Node + TypeScript, `tsx --test` | `npx tsc --noEmit && npm test` | 보존용. 타입 검사 통과 / 148개 통과 (develop f2faf21). 새 작업은 구인윤 `apps/discord`에서 한다 |
| `jebris` | Java 17 (`--release 17`), Servlet 6 / Tomcat 10.1, Oracle 11g XE | `tools/run-tests.ps1` 또는 `tools/run-tests.sh` (S0-06) | `--fetch-servlet-api`로 테스트 클래스 25개 + 전체 컴파일 61개 통과 (develop 1627968). Tomcat·Oracle 실행 미검증 |

- 규칙: **통합 전에 해당 저장소의 검증 명령이 초록이어야 한다.** 세 저장소 모두 현재 실패 0이다. 새로운 실패는 허용하지 않는다.
- ERD는 손으로 그리지 않는다. 구인윤은 `npm run docs:erd`로 생성한다.

## 2. 브랜치 전략

```
main      ← 릴리스 전용. 창업자 승인 PR로만 갱신한다
 └ develop ← 통합 줄기. 모든 작업 PR의 대상이다. 항상 검증 명령이 통과해야 한다
     ├ feat/P1-A-intake-digest-conflict
     ├ fix/P1-B-snapshot-key-per-url
     └ docs/S0-03-workflow
```

- 브랜치 이름: `<type>/<TASK-ID>-<짧은-영문-슬러그>`. TASK-ID는 feature-list.json의 `id`다.
  - 이유: 브랜치만 보고 작업 목록의 항목을 찾을 수 있다.
- `develop`은 각 저장소의 **S0 세팅 커밋**(구인윤 `117e4d1`, 이설 `b8c2724`, 제브리스 `4d0cd54`)에서 시작했다. 그 아래에 기준선 커밋(미커밋 작업 보존: `fe579eb` / `89ca3e9` / `4001c77`)이 있다. 이설의 로컬 `develop`은 원격 `origin/develop`의 후손이다 [확인].
- 오래 사는 브랜치를 만들지 않는다. 작업 하나는 PR 하나로 끝낸다. 하루 넘게 걸리면 쪼갠다.
- `develop`의 변경을 따라갈 때는 rebase를 쓴다. 공유 중인 브랜치를 force-push해야 하면 소유자 확인을 받는다.

### 2.1 제브리스 포크 운영 (D14)

- 원격: `origin` = `sunwoo162/jebris`(포크), `upstream` = `yeondon125/jebris`(원본, 같은 팀).
- 원본 변경 받아오기: 최소 주 1회 `git fetch upstream && git merge upstream/main`을 `develop`에 반영한다. 충돌은 바로 해결한다.
  - 이유: 오래 벌어질수록 마지막 합치기가 어려워진다.
- 원본에 합치기: 작업 단위(feature-list ID)로 PR을 나눠 `upstream`에 보낸다. 한 PR은 리뷰 가능한 크기로 한다.
- 팀원의 기여 이력(커밋 작성자)을 보존한다. 이력을 버리는 복사나 squash로 기록을 지우지 않는다.
- 학교 서버 배포(`deploy_server.bat`)는 원본에 합친 뒤에만 한다.

## 3. 병렬 작업

- **git worktree**로 작업마다 독립된 폴더를 쓴다: `git worktree add ../.worktrees/<repo>-<TASK-ID> -b <branch> develop`.
  - 이유: 같은 폴더에서 브랜치를 오가면 미커밋 변경이 섞인다.
- 동시 진행은 최대 10개다. 착수 조건은 **`depends_on`이 모두 `done`인 것뿐**이다. 단계(S0, P0 …) 전체가 끝나기를 기다리지 않는다.
- 같은 저장소에서 `owns`가 겹치는 **코드** 파일을 가진 작업은 동시에 진행하지 않는다. `node scripts/check-feature-list.mjs`가 in_progress 작업끼리 경로 접두사가 겹치는지 검사한다.
- 직렬로 진행해야 하는 파일 (같은 저장소에서 동시에 한 작업만):
  - 구인윤: `src/schema-migration.mjs`와 `src/*-schema.mjs`(스키마 버전이 하나뿐이다), `contracts/`, 루트 `package.json`과 `package-lock.json`
  - 이설: `package.json`과 `package-lock.json`
  - 제브리스: `sql/`

  이유: 이 파일들은 rebase로 합치면 버전 번호나 lockfile이 깨진다.
- **공유 문서**(REQUIREMENTS, API, FLOWS, SCREENS, GLOSSARY, ERD)는 어느 작업이든 자기 변경과 관련된 부분만 고칠 수 있다. `owns`에 넣지 않는다. 충돌은 rebase할 때 해당 작업자가 해결한다.
- `feature-list.json`, `PROGRESS.md`, `HANDOVER.md`는 **조율자(coordinator)만 고친다.** 작업자는 최종 보고에 증거를 적고, 조율자가 `develop`에서 한 번에 반영한다. 이유: 병렬 작업 10개가 같은 파일을 고치면 매번 충돌한다.
- 작업자는 자기 `owns` 밖의 코드 파일을 고치지 않는다. 꼭 필요하면 보고에 적고 조율자가 범위를 넓히거나 새 작업을 만든다.

## 4. 커밋 규칙

형식: [Conventional Commits](https://www.conventionalcommits.org/)

```
<type>(<scope>): <설명>

<본문: 왜 바꿨는가, 무엇을 검증했는가 (선택)>

Task: P1-A
Refs: REQ-OPP-004
Co-Authored-By: <AI 도구 이름> <noreply@...>   (AI가 작성에 참여한 경우)
```

| 항목 | 규칙 | 이유 |
|---|---|---|
| type | `feat` `fix` `docs` `test` `refactor` `perf` `chore` `ci` `build` `revert` | 기존 구인윤·이설 커밋이 이미 이 형식이다 [확인 git log] |
| scope | 기능 영역: `opportunity` `intake` `notify` `plan` `devlog` `team` `ext` `ai` `sec` `ops` `academy` `discord` `contracts` `docs` 등. 모듈 이름이 아니라 도메인 이름을 쓴다 | 제브리스의 기존 규칙(`.claude/skills/git-commit/references/commit-conventions.md`)과 같다 |
| 설명 | 한국어 또는 영어, 명령형·명사형, 마침표 없이, 72자 이내 | 로그 한 줄로 읽혀야 한다 |
| `Task:` 트레일러 | **필수** | 커밋 → 작업 → 요구사항 추적 |
| 커밋 단위 | 테스트가 통과하는 논리 단위. 실패 테스트를 먼저 커밋하는 TDD 흐름(`test: ... red`)은 허용한다 | 이설의 기존 관례 [확인 git log] |

- 제브리스 팀원이 쓰던 `add` / `update` 타입은 계속 허용한다. 각각 `feat`, `feat|refactor`와 같은 뜻으로 읽는다. 팀원의 습관을 깨지 않기 위해서다.
- 커밋 형식 검사(commitlint 등)는 강제하지 않는다. PR 제목만 형식을 확인한다. 개인 작업 흐름을 막지 않기 위해서다.
- 금지:
  - 비밀값이나 개인정보를 포함한 커밋
  - 무차별 `git add -A` (스테이징 전에 `git status`를 확인한다)
  - 기존 미커밋 작업을 덮어쓰는 `reset --hard`나 `clean`
  - 훅 우회 (`--no-verify`)

## 5. Pull Request 규칙

- 제목: 커밋 형식과 같다. 예: `fix(intake): 같은 배치의 다른 payload를 409 충돌로 처리`. squash 머지하면 이 제목이 커밋이 된다.
- 본문: `.github/PULL_REQUEST_TEMPLATE.md`를 채운다. 비울 수 없는 항목은 다음과 같다.
  - Task ID와 REQ ID
  - 목적
  - 변경 요약
  - 트레이드오프
  - **검증 증거** (실행한 명령, 종료 코드, 결과 수치)
  - 실패 모드
  - 롤백 방법
  - 문서 변경
- 크기: 생성 파일을 빼고 변경 400줄 이내를 권장한다. 넘으면 이유를 적는다.
- 라벨: `.github/labels.yml`에서 type 1개, area 1개 이상, 필요하면 risk를 붙인다.
- 머지:
  - 작업 PR → `develop`은 **squash merge**한다.
  - `develop` → `main` 릴리스는 merge commit으로 하고 태그를 붙인다.
- 작성자는 자기 PR을 승인하거나 머지하지 않는다. 머지는 창업자(또는 창업자가 지정한 사람)가 한다.
- `git push`와 PR 생성은 창업자의 명시적 승인이 있을 때만 한다 (HANDOVER §6).

### 5.1 push 전 로컬 통합 (지금 쓰는 방식)

GitHub push가 승인되기 전에는 PR 대신 아래 절차로 작업을 로컬 `develop`에 합친다.

1. 작업자: 작업 브랜치(worktree)에 커밋하고, 최종 보고에 PR 템플릿 항목(목적, 변경, 트레이드오프, 증거, 실패 모드, 롤백)을 적는다.
2. 조율자(작성자가 아닌 사람이나 세션):
   1. 브랜치를 최신 `develop` 위로 rebase한다.
   2. **검증 명령을 직접 다시 실행한다.** 작업자 보고 수치만으로 판단하지 않는다.
   3. diff를 리뷰한다.
3. `risk:*`에 해당하는 변경(보안, 외부 효과, AI 호출, DB 마이그레이션, 개인정보)은 **창업자 확인 후** 합친다. 그 밖의 변경은 2를 통과하면 조율자가 합친다. 위험 등급은 `feature-list.json` 항목의 `risk` 칸에 적고, 그 항목을 `done`으로 바꿀 때 `evidence.founderConfirmed`(날짜)를 함께 적는다. `npm run program:check`가 둘 다 검사한다.
4. 합치기: `git merge --squash` 또는 fast-forward로 하고(다른 저장소의 이력을 가져오는 작업만 `--no-ff` 병합 커밋, 예: P1-C), 커밋 메시지는 PR 제목 규칙과 `Task:` 트레일러를 따른다.
5. 조율자는 feature-list(`done` + evidence), PROGRESS, 필요하면 HANDOVER를 갱신한다.

push가 허용되면 같은 내용을 PR로 올리고, CI 결과를 증거에 추가한다.

### 리뷰 기준

| 변경 종류 | 필요한 리뷰 |
|---|---|
| 문서, 테스트만 | 독립 리뷰 1 (사람 또는 작성하지 않은 별도 AI 세션) |
| 일반 기능·버그 | 독립 리뷰 1 + CI 초록 (push 전에는 조율자가 다시 실행한 로컬 검증 결과로 대신한다) |
| 보안 민감: 인증·권한, 비밀값, 외부로 나가는 효과(웹훅·제출·메일), AI 호출 추가, 개인정보, DB 마이그레이션 | 독립 리뷰 1 + 보안 체크리스트(템플릿 안) + `risk:*` 라벨 + 창업자 확인 |

리뷰어는 "통과했다는 주장"이 아니라 **증거**를 본다. 증거가 없으면 승인하지 않는다.

## 6. 완료의 정의 (Definition of Done)

작업은 아래를 **모두** 만족해야 `done`이다.

1. feature-list.json의 `acceptance` 항목이 전부 충족되었다.
2. 동작 변경에는 테스트가 있다.
   - 버그 수정은 그 버그를 재현하는 회귀 테스트가 먼저 실패하고, 수정 후 통과한다.
   - 서비스 간 인터페이스는 계약 테스트가 있다.
3. 저장소의 검증 명령이 통과한다. 새 실패는 0이다.
4. 문서가 갱신되었다. 동작·API·스키마·결정이 바뀌면 각각 REQUIREMENTS, API, ERD(재생성), ARCHITECTURE·ADR을 고친다.
5. feature-list.json에 `status: "done"`과 `evidence`(명령, 종료 코드, 결과 수치, 날짜, 커밋 SHA)를 기록했다.
6. PROGRESS.md에 세션 항목을 추가했다.
7. 비밀값·개인정보 스캔이 깨끗하다.

`done`이 아닌데 끝난 것처럼 보고하지 않는다. 일부만 되면 `in_progress`나 `blocked`로 두고 남은 일을 적는다.

## 7. 증거와 보고 (할루시네이션 방지)

- 보고할 때는 네 가지를 구분해서 표시한다.
  - **[확인]:** 실제로 실행했거나 코드를 읽은 것
  - **[가정]:** 사실이라고 믿지만 확인하지 않은 것
  - **[제안]:** 승인 전 제안
  - **[미검증]:** 아직 확인하지 않은 결과
- 테스트 결과는 **실행한 명령 그대로 + 종료 코드 + 통과·실패·skip 수**로 적는다. "테스트 통과함"처럼 수치 없이 쓰지 않는다.
- 코드 사실은 `파일:줄`로 인용한다.
- 실행하지 않은 것은 실행하지 않았다고 쓴다. 실패는 숨기지 않는다.
- 모델 출력을 근거로 "통과", "안전", "검증됨"이라고 판정하지 않는다. 판정은 코드와 테스트가 한다.
- 외부 사실(공고, 날짜, 자격)은 공식 원문 revision을 인용한다. 원문이 없으면 `unknown`이다.

## 8. 코드 규칙

공통:
- **주변 코드의 스타일을 따른다.** 기존 코드를 대량으로 재포맷하지 않는다 (diff 리뷰가 불가능해진다).
- 파일 이름: 구인윤·이설은 kebab-case (`opportunity-candidates.ts`), 제브리스는 Java 관례 (`PascalCase.java`, 패키지 소문자).
- 입력 검증은 경계(HTTP 핸들러, 외부 데이터 파서)에서 한다. 내부에서는 검증된 타입을 신뢰한다.
- 비밀값은 코드·로그·예외 메시지·프롬프트에 넣지 않는다.
- 주석에는 "왜"를 쓴다. "무엇"은 코드가 말한다.
- 새 의존성 추가는 PR에 이유(대안, 크기, 라이선스, 유지보수 상태)를 적는다.
  - 구인윤 핵심(`src/`)은 외부 의존성 0을 유지한다. 의존성은 `apps/*`에만 둔다.

저장소별:

| 저장소 | 규칙 |
|---|---|
| 구인윤 | ESM `.mjs`, `node:test`, `node:sqlite`. 도메인 모듈은 `*-schema.mjs`(스키마)와 `*.mjs`(로직)로 나눈다 [확인 src/]. 권한은 principal scope(`work:write` 등)로 검사한다 [확인 src/work.mjs:169]. workspace 격리 열을 유지한다 |
| 이설 / apps/discord | TypeScript strict, `zod`로 외부 입력을 검증한다. Discord 표시 코드(`*-discord.ts`)와 도메인 코드를 분리하는 기존 구조를 유지한다 [확인 src/services/] |
| 제브리스 | `controller` / `service` / `dao` / `dto` / `util` 계층 [확인 src/main/java/jebris]. JDBC는 `PreparedStatement`만 쓴다. 사용자에게 보이는 문구는 한국어 해요체. 소스 UTF-8 |

## 9. 테스트 전략

| 층 | 무엇을 | 어디서 |
|---|---|---|
| 단위 | 순수 로직 (날짜, 중복, 멱등, 라우팅 규칙) | 각 저장소 |
| 계약 | 서비스 간 JSON (같은 fixture를 생산자와 소비자가 모두 검사) | `career-on/contracts/v1/fixtures` → 각 저장소 테스트가 읽음 |
| 통합 | 백엔드 + 가짜 Discord, 백엔드 + 가짜 GitHub, 제브리스 + 백엔드 스텁 | 구인윤, 제브리스 |
| E2E | 합성 fixture → 실제 공개 원문 → 승인된 pilot 순서 (ROADMAP P5) | 통합 환경 |

- 테스트에서 운영 토큰, 실제 개인 데이터, 실제 외부 발송을 쓰지 않는다. 외부 호출은 전부 가짜 서버나 주입된 transport로 대체한다.
- 시간은 주입된 clock으로 다룬다 (KST, 날짜만 있는 마감 포함).
- 불안정(flaky) 테스트는 skip하지 않고 작업을 만들어 고친다. 임시 skip은 이유와 작업 ID를 함께 적는다.

## 10. 환경과 배포

| 환경 | 용도 | 데이터 |
|---|---|---|
| local | 개발 | 합성 fixture만 |
| staging | 통합 리허설 (`.enterprise-staging` 격리 구조 재사용) | 합성 + 공개 공고 |
| production | 제브리스 학교 서버, 이설 봇 호스트 | 실제. **배포마다 창업자 승인** |

- 배포 전 체크: `develop` 검증 통과, 마이그레이션과 롤백 절차, 백업 확인, 비밀값 환경 변수 확인.
- 롤백: 이전 태그로 재배포한다. 마이그레이션은 되돌릴 수 있는 2단계(추가 → 전환 → 정리)로 설계한다.

## 11. 기록 문서 갱신 규칙

| 일이 생기면 | 갱신할 문서 |
|---|---|
| 작업 시작·종료 | feature-list.json (`status`, `evidence`), PROGRESS.md |
| 결정 (기술 선택, 구조 변경) | ADR 새로 작성 (`docs/architecture/ADR-NNN-*.md`), 필요하면 TECH-STACK.md |
| 요구사항 추가·변경 | REQUIREMENTS.md (+ 변경 이력), GLOSSARY.md |
| API·스키마 변경 | API.md, `npm run docs:erd` |
| 막힘 발생·해소 | HANDOVER.md §5 |
| 단계 전환 | HANDOVER.md §4 |

## 12. 스프린트와 세션 인수인계

스프린트 시작 때 [로드맵](ROADMAP.md)의 마일스톤 하나를 골라 이번 기간의 목표와 확인할 증거를 합의한다. `feature-list.json`에서 태스크·우선순위·선행 작업을 확인하고, 진행 기록에 기간, 실제 담당, 스코프, 필요한 리소스와 블로커를 남긴다. 담당이나 일정이 정해지면 반영한다. 종료 때는 달성 증거와 남은 일, 회의 또는 산출물에서 배운 점을 남긴다. [회의 연습](PRACTICE.md)은 진행 보고와 리뷰에 활용한다.

**인수인계는 토큰 잔량 3%에 도달하기 전에 저장한다.** 현재 대화의 컨텍스트나 모델 사용량에 잔량이 표시되면 10% 부근에서 먼저 체크포인트를 남기고, 새 작업보다 검증과 기록을 우선한다. 잔량 표시가 없거나 신뢰하기 어려우면 태스크 착수와 종료, 작업 방향이 바뀐 시점, 장시간 테스트나 위임 작업을 시작하기 전에 현재 상태를 저장한다. 세션에서 대화나 도구가 중단돼도 갱신한 파일을 다음 세션에서 읽을 수 있어야 한다.

| 기록 위치 | 남길 내용 |
|---|---|
| HANDOVER.md | 목표와 승인 범위, 저장소·worktree·브랜치·HEAD, 미커밋 변경, 연결된 작업과 블로커, 다음 실행 명령이나 검토할 커밋 |
| PROGRESS.md | 관찰한 사실, 테스트 명령·종료 코드·통과/실패/건너뜀, 미실행 검사, 결정 근거, 진행 중인 작업의 마지막 확인 상태 |
| feature-list.json | 실제 태스크 상태와 검증 증거. 검토·통합·승인 대기는 현재 상태로 표시 |

저장한 뒤 `node scripts/check-feature-list.mjs`, `git diff --check`, 작업 저장소의 `git status --short --branch`로 파일과 현재 위치를 확인한다. 승인된 범위에서 기록을 커밋하고, 커밋하지 못하면 저장된 파일 경로와 미커밋 상태를 명시한다. 다음 세션은 [HANDOVER.md](HANDOVER.md)의 재개 지점부터 확인하고 진행 중인 작업을 먼저 인수한다.
