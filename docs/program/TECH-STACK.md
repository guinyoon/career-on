# 기술 스택 결정 기록 (Tech Stack Decision Record)

작성: 2026-12-01 KST · 상태: **초안, 창업자 검토 전** · 범위: `career-on-codex`(구인윤), `iseol-bot`(이설), `jebris`(제브리스)와 통합 수준 결정

표기 규칙 (HANDOVER.md와 같음)
- **[확인]** 이 문서를 쓰면서 해당 파일을 직접 읽어 확인한 사실. 경로(와 줄 번호)를 같이 적는다.
- **[기록]** 다른 문서에 적힌 실행 결과. 이 문서 작성 중에 다시 실행하지 않았다.
- **[결정]** 창업자 결정 (HANDOVER.md §2).
- **[제안]** 승인되지 않은 권고.
- **[미확인]** 검증하지 않은 것. 외부 사실(벤더 지원 기간 등)도 여기에 둔다.
- "원래 선택 이유 기록 없음" = 저장소 어디에도 그 기술을 고른 이유가 남아 있지 않다. 이 경우 이유를 만들어 내지 않고, **지금 유지할 이유/바꿀 이유**만 쓴다.

각 항목 형식: **문제/필요 → 고려한 대안 → 선택 이유 → 트레이드오프·리스크 → 재검토 조건**.
버전은 파일에서 읽은 것만 적는다. 파일에 없는 버전은 쓰지 않는다.

---

## 0. 한눈에 보기

| 층 | 구인윤 `career-on-codex` | 이설 `iseol-bot` → `apps/discord` | 제브리스 `jebris` |
|---|---|---|---|
| 런타임 | Node `>=22.13.0` (package.json:6-7) [확인], 로컬 실행 v22.23.2 [기록: HANDOVER.md(program):32] | Node 22 (Dockerfile:1 `node:22-bookworm-slim`) [확인] | Java 17 (`javac --release 17`, start_jebris.bat:85, server_deploy.sh:17) [확인] |
| 언어 | JavaScript ESM `.mjs` (package.json:5 `"type":"module"`) [확인] | TypeScript strict (tsconfig.json:7) [확인] | Java + JSP + 순수 브라우저 JS [확인] |
| 프레임워크 | 없음. `node:http` (src/server.mjs:1) [확인] | discord.js `^14.26.2` (package.json:25) [확인] | Jakarta Servlet/JSP, web-app 6.0 (web.xml:2-5) [확인] |
| 서버 | 자체 Node HTTP, loopback (architecture/README.md §6) [확인] | 봇 + 자체 웹훅 HTTP 서버 8787 (webhook-server.ts:1, Dockerfile:16,30) [확인] | Tomcat 10.1 (README.md:15,47) [확인] |
| 데이터 | `node:sqlite` 업무 DB와 별도 준비 원장 (`src/store.mjs`, `src/api-v1/preparation-source.mjs`) | `data/*.json` 상태와 GitHub 전달 SQLite, 암호화된 OAuth 파일 (`erd/iseol.md`) | Oracle 11g XE + ojdbc6 (start_jebris.bat:23,27) [확인] |
| 외부 npm 의존성 | 코어 런타임 **0개**. 루트 lockfile은 Discord 워크스페이스의 패키지도 기록한다. | 7개 runtime + 3개 dev (`apps/discord/package.json`) | 없음 (Maven/Gradle 없음. `ojdbc6.jar`만 수동 복사) [확인] |
| 테스트 | `node --test` + `scripts/verify-project.mjs` (package.json:10,15) [확인] | `node --import tsx --test` (package.json:13) [확인] | `tools/run-tests.sh --fetch-servlet-api` 전체 컴파일·클래스·공유 계약·배포 가드 |
| 빌드 | 없음 (JS 그대로 실행) | `tsc` (package.json:10) [확인] | bat/sh 안의 `javac` 직접 호출 [확인] |
| 배포 | 로컬 Windows, PowerShell 래퍼 + Windows 예약 작업 (package.json:19-31, ADR-007) [확인] | Docker Compose 또는 pm2 (docker-compose.yml, ecosystem.config.cjs) [확인] | `deploy_server.bat` → SSH+tar → 학교 서버 `server_deploy.sh` [확인] |
| CI | `.github/workflows/ci.yml` 코어·워크스페이스 검증 | 구인윤 CI에서 Discord 타입·테스트 | 제브리스 포크의 CI에서 Java·배포 가드 검증 |
| 비밀값 | DPAPI(CurrentUser) + Windows Credential Manager (v1-founder-portal.ps1:45,54; src/windows-credential-vault.mjs) [확인] | Discord 설정은 환경 변수, Google 토큰은 `data/google-oauth.enc` (`services/calendar/google-token-store.ts`) | `config.properties` + 환경변수 우선, 서버는 `/etc/jebris/*.env` (AppConfig.java:32; README.md:53) [확인] |

---

## 1. 원칙

| # | 원칙 | 판단 기준으로 쓰는 법 |
|---|---|---|
| P1 | **범용·표준 도구 우선** | 언어 표준 라이브러리 → 플랫폼 공식 SDK → 널리 쓰이는 오픈소스 순서로 고른다. 새 프레임워크는 표준으로 안 될 때만 쓴다. |
| P2 | **운영 인력이 적다** | 사람 1~2명과 AI 도구가 유지보수한다. 움직이는 부품(프로세스, DB, 빌드 체계) 수를 늘리는 선택은 이유가 분명해야 한다. |
| P3 | **추가 비용 0원** | 유료 API, 유료 호스팅, 유료 라이선스는 별도 승인 전까지 쓰지 않는다 (AGENTS.md, ADR-010 "Paid budget remains 0 KRW") [확인]. |
| P4 | **이전 가능성 유지** | 데이터는 표준 형식(SQL, JSON)으로, 계약은 HTTP+JSON Schema로 둔다. 특정 공급자 SDK는 어댑터 뒤에 숨긴다. |
| P5 | **최신 LTS** | 런타임은 LTS 계열을 쓰고, 지원 종료 6개월 전에 올린다. 지원 기간 자체는 [미확인]이므로 올릴 때 벤더 공지를 확인한다. |
| P6 | **AI는 규칙으로 안 될 때만** | [결정] D8, ARCHITECTURE.md §7. 기술 선택에서도 "AI 호출이 늘어나는 구조"는 감점 요인이다. |
| P7 | **실패를 정직하게** | 테스트·검증 명령은 사람이 아니라 스크립트가 판정한다. 검증 수단이 없는 저장소는 그것 자체를 위험으로 기록한다. |

---

## 2. 구인윤 백엔드 (`career-on-codex`)

### 2.1 런타임: Node.js 22, ESM
- **문제/필요**: 로컬 Windows에서 도는 회사 운영 서버, CLI 스크립트, 테스트를 하나의 런타임으로 돌려야 한다.
- **고려한 대안**: Python, Deno/Bun, Java.
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: (1) `node:sqlite`, `node:test`, `node:http`, `node:crypto`가 내장이라 외부 의존성 0을 유지할 수 있다 [확인: package-lock.json에 루트 외 패키지 없음], (2) 이설도 Node 22라 통합 후 런타임이 하나다 [확인: iseol Dockerfile:1], (3) `engines.node >=22.13.0`로 하한이 이미 고정돼 있다 [확인: package.json:6-7].
- **트레이드오프·리스크**: `node:sqlite`는 Node 22에서 실험적 API로 분류된 것으로 알고 있다 [미확인: 사용 중인 v22.23.2에서의 안정성 등급 재확인 필요]. 상한 버전 고정이 없어 Node 24로 올리면 동작이 바뀔 수 있다.
- **재검토 조건**: Node 22 지원 종료 공지 6개월 전 [미확인: 날짜], 또는 `node:sqlite` API가 호환 깨짐 변경을 할 때. 다음 LTS로 올릴 때 `npm run verify` 전체 통과를 조건으로 한다 [제안].

### 2.2 언어: TypeScript 없이 JavaScript `.mjs`
- **문제/필요**: 빌드 단계 없이 바로 실행·검사 가능한 코드.
- **고려한 대안**: TypeScript(tsc 빌드), JSDoc + `// @ts-check`.
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 빌드 산출물이 없어서 "실행되는 코드 = 저장소 코드"이고, `verify-project.mjs`가 `node --check`로 모든 `.mjs`를 문법 검사한 뒤 정적 import 그래프의 누락·순환을 0으로 강제한다 [확인: scripts/verify-project.mjs:8-30]. 외부 의존성 0 원칙과 맞는다.
- **트레이드오프·리스크**: 타입 검사가 없다. 계약(후보·기회·승인)의 필드 오타를 컴파일 단계에서 못 잡는다. 이 위험은 JSON Schema 계약 테스트(§7.4)로 줄인다.
- **재검토 조건**: 계약 필드 불일치 결함이 반복되면 JSDoc 타입 + `tsc --noEmit --checkJs`를 dev 전용으로 도입하는 안을 검토 [제안]. 이 경우에도 runtime 의존성 0은 유지한다.

