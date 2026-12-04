# Codex 독립 운영 규칙 (D25, 2026-12-03 · D27로 C 추가)

> **이력 문서 (D28, 2026-12-04).** 현재 기준은 [CODEX.md](CODEX.md)와 [../PLAN.md](../PLAN.md)다. 아래 §8 기록은 지난 상태를 참고할 때 쓴다.


Codex A, B, C는 **서로 기다리지 않고, 서로에게 넘기지도 않는다.** C는 별도 저장소 Portfolio Studio를 맡는다 (D27, [C.md](C.md)). 아래 §1·§2는 구인윤·제브리스를 쓰는 A·B 기준이다. 각자 자기 작업을 만들고, 검증하고, `develop`에 합치고, 기록한다. 둘이 만나는 곳은 원격 `develop` 하나뿐이다. 먼저 올린 쪽의 결과를 나중 쪽이 rebase로 받는다.

이 파일과 AGENTS.md "세션 분담" 절은 창업자나 PM만 고친다. A와 B는 자기 브리프(`A.md`, `B.md`)만 고친다. C의 기록은 Studio 저장소 `docs/LANE-C-LOG.md`에 있다.

## 1. 소유 (겹치지 않게 나눔)

| | Codex A | Codex B |
|---|---|---|
| 저장소 | 제브리스 전체, 구인윤 일부 | 구인윤 일부 |
| 구인윤 코드 | `src/api-v1/`, `src/v1-staging.mjs`, `src/proposal-drafts.mjs`, `src/decision-ledger.mjs`, `src/preparation*`, `contracts/` | `apps/discord/`, `src/intake/`, `src/notify/`, `src/outbox-*.mjs`, `src/prep-plan.mjs`, `src/prep-checklist.mjs`, `src/contest-workflow.mjs` |
| 함께 쓰는 파일 | `src/server.mjs`, `src/api-v1/routes.mjs`, 루트 `package.json`·`package-lock.json`, `docs/program/API.md`, `docs/program/feature-list.json` | (같음) |
| 자기 기록 | `docs/program/lanes/A.md` §8 | `docs/program/lanes/B.md` §8 |

새 파일은 자기 소유 디렉터리 안이나 새 이름으로 만든다.

**D26 추가 배정 (2026-12-04 창업자 지시)**

| 항목 | Codex A | Codex B |
|---|---|---|
| F-18a 승인 프로젝트 생성 이벤트 계약 | 계약·순수 payload 빌더, 사용자 동의·업무 ID·부품·커리큘럼 스냅숏 | 계약 소비·작업공간별 큐 |
| F-18 프로젝트 자동 생성 | 계약 필드 지원 | Discord 채널·GitHub 저장소 생성, 정확히 1회·단계별 복구·기본 비활성 |
| F-19 오픈소스 부품 선정 | 공개 GitHub 검색 읽기·라이선스/활동/별 규칙·공고 조건 대조·기획안 표시 | — |
| F-20 개발 커리큘럼 | 기획안 체크리스트·승인 시 업무 하위 단계 복제·표시 | — |

기존 소유·push 규칙은 유지한다. 공개 API 읽기 외 외부 효과는 금지이며 F-18 운영 활성화는 GO-LIVE 승인 대상이다.

**함께 쓰는 파일 규칙**
- `server.mjs`·`routes.mjs`: 자기 기능을 연결하는 줄만 더한다. 상대가 넣은 줄은 고치지 않는다.
- `API.md`: 자기 기능의 절만 고친다.
- `feature-list.json`: 자기 담당 ID의 항목만 고친다.
- `package.json`: 자기 workspace와 스크립트 줄만 고친다.
- `package-lock.json`: 손으로 고치지 않는다. 충돌하면 `npm install --ignore-scripts --offline`으로 다시 만든다.

## 2. 통합과 push 절차 (A와 B 똑같이)

1. 작업은 `GUINYOON/.worktrees/<저장소>-<ID>` worktree의 `feat/<ID>-...` 브랜치에서 한다.
2. 끝나면 다음을 순서대로 한다.
   1. `git fetch origin`
   2. `git rebase origin/develop`
   3. 충돌이 나면 위 소유 규칙에 따라 직접 해결한다.
