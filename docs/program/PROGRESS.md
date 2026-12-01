# 진행 기록

세션마다 한 항목을 **맨 위에** 추가한다. 작업 상태의 원본은 feature-list.json이고, 여기에는 무엇을 했고, 무엇을 확인했고, 무엇이 남았는지를 적는다.
형식: 날짜 · 작업자 · 단계 / 한 일 / 확인한 증거 / 결정·발견 / 다음

---

## 2026-12-01 (밤) · Claude (조율자) · 첫 병렬 묶음 통합

**한 일**
- 병렬 작업 4개를 각자 worktree에서 진행했다 (작업자: 별도 에이전트). 조율자가 rebase 후 직접 재검증하고 squash로 develop에 통합했다.
  - 구인윤: P1-B `383f637`, P1-A `546983a`
  - 이설: P0-04 `311d8a7`
  - 제브리스: P2-F `b348e27`
- 창업자 확인: P1-A(risk:data-migration), P2-F(risk:privacy), ADR-015 승인(D15), 통합 승인(D16).
- 독립 리뷰(`reviews/2026-12-01-handbook-review.md`) 29건을 반영했다. 로컬 통합 절차(WORKFLOW §5.1), depends_on 기반 착수, SETUP.md, 누락 작업 5개를 추가했다.
- `.gitattributes`로 LF를 고정했다 (S0-17). 새 worktree가 CRLF로 풀려 결정성 테스트가 실패하던 문제다.
- 제브리스 포크 `sunwoo162/jebris`를 만들었다 (D14). remote는 origin=포크, upstream=원본(push 차단)이고 원본 main과 동기화 상태다.

**확인한 증거 [확인]** (모두 조율자가 develop에서 다시 실행)
- 구인윤 `npm run verify`: 641개 중 629 통과, 0 실패, 12 skip. 기준선 633 + P1-B 3 + P1-A 5.
- 이설: `npx tsc --noEmit` exit 0. 토큰을 모두 지우고 `npm test` 실행: 148개 중 148 통과.
- 제브리스: `bash tools/run-tests.sh` passed=2 failed=0.
- 각 작업 모두 수정 전 red 테스트 실패를 기록했다 (P1-B 14개 중 3 실패, P1-A 12개 중 3 실패).

**발견 → 후속 작업:** P1-A2(v13 운영 마이그레이션), P1-B2(동일 바이트 스냅샷 덮어쓰기), P0-09(Figma·Notion 사용 지점), P2-F2(대화 기록 속 일정, {{NAME}} 실호출).

**다음 묶음:** P0-01 계약, P1-C 이설 → apps/discord, P2-A 알림 판단, P0-07 배포 안전화.

---

## 2026-12-01 · Claude (Claude Code) · S0 개발 전 세팅

**한 일**
- 인수인계 문서 5종(GUINYOON/README, HANDOVER, ROADMAP, VERIFICATION, SNAPSHOT-MANIFEST)을 읽고 세 저장소의 상태를 대조했다.
- 작업본을 결정했다: `career-on-codex`(원본 `career-on`의 상위집합, 미커밋 303 대 298). 원본은 보존한다.
- 창업자와 결정 D1~D10을 정했다 (이후 D11~D13 추가, 총 D1~D13) (HANDOVER §2). 이설과 구인윤을 통합하고, 구인윤 조직 구조는 그대로 두고, 모든 기능을 활용하고, 제브리스를 확장 구조로 만든다.
- 하네스를 세팅했다.
  - 핸드북 `docs/program/` (README, HANDOVER, ARCHITECTURE, WORKFLOW, feature-list.json 69항목, PROGRESS, TECH-STACK, FLOWS, SCREENS)
  - ADR-012~015
  - 스크립트 `scripts/generate-erd.mjs`, `scripts/check-feature-list.mjs`
  - 제브리스 `tools/run-tests.{sh,ps1}`
  - 세 저장소의 AGENTS.md / CLAUDE.md / `.github`(PR 템플릿, 이슈 템플릿, labels.yml, CI)
- 참고 자료로 읽은 것:
  - 하네스: AGENTS.md 관행, Anthropic "effective harnesses for long-running agents" (JSON 작업 목록, 진행 기록, 세션 시작 루틴)
  - 실무 초기 세팅 (요구사항 명세서, 워크플로우, 화면, ERD, 개발 환경)
  - 기술 선택 근거 작성 방식