### 2.3 웹 서버: 프레임워크 없이 `node:http`
- **문제/필요**: 창업자 포털, 범위 제한 API, 직원 UI를 loopback에서 서빙.
- **고려한 대안**: Express, Fastify, Hono.
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 외부 의존성 0, 공급망 공격면 없음. 포털은 loopback 전용이다 [확인: architecture/README.md §6 "Local-only loopback services"; ADR-009 §1].
- **트레이드오프·리스크**: 라우팅·본문 크기 제한·에러 처리를 직접 구현해야 한다. architecture/README.md §9는 `server.mjs`가 로컬 모듈 30개를 import하는 중앙 결합을 기록한다 [확인]. Discord·제브리스·플러그인이 붙으면 외부 노출 API가 생기므로 loopback 전제가 깨진다.
- **재검토 조건**: (1) loopback 밖으로 API를 노출해야 할 때(제브리스가 학교 서버에서 호출하는 경우), (2) 라우트 수가 늘어 직접 구현한 라우팅이 결함 원인이 될 때. 그때도 먼저 "작은 내부 라우터 모듈 + 표준 `Request/Response`" 정리를 시도하고, 프레임워크 도입은 별도 ADR로 [제안].

### 2.4 저장소: SQLite (`node:sqlite`)
- **문제/필요**: 업무 원장, 아카데미, 감사, 공고 revision을 트랜잭션으로 저장하고 백업·복구·마이그레이션해야 한다.
- **고려한 대안**: PostgreSQL, 파일(JSON) 저장, Oracle 공유(제브리스).
- **선택 이유**: architecture/README.md §6 "Single SQLite staging database" [확인]. 단일 파일이라 로컬 우선(ADR-009)과 백업·복구 리허설(`src/backup.mjs`, `src/recovery.mjs`가 `node:sqlite` 사용)에 맞다 [확인]. 업무 DB ERD는 테이블 111개, 외래키 116개다 (`node scripts/generate-erd.mjs`). 준비 요청·결정은 별도 준비 DB를 사용하며 같은 작업 공간의 WorkStore로 연결할 수 있다 (`src/api-v1/preparation-source.mjs`, `src/decision-ledger.mjs`). Postgres 대비 근거는 §7.3에 통합 결정으로 정리.
- **트레이드오프·리스크**: 쓰기는 단일 writer다. 통합 후 백엔드·Discord 봇·플러그인이 모두 같은 원장을 쓰므로, **DB 파일을 직접 여는 프로세스는 백엔드 하나**로 제한해야 한다 (ARCHITECTURE.md §2 "다른 실행 단위는 API로 읽고 쓴다") [확인]. 대부분의 테이블이 JSON `data` 열에 도메인 값을 담는다 [확인: erd/career-on.md:6] → 열 단위 제약·인덱스가 약하다.
- **재검토 조건**: §7.3 참조.

### 2.5 테스트: `node:test` + 자체 검증 스크립트
- **문제/필요**: 의존성 없이 단위·통합 테스트, 그리고 구조 검사(문법·import 순환).
- **고려한 대안**: Jest, Vitest, Mocha.
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 내장 러너라 의존성 0 유지. `npm run verify` = 문법 검사 + 아키텍처 검사 + `node --test` [확인: package.json:15]. 기준선: 633개 중 621 통과, 실패 0, skip 12, 약 41초 [기록: HANDOVER.md(program):32].
- **트레이드오프·리스크**: 커버리지 리포트, 스냅샷, 병렬 격리 같은 편의 기능이 적다. `.gitignore`에 `coverage/`는 있으나 [확인] 커버리지 명령은 package.json에 없다 [확인].
- **재검토 조건**: 커버리지 측정이 필요해지면 먼저 Node 내장 `--experimental-test-coverage`를 시도 [제안, 미확인: 22.x에서의 플래그 상태]. 외부 러너는 도입하지 않는다.

### 2.6 프런트엔드(창업자 포털): 순수 HTML/CSS/JS
- **현황**: `web/`에 `.html/.css/.js/.mjs`가 직접 있다 (예: web/company.html, web/command.js) [확인]. 번들러·프레임워크 없음 [확인: 의존성 0].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 사용자 1명(창업자)의 관리 콘솔이라 빌드 체계 비용이 이득보다 크다.
- **트레이드오프**: 화면이 늘면 상태 관리가 흩어진다.
- **재검토 조건**: 학생·팀원용 화면을 구인윤에서 직접 만들게 될 때. 다만 학생 화면은 제브리스가 담당하는 것이 [결정] D1이므로, 구인윤 UI 프레임워크 도입 가능성은 낮다.

### 2.7 운영: PowerShell 래퍼 + Windows 예약 작업
- **현황**: `company:*`, `v1:authority:*` 스크립트가 `powershell.exe -File scripts/*.ps1`로 실행된다 [확인: package.json:19-31]. 자동 회사 사이클은 Windows 예약 작업 `GUINYOON-V1-AutoCompany` 1개, 5분 간격, AC 전원 필요, 누락 사이클 재실행 없음 [확인: ADR-007].
- **문제/필요**: 창업자 PC에서 비밀값을 OS에 맡기고, 백그라운드 포털·예약 실행을 관리.
- **고려한 대안**: Node 단독 데몬, pm2, Docker, cron(WSL).
- **선택 이유**: ADR-002/007/011에 맥락이 기록돼 있다 [확인]: 수면·시계 역행 감지에 `QueryUnbiasedInterruptTime`을 써야 하고(ADR-002), 예약 실행은 "누락 재실행 없음, 겹침 무시, 4분 제한"이 필요했다(ADR-007).
- **트레이드오프·리스크**: Windows 전용이다. 통합 백엔드를 학교 Linux 서버로 옮기려면 이 층을 다시 써야 한다. ADR-009는 학교 서버를 아직 승인된 런타임으로 보지 않는다 [확인].
- **재검토 조건**: 백엔드를 상시 가동 서버로 옮기기로 결정할 때. 그때는 systemd 또는 컨테이너(이설의 Docker 경험 재사용)로 이전 [제안].

### 2.8 비밀값: Windows DPAPI + Credential Manager
- **현황**: 포털 관리자 비밀은 `ProtectedData.Protect/Unprotect(... CurrentUser)`로 봉인 [확인: scripts/v1-founder-portal.ps1:45,54]. 작업자 토큰은 `pwsh`를 자식 프로세스로 띄워 Windows Credential Manager에 `GUINYOON/principal/<id>`로 저장 [확인: src/windows-credential-vault.mjs:6-15]. Windows가 아니면 즉시 실패 [확인: 같은 파일:12]. AI Hub 키는 "Windows 사용자 계정 암호화 저장" [기록: GUINYOON/HANDOVER.md §4].
- **고려한 대안**: `.env` 평문, OS 키체인 npm 모듈(keytar 등), 클라우드 비밀 관리자.
- **선택 이유**: 문서화된 이유는 ADR-008("current-user DPAPI worker roster ... must not be placed in source code") [확인]. 추가 의존성과 비용 없이 사용자 계정에 묶인 암호화를 쓴다.
- **트레이드오프·리스크**: Windows·사용자 계정에 묶여 다른 PC·Linux로 옮길 수 없다(의도된 성질). 백업에서 복원할 수 없으므로 재발급 절차가 필요하다. Discord 봇 토큰·GitHub 토큰은 이설 쪽에서 `.env`라 **통합 후 비밀 저장 방식이 두 가지**가 된다.
- **재검토 조건**: 백엔드가 Linux로 이동할 때 → 제브리스 서버처럼 root 전용 `*.env` + systemd `EnvironmentFile` [제안]. `apps/discord`는 당장 `.env` 유지, Windows 로컬 실행 시에는 DPAPI 래퍼 재사용 검토 [제안].

### 2.9 로컬 모델: Qwen2.5 GGUF + llama.cpp 컨테이너
- **현황**: `qwen2.5-0.5b-instruct-q4_k_m`, `qwen2.5-1.5b-instruct-q4_k_m`(license Apache-2.0) [확인: src/offline-model.mjs:9-10,22-23]. 이미지 `ghcr.io/ggml-org/llama.cpp`를 sha256 digest로 고정 [확인: :13]. Docker Desktop Linux 엔진에서 `--network none --read-only --cap-drop ALL --memory ... --user 65534` 로 실행, `--temp 0 --seed 42` [확인: :28,93].
- **문제/필요**: AI Hub 장애·한도 소진 대체, 민감 데이터의 로컬 처리 (ARCHITECTURE.md §4.1 "로컬 모델") [확인].
- **고려한 대안**: Ollama, LM Studio, 호스트에 llama.cpp 직접 설치, 더 큰 모델.
- **선택 이유**: 문서화된 근거는 docs/DEV-v1-local-model-evaluation-2026-11-28.md 등 (이 문서 작성 중 본문은 읽지 않음 [미확인]). 코드에서 보이는 이유: digest 고정 + 네트워크 차단 컨테이너로 공급망·유출 위험을 줄인다 [확인: :93].
- **트레이드오프·리스크**: 0.5B/1.5B는 추출·요약 품질이 낮을 가능성이 크다 [미확인: 품질 평가 결과 재확인 필요]. Docker Desktop + Windows 의존.
- **재검토 조건**: AI Hub가 막혔을 때 실제로 이 경로가 업무를 대신했는지 측정한 뒤. 쓰이지 않으면 유지비만 드는 경로이므로 동결 대상 [제안].

