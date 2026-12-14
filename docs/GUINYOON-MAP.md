# GUINYOON 프로젝트 안내

처음 저장소에 온 사람이 **제품이 무엇인지, 각 프로그램이 어디서 실행되는지, 공고가 어떻게 처리되는지, 어떤 문서를 믿어야 하는지** 빠르게 파악하는 시작 문서다.

> **한 줄 설명:** GUINYOON은 공고·팀 프로젝트·업무·일정·검토 기록을 관리하는 회사 운영 워크스페이스다. Discord의 이설/구인윤 봇은 이 워크스페이스에 연결되는 두 개의 별도 실행 프로그램이다.

## 1. 제품 전체와 이 저장소의 경계

프로그램 전체는 **두 제품**으로 정의돼 있다. ① 제브리스는 워크스페이스가 꺼져도 동작하는 학생 개인 비서다. ② 워크스페이스는 창업자가 직접 쓰는 구인윤·이설·Portfolio Studio 도구 묶음이다. 공통 비전은 `docs/program/PLAN.md`에 있다.

이 저장소는 주로 두 번째 제품 중 **구인윤 백엔드/포털과 이설·구인윤 Discord 실행 코드**를 포함한다. Portfolio Studio는 개인정보 때문에 별도 로컬 저장소에 있고, 제브리스도 별도 앱/저장소다. 문서상 연결 설계가 있다고 해서 실제 운영 연동이 완성됐다는 뜻은 아니다.

현재 저장소는 `career-on` 저장소이며, GitHub에서 `career-on`이라고 부르는 코드와 사용자가 GUINYOON이라고 부르는 운영 도구가 함께 있다. 예전 문서에는 두 이름이 섞여 있으므로 제품 이름과 저장소 이름을 구분한다.

| 프로그램 | 뜻 | 코드 위치 |
|---|---|---|
| **구인윤** | 회사 운영 백엔드·창업자 포털과 구인윤 역할 Discord 서비스 | 이 저장소의 `src/`, `web/`, `apps/discord/src/guinyoon.ts` |
| **이설 (Iseol)** | 공고 수집·Discord 공고 알림/목록·프로젝트/공모전 명령과 이설 역할 작업 | 이 저장소의 `apps/discord/src/index.ts` |
| **Portfolio Studio** | 실제 경험·증빙으로 이력서와 포트폴리오를 만드는 웹 앱 | 별도 비공개 로컬 저장소 (`portfolio-studio`) |
| **제브리스 (Jebris)** | 일정·대화·알림 등을 제공하는 학생 개인 비서 | 별도 `jebris` 저장소 |

두 봇은 두 개의 Discord 애플리케이션/프로세스다. 이설 프로세스는 공고 수집기이면서 공모전·프로젝트 워크플로 조정자와 이설 역할 작업자를 포함한다. 구인윤 프로세스는 구인윤 역할의 별도 작업자다. 둘을 하나의 봇 이름이나 하나의 프로세스로 취급하지 않는다.

이설 프로세스는 공통 `config.ts`의 `DISCORD_TOKEN`을 사용한다. 두 봇은 같은 코드 패키지를 공유하지만 서로 다른 토큰, 프로세스 설정, 역할 작업자 자격을 사용한다. Discord 권한과 계정 연결도 실제 운영 설정에서 따로 확인해야 한다.

## 2. 시스템 그림

```mermaid
flowchart LR
  Sources[공식 공고 사이트 · 허용된 수집처 · 설정된 Gmail] --> Iseol[이설 Discord 프로세스<br/>apps/discord/src/index.ts]
  Owner[창업자] --> Discord[Discord 명령 · 버튼 · 프로젝트 방]
  Discord --> Iseol
  Iseol --> Store[프로젝트별 SQLite 원장 · 산출물]
  Iseol --> IseolWorker[이설 역할 작업자]
  Iseol --> Router[역할 작업 조정/라우팅]
  Router --> Guinyoon[구인윤 Discord 프로세스<br/>apps/discord/src/guinyoon.ts]
  Iseol --> Backend[GUINYOON 백엔드<br/>src/server.mjs]
  Portal[창업자 포털 · web/] --> Backend
  Backend -. 계획된 계약 연결 .-> Studio[Portfolio Studio<br/>별도 로컬 저장소]
  Jebris[제브리스<br/>별도 제품/저장소] -. 명령 카탈로그 기반 연동 설계 .-> Backend
  Iseol --> Output[Discord 결과 · 검토 가능한 초안]
  Guinyoon --> Output
```

그림은 코드 경계를 보여 주며 모든 외부 연결이 현재 운영에서 활성이라는 뜻은 아니다. 설정이 꺼져 있거나 자격증명·승인·운영 검증이 없는 기능은 실행되지 않는다.