**확인한 증거 [확인]**
- `career-on-codex`: `npm run verify` → 633개 중 621 통과, 0 실패, 12 skip, exit 0. 세팅 전과 세팅 후 모두 같다.
- `iseol-bot`: `npx tsc --noEmit -p .` exit 0. `npm test` → 86개 중 77 통과, 9 실패 (`DISCORD_TOKEN 환경변수가 필요합니다`), exit 1.
- `jebris`:
  - `bash tools/run-tests.sh` exit 0 (passed=1).
  - `tools/run-tests.ps1` exit 0.
  - 실패 프로브 테스트를 넣으면 exit 1 (프로브는 삭제했다).
- `node scripts/generate-erd.mjs` → 105 tables, 114 foreign keys (임시 DB에서 생성, 운영 DB 미접근).
- `node scripts/check-feature-list.mjs` → 일관성 통과. 증거 없는 done을 넣으면 exit 1.
- `.github` YAML 12개 파싱 정상.
- 비밀값 패턴 스캔: 스테이지된 파일에서 0건.

**결정·발견**
- 결함을 코드로 확인했다.
  - `src/work.mjs:172`: 같은 배치의 다른 payload를 무시한다.
  - `src/official-opportunity-discovery.mjs:289`: sourceId 단위로 비교한다.
  - `OpportunityBrief.java`:
    - 32행: NEW_MATCH가 만료 여부를 보지 않는다.
    - 41~43행: NEEDS_REVIEW→OPEN이면 마감이 같아도 DEADLINE_CHANGED다.
    - 57행: 마감 임박 리마인더 키에 revision이 없어 A→B→A 때 두 번째 A 리마인더가 빠진다.
    - 43행: 마감 변경 알림 키는 revision을 포함하므로 정상이다.
- 기술 스택 조사로 추가 발견한 것:
  - 제브리스 `deploy_server.bat`이 커밋하지 않은 변경까지 배포한다 → P0-07
  - 이설 `config.ts:32-33`이 선택 기능 토큰을 필수로 요구한다 → P0-04
  - 이설 `@types/node ^24`와 런타임 Node 22가 어긋난다 → P0-08
  - workspace 도입 시 `src/`가 외부 패키지를 import하지 않도록 막는 검사가 필요하다 → P1-C
- 이설 `/job`은 `index.ts:180`에서 처리되지만 명령으로 등록되어 있지 않다. 투표는 구 `contest.ts:279`에 있다 [에이전트 보고, 미재확인].

**명세 산출물 (병렬 에이전트 작성, 핵심 주장은 직접 재확인)**
- REQUIREMENTS.md: 298개 요구사항 (Must 190). GLOSSARY.md: 약 90개 용어.
- API.md: 현재 엔드포인트 전수 조사.
  - 구인윤 server 195개 + 포털 63개
  - 제브리스 15개
  - 이설 HTTP 3개 + 슬래시 명령 6개
  - 목표 /v1 설계
- erd/jebris.md, erd/iseol.md.
- 프로젝트 키트 17개 파일과 기존 단계 코드 대비 불일치 10개 (→ P3-D, P3-E, F-7b, F-10b, S0-16).
- 재확인한 발견 [확인]:
  - 제브리스 AI Hub 프롬프트에 이름·일정·메모가 들어간다 (`AssistantService.java:136-149`) → P2-F
  - `GET /logout`이 상태를 바꾸고 CSRF 방어가 없다 → P2-G
  - 이설 HTTP 서버가 전체 인터페이스에 바인딩되고(`webhook-server.ts:381`), Google refresh token을 평문 파일에 저장하며, 웹훅 재전송 중복 제거가 없다 → P1-C
  - 동시 작업 상한: 연구 데스크 10, 본체 2
- 문서 35개의 상대 링크 141개를 검사했고 깨진 링크 0개.

**남은 것 / 다음**
- B1: git 작성자 정보 → 기준선 커밋(S0-01) → develop 생성(S0-10).
- 명세 문서들의 독립 리뷰. Mermaid 렌더링은 미검증이다.
- S0 완료 후 P0 시작: P0-04 이설 테스트, P0-01 계약, P1-A·P1-B 결함 수정을 병렬로 진행한다.