---

## 3. 이설 (`iseol-bot` → `career-on/apps/discord`)

### 3.1 언어·빌드: TypeScript (strict) + `tsc` + `tsx`
- **현황**: `strict`, `noUncheckedIndexedAccess`, `module: Node16`, `target: ES2022`, `src → dist` [확인: tsconfig.json:3-12]. 개발은 `node --watch --import tsx`, 운영은 `tsc` 산출물 `dist/index.js` [확인: package.json:7,10-11]. devDependency `typescript ^7.0.2`, `tsx ^4.20.0`, `@types/node ^24.0.0` [확인: package.json:32-36].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: discord.js·googleapis·Octokit의 API 표면이 크고 타입 정의가 이를 보호한다. 이미 strict로 정리돼 있고 `npx tsc --noEmit` 종료 0 [기록: HANDOVER.md(program):33].
- **트레이드오프·리스크**: `typescript ^7.0.2`는 캐럿 범위라 lockfile 없이 설치하면 마이너가 바뀐다. TypeScript 7 계열의 동작 차이는 [미확인]. `@types/node ^24`인데 런타임은 Node 22라 타입이 런타임보다 앞선다 [확인: 두 값 불일치] → Node 24 전용 API를 써도 컴파일이 통과할 수 있다.
- **재검토 조건**: `@types/node`를 런타임 메이저(22)에 맞추는 것을 통합 작업(P0)에 포함 [제안]. TypeScript는 `apps/discord`에만 둔다 (§7.2).

### 3.2 Discord: discord.js
- **현황**: `discord.js ^14.26.2` [확인: package.json:25]. Slash Command 글로벌 등록, 봇 권한 목록 [확인: README.md:124-148].
- **고려한 대안**: Discord HTTP API 직접 호출(`fetch`), Eris, 웹훅만 사용.
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: Gateway(WebSocket) 연결·재연결·샤딩·rate limit 처리를 직접 짜는 것은 소규모 팀에 비효율적이다(P2). 가장 널리 쓰이는 라이브러리다(P1) [미확인: 생태계 점유율 수치].
- **트레이드오프·리스크**: 메이저 업데이트 시 API 변경. 봇 토큰 유출 시 서버 관리 권한(Manage Channels/Webhooks 등) 노출 [확인: README.md:128-139의 권장 권한 범위].
- **재검토 조건**: discord.js 메이저 버전 변경 시, 또는 봇 기능이 "알림만"으로 줄어들면 웹훅 전용으로 축소. [결정] D6은 봇+웹훅 둘 다 유지.

### 3.3 음성·음악 의존성 (통합본 반영)
- D4에 따라 통합 `apps/discord/package.json`에서 `@discordjs/voice`, `play-dl`, `libsodium-wrappers`를 제외했다. 이미지 기능의 `sharp`는 유지한다.

### 3.4 입력 검증: zod
- **현황**: `zod ^4.5.4` [확인: package.json:30]. Gemini 리뷰 결과를 `reviewResultSchema`로 검증 [확인: gemini-review-provider.ts:2].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 모델·외부 API 출력을 신뢰하지 않는다는 원칙(ARCHITECTURE.md §8)을 TypeScript 안에서 구현하는 표준적 방법.
- **트레이드오프**: 백엔드(JS, 의존성 0)와 검증 수단이 달라진다. 계약 원본을 zod로 두면 백엔드가 못 쓴다.
- **재검토 조건**: 계약 원본은 **JSON Schema**(§7.4)로 둔다. `apps/discord`의 zod 스키마는 JSON Schema와 같은 fixture로 테스트하거나 JSON Schema에서 생성 [제안].

### 3.5 Google Calendar: googleapis
- **현황**: `googleapis ^176.0.0` [확인: package.json:26]. OAuth refresh token은 `google-oauth.enc`에 암호화한다. `google-oauth.json`은 일회성 이전 입력이다 (`google-token-store.ts`).
- **고려한 대안**: Calendar REST를 `fetch`로 직접 호출, ICS 구독(읽기 전용).
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: OAuth 갱신 흐름을 공식 SDK가 처리한다.
- **트레이드오프·리스크**: googleapis는 패키지가 크다 [미확인: 설치 크기]. refresh token이 볼륨 안 평문 파일이다.
- **재검토 조건**: 통합 후 Google 캘린더는 **백엔드(팀 마감)** 담당 [확인: ARCHITECTURE.md §4.2]. 백엔드는 의존성 0이므로 (a) 캘린더 호출만 `apps/discord`(또는 별도 워크스페이스)에 남기고 백엔드는 이벤트만 발행, (b) 백엔드에서 REST를 `fetch`로 직접 호출 중 택1 [제안]. 읽기 전용이면 ICS 구독(ARCHITECTURE.md §5)이 가장 단순하다.

### 3.6 GitHub: `@octokit/rest` + 웹훅 서버
- **현황**: `@octokit/rest ^22.0.1` [확인: package.json:23], `new Octokit({ auth: token })` [확인: github-automation-source.ts:20]. 웹훅 수신은 `node:http` 자체 서버 [확인: webhook-server.ts:1], `GITHUB_WEBHOOK_SECRET` 선택값 [확인: config.ts:41]. Docker HEALTHCHECK가 `/healthz` 호출 [확인: Dockerfile:32-33].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: GitHub 공식 SDK(P1).
- **트레이드오프·리스크**: 개인 토큰(`GITHUB_TOKEN`) 1개가 필수값이다 [확인: config.ts:31] → 권한 범위가 넓을 가능성 [미확인: 실제 토큰 scope].
- **재검토 조건**: 활동 기록이 백엔드로 이동할 때 [결정 D5] → 백엔드에서 Octokit을 쓰지 않고 REST `fetch` + 웹훅 서명 검증(`node:crypto` HMAC)으로 충분한지 평가 [제안]. 여러 저장소를 다루면 개인 토큰 대신 GitHub App(설치 단위 권한) 검토 [제안].

### 3.7 AI 코드 리뷰: Gemini (`@google/genai`)
- **현황**: `@google/genai ^2.19.0` [확인: package.json:22], 기본 모델 문자열 `"gemini-3.7-flash"` [확인: gemini-review-provider.ts:35], `GEMINI_API_KEY`는 선택값 [확인: config.ts:40].
- **선택 이유**: 원래 선택 이유 기록 없음.
- **트레이드오프·리스크**: 유료 과금 가능성 [미확인: 사용 중인 요금제]. 학교 AI Hub와 별개의 두 번째 외부 LLM 공급자다.
- **재검토 조건**: 통합 후 "AI 리뷰는 기본 꺼짐, 테스트·lint는 자동" [확인: ARCHITECTURE.md §4.2]. 켜야 할 때는 공급자 어댑터 뒤로 옮기고 flash-next와 비교 평가 후 하나만 남기는 것을 기본안으로 [제안].

### 3.8 정적 분석 러너 (대상 저장소에 설치되는 GitHub Actions)
- **현황**: 이설이 팀 저장소에 `.github/workflows/iseol-code-review.yml`을 설치 [확인: review-workflow.ts:1], `actions/checkout@v5`, `actions/upload-artifact@v4` 사용 [확인: :34,52]. self-hosted 러너 도구로 `knip`, `dependency-cruiser`, `semgrep` 설치 [확인: scripts/setup-review-runner-tools.sh:28,43].
- **선택 이유**: README "GitHub Actions 기반 무료 정적분석 Code Review" [확인: README.md:29] → 비용 0원(P3)이 문서화된 이유.
- **트레이드오프·리스크**: 이설 저장소에는 원래 CI가 없었고, S0-08에서 `.github/workflows/ci.yml`을 추가했다. self-hosted 러너는 대상 저장소의 코드를 실행하므로 격리가 필요하다 [미확인: 러너 격리 상태, docs/operations/iseol-review-runner.md 미열람].
- **재검토 조건**: 통합 저장소에 CI를 만들 때 같은 도구 세트를 재사용할지 결정 (§8.3).

### 3.9 Figma·Notion: REST 직접 호출
- **현황**: Figma `https://api.figma.com` [확인: figma.ts:1], Notion `https://api.notion.com`, `Notion-Version 2026-03-11` [확인: notion.ts:1-2]. SDK 없이 `fetch` 사용. `FIGMA_TOKEN`, `NOTION_TOKEN` 둘 다 **필수값** [확인: config.ts:32-33].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 쓰는 엔드포인트가 적어 SDK 없이 충분하다 → 의존성 0인 백엔드로 옮기기 쉽다.
- **트레이드오프·리스크**: 선택 기능인데 필수 설정이라, Figma·Notion을 안 쓰는 팀도 토큰 없이는 봇이 시작되지 않는다 [확인: `required(...)`]. 이 때문에 테스트 9개가 토큰 부재로 실패한 것과 같은 계열 문제(설정 필수 범위 과다)가 있다 [기록: HANDOVER.md(program):33 "모두 DISCORD_TOKEN 환경변수가 필요합니다"].
- **재검토 조건**: 통합 시 Figma는 백엔드 기록 모듈로 이동 [확인: ARCHITECTURE.md §4.2]. Figma·Notion 토큰은 optional로 바꾸고 기능 단위로 비활성화 [제안].