## 3. 공고부터 프로젝트까지

1. 이설 프로세스는 `contest-feed`에 등록된 수집처를 주기적으로 확인한다. Gmail 수집은 별도 설정이 있을 때만 돈다. 수집·메일 인입 구현은 `apps/discord/src/services/contest-feed.ts`, `gmail-contest-intake.ts`에 있다.
2. 후보를 기존 공고 원장에 대조하고 Discord 공고 목록/알림으로 표시한다. 수집 실패·부분 성공을 “새 공고 없음”으로 바꾸지 않는 것이 원칙이다.
3. 사용자가 Discord의 공고/기획 동작을 시작하면 durable project workflow에 project ID, source, version, stage, 작업 lease, 산출물 digest를 저장한다. 핵심 저장소와 단계 전이는 `apps/discord/src/services/project-workflow.ts`, 단계 실행은 `project-workflow-worker.ts`다.
4. 독립 조사·초안, 상대 봇의 검토·수정, 최종 통합은 `project-workflow-planning.ts`가 조정한다. 이설/구인윤 요청은 역할 라우터와 각 프로세스의 인증된 작업자로 나뉠 수 있다.
5. 상태·산출물은 Discord 프로젝트 공간과 제어 카드에 게시된다. “초안”, “오너 검토 대기”, “공식 접수”는 다른 상태다.
6. 프로젝트 계획 승인, 개발 승인, GitHub 쓰기, Gmail 최종 전달, 공식 포털 제출은 각각 별도 게이트다. 계획을 만들었다는 이유로 다음 단계가 승인된 것은 아니다.

실제 공고마다 공식 원문·정정·양식·마감·자격·분량 제한을 확인한다. 못 확인한 항목은 미확인으로 남기며, 이 문서 자체는 특정 공모전의 최신 상태를 보증하지 않는다.

## 4. 코드 탐색 지도

| 보고 싶은 것 | 시작 파일/폴더 | 무엇을 찾나 |
|---|---|---|
| 백엔드 시작과 API | `src/server.mjs`, `src/api-v1/` | HTTP 서버, 인증된 `/v1` API |
| 회사/프로젝트/업무 도메인 | `src/` | 데이터 원장, 상태 전이, 권한 정책 |
| 창업자 웹 화면 | `web/` | 포털·회사 화면·일정·메신저 UI |
| Discord 두 봇 실행 진입점 | `apps/discord/src/index.ts`, `apps/discord/src/guinyoon.ts` | 이벤트 핸들러, 시작 시 켜지는 서비스와 작업자 |
| Discord 명령 | `apps/discord/src/commands/` | slash command 및 버튼 라우팅 진입 |
| Discord 비즈니스 로직 | `apps/discord/src/services/` | 공고, 이메일, workflow, GitHub, 일정, Discord 표현 |
| 봇 설정 | `apps/discord/src/config.ts`, `apps/discord/.env.example` (있는 경우) | 환경변수 이름·기본값. 실제 `.env` 값을 문서나 로그에 복사하지 않는다 |
| 봇 프로세스 운영 설정 | `apps/discord/ecosystem*.cjs`, `apps/discord/Dockerfile*` | PM2/Docker의 프로세스 정의. 운영 활성 여부는 서버에서 별도 확인 |
| 서비스 간 계약 | `contracts/v1/` | 앱 간 API/event 데이터 모양과 공유 fixture |
| CLI·MCP·브라우저 확장 | `apps/cli/`, `apps/mcp/`, `apps/browser-extension/`, `apps/vscode/` | 백엔드 기능을 다른 입구에서 호출하는 클라이언트. 각 앱 README와 feature-list에서 활성 범위를 확인 |
| 검증·개발 도구 | `scripts/`, 루트 `package.json` | 저장소 구조 검사, 전체 테스트, feature-list 상태 검사 등 |
| 통합 프로그램 결정·설계 | `docs/program/` | 아키텍처, 요구사항, API, 계획, 진행 기록, 상태 원장 |
| Portfolio Studio 연결 설계 | `docs/program/PORTFOLIO-STUDIO.md` | 별도 저장소·데이터 경계와 단계별 연결 계획 |

### 저장 데이터의 경계

“GUINYOON 전체가 DB 하나를 공유한다”고 가정하면 안 된다. 백엔드의 회사 운영 원장과 Discord 앱의 작업 원장은 별도다. 예를 들어 프로젝트 워크플로는 `PROJECT_WORKFLOW_DATABASE`(기본 `data/project-workflows.sqlite`), Codex 작업은 `CODEX_JOBS_DATABASE`(기본 `data/codex-jobs.sqlite`) 설정을 사용한다. 각 프로세스가 같은 원장을 공유하는지, 어느 서버의 경로를 쓰는지는 환경 설정과 배포 구성을 읽어 확인한다. 운영 SQLite를 문서화하거나 복사하지 않는다.

