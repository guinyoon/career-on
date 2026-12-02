# 통합 프로그램 인수인계 (살아있는 문서)

최종 갱신: 2026-12-03 KST · 단계: **P3-B 제브리스 기획안 단계별 보기**
이 문서는 "지금 상태"만 담는다. 과거 경위는 PROGRESS.md에, 작업 상태의 원본은 feature-list.json에 있다.
표기: **[확인]** 실제 실행·코드로 확인한 것 · **[결정]** 창업자 결정 · **[제안]** 미승인 · **[미확인]** 검증하지 않은 것

---

## 1. 한 줄 요약

학생(고등학생)이 지원 가능한 공모전·장학금·대외활동을 찾고 준비까지 돕는 **개인 비서 제브리스**를 중심으로, 구인윤(AI 회사 운영 백엔드)과 이설(공고 수집·Discord)을 **기능은 전부 연결하고, 프로그램은 분리해서** 만든다.

## 2. 창업자 결정 [결정] (2026-12-01)

| # | 결정 | 근거 위치 |
|---|---|---|
| D1 | 제브리스가 메인 제품이고, 구인윤과 이설은 보조 프로그램이다 | ADR-012 |
| D2 | 이설을 구인윤 저장소로 통합한다. 실행은 백엔드와 `apps/discord` 두 개로 나눈다 | ADR-012 |
| D3 | 구인윤의 조직 구조(직책 163개, 부서, 아카데미 등)는 그대로 유지한다. 통합은 추가만 한다 | ADR-012 |
| D4 | 모든 기능에 역할을 부여한다. 삭제는 이설의 음악·음성 채널 기능뿐이다 | ARCHITECTURE §4 |
| D5 | GitHub·Figma 연결의 주목적은 활동 기록이다 | ARCHITECTURE §4 |
| D6 | Discord는 봇(대화형)과 웹훅(알림) 둘 다 쓴다. 외부 개발 도구용 플러그인 출입구를 둔다 | ARCHITECTURE §5 |
| D7 | 제브리스는 확장(manifest + HTTP) 구조로 기능을 붙인다 | ADR-013 |
| D8 | 규칙이나 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다 | ADR-014 |
| D9 | **개발 승인**: 이 핸드북 범위의 통합 개발을 승인한다. 현재 단계는 개발 전 세팅(S0)이다 | 아래 §6 |
| D10 | 이설 원격 저장소(`sunwoo162/iseol-bot`)는 창업자 본인 저장소다. 코드 이동이 가능하다 | — |
| D11 | 커밋 작성자: 세 저장소 로컬 설정 `sunwoo162 <205418898+sunwoo162@users.noreply.github.com>` (실제 이메일 비공개, PC 전역 설정은 변경하지 않음) | `git config --local` |
| D12 | "관심 없음" 공고는 마감 변경·취소 알림도 보내지 않는다. 단, 저장했거나 지원 중인 공고는 계속 보낸다 | REQ-JEB-012 |
| D14 | 제브리스는 창업자 계정 포크(`sunwoo162/jebris`)에서 개발하고, 완성 기능을 PR로 나눠 원본(`yeondon125/jebris`, 같은 팀)에 합친다. 원본 변경은 주기적으로 받아오고, 합치기 전까지 학교 서버 배포는 원본 기준으로 유지한다 | WORKFLOW §2.1 |
| D15 | 서비스 간 계약은 JSON Schema + 공유 fixture로 버전 관리한다 | ADR-015 |
| D16 | 첫 병렬 묶음(P1-A, P1-B, P0-04, P2-F)을 develop에 통합한다. P1-A(risk:data-migration), P2-F(risk:privacy) 포함 | PROGRESS 2026-12-01 |
| D17 | 방해 금지 시간(기본 22:00–07:00)에는 긴급 알림도 기본으로 보류하고, 회원이 켜면 예외로 즉시 보낸다 | P2-D, REQ-NOTI-012 |
| D18 | 공고의 "조건 일치"는 당분간 회원의 '추천 받기 켜짐'으로만 판단한다. 학년·분야 등 세부 조건 비교는 후속 | P2-D |
| D19 | 구인윤 `develop`은 외부 원문(`research/ceo-desk/artifacts/`) 포함 그대로 원격에 올린다. 저장소 비공개 전환은 창업자가 직접 | B8 |
| D20 | 작업자(에이전트)가 끝낸 작업은 조율자가 다시 검증한다. risk 없는 작업은 조율자가 바로 통합하고, risk 작업은 창업자 확인 뒤 통합한다. 운영 DB 이전·Oracle SQL 실행·운영 봇 전환·배포는 실행 시점마다 따로 승인 | WORKFLOW §5.1 |
| D21 | AI Hub API 키는 팀이 AI Hub 사이트에서 직접 발급한다. 키는 환경 변수·비밀 저장소에만 두고 Git·대화·로그에 남기지 않는다. 키 발급은 창업자(팀)가 하고 에이전트는 하지 않는다. 실제 AI Hub 호출은 여전히 실행 때 승인 | 2026-12-02 창업자 |
| D22 | 조율을 두 세션이 나눈다. Codex 세션: 공고 준비·기획안·Discord(P2-H, P3-A~C, F-7, F-9, P1-F, X-1, X-9, X-10). Claude 세션: AI(P4-A, P4-C, P4-B)와 제브리스 AI 연결. develop 통합 직전 최신 develop을 받아 재검증하고, 인수인계 문서는 자기 영역 줄만 고친다. GitHub push는 한쪽만 하며 담당은 미정 | 2026-12-02 창업자 |
| D23 | D13의 "재시도 5회"는 연속 실패 5회 시 circuit 개방(10분)으로 해석한다. 호출 1건당 재시도는 최대 2회. 비용이 없는 내부 전송(제브리스 사용량 보고)은 묶음당 최대 5회 | 2026-12-02 창업자 |
| D24 | D22 대체: Codex가 모든 작업의 주 담당·조율자·push 담당(승인 규칙은 그대로). Claude는 창업자가 지정한 단건만 한다. 이유: Claude 토큰 부족 | 2026-12-02 창업자 |
| D13 | REQUIREMENTS의 [제안] 수치(재시도 5회, circuit 10분, 재경보 6시간, 입력 2,000토큰, 재작업 2회)는 초기값으로 채택하고, 운영 기록을 보고 조정한다 | REQUIREMENTS |