### 3.10 설정: dotenv
- **현황**: `dotenv ^17.4.2` [확인: package.json:24], Docker Compose는 `env_file: .env` [확인: docker-compose.yml:8-9].
- **재검토 조건**: Node 22는 `--env-file` 플래그를 내장하고 있다 [미확인: 22.13+에서의 정확한 동작]. 통합 시 의존성 하나를 줄일 수 있는지 평가 [제안].

### 3.11 저장: `data/*.json` 파일
- **현황**: 프로젝트·작업·스크럼·투표·피드 상태를 `data/` 아래 JSON 파일로 저장 [확인: projects.ts:42, project-task.ts:30, daily-scrum.ts:7, contest-votes.ts:36 등]. 원자적 교체(`rename`)는 일부(calendar-state.ts:1)에서만 보인다 [확인: grep 결과 기준].
- **선택 이유**: 원래 선택 이유 기록 없음.
- **트레이드오프·리스크**: 동시 쓰기·부분 쓰기에 약하다. 통합 원칙 "데이터 원본은 하나" [확인: ARCHITECTURE.md §2]와 충돌한다.
- **재검토 조건**: **통합 시 바꾼다** [확인: ARCHITECTURE.md §2 "Discord 봇 — 자체 원장 없음. 길드·채널 설정과 Discord↔백엔드 사용자 연결 정도만 보유"]. 프로젝트·업무·스크럼은 백엔드 SQLite로 옮기고 API로 접근. 남는 봇 설정도 1회 마이그레이션 스크립트로 이전 [제안].

### 3.12 배포: Docker Compose / pm2
- **현황**: 멀티 스테이지 Dockerfile, `npm ci --omit=dev`, 비루트 `USER node`, HEALTHCHECK [확인: Dockerfile:1-35]. Compose는 named volume `iseol-data`, `restart: unless-stopped`, `init: true` [확인: docker-compose.yml]. pm2 대안 설정: `max_memory_restart: 512M`, 지수 backoff 재시작 [확인: ecosystem.config.cjs:8-11].
- **선택 이유**: README "호스트에 Node.js를 별도로 설치하지 않아도 됩니다" [확인: README.md:50] — 설치 단순화가 문서화된 이유.
- **트레이드오프·리스크**: 운영 봇이 지금 Docker/pm2 중 어디서 도는지 [미확인] (HANDOVER.md(program) B3). Dockerfile이 저장소 루트 기준이라, 워크스페이스로 옮기면 빌드 컨텍스트·lockfile 경로가 바뀐다.
- **재검토 조건**: `apps/discord`로 옮길 때 Dockerfile을 루트 lockfile + `npm ci -w apps/discord` 방식으로 다시 쓴다 [제안]. 배포 수단은 둘 중 하나로 줄인다(P2) — 기본안 Docker Compose [제안].

---

## 4. 제브리스 (`jebris`, 별도 저장소 유지)

### 4.1 Java 17 + Jakarta Servlet/JSP + Tomcat 10.1
- **현황**: web-app 6.0 (Jakarta EE 네임스페이스) [확인: web.xml:2-5], JSP·정적 파일 UTF-8 강제 [확인: web.xml:14-36], 세션 120분 [확인: :38-40]. `--release 17` [확인: start_jebris.bat:85]. Eclipse 프로젝트 파일(`.classpath`의 Tomcat v10.1 런타임) [확인]. 학교 서버: Java 17, Tomcat 10.1 `/opt/tomcat`, systemd [확인: README.md:47].
- **고려한 대안**: Spring Boot, Node 통합.
- **선택 이유**: 원래 선택 이유 기록 없음. README가 기술을 "Java · JSP/Servlet · JDBC · Oracle Database"로 명시하고 Eclipse로 여는 절차를 안내한다 [확인: README.md:4,29-37] → 학교 수업 환경과 맞춘 것으로 **보이나** 기록은 없다 [미확인].
- **유지할 이유**: [결정] D1/D7 — 제브리스는 메인 제품이고 별도 저장소로 유지하며 확장(manifest+HTTP)으로 기능을 붙인다. 프레임워크 교체는 통합 범위가 아니다. 학교 서버가 이미 이 스택으로 구성돼 있다.
- **트레이드오프·리스크**: Spring 같은 DI·테스트 지원이 없어 테스트 체계를 직접 세워야 한다(§8.1). 제브리스 `.claude/skills/README.md`가 Kotlin/Spring 규칙을 안내하는 불일치가 있다 [기록: HANDOVER.md(program):44].
- **재검토 조건**: 학교 서버 스택이 바뀌거나, Servlet 직접 구현이 확장 라우터·인증 토큰 처리에서 결함 원인이 반복될 때.

### 4.2 DB: Oracle 11g XE + ojdbc6
- 현재 소스 DDL은 기본 3개와 알림·관심·브리핑 6개를 포함한다 (sql/02_schema.sql, sql/03_notification_inbox.sql, sql/04_interest_briefing.sql).
- **현황**: `ORACLE_HOME=...\11.2.0\server` [확인: start_jebris.bat:23], `ojdbc6.jar`를 Oracle 설치 폴더에서 복사 [확인: :27,35], 서버는 Docker의 `oracle-xe`(11) [확인: README.md:47]. 기본 MEMBER/SCHEDULE/CHAT_LOG와 기본 시퀀스 3개 [확인: sql/02_schema.sql:15-55]. `02_schema.sql`은 재실행 시 테이블을 DROP한다 [확인: :7-12].
- **선택 이유**: 원래 선택 이유 기록 없음 (README 문구로 보아 수업 요구사항일 가능성 [미확인]).
- **트레이드오프·리스크**: 11g는 오래된 릴리스다 [미확인: 벤더 지원 종료 일자]. `ojdbc6`는 Java 6 대상 드라이버명이다 → Java 17에서 동작은 확인됐으나 [기록: 웹앱 실행 기록은 README 기준] 최신 드라이버 대비 보안 패치 여부 [미확인]. 드라이버가 Git에 없고 로컬 설치에 의존해 CI 재현이 어렵다 (HANDOVER.md(program) B6). 스키마 마이그레이션 도구 없이 DROP/CREATE 스크립트뿐이라 운영 데이터 보존 변경이 어렵다.
- **재검토 조건**: (1) 서버 Oracle 버전 변경 시 드라이버를 같은 메이저의 `ojdbc8/11`로 [제안], (2) 개인 데이터 테이블이 늘어날 때 버전 번호가 붙은 증분 SQL(`sql/03_*.sql`, 되돌리기 스크립트 포함)로 전환 [제안]. DB 엔진 교체는 통합 범위 밖.

### 4.3 HTTP·JSON: JDK 표준 `HttpClient` + 자체 `Json` 유틸
- **현황**: `java.net.http.HttpClient`, connect timeout 10초 [확인: JebService.java:5,26-28], 자체 `jebris.util.Json` [확인: :16]. JSON 라이브러리(Jackson/Gson) 사용 없음 [확인: grep 결과 0건].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 빌드 도구가 없는 상태에서 외부 jar를 늘리지 않는 가장 단순한 방법.
- **트레이드오프**: 자체 JSON 파서는 경계 사례(유니코드 이스케이프, 큰 숫자) 테스트가 필요하다 [미확인: 현재 테스트 없음]. 확장 API 응답이 복잡해지면 부담이 커진다.
- **재검토 조건**: 빌드 도구 도입(§8.1)과 함께 JSON 라이브러리 도입 여부를 결정. 계약 fixture로 자체 파서를 먼저 검증 [제안].

### 4.4 비밀번호: PBKDF2
- **현황**: `pbkdf2$반복횟수$salt$hash` 형식 [확인: PasswordUtil.java:12], `SecretKeyFactory` 사용 [확인: :9].
- **평가**: 표준 라이브러리만으로 적절한 선택. 반복 횟수 값은 [미확인]. 재검토 조건: 반복 횟수가 현재 권고치보다 낮으면 로그인 시 재해시 [제안].

### 4.5 브라우저: 순수 JS + Web Speech API + MediaPipe
- **현황**: 음성 인식 `window.SpeechRecognition || webkitSpeechRecognition` [확인: jarvis.js:289], 마이크 `getUserMedia` [확인: clap.js:56-60], MediaPipe `@mediapipe/tasks-vision@0.10.14`를 jsDelivr CDN에서 로드, 모델 파일은 storage.googleapis.com [확인: vision.js:13-16]. 영상은 브라우저 안에서만 처리 [확인: vision.js:4 주석].
- **선택 이유**: 원래 선택 이유 기록 없음. 유지할 이유: 서버 비용 0, 영상이 서버로 가지 않음(개인정보).
- **트레이드오프·리스크**: Web Speech API는 Chrome 계열 의존이고 브라우저 내부 구현이 음성을 외부로 보낼 수 있다 [미확인: 사용 브라우저의 처리 위치]. 마이크는 localhost 또는 HTTPS에서만 동작 [확인: README.md:43]. CDN 의존이라 학교망 차단 시 비전 기능 정지.
- **재검토 조건**: 공개 배포(HTTPS 도메인) 시점에 MediaPipe 파일을 자체 호스팅할지 결정 [제안].