`apps/discord`는 루트 npm workspace다. 저장소 루트에서 실행하는 대표 명령은 다음과 같다.

| 명령 | 하는 일 | 주의 |
|---|---|---|
| `npm run start` | GUINYOON 백엔드 서버 (`src/server.mjs`) | 환경에 따라 API를 실제로 연다 |
| `npm run dev --workspace apps/discord` | 이설 개발 프로세스 (`src/index.ts`) | Discord 로그인·수집 polling 등 외부 효과가 발생할 수 있다 |
| `npm run start:guinyoon --workspace apps/discord` | 구인윤 개발 프로세스 (`src/guinyoon.ts`) | 별도 Discord 토큰과 작업자 설정이 필요하다 |
| `npm run register --workspace apps/discord` / `npm run register:guinyoon --workspace apps/discord` | 각 앱의 Discord 명령 등록 | Discord 외부 상태를 바꾸므로 검증용으로 실행하지 않는다 |
| `npm run test:discord` / `npm run typecheck:discord` | Discord workspace 검사 | 테스트는 합성 데이터로 수행한다 |

운영 봇은 PM2 설정 파일로 프로세스를 분리한다. 개발 명령을 운영 서버에서 실행하지 말고, 운영 활성 상태는 PM2·설정·로그를 별도로 확인한다.

## 5. 어떤 문서가 현재 사실을 말하나

문서가 서로 다르면 아래 순서로 확인한다.

1. **현재 코드와 테스트** — 실제 구현 여부와 허용/거부 동작
2. **`docs/program/feature-list.json`** — 기능의 상태·완료 조건. `done`에는 검증 evidence가 있어야 한다.
3. **`docs/program/PROGRESS.md`** — 가장 최근 세션의 실제 검증·운영 확인/미확인 사실
4. **`docs/program/HANDOVER.md`** — 창업자 결정과 인수인계 기록. 갱신일과 후속 결정으로 대체됐는지 확인한다.
5. **`docs/program/ARCHITECTURE.md`, `FLOWS.md`, `API.md` 등** — 전체 의도와 계약. 일부는 목표 설계 또는 예전 파일 경로를 포함할 수 있으므로 현행 코드와 대조한다.

이 안내를 작성한 2026-12-14 기준 루트 README의 인수인계 스냅샷은 2026-12-01, `HANDOVER.md` 상단 갱신일은 2026-12-03이다. 두 문서에 당시의 오래된 작업 경로·담당 분담이 남아 있다. 창업자 결정 D28·D29가 이전 레인/제품 정의를 대체했으므로, 최신 상태는 `PROGRESS.md` 첫 항목과 `feature-list.json`을 우선하고 역사 결정은 날짜와 대체 관계를 확인한다. `ARCHITECTURE.md`는 문서 안에서 목표 설계로 표시된 부분이 있으며, 오래된 flow 문서에는 통합 전 `iseol/src/...` 경로가 남아 있을 수 있다. 운영상태, 활성화된 환경 플래그, 계정 인증, Discord 명령 등록은 소스코드만으로 단정하지 않는다. 별도 증거 없이 “운영 중”, “완전 자동”이라고 쓰지 않는다.

## 6. 안전 경계

- `.env`, Discord/Gmail/GitHub 토큰, OAuth 데이터, SQLite 운영 DB, 실제 개인정보는 Git·문서·로그에 넣지 않는다.
- 로컬 테스트와 운영 실행은 다른 일이다. 운영 DB/프로세스 재시작, 명령 등록, 외부 이메일·게시, 공식 접수, 약관 동의는 명시적 승인 및 결과 증빙이 필요하다.
- 공식 제출은 웹사이트에서 실제 접수 완료 증거가 확인돼야만 “접수 완료”다. 이메일로 초안을 보낸 것은 공식 접수가 아니다.
- 프로젝트별 데이터는 project ID·version·digest로 연결하고, 서로 다른 공모전/업무 산출물을 섞지 않는다.

## 7. 다음으로 읽기

- [통합 프로그램 핸드북](program/README.md)
- [현재 인수인계](program/HANDOVER.md)
- [전체 설계](program/ARCHITECTURE.md)
- [기능 상태 원장](program/feature-list.json)
- [최신 진행 기록](program/PROGRESS.md)
- [이설 Discord 앱 안내](../apps/discord/README.md)
- [루트 프로젝트 README](../README.md)