## 3. 저장소 현황 [확인] (2026-12-02)

| 저장소 | 조회 시 로컬·원격 `develop` | 해당 HEAD의 GitHub Actions | `main` |
|---|---|---|---|
| 구인윤 `career-on-codex` | `2f629a1`. 회사 DB 코드 스키마 V15 | [CI 성공](https://github.com/guinyoon/career-on/actions/runs/46815941126) · 전체 810개 중 796 통과·0 실패·14 건너뜀, Discord 타입 검사 성공·199/199 | `88482c3` |
| 이설 `iseol-bot` | `f2faf21`. 보존용 저장소이며 통합본은 구인윤 `apps/discord` | [CI 성공](https://github.com/sunwoo162/iseol-bot/actions/runs/46773583292) · 타입 검사 성공·148/148 | `830e2be` |
| 제브리스 `jebris` | `44d1789`. 포크 `sunwoo162/jebris` 기준 | [CI 성공](https://github.com/sunwoo162/jebris/actions/runs/46812605689) · Servlet 전체 66개 컴파일, 러너 28·0 실패, 배포 가드 30/30. 러너 수치에는 명시적으로 건너뛴 공유 fixture 클래스가 포함된다. 로컬에서 공유 fixture 18건을 제공해 재실행했고 클래스 28/28, 전체 컴파일 66개, 배포 가드 30/30을 확인했다. | 포크·원본 모두 `3197f9c` |

- 세 기준 worktree는 조회 시 깨끗했고, 원격 `develop`과 SHA가 일치했다. 구인윤 CI 워크플로는 현재 활성이다.
- 별도 보존 사본 `GUINYOON/career-on`은 `feat/v1-development-execution` `86e01e5`에 있으며, `git status --porcelain` 상태 항목 298개를 확인했다. 통합 작업은 `career-on-codex`에서 재개한다.
- GitHub 마일스톤은 구인윤·이설·제브리스 원본 각각 0개다. 제브리스 포크의 이슈 기능은 꺼져 있다.
- 원격 열린 PR은 구인윤 [#1](https://github.com/guinyoon/career-on/pull/1), 이설 [#506](https://github.com/sunwoo162/iseol-bot/pull/506)·[#507](https://github.com/sunwoo162/iseol-bot/pull/507)이다. 제브리스 포크와 원본의 열린 PR은 0개다.
- 통합·CI 결과와 운영 전환은 구분한다. Tomcat·Oracle 실행, 운영 DB 이전, 운영 봇 전환 및 실제 AI Hub 호출은 이 점검에서 수행하지 않았다.

**통합된 기능 (작업 ID · 한 줄)**

- 구인윤: P1-A 배치 digest 멱등·409 · P1-B/B2 공식 원문 스냅샷 URL별 · P0-01/02 공통 계약 v1과 검증기 · P1-G 복수 마감 revision 원장 · P1-C 이설 통합(`apps/discord`, 음악·음성 삭제) · P1-A2 V13 이전 스크립트(이제 V14 스크립트가 대체) · P0-10 `/v1` 골격·서비스 토큰·개인정보 차단 · P1-D 수집 결과 → 후보 원장 · P1-E 출처별 수집 상태 · P1-D2 원장 V14 편입·`/v1` 후보 API·주기 실행 · P1-D3 출처 상태·원장 페이지 조회 · P0-11/P0-12 이벤트 피드·내구성 멱등·V15 · P0-08/P0-09 Discord 타입·선택 토큰 · P1-K Google 토큰 암호화·OAuth state·원자적 상태 파일.
- 제브리스: P2-F 프롬프트 개인정보 최소화 · P2-A/A2 복수 마감·서울 시각 판단 · P0-05 전체 컴파일 · P0-07 배포 가드 · P0-03 공유 계약 테스트 · P2-B 확장 라우터 · P2-G CSRF·POST 로그아웃·로그인 제한·채팅 멱등 · P2-C 영속 알림함 · F-16 박수·제스처 명령 · P2-C2 알림함 화면·동기화 · P2-D 관심·브리핑·방해 금지 시간 · F-17 규칙형 아침 브리핑·선택 음성 · S0-14 스킬 안내.

**실행하지 않은 운영 작업 (각각 실행 때 승인, D20)**

| 작업 | 명령·파일 | 주의 |
|---|---|---|
| 구인윤 운영 DB 이전 | 코드 V15 통합 완료. 승인 뒤 `npm run db:migrate:v15:plan` → `npm run db:migrate:v15` → (기존 원장이 있으면) `npm run db:migrate:v15:import-ledger` | V12·V13·V14를 받는다. 이전 버전 스크립트는 새 코드에서 거부됨. 이전 전에는 후보·/v1 경로가 503 |
| 제브리스 Oracle | `sql/03_notification_inbox.sql` → `sql/04_interest_briefing.sql` 순서 | CREATE만. 두 번 실행하면 ORA-00955로 멈춤 |
| 이설 운영 봇 전환 (B3) | `apps/discord` 빌드·배포 | `GOOGLE_TOKEN_KEY` 없이 전환하면 캘린더만 꺼짐. 평문 토큰은 첫 실행 때 암호화 이전 |
| 제브리스 학교 서버 배포 | `deploy_server.bat` (P0-07 가드) | upstream/main에 합쳐진 커밋만 배포됨 |

## 4. 현재 상태와 다음 할 일

현재 통합 백로그의 완성을 우선한다. 제브리스의 일상 사용 흐름이 입력 방식이나 AI Hub 가용성에 불필요하게 막히지 않는지 검수한다. 이설 공모 기능 품질과 완료 기준의 재정의는 통합 검수 후로 보류한다. [로드맵](ROADMAP.md)

**5차 병렬 묶음 (2026-12-02 착수, 창업자 승인 "진행해")**

| 작업 | 저장소 · worktree · 브랜치 | 범위 | 통합 조건 |
|---|---|---|---|
| P0-12 + P0-11 | 구인윤 · `.worktrees/career-on-P0-12` · `feat/P0-12-v1-durability-events` | 내구성 멱등 저장, 토큰 실패 제한, 원격 접근 방식, ext 범위·manifest 연결, 이벤트 피드(`GET /v1/events?cursor=`), `rule_violation` 오류 코드. **회사 DB 스키마 V15 단독 소유** | **통합 완료 `7ecbcb6`** (verify 810/798/0/12). 운영 DB는 V15 스크립트로 |
| P1-D3 | 구인윤 · `.worktrees/career-on-P1-D3` · `feat/P1-D3-ledger-view` | 출처별 마지막 시도·부분·실패 시각, 연속 미완료, 최신 실행 신규 수, 예상 출처 등록부, 후보 조회 페이지 나눔·1MiB 제한, 검증 전 후보 읽기 범위 정리 | **통합 완료 `64e410a`** (verify 780/768/0/12). 1MiB는 P0-12의 router 변경 뒤 테스트 단언 뒤집기 |
| X-9 Discord 입력 줄이기 A | 구인윤 · `.worktrees/career-on-X-9` · `feat/X-9-discord-project-ux` | 프로젝트 채널 맥락으로 프로젝트 자동 선택, `/project create` 저장소 선택 메뉴, GitHub 연결 후보 제안 | 조율자 재검증. 운영 반영은 명령 재등록 승인 |
| X-10 Discord 입력 줄이기 B | 구인윤 · `.worktrees/career-on-X-10` · `feat/X-10-discord-input-ux` | 날짜·시간 빠른 선택과 해석 확인, 스크럼 다중 선택·줄바꿈 입력, 자주 쓰는 값 기억 | 조율자 재검증. 운영 반영은 명령 재등록 승인 |
| P0-08 + P0-09 | 구인윤 · `.worktrees/career-on-P0-08` · `fix/P0-08-09-discord-types-tokens` | `@types/node` 22, Figma·Notion 토큰을 실제 사용 지점에서만 요구 | **통합 완료 `664ad6f`** (discord 199/199) |
| F-17 | 제브리스 · `.worktrees/jebris-F-17` · `feat/F-17-voice-briefing` | 아침 브리핑 화면·음성(템플릿 문구, AI 0회, 음성 변환은 회원 선택), 브리핑 실행 주기 | **통합 완료 `44d1789`** (28/28) |
| S0-14 | 제브리스 · `.worktrees/jebris-S0-14` · `docs/S0-14-skills-guide` | `.claude/skills` 안내를 실제 스킬과 Java Servlet/JSP 실정에 맞춤 | **통합 완료 `934fc4c`** |

**통합 검수 선행 작업:** P3-A 기획안 → P3-B 비교 → P3-C 승인과 X-1 Discord 웹훅 outbox가 P5-A에 필요하다. P2-H 준비 요청은 제브리스 알림함에 연결했으며, 실제 업무 생성은 WorkStore 연동이 필요하다. 나머지 범위는 [ROADMAP](ROADMAP.md)에서 단계별로 확인한다.

**후속 확인:** P0-03 단독 CI의 공유 fixture 경로. 구인윤과 제브리스 현재 HEAD의 CI 성공 확인. 제브리스 CI에는 공유 fixture 경로가 아직 필요하다. P2-F2는 키 설정과 실호출 승인 뒤.

## 4.1 다음 세션 재개 지점

**2026-12-03 Claude → Codex 인계 (창업자 지시: "남은 거 싹 다 코덱스").** Claude는 이 묶음 뒤 추가 작업을 시작하지 않는다 (D24).
- 구인윤 로컬 `develop`에 Claude가 통합한 것 (모두 **push 안 함**): P4-C `4cb6488`, X-2 `959b6e1`, F-6 `c92b696`, P1-G2 `56a3a8b`, F-11 `13d73f8`, X-3 `af231df`, X-8 `e49354f`, P1-I `f6c8ba8`과 각 문서 커밋. 최신 verify: npm test 885/873/0/12, `test:mcp` 24/24, `test:cli` 34/34. 제브리스 로컬 `develop`: P4-C `ab5ecbc` 외 AGENTS 커밋 (push 안 함).
- Codex가 창업자 확인(2026-12-03) 후 P4-A를 `8bab2ba`로 통합했다. 구인윤 `develop` push 승인도 같은 지시로 받았다. 원격 `develop` `3620817`의 [CI가 통과했다](https://github.com/guinyoon/career-on/actions/runs/46979767397). P2-H rebase의 충돌은 `router.mjs`와 `server.mjs`에서 해결했다. 루트 package 파일에는 충돌이 없었다.
- 정리 필요: `.worktrees/career-on-P4-C` worktree와 `feat/P4-C-ai-usage` 브랜치는 통합 완료라 제거 가능 (확인 후).
- 남은 todo 전부 Codex 담당: P1-H(risk:security), X-7, F-13(risk:privacy), S0-16, S0-19, P1-L, P1-K2, F-1, F-10b 등과 진행 중 브랜치(P2-H, P3-A, F-7, F-9, P1-F, X-1, X-9, X-10).
- 이번 묶음의 후속 과제: `/v1` 공고 목록·기획안·업무 조회 경로가 없어 X-3 MCP와 X-8 CLI의 해당 기능이 비어 있음. `apps/cli`와 `apps/mcp`의 `http-client.mjs`·`config.mjs`는 복사본이라 함께 고쳐야 함. P1-I 출처는 필드명 일부 [미확인] (data.go.kr 키 필요, 승인 대상), 수집 전송 미구현, `SCHOLARSHIP_SOURCES`는 출처 상태 화면에 원 id로 표시. 운영 사용에는 `plugin:mcp` 읽기 전용 principal 추가(승인)가 필요.

X-9·X-10의 코드 기준점은 구인윤 로컬 `develop`의 `4ddfc99`다. 그 이후 develop에는 인수인계 문서 커밋이 추가됐다. 원격 현황은 직전 조회 기준으로 구인윤 `2f629a1`, 제브리스 `44d1789`였다. P4-C는 저장소 두 곳에 같은 브랜치 이름이 있다.

| 작업 | worktree · 브랜치 | 실제 상태 | 재개 지점 |
|---|---|---|---|
| P2-H 준비 요청 | `.worktrees/career-on-P2-H` · `feat/P2-H-preparation-api` | `8378563`, 구인윤 `3620817` 기준. P3-A 초안과 준비 원장을 기존 AI 사용량·ICS 라우팅과 함께 검증. 독립 리뷰에서 발견한 스테이징의 일반 준비 원장 연결을 차단했다. 준비·스테이징 집중 11/11, 수정 후 리뷰 완료 | D20 통합 승인, 승인된 공고 공급, WorkStore 업무 생성 필요 |
| P2-H 제브리스 호출 | `.worktrees/jebris-P2-H` · `feat/P2-H-preparation-client` | `9a9ae7d`, 제브리스 로컬 `f52453c` 기준. 로그인·CSRF 보호와 최신 공고 revision 준비 요청, 72 소스 컴파일·33 클래스 통과·공유 fixture 18건 | 실제 Tomcat과 두 서비스 실연동, 승인된 공고 공급, 기획안 비교 화면 필요 |
| P3-A 기획안 초안 | `.worktrees/career-on-P3-A` · `feat/P3-A-proposal-drafts` | `0573a16`, 장학금·SW 대회 초안 각 2개 및 현재 revision 검증. 집중 5/5 | P2-H 로컬 API에서 생성기와 요청 시각 연결 확인. 제브리스 사용자 연동, 실제 업무 원장, P3-B 화면 연결이 남음 |
| X-9 Discord 프로젝트 입력 | `.worktrees/career-on-X-9` · `feat/X-9-discord-project-ux` | `9359e74`, 깨끗함. 생성은 서버 채널 관리 권한 확인. 삭제는 두 경로 모두 확인을 거쳐, 사용자와 봇의 대상·하위 채널 권한 확인. 타입 검사·Discord 234/234·diff 검증 통과 | 비공개 저장소의 서버별 허용 범위 결정 대기. 나머지 리뷰 사항과 이전 실패 이력은 PROGRESS 참조. D20 통합 확인 필요 |
| X-10 Discord 날짜·스크럼 입력 | `.worktrees/career-on-X-10` · `feat/X-10-discord-input-ux` | `1822398`, 깨끗함. 일정 시간 수정은 제목·메타데이터·기본 길이를 보존하고, 스크럼은 기존 구분자와 접근 권한을 확인. 타입 검사·Discord 237/237·diff 검증 통과 | 외부 연동 경로 변경으로 D20 통합 확인 필요. 다른 기능 브랜치와 순차 통합할 때 `apps/discord/package.json` 양쪽 테스트 목록을 합치고 Discord 전체 재실행 |
| P3-B 기획안 비교 | `.worktrees/jebris-P2-H` · `feat/P3-B-proposal-comparison` | `f8d2f17` (P2-H 클라이언트 `9a9ae7d` 위). 본인 요청의 현재 방식·대안 단계·근거·가정, 버전 불일치 차단. 33/33 클래스, 독립 검토 | 새로고침 후 기존 기획안은 조회만으로 다시 열 수 있다. 전체 보기와 단계별 보기 전환 구현. 제스처·음성 조작과 Tomcat 검증 필요. 서비스 scope는 `prep:write`·`proposal:read` |
| P4-A AI Hub 어댑터 | 구인윤 `develop` · 검증 브랜치 `feat/P4-A-aihub-adapter` | **통합 `8bab2ba`**, 검증 브랜치 `4aa2156`, 창업자 확인 2026-12-03. 본체 921개 중 909 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. 합성 5건 dry run 호출 0. | 실제 공고 30건 평가(키·실호출 승인), 사용량 산식 확인 및 평가 CLI와 서버 간 원장 동시 사용 검증이 남음 |
| P4-C AI 사용량 | — | **통합 완료** 구인윤 `4cb6488`(verify 824/812/0/12), 제브리스 `ab5ecbc`(클래스 32/0, 배포 가드 30/30). 창업자 확인 2026-12-02 | 남음: `v1-staging.mjs` 원장 연결, 평가 CLI와 서버 간 원장 동시 사용 검증, 운영 토큰 발급·범위 부여(승인), 401/403 폐기 정책, 재시작 시 미전송 유실. P2-H 통합 때 `router.mjs`·`server.mjs` 충돌 정리 필요 |

| 후속 작업 | 로컬 검증 브랜치 HEAD | 범위와 다음 단계 |
|---|---|---|
| P1-F 후보 중복 판정 | `28173d6` | CLI 전체 내보내기에 검토 그룹. 공식 근거와 URL fragment 보존, 집중 19/19. 독립 최종 리뷰·통합 필요 |
| F-7 준비 일정 | `bd19989` | 확인된 마감에서 역산하고 제브리스 데이터·Discord·ICS로 변환, 집중 8/8. 실제 소비 경로 연동 필요 |
| F-9 서류 체크리스트 | `39373e8` | 확인된 서류 조건·학교 추천 마감 분리, 집중 16/16. 조건 공급과 화면 연결 필요 |
| X-1 Discord outbox | `1d655f4` | v1 피드, 429 제한 재시도와 불명 결과 처리, 집중 5/5. 작업자 연결과 실제 전송 승인 필요 |

조합 검증은 `.worktrees/career-on-prep-integration-check` `6e01782`에서 구인윤 P2-H와 후속 4개를 함께 적용해 본체 943 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34를 확인했다.

P0-06은 구인윤 통합 Discord와 독립 이설에서 각각 7/7로 확인했다. 두 저장소의 집중 테스트 파일 Git blob도 일치했다.

**창업자 답변 대기**
- X-9 비공개 저장소를 Discord 서버별 허용 목록으로 제한할지, 공개 저장소만 지원할지 결정 대기. X-9·X-10의 D20 로컬 통합 확인과 운영 슬래시 명령 재등록 승인은 별도다.
1. AI Hub 키 만료(2026-12-31) 뒤 재발급 방식 확인.
2. 실제 AI Hub 호출을 하루 크레딧 한도 안에서 상시 허용할지(허용 시 P4-A 공개 공고 30건 평가 실행).
3. Codex 자동 실행(P4-B, ADR-010 차단)을 앞당길지.
4. 구인윤 저장소 비공개 전환(B8). GitHub Actions 활성 및 해당 HEAD 성공은 확인했다.

**조율자 할 일 (미처리)**
- 계약 제안: 이벤트 유형 `candidate.batch_recorded`, candidate 선택 필드(`docs/architecture/proposals/candidate-v1-optional-fields.md`).
- 다음 작업: P3-A 생성기는 현재 원장 revision으로 검증했다. 준비 요청 경로에서 이 함수를 호출하고 요청 기록의 생성 시각을 재사용한다. X-1은 `v1_event` sequence와 발송 재시도 검증을 합성 환경에서만 진행한다. P2-H는 준비 요청 계약과 중복 요청 멱등을 확인한다.

작업 방식은 그대로: 작업마다 worktree, 작업자 완료 → 조율자 재검증 → risk 없으면 통합·있으면 창업자 확인 → feature-list·PROGRESS·HANDOVER 갱신 → push. 보고에는 [PRACTICE.md](PRACTICE.md)를 적용한다.

## 5. 막힌 것 · 결정 대기 [미확인]

| ID | 내용 | 필요한 것 |
|---|---|---|
| B2 | 제브리스: 포크 `sunwoo162/jebris` 생성 완료 [확인]. 팀 공지는 창업자가 완료했다고 알렸다. 라이선스 합의 대기 | 창업자 |
| B3 | 운영 중인 이설 봇(Docker/pm2)을 통합본으로 전환하는 시점 | 통합 테스트 통과 후 창업자 승인 |
| B4 | [부분 해소 2026-12-02, D21] 키는 팀이 사이트에서 발급. 남은 것: 키 만료(2026-12-31) 이후 갱신 방식, 실제 호출 승인 범위(예: 하루 크레딧 상한 안에서 상시 허용할지) | 창업자 |
| B5 | 나이스 학사일정 API 키 발급 | 창업자 승인 |
| B6 | 제브리스 전체 웹앱 테스트 환경 (Tomcat 10.1, Oracle XE) 재현 | 로컬 설치 확인 또는 CI용 대체 DB 결정. 이 PC에는 `C:\tomcat`이 없다 [확인] |
| B7 | 새 제브리스 배포 경로의 서버 JDBC와 첫 전환 복원 환경 미확인 | 별도 배포 승인 후 운영자가 `/etc/jebris/lib/ojdbc6.jar`와 복원 절차 확인 |
| B8 | [결정 2026-12-02] 구인윤 `develop`을 `research/ceo-desk/artifacts/`(외부 기관 원문 97개) 포함 그대로 push했다. 저장소 `guinyoon/career-on`은 현재 공개이고, 창업자가 나중에 비공개로 바꾼다 | 창업자: 저장소 비공개 전환. 전환 전까지 외부 원문이 공개 상태임 |

## 6. 승인 범위 (무엇이 허용되고 무엇이 별도 승인인가)

**D9로 허용 (작업자가 바로 진행 가능):**
- 로컬 브랜치 생성과 커밋, 로컬 테스트·빌드 실행, 의존성 설치(lockfile 기준)
- 합성(가짜) 데이터 fixture 작성, 문서 작성
- feature-list 범위 안의 코드 변경

**매번 창업자 승인이 필요:**
- `git push`, PR 생성, 머지
- 운영 배포 (학교 서버 `deploy_server.bat`, 이설 Docker/pm2 운영 봇)
- 외부로 나가는 효과: Discord 웹훅 실제 발송, 외부 제출, 메일, 결제, 키 발급
- 유료 API 호출, AI Hub 실제 호출
- 실제 개인 데이터나 운영 DB에 접근하는 일

기존 보안 게이트(구인윤 AGENTS.md의 격리, 독립 검수, fail-closed 원칙)는 우회하지 않는다. 다만 D9로 "제품 코드 작성 전 STOP" 게이트(설계 기준선 v3.1 00_README)는 이 프로그램 범위에서 해제되었다.

## 7. 핵심 위험

- **할루시네이션:** 공고 자격과 마감을 근거 없이 확정하면 안 된다. 미확인 값은 `unknown`으로 둔다. 모델 출력은 형식 검증과 원문 인용 대조를 통과해야 쓴다.
- **공고 누락:** 수집 실패를 "새 공고 없음"으로 처리하지 않는다. 출처별 상태(완료, 부분 성공, 실패, 미실행)를 기록한다.
- **중복:** 제목이나 도메인만 같다고 공고를 병합하지 않는다. 가능한 중복은 후보 그룹으로만 묶는다.
- **일정 변경:** 마감이 A→B→A로 바뀌면 알림 2회가 맞다. 같은 이벤트의 재전송은 중복 제거한다. D-day 변화는 내용 변경이 아니다.
- **개인정보:** 개인 프로필과 개인 일정은 제브리스 밖으로 나가지 않는다.