### 4.6 빌드·배포: bat + `javac` 직접 + SSH/tar
- **현황**: 로컬은 `start_jebris.bat`이 `javac`→`robocopy`로 Tomcat에 배포 [확인: start_jebris.bat:84-99]. JDK를 `%USERPROFILE%\.jdks\ms-17.0.16`, `corretto-21.0.10`, `openjdk-24.0.2` 순으로 찾는다 [확인: :43-45]. 서버 배포는 `tar | ssh`로 업로드 후 `server_deploy.sh`를 sudo로 실행 [확인: deploy_server.bat:23,30], 업로드 전에 `tools/deploy-guard.sh`가 깨끗한 트리와 승인된 upstream 기준을 검사한다. 서버 스크립트는 `config.properties`의 키·DB 비밀번호를 비우고 환경변수로 주입 [확인: server_deploy.sh:19-21].
- **선택 이유**: 원래 선택 이유 기록 없음. README에 "이클립스 없이 원클릭" 목적이 적혀 있다 [확인: README.md:17-19].
- **트레이드오프·리스크**: 재현 가능한 빌드가 아니다(로컬 JDK 경로·Oracle 설치에 의존). 배포 가드와 CI는 구분된다. 운영 Tomcat·Oracle 실환경 검수는 별도다.
- **재검토 조건**: §8.1 [제안] 참조. 배포 가드와 별도로 테스트 결과를 확인한다. 운영 배포는 매번 창업자 승인 [확인: HANDOVER.md(program) §6].

### 4.7 설정·비밀: `config.properties` + 환경변수 우선
- **현황**: 같은 이름의 환경변수가 있으면 우선 (예: `JEB_APIKEY`) [확인: config.properties.example:4, AppConfig.java:32]. 예시 파일에 DB 비밀번호 기본값 `jebris/jebris` [확인: config.properties.example:10-11]. `config.properties`, `local.bat`, `*.jar`는 `.gitignore` [확인].
- **평가**: 12-factor식 환경변수 우선은 유지한다. 서버의 `/etc/jebris/*.env`(root만 읽기)는 적절 [확인: README.md:53].
- **재검토 조건**: 확장 토큰(`extension-token`, ARCHITECTURE.md §6)이 생기면 같은 방식으로 `/etc/jebris/*.env`에 둔다 [제안].

---

## 5. AI 공급자

| 공급자/모델 | 사용처 | 근거 | 상태 |
|---|---|---|---|
| **flash-next** (학교 AI Hub, OpenAI Chat Completions 호환) | 제브리스 대화·일정 추출 | JebService.java:20,32,36-59, `enable_thinking:false` :44, base URL config.properties.example:17-18 [확인] | 제브리스에서 사용 중. 구인윤 제품 라우팅은 미구현 [기록: GUINYOON/HANDOVER.md §2] |
| **supertonic** (AI Hub TTS, OpenAI Audio Speech 호환) | 제브리스 음성 응답 mp3 | JebService.java:21,33,62-72 [확인] | 사용 중 |
| **embeddinggemma-2** (AI Hub) | 없음 | 하루 1,000회 한도 기록 [기록: GUINYOON/HANDOVER.md §4]. 세 저장소 코드에서 사용처 없음 [확인: grep 0건] | 미사용 |
| **Gemini** (`@google/genai`) | 이설 PR 리뷰 | gemini-review-provider.ts:1,35 [확인] | 선택 기능 |
| **로컬 Qwen2.5 0.5B/1.5B** (llama.cpp 컨테이너) | 구인윤 오프라인 대체 | src/offline-model.mjs [확인] | 파일럿 |
| **ChatGPT Plus 수동 전달 / Codex / Claude** | 구인윤 직원 공급자 | ADR-010 [확인] | GPT 수동만 허용, Codex·Claude 자동 실행은 차단 |

### 5.1 flash-next를 기본 LLM으로
- **문제/필요**: 비용 0원으로 대화·추출·요약.
- **고려한 대안**: OpenAI/Anthropic 유료 API, Gemini, 로컬 모델.
- **선택 이유**: "flash-next는 실사용 기본 후보이며 자체 LLM 개발은 필수 전제에서 제외" [기록: GUINYOON/HANDOVER.md §4]. 하루 10,000크레딧 무료 한도 [기록: 같은 곳]. 합성 3건 평가: HTTP 200, 0.8~1.6초, 약 8.33크레딧, 한 문장 인용 요청에 두 문장 반환 오류 1건 [기록: docs/DEV-v1-ai-hub-evaluation-2026-12-01.md].
- **트레이드오프·리스크**: 학교 측 업무 이용 허가·데이터 처리 조건 미확인, 키 만료 2026-12-31 [기록: HANDOVER.md(program) B4]. 키 최대 10개는 계정 한도를 공유한다 [기록: GUINYOON/HANDOVER.md §4]. 제브리스는 모든 메시지마다 호출한다 [기록: HANDOVER.md(program):42] → 한도 소진 위험. `response_format/json_schema` 지원 여부 [미확인].
- **재검토 조건**: (1) 학교 허가 불가 또는 키 갱신 불가 → 로컬 모델 또는 유료 API(별도 비용 승인) 검토, (2) 실제 업무 평가에서 형식·인용 검증 실패율이 높을 때. OpenAI 호환 인터페이스이므로 **공급자 어댑터가 base URL·model만 바꾸게** 유지한다(P4) [제안].

### 5.2 supertonic (TTS)
- **선택 이유**: 원래 선택 이유 기록 없음. 같은 AI Hub 키로 쓸 수 있고 하루 600초 무료 [기록: GUINYOON/HANDOVER.md §4; README.md:118 "TTS 600초"].
- **리스크**: 600초/일은 아침 브리핑 몇 회 분량이다 [미확인: 실사용 분량]. 2,000자 초과 텍스트는 잘린다 [확인: JebService.java:63].
- **재검토 조건**: 한도 초과가 반복되면 브라우저 `speechSynthesis` 대체 경로 [제안].

### 5.3 embeddinggemma-2
- **결정 상태**: 쓰지 않는다. "embedding은 키워드 대비 실제 검색 개선을 보인 경우" 사용 [기록: GUINYOON/HANDOVER.md §4].
- **재검토 조건**: 지식·RAG(ARCHITECTURE.md §4.1)에서 SQLite FTS 키워드 검색 대비 개선을 측정한 뒤 [제안]. 그 전에 벡터 DB를 들이지 않는다.

### 5.4 공급자 정책 공통
- AI 사용 여부의 기준은 [결정] D8 / ARCHITECTURE.md §7. 기술적으로는 (1) 공급자별 SDK를 코어에 두지 않고 어댑터 한 곳에, (2) 캐시 키 = source revision + task intent + rules version + model config, (3) 재시도 상한 + circuit breaker [확인: ARCHITECTURE.md §7].
- **Gemini와 flash-next 이중화는 기본적으로 하지 않는다** [제안]. 공급자가 둘이면 평가·비용·비밀값 관리가 두 배다(P2).

---

## 6. 외부 연동 요약

| 연동 | 현재 위치 | 방식 | 통합 후 위치 | 비고 |
|---|---|---|---|---|
| Discord | 이설 | discord.js (Gateway) + 웹훅 | `apps/discord` (봇), 백엔드 (웹훅 발신) | [결정] D6 |
| Google Calendar | 이설 | googleapis + OAuth | 백엔드 (팀 마감) | 백엔드 의존성 0과 충돌 → §3.5 [제안] |
| GitHub | 이설 | Octokit + 웹훅 수신 | 백엔드 기록 모듈, Discord 표시는 봇 | §3.6 |
| Figma | 이설 | REST `fetch` | 백엔드 기록 모듈 | §3.9 |
| Notion | 이설 | REST `fetch` | 백엔드 원장 + 봇 UI | §3.9 |
| 공고 출처 | 이설 `contests.ts`, 구인윤 `official-opportunity-discovery.mjs` | `fetch` | 백엔드 수집 모듈 | [확인: ARCHITECTURE.md §4.2] |
| AI Hub | 제브리스 | JDK HttpClient | 제브리스 + 백엔드 어댑터 | §5.1 |

---

## 7. 통합 수준 결정