3. 검증한다.
   - 구인윤: `npm run verify`, `apps/discord`를 고쳤으면 `typecheck:discord`·`test:discord`, 그리고 `git diff --check`
   - 제브리스: A.md §5의 명령
4. 기록도 같은 브랜치에 커밋한다.
   - `feature-list.json`의 자기 항목: status, evidence
   - 자기 브리프 §8 진행 기록
5. 브랜치를 커밋 1개로 합친다 (squash).
   1. `git reset --soft origin/develop`
   2. `git commit` (메시지에 `Task: <ID>`를 넣는다)
6. risk 항목이면 이 단계에서 창업자 확인을 받는다. 확인 사실은 `evidence.founderConfirmed`에 적는다.
7. `git push origin HEAD:develop`으로 올린다.
   - push가 거부되면 상대가 먼저 올린 것이다. 2번으로 돌아간다.
   - **강제 push는 금지다.**
8. 기준 worktree를 원격에 맞춘다 (`git pull --ff-only`). 구인윤은 `GUINYOON/career-on-codex`, 제브리스는 `GUINYOON/jebris`이다. 그다음 작업 worktree를 정리한다.

- 기준 worktree(`career-on-codex`, `jebris`)의 `develop`에는 직접 커밋하지 않는다. 이 둘은 원격을 따라가기만 한다. 그래서 두 세션이 같은 폴더에서 부딪히지 않는다.
- **push 승인:** push는 창업자 승인 대상이다. 세션 시작 문장에서 "develop push 상시 승인"을 받았으면 매번 묻지 않는다. 받지 않았으면 push할 때마다 묻는다. main, upstream(`yeondon125/jebris`), PR에는 이 승인이 적용되지 않고 매번 승인을 받는다.

## 3. 상대 작업이 필요할 때

- 기다리지 않는다. 상대 기능이 `develop`에 아직 없으면 그 부분을 비워 두고 진행한다. 비워 둔 곳은 자기 브리프 §8에 "상대 기능 들어오면 연결"이라고 적는다.
- 상대 소유 코드에 버그를 발견하면 고치지 않는다. 자기 브리프 §8 "상대에게"에 적는다. 각 세션은 시작할 때 상대 브리프 §8을 읽는다.

## 3.1 "이어서 진행해"를 받으면

1. 자기 브리프를 처음부터 다시 읽는다. 특히 §3 표와 §8 최신 기록을 본다.
2. 다른 레인 기록을 읽는다: A.md §8, B.md §8, C 로그(`C:\Users\user\Documents\portfolio-studio\docs\LANE-C-LOG.md`, 없으면 건너뜀).
3. `git fetch origin`으로 원격 상태를 받는다.
4. 자기 worktree의 `git status`를 확인한다. 미커밋 작업이 있으면 그것부터 마무리한다.
5. §8 기록에서 마지막으로 하던 항목을 이어서 한다. 끝난 항목이면 §3 표의 다음 항목으로 간다.

## 4. 공통 금지와 승인

- 매번 창업자 승인이 필요한 일: HANDOVER §6 전체. 외부 발송, 배포, 운영 DB, AI Hub 실호출, 키, `register:prod`, 운영 env·principal 설정이 여기에 해당한다.
- 절대 하지 않는 일:
  - `reset --hard`, `clean`, `--no-verify`, 강제 push
  - `git add -A` 또는 `git add .`
  - 테스트에 실제 토큰 넣기
  - 다른 세션의 미커밋 작업 덮어쓰기
  - `GUINYOON/career-on`(보존 사본) 수정
- 비밀값은 Git, 프롬프트, 대화, 로그에 넣지 않는다.
- 규칙이나 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다 (D8).
- 진행 중인 브랜치는 세션당 2개까지다.
- 동결 목록(AGENTS.md)에 있는 작업은 P5-A 통과 전에는 시작하지 않는다.