### 7.1 npm workspaces로 이설을 구인윤 저장소에 합침
- **문제/필요**: 이설과 구인윤이 같은 공고·프로젝트 데이터를 다루는데 저장소가 달라 계약 변경이 두 곳에서 따로 움직인다.
- **고려한 대안**: (a) 저장소 분리 유지 + HTTP 계약, (b) 이설 코드를 백엔드 `src/`에 섞음, (c) 같은 저장소의 별도 워크스페이스(npm workspaces), (d) pnpm/Turborepo/Nx 모노레포.
- **선택 이유**: [결정] D2 "이설을 구인윤 저장소로 통합, 실행은 백엔드와 `apps/discord` 두 개". (c)는 npm 내장이라 추가 도구가 없고(P1, P2), 코어의 의존성 0을 워크스페이스 경계로 지킬 수 있다. (d)는 이 규모에 과하다.
- **트레이드오프·리스크**: 현재 루트 package.json에 `workspaces` 필드가 아직 없다 [확인: package.json 전체]. 루트 `npm install` 한 번으로 discord.js 등이 루트 `node_modules`에 호이스팅되므로, **코어 코드가 실수로 `discord.js`를 import해도 동작해 버린다**.
- **방지책** [제안]: (1) `verify-project.mjs`의 import 검사에 "`src/`는 bare specifier 중 `node:` 외 금지" 규칙 추가, (2) 루트 `package.json`의 `dependencies`는 계속 비움, (3) 루트 lockfile 하나로 `npm ci`.
- **재검토 조건**: 워크스페이스가 3개를 넘고 빌드 순서 의존이 생길 때 (그 전에는 도구 추가 안 함).

### 7.2 TypeScript는 `apps/discord`에만, 코어는 JS 유지
- **문제/필요**: 이설은 TS strict, 구인윤은 JS. 한 저장소에서 언어 정책을 하나로 할지.
- **고려한 대안**: (a) 전부 TS로, (b) 전부 JS로 (이설을 JS로 되돌림), (c) 경계별 혼용.
- **선택 이유** [제안, 아직 ADR 없음]: (c). 코어를 TS로 바꾸면 빌드 단계·dev 의존성이 생겨 "실행 코드 = 저장소 코드"와 의존성 0이 깨진다. 이설을 JS로 되돌리면 discord.js 타입 보호를 잃고 이미 통과하는 `tsc --noEmit`을 버린다. 두 실행 단위는 HTTP로만 대화하므로 언어가 달라도 경계 비용이 작다.
- **트레이드오프·리스크**: 공유 타입이 없다 → 계약은 JSON Schema(§7.4)를 원본으로, TS 타입은 그 스키마에서 생성하거나 fixture 테스트로 맞춘다. `apps/discord`가 코어 모듈을 직접 import하지 않게 한다(HTTP 경계).
- **재검토 조건**: 코어 계약 필드 불일치 결함이 반복되면 §2.2의 `checkJs` 안 검토.

### 7.3 SQLite 단일 DB vs PostgreSQL
| 기준 | SQLite (현재) | PostgreSQL |
|---|---|---|
| 의존성 | 내장 `node:sqlite` [확인] | `pg` 드라이버 npm 필요 → 코어 의존성 0 깨짐 |
| 운영 | 파일 1개, 별도 서버 없음 | DB 서버 운영·백업·업그레이드 필요 |
| 동시 쓰기 | 단일 writer | 다중 writer |
| 원격 접근 | 불가(파일) → API로만 | 네트워크 접근 가능 |
| 백업·복구 | 기존 `backup/recovery` 모듈 [확인] | 새로 구축 |
| 비용 | 0 | 자체 호스팅 0 / 관리형은 유료 |

- **선택**: SQLite 유지 [확인: 현재 구조] + **DB 파일을 여는 프로세스는 백엔드 하나** [확인: ARCHITECTURE.md §2 원칙에서 도출].
- **리스크**: Discord 봇·제브리스·플러그인 요청이 모두 백엔드 한 프로세스로 몰린다. 긴 동기 트랜잭션이 전체를 막을 수 있다.
- **재검토 조건** (하나라도 해당하면 Postgres 이전 ADR 작성) [제안]: (1) 백엔드를 2개 이상 프로세스로 수평 확장해야 할 때, (2) 측정된 쓰기 대기·`SQLITE_BUSY`가 사용자 체감 지연을 만들 때, (3) 백엔드가 학교 서버 등 공유 서버로 가고 다른 서비스가 같은 DB를 직접 읽어야 할 때. 이전 가능성을 위해 지금부터 SQL은 표준 문법 위주로, SQLite 전용 기능 사용은 모듈 한 곳에 모은다 [제안].

### 7.4 HTTP + JSON Schema 계약
- **문제/필요**: Java(제브리스), TS(봇), JS(백엔드) 세 언어가 같은 데이터를 주고받는다.
- **고려한 대안**: gRPC/Protobuf, OpenAPI 전체 명세, GraphQL, 공유 DB.
- **선택 이유**: 계약 원본은 `career-on/contracts/v1/`에 JSON Schema, 모든 계약에 `schemaVersion`, 각 저장소 테스트가 같은 fixture 사용 [확인: ARCHITECTURE.md §3 — 목표 설계, 디렉터리는 아직 없음]. JSON Schema는 세 언어 모두 읽을 수 있는 표준이다(P1, P4). gRPC는 Servlet·브라우저에서 비용이 크고, 공유 DB는 "개인정보는 제브리스에만" 원칙과 충돌한다.
- **트레이드오프·리스크**: 백엔드는 의존성 0이라 JSON Schema 검증기(ajv 등)를 쓸 수 없다 → (a) 스키마에서 쓰는 키워드를 좁은 부분집합으로 제한하고 자체 검증기 작성, (b) 검증기는 테스트(dev)에서만 쓰고 런타임은 손으로 쓴 검증 함수 + 스키마 fixture 대조 테스트 중 택1 [제안]. 엔드포인트 목록은 OpenAPI 3.1(JSON Schema 호환)로 `contracts/v1/openapi.json`에 두는 것을 검토 [제안].
- **재검토 조건**: 계약 수가 많아지고 수작업 검증 함수 유지비가 커질 때.

### 7.5 제브리스 확장 manifest
- **문제/필요**: 제브리스 본체를 고치지 않고 기능(공고·개발기록·팀·포트폴리오·캘린더)을 붙인다.
- **고려한 대안**: 제브리스 코드에 직접 구현, Java 플러그인 jar, MCP 직접 사용.
- **선택 이유**: [결정] D7. manifest 필드(`id, version, schemaVersion, keywords, intents, permissions, endpoint, auth, outputs, ai, timeoutMs`)와 "확장 장애는 해당 기능만 실패" 규칙 [확인: ARCHITECTURE.md §6]. 키워드 라우팅은 AI 0회 [확인: 같은 곳] → D8과 맞는다. 같은 manifest에서 MCP 도구 정의 생성을 목표로 한다 [확인: 같은 곳].
- **트레이드오프·리스크**: 제브리스(Java)에 manifest 로더·HTTP 호출·timeout·권한 검사를 새로 구현해야 한다. manifest 스키마도 §7.4 계약에 포함돼야 한다 [제안].
- **재검토 조건**: 확장이 5개(초기 목록)를 넘고 키워드 충돌이 생길 때 라우팅 우선순위 규칙을 계약에 추가.

### 7.6 문서: Markdown + Mermaid, ADR
- **현황**: 아키텍처 다이어그램은 Mermaid 소스로 둔다 [확인: ARCHITECTURE.md §1, architecture/README.md §10, erd/career-on.md]. ERD는 `scripts/generate-erd.mjs`로 실제 스키마에서 생성하고 손으로 고치지 않는다 [확인: erd/career-on.md:3-4]. ADR 템플릿 존재 [확인: architecture/ADR-TEMPLATE.md].
- **선택 이유**: architecture/README.md가 C4, arc42를 참고 문헌으로 든다 [확인: §References]. Mermaid는 GitHub에서 바로 렌더링되고 텍스트라 diff가 된다(P1, P4).
- **리스크**: program/README.md와 HANDOVER가 가리키는 **ADR-012~014, WORKFLOW.md, feature-list.json, PROGRESS.md가 아직 없다** [확인: docs/architecture, docs/program 목록]. 문서 간 링크가 깨진 상태다.
- **재검토 조건**: 없음(유지). 누락 문서 작성은 S0 작업 [제안].

### 7.7 커밋 규칙: Conventional Commits
- **현황**: 구인윤 최근 커밋 `feat:`, `fix:`, `docs:` [확인: git log], 이설 `feat:`, `test:`, `chore:`, `docs:` [확인: git log]. 제브리스는 최근 1개가 머지 커밋이라 판단 불가 [확인]. 강제 도구(commitlint, hook)는 없다 [확인: 의존성 목록].
- **선택 이유**: 원래 선택 이유 기록 없음. 두 저장소가 이미 같은 형식을 쓰므로 통합 시 그대로 표준으로 삼는다.
- **트레이드오프**: 강제 수단이 없으면 흐트러진다. commitlint는 npm 의존성 추가 → 루트 dev 전용이면 허용 가능 여부 판단 필요 [제안]. 또는 CI에서 정규식 1줄로 검사 [제안, 의존성 0].
- **재검토 조건**: 릴리스 노트 자동 생성이 필요해질 때 scope 규칙(`feat(discord):`, `feat(core):`)을 추가.

### 7.8 비밀값 저장 방식 통합
| 실행 단위 | 현재 | 통합 후 [제안] |
|---|---|---|
| 백엔드 (Windows 로컬) | DPAPI + Credential Manager [확인] | 유지 |
| 백엔드 (Linux 서버로 이전 시) | 해당 없음 | root 전용 `*.env` + systemd, 제브리스와 같은 방식 |
| `apps/discord` | 환경 변수와 암호화한 `data/google-oauth.enc` | `.env` 유지, Google refresh token은 백엔드로 이동 |
| 제브리스 | `config.properties` / `/etc/jebris/*.env` [확인] | 유지, 확장 토큰 추가 |
| 공통 금지 | Git, 모델 프롬프트에 비밀값 금지 [확인: AGENTS.md, ARCHITECTURE.md §8] | 유지 |

---

## 8. 알려진 공백 (Known gaps)

### 8.1 제브리스: 스크립트 기반 빌드와 테스트 [확인]
현재: JDBC 드라이버는 배포 환경에서 준비한다. `tools/run-tests.sh --fetch-servlet-api`가 고정 Servlet API로 전체 소스를 컴파일하고 Java 테스트 클래스, 공유 계약, 배포 가드를 검증한다. Tomcat·Oracle 실화면 확인은 남아 있다.

| 안 | 장점 | 단점 | 적합 조건 |
|---|---|---|---|
| **A. Maven** (`pom.xml`, `war` 패키징) [제안] | Java 웹앱의 사실상 표준 디렉터리(`src/main/java`, `src/main/webapp`, `src/test/java`)를 **제브리스가 이미 따르고 있다** [확인: 폴더 구조]. Eclipse가 바로 임포트. ojdbc를 Maven Central 좌표로 받을 수 있다 [미확인: 버전·라이선스 조건]. JUnit 5 + Surefire 표준 | XML 장황. 학교 서버에 Maven 설치 필요 [미확인] 또는 Maven Wrapper 사용. 학생 팀원 학습 비용 | 팀원이 IDE 중심으로 일하고, CI에서 재현 빌드가 필요할 때 |
| **B. Gradle** (Kotlin/Groovy DSL) [제안] | 빠른 증분 빌드, 짧은 설정 | 빌드 스크립트가 코드라 자유도가 높아 일관성 관리 필요. 데몬·캐시 개념 학습. 이 규모에서 장점이 작다 | 멀티 모듈·커스텀 빌드 로직이 많을 때 |
| **C. bat 유지 + JUnit Platform Console Launcher** [제안] | 기존 원클릭 흐름 그대로. `junit-platform-console-standalone` jar 1개로 `java -jar ... --scan-class-path` 실행 | 의존성 버전 관리 수동, jar를 Git 밖에서 받아야 함(.gitignore `*.jar`) [확인]. CI 스크립트를 bat·sh 두 벌 유지 | 당장 테스트만 돌리고 빌드 체계 변경은 미룰 때 |

**권고** [제안]: 단기(P0)에 **C**로 기존 `OpportunityBriefTest`를 JUnit 5로 옮겨 실패가 종료 코드로 나오게 하고, 계약 fixture 테스트(§7.4)를 붙인다. 중기에 **A(Maven + Maven Wrapper)** 로 전환해 `mvn -q verify`를 제브리스 검증 명령으로 삼는다. 근거: 이미 Maven 표준 디렉터리 구조라 이동 비용이 가장 낮고, Gradle 대비 학생 팀원에게 설명할 개념이 적다. 결정은 저장소 소유자(yeondon125) 동의가 필요하다 (HANDOVER.md(program) B2).
**DB가 필요한 테스트**: Oracle XE를 CI에서 띄울지, DAO를 인터페이스 뒤로 빼고 순수 로직만 CI에서 테스트할지 결정 필요 [미확인 → B6]. 기본안은 후자 [제안].

### 8.2 GitHub Actions [확인]
- 구인윤 `.github/workflows/ci.yml`은 Node 22에서 `npm ci --ignore-scripts`, `npm run verify`, Discord 타입·테스트, 작업 목록 검사를 실행한다.
- 제브리스 포크 `.github/workflows/ci.yml`은 Java 컴파일·테스트와 배포 가드를 돌린다. 실제 Tomcat·Oracle 연결과 공유 계약 fixture 제공 여부는 실행별로 확인한다.

### 8.3 기타 공백
| ID | 공백 | 근거 | 제안 |
|---|---|---|---|
| G1 | 통합 Discord의 Node 타입·런타임 일치 | `apps/discord/package.json`, `.github/workflows/ci.yml` | Node 22와 `@types/node ^22`를 함께 유지한다. |
| G2 | 이설 Figma·Notion 토큰이 필수값 | config.ts:32-33 [확인] | optional + 기능별 비활성 [제안] |
| G3 | 이설 상태가 JSON 파일 | §3.11 [확인] | 백엔드 SQLite로 이전 [제안] |
| G4 | 제브리스 배포 가드 적용 | `tools/deploy-guard.sh`, `tools/test-deploy-guard.sh` | 깨끗한 작업 트리와 upstream/main 포함 여부를 검사한다. |
| G5 | Oracle 11g XE / ojdbc6 노후 | start_jebris.bat:23,27 [확인], 지원 상태 [미확인] | 서버 DB 업그레이드 시 드라이버 동반 교체 [제안] |
| G6 | 통합 ADR·WORKFLOW·feature-list 유지 | `docs/architecture`, `docs/program` | 구현과 문서의 변경을 함께 검수한다. |
| G7 | 백엔드 운영층이 Windows 전용 | windows-credential-vault.mjs:12, package.json:19-31 [확인] | 서버 이전 결정 전까지 유지, 이전 시 ADR [제안] |
| G8 | 제브리스 `.claude/skills` 안내가 실제 스택과 다름 | HANDOVER.md(program):44 [기록] | 실제 Java Servlet 기준으로 정정 [제안] |
| G9 | 백엔드 의존성 0과 Google Calendar/GitHub SDK의 충돌 | §3.5, §3.6 | REST 직접 호출 또는 어댑터 워크스페이스 [제안] |
| G10 | 이설 Gemini와 AI Hub 이중 공급자 | §3.7, §5 | 평가 후 하나로 [제안] |

---


### 8.4 S0-19 Discord dependency security review (2026-12-03)

[Observed] Isolated branch `feat/S0-19-discord-dependencies`, originally based on `origin/develop` `6b48d74`, rebased to `c4dd542`. Only the root lockfile changes dependency resolution; manifests, application code, tests and root `src/` dependencies are unchanged. `npm ci --ignore-scripts` installed into this worktree without lifecycle scripts. No credentials, personal data, live bot, provider API, deployment or production migration was used. npm metadata/download/audit used `https://registry.npmjs.org`.

The baseline `npm audit --workspace apps/discord --json` reported **12 dependency findings: 6 moderate, 5 high, 1 critical**. These are package findings, including inherited findings, not 12 demonstrated application exploits. `npm explain <package> --workspace apps/discord --json` and the installed package source were examined. In the paths below, `nm/` means root `node_modules/`; only gaxios has an additional vulnerable nested copy.

| Package / baseline installed location | Installed dependency path from apps/discord | Actual application impact and decision |
|---|---|---|
| brace-expansion 2.1.4, `nm/brace-expansion` (high) | googleapis → googleapis-common → nested gaxios → rimraf → glob → minimatch → brace-expansion | Nested brace input can exhaust CPU/stack. No application glob/brace input call identified in the reviewed calendar/OAuth path. Compatible defense-in-depth patch to 2.1.8. |
| cross-spawn 7.0.6, `nm/cross-spawn` (critical) | same chain through glob → foreground-child → cross-spawn | Advisory concerns Windows batch-file spawning with crafted arguments. Application child-process calls use Node APIs; no reachable cross-spawn/batch invocation identified from calendar/OAuth. Compatible patch to 7.1.2. |
| gaxios 7.1.3, `nm/googleapis-common/node_modules/gaxios` (moderate) | googleapis 176.0.0 → googleapis-common 8.0.3 → gaxios 7.1.3 | Calendar/OAuth HTTP client is used; inherited finding is from rimraf, not a demonstrated HTTP-client flaw. Retained exact parent pin. Separate root gaxios 7.3.1 is not the vulnerable node. |
| glob 10.5.0, `nm/glob` (moderate) | nested gaxios → rimraf 5.0.10 → glob | AbortSignal cancellation bypass can continue filesystem traversal. No application traversal or glob CLI call identified. Retained transitive range; patch is outside glob 10.x. |
| googleapis-common 8.0.3, `nm/googleapis-common` (moderate) | googleapis 176.0.0 → googleapis-common | Inherited gaxios/rimraf/glob finding. Latest compatible 8.x still pins gaxios 7.1.3. Retained; no forced parent-major upgrade. |
| minimatch 9.0.9, `nm/minimatch` (moderate) | glob 10.5.0 → minimatch | Glob-parts amplification and escape mismatch. No application-controlled glob pattern or escape call identified. Retained; patched major is outside glob's ^9.0.4 range. |
| qs 6.16.0, `nm/qs` (moderate) | googleapis-common → qs | Advisory requires comma-format stringify with an own non-callable toString. Installed `build/src/apirequest.js` uses arrayFormat repeat; http2 has default/custom serialization. Exact exploit not demonstrated; compatible patch to 6.17.1 avoids carrying the defect. |
| rimraf 5.0.10, `nm/rimraf` (moderate) | nested gaxios 7.1.3 → rimraf | Installed production dependency; inherited glob/minimatch finding. Literal rimraf import/call search in gaxios `build/{cjs,esm}/src` found none. No reachable call identified in reviewed application code; this is not proof of universal unreachability. Retained. |
| sharp 0.35.3, `nm/sharp` (high) | direct ^0.35.3 | github-user.ts `renderGitHubGrass` rasterizes internally generated SVG from contribution data; arbitrary uploaded HEIF/SVG decode is not exposed here. Native librsvg still participates in the existing SVG path. Patch 0.35.6 plus matching binaries/libvips 1.3.5. |
| undici 6.28.0, `nm/undici` (high) | discord.js / @discordjs/rest → undici | Network client reachable through Discord. Audit includes TLS validation/renegotiation, content-encoding and WebSocket/EventSource DoS; specific optional WebSocket/EventSource APIs are not directly used by our code. Compatible patch to 6.29.1. |
| ws 8.21.3, `nm/ws` (high) | discord.js → @discordjs/ws → ws; @google/genai → ws | Discord gateway is an active WebSocket path; unbounded automatic pong responses can exhaust memory. Compatible patch to 8.23.1. Live gateway traffic was not tested. |
| zod 4.5.4, `nm/zod` (high) | direct ^4.5.4 | External preparation-preview and review schemas use zod. Oversized constrained collections may exhaust memory during validation. Compatible patch to 4.6.7; production exploitability was not demonstrated. |

[Observed] Targeted official npm command: `npm update brace-expansion cross-spawn gaxios glob googleapis-common minimatch qs rimraf sharp undici ws zod --workspace apps/discord --package-lock-only --ignore-scripts --registry=https://registry.npmjs.org`. npm selected compatible versions without manifest changes, overrides or `audit fix --force`. The only additional JS change is semver 7.8.5 → 7.8.6, required by sharp 0.35.6's ^7.8.6 dependency. Other updated entries are sharp's platform binaries/libvips. No new direct dependency was introduced.

[Observed] Post-update audit: **5 moderate, 0 high, 0 critical**. Remaining names: gaxios, glob, googleapis-common, minimatch, rimraf. These remain installed production dependencies. Their reachability assessment above is limited to the examined source and current call paths. No advisory suppression or severity downgrade is used. Official npm metadata shows gaxios 7.1.4+ removes rimraf, but the compatible googleapis-common 8.x line pins 7.1.3. [Founder confirmed 2026-12-04] retain those five findings for this scoped patch; revisit when compatible parent metadata changes, before exposing filesystem-pattern/batch operations, or if a reachable use is found. A parent-major upgrade, package override or SDK replacement needs separate compatibility review.

Sources: npm audit advisory links [brace CPU](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr), [brace recursion](https://github.com/advisories/GHSA-qhr7-859c-m2p7), [brace comma recursion](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p), [Windows injection](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [glob cancellation](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), [minimatch amplification](https://github.com/advisories/GHSA-g3hv-75wg-m249), [minimatch escape](https://github.com/advisories/GHSA-c859-jr93-m5j4), [qs stringify](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw), [sharp libheif](https://github.com/advisories/GHSA-rgj7-g3m4-5g8c), [sharp librsvg](https://github.com/advisories/GHSA-wq5f-xc86-pv6w), [undici TLS](https://github.com/advisories/GHSA-2m5v-pch6-74hx), [ws pong](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), [zod collections](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Full local audit JSON retains the other undici advisory records.

Compatibility and licenses: observed Node v22.23.2 / win32-x64. Changed JS engines accept Node 22: sharp >=20.9, undici >=18.17, ws >=10, qs >=0.6, cross-spawn >=8, semver >=10; zod/brace-expansion declare no engine restriction. sharp is Apache-2.0; zod/undici/ws/cross-spawn/brace-expansion MIT; qs BSD-3-Clause; semver ISC. Matching @img sharp packages retain Apache-2.0 and platform-specific LGPL-3.0-or-later/MIT notices; libvips packages are LGPL-3.0-or-later. Package notices remain required on redistribution. Most sharp binaries require >=20.9; optional win32-ia32 requires ^20.9 and is not validated on Node 22. This run verifies Windows x64 only.

Native smoke: the following command, run from the repository root, used one synthetic contribution day, no network or file output. Passed PNG format, width 30, height 138, 218 bytes, sharp 0.35.6, libvips 8.18.8. This checks the actual application's generated-SVG renderer on Windows x64; HEIF, malformed exploit files, Linux/other binaries and production deployment remain unverified.

```powershell
node --import tsx --input-type=module -e "import {renderGitHubGrass} from './apps/discord/src/services/github-user.ts'; import sharp from 'sharp'; const image=await renderGitHubGrass({totalContributions:1,totalCommitContributions:1,weeks:[{contributionDays:[{date:'2026-12-03',contributionCount:1,contributionLevel:'FIRST_QUARTILE',weekday:4}]}]}); const metadata=await sharp(image).metadata(); if(metadata.format!=='png'||metadata.width!==30||metadata.height!==138)throw new Error(JSON.stringify(metadata)); console.log(JSON.stringify({format:metadata.format,width:metadata.width,height:metadata.height,bytes:image.length,sharp:sharp.versions.sharp,vips:sharp.versions.vips}));"
```

Validation on c4dd542: npm ci --ignore-scripts, typecheck:discord, test:discord and verify exited 0. Discord 283/283; root 993 tests / 981 pass / 0 fail / 12 skip; MCP 24/24; CLI 34/34. An earlier patched Discord run had one Windows EBUSY temporary-directory cleanup after-hook failure in ux-time-flows; isolated repeat 10/10 and final complete 283/283 passed without code/test changes. Final audit exited 1 for five retained moderate findings. node scripts/check-feature-list.mjs and git diff --check exited 0.

Rollback: revert this S0-19 commit and run `npm ci --ignore-scripts` from the restored lockfile in the isolated environment. This restores the original vulnerabilities; do not treat rollback as remediation. No schema, runtime data or deployment changed. Independent review completed and the founder approved develop push on 2026-12-04.

---

## 9. 재검토 트리거 요약

| 트리거 | 다시 볼 결정 |
|---|---|
| Node 22 지원 종료 6개월 전 [미확인: 날짜] | §2.1 런타임, §8.2 CI 버전 |
| `node:sqlite` 호환 깨짐 변경 | §2.1, §2.4 |
| 백엔드 다중 프로세스 필요 / `SQLITE_BUSY` 측정 / 공유 서버 이전 | §7.3 Postgres |
| 백엔드 API를 loopback 밖으로 노출 | §2.3 웹 서버, §2.8 비밀값, §2.7 운영 |
| AI Hub 키 만료(2026-12-31) 또는 학교 허가 불가 | §5.1 |
| 계약 필드 불일치 결함 반복 | §2.2, §7.2, §7.4 |
| 제브리스 저장소 쓰기 권한 확보 | §8.1 빌드 도구 |
| discord.js 메이저 변경 | §3.2 |
| 워크스페이스 3개 초과 | §7.1 |

---

## 부록: 이 문서가 읽은 파일

- `career-on-codex`: package.json, package-lock.json(루트 항목), .gitignore, README.md(앞부분), docs/program/{README,ARCHITECTURE,HANDOVER}.md, docs/program/erd/career-on.md(앞부분), docs/architecture/README.md, ADR-001·002·003·006·007·008·009·010·011(앞부분), docs/DEV-v1-ai-hub-evaluation-2026-12-01.md(앞부분), docs/DEV-v1-calendar-integration-2026-11-30.md(앞부분), scripts/verify-project.mjs(앞부분), scripts/v1-founder-portal.ps1(grep), src/windows-credential-vault.mjs, src/offline-model.mjs(grep), src/store.mjs·server.mjs(grep), git log
- `iseol-bot`: package.json, tsconfig.json, Dockerfile, docker-compose.yml, ecosystem.config.cjs, README.md(앞부분), .gitignore, src/config.ts(grep), src/services/{figma,notion}.ts(앞부분), review/gemini-review-provider.ts·review-workflow.ts(grep), webhook-server.ts(grep), scripts/setup-review-runner-tools.sh(grep), git log
- `jebris`: README.md, start_jebris.bat, deploy_server.bat, setup_db.bat, tools/server_deploy.sh, sql/02_schema.sql, web.xml, config.properties.example, .gitignore, .classpath, JebService.java, OpportunityBriefTest.java(앞부분), PasswordUtil.java·AppConfig.java(grep), webapp/js/*.js(grep), git log
- `GUINYOON/HANDOVER.md` §1~5
- 읽지 않음: docs/DEV-v1-local-model-evaluation-2026-11-28.md 본문, iseol docs/operations/iseol-review-runner.md, 제브리스 AssistantService.java, 각 저장소 테스트 재실행 (모두 이 문서에서 [미확인] 또는 [기록]으로 표시)