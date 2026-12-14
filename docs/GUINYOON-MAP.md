# GUINYOON 프로젝트 안내

처음 저장소에 온 사람이 **GUINYOON V1의 범위, 구성요소, 공모전·외주 흐름, 어디까지 구현됐는지, 어떤 문서를 믿어야 하는지** 빠르게 파악하는 단일 시작 문서다.

공모전 자동화의 실제 로직과 운영 세부는 [공모전 자동화 시스템 안내](CONTEST-AUTOMATION.md)를 참조한다.

> **한 줄 설명:** GUINYOON V1은 회사 운영 백엔드와 웹 포털, 이설·구인윤 Discord 봇 두 개, 공모전 자동화, 외주 영업부터 고객 대화·개발·검수·납품까지 연결하는 자동화 시스템이다.

## 1. V1 제품 범위

2026-12-14 창업자 지시에 따른 현행 범위다. 과거 D29의 제브리스·Portfolio Studio 통합 계획은 현행 V1 범위를 정하지 않는다.

V1은 하나의 GUINYOON 서비스로 설명하고, 구현은 세 실행 구성으로 나눈다. 제브리스와 Portfolio Studio는 V1 밖에 둔다. 해당 저장소와 자료를 삭제하거나 이 저장소로 가져오지 않는다.

| 구성 | 책임 | 현재 코드 위치 |
|---|---|---|
| **GUINYOON 백엔드·운영 포털** | 프로젝트·업무·회사 운영 원장, 승인·검수 화면, 내부 직원 메신저와 도구 | 이 저장소 `src/`, `web/` |
| **이설 Discord 봇** | 공모전 공고 수집·중복/상태 확인·알림·기획 프로젝트 입구와 이설 역할 작업자 | `apps/discord/src/index.ts` |
| **구인윤 Discord 봇** | 구인윤 역할 작업자·상태/작업 명령. 이설 봇과 별도 계정·프로세스로 협업 | `apps/discord/src/guinyoon.ts` |

세 구성은 하나의 업무 흐름을 공유하되 Discord 봇은 별도 두 애플리케이션/프로세스다. 이설 프로세스는 수집기·workflow 조정자·이설 역할 작업자를 포함하고, 구인윤 프로세스는 구인윤 역할 작업자다. 역할을 조사 전용·개발 전용으로 고정하지 않는다. 두 역할 모두 조사부터 전략·제작·검수까지 완결안을 만들고 서로 검토하도록 한다.

두 봇은 같은 코드 패키지를 공유하지만 서로 다른 Discord 토큰·프로세스 설정·역할 작업자 자격을 사용한다. Iseol은 `DISCORD_TOKEN`, Guinyoon은 `GUINYOON_DISCORD_TOKEN` 설정을 읽는다. 실제 계정 연결·권한·운영 활성 여부는 별도 증거로 확인한다.

### V1에 포함

V1의 목표 방향은 하나이며, 아래 단계는 기능을 덧붙이는 순서다. 앞 단계 기능을 버리거나 별도 제품으로 분기하지 않는다.

| 단계 | 목표 | 완료 기준 |
|---|---|---|
| **1. 공모전 자동화** | 접수부터 제출 준비·결과 관리까지 | 공고 접수·중복/수정 확인, 공식 원문과 양식 기반 요건/출처 기록, 불명 항목 확인 필요 표시, 별도 프로젝트/일정, 양 봇 독립안·상호 검토·동일 digest 승인, 요구 형식에 맞는 산출물, 마감·접수 상태·결과·증빙 추적을 실동작으로 검증한다. 실제 공식 접수는 사람의 포털 승인·접수증으로 별도 판정한다. |
| **2. 개발 자동화** | 승인된 기획/업무를 코드로 구현하고 검수 | 승인된 저장소·요구사항·digest에 묶인 격리 작업공간, 구현→테스트→보안/코드 리뷰→재작업, diff와 증거 수집, 한도·취소·복구·감사 로그가 end-to-end로 통과한다. merge·배포는 별도 승인한다. |
| **3. 외주 자동화** | 고객 유치부터 대화·요구사항·개발·검수·납품 | 공개 회사 소개/마케팅·문의 접수, 고객 전용 인증·프로젝트별 분리 대화, 범위/견적/계약/일정 승인, 대화를 요구사항과 업무로 변환, 2단계 개발 자동화와 연결, 고객 검수·수정·최종 인수 상태 추적이 완료된다. 기존 내부 메신저는 외부 고객 채팅으로 간주하지 않는다. |
| **4. 추가 자동화** | 포트폴리오·채용 지원 등 이후 합의되는 개인/회사 업무 자동화 | 채용공고별 자격·요구 역량·마감·제출 항목을 출처와 함께 정리하고, 사용자가 검증한 경험·프로젝트 근거를 연결해 공고별 이력서·자기소개서·포트폴리오 초안을 준비하며 지원 상태·면접/결과·증빙을 별도 추적한다. 지원서 허위 작성·근거 없는 경력 추가·사용자 승인 없는 개인정보 전송/공식 지원은 금지한다. 이 단계는 현재 미구현이며 별도 요구사항·데이터 경계·승인 설계 후 진행한다. |

각 단계는 설계 문서만으로 완료하지 않는다. 자동/수동 경계, 성공·실패·재개, 역할별 권한, 개인정보 분리, 실제 외부 상태를 포함해 합성 검증 후 승인된 실환경 경로에서 end-to-end evidence를 확보한다. 막힌 외부 승인/계정은 완료로 간주하지 않는다.

### V1에서 제외

제브리스와 Portfolio Studio는 당분간 V1 범위가 아니다. 기존 문서에 남은 관련 계획은 이 범위를 다시 승인하기 전까지 실행하지 않는다. 국가시범도시 공모전 **한 건의 제출 준비**는 취소됐지만, 공모전 자동화 1단계는 V1의 첫 목표로 유지한다.

4단계의 개인 포트폴리오/채용 지원 자동화는 창업자가 추가로 지정한 **향후 확장 항목**이다. 참고 아이디어: [「서류 난사로 진짜 합격이 될까?」](https://velog.io/@moduggagi/%EC%84%9C%EB%A5%98-%EB%82%9C%EC%82%AC%EB%A1%9C-%EC%A7%84%EC%A7%9C-%ED%95%A9%EA%B2%A9%EC%9D%B4-%EB%90%A0%EA%B9%8C). 이 글은 제품 규칙이나 채용 성과의 근거로 취급하지 않는다. 현재 단계 우선순위는 여전히 공모전 자동화다.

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
  Prospect[외주 고객·잠재 고객] --> Marketing[회사 소개·마케팅·문의 접수<br/>V1 필요]
  Marketing --> ClientChat[고객 전용 대화 프로그램<br/>V1 필요]
  ClientChat --> Intake[요구사항·범위·견적·승인]
  Intake --> Backend
  Backend --> DevFlow[프로젝트·업무·코드·테스트·독립 검수]
  DevFlow --> ClientChat
  Iseol --> Output[Discord 결과 · 검토 가능한 초안]
  Guinyoon --> Output
```

실선 중 Discord·백엔드·내부 포털은 현재 코드가 있는 영역이다. `V1 필요`로 표시한 고객 유치 사이트와 외부 고객 전용 대화는 기존 내부 포털/사내 메신저와 구분되는 신규 제품 영역이며, 아직 구현 완료로 간주하지 않는다.

## 3. 두 가지 핵심 업무 흐름

### 3.1 공모전 자동화

1. 공고를 허용된 수집처·이메일 인입 등으로 받고 공식 URL·주최자·제목 등을 기준으로 기존 공고와 중복/수정 여부를 확인한다.
2. 공식 공고·정정·Q&A·원본 양식과 서비스/제출 화면을 확인하고 자격·일정·심사기준·필수 항목·분량·파일 제한을 URL과 관찰일과 함께 저장한다. 확인 못 한 내용은 `확인 필요`로 유지한다.
3. 별도 공모전 project ID로 현장 문제·사용자·대안·실현성·디자인/제출 전략과 산출물을 준비한다. 이설·구인윤이 각각 전체 안을 만들고 서로 반박·수정한다.
4. 같은 planVersion/digest를 두 봇이 명시 승인하고 실질 blocker가 없어야 최종본으로 확정한다. 점수 통과나 반복 횟수만으로 합의로 보지 않는다.
5. 최종본은 검토용 메일/산출물과 실제 포털 접수를 구분한다. 포털 제출·약관 동의·공개 게시를 자동 완료로 표시하지 않는다. 마감·접수증·결과·증빙을 project ID에 기록한다.

현재 코드 진입점은 `apps/discord/src/services/contest-feed.ts`, `gmail-contest-intake.ts`, `project-workflow.ts`, `project-workflow-planning.ts`다. 특정 국가시범도시 건의 접수는 중단했지만 이 일반 흐름은 V1에서 유지한다.

### 3.2 외주 수주부터 개발·납품까지

1. 회사 소개/마케팅 사이트에서 잠재 고객 문의를 받고 고객을 분류·후속 관리한다.
2. 고객은 전용 채팅 프로그램으로 요구사항·파일·피드백을 주고받는다. 대화를 AI가 임의로 요구사항으로 확정하지 않고, 정리한 범위·가정·견적·일정·산출물을 고객/창업자가 확인한다.
3. 합의된 명세를 프로젝트와 업무·우선순위·완료 기준으로 전환한다. 승인된 코드 작업은 전용 격리 workspace에서 실행하고 변경 diff·테스트·보안 검토 증거를 남긴다.
4. 고객 검수와 수정 요청을 버전 단위로 기록하고, 최종 납품·인수·청구 상태를 추적한다. 운영 반영·외부 배포·상업 계약·결제는 별도 승인 게이트다.

현재 `web/messenger.*`는 GUINYOON 내부 직원 메신저/업무 작업대다. 이것을 고객 계정·고객 데이터 분리가 있는 외부 고객 채팅으로 오인하면 안 된다. `web/index.html`도 내부 로컬 프로젝트 미리보기이며, 공개 회사 소개/마케팅 사이트로 확인되지 않았다. 외주 영업부터 고객 채팅·개발까지 잇는 완성 흐름은 아직 구현되지 않았다.

실제 공고마다 공식 원문·정정·양식·마감·자격·분량 제한을 확인한다. 못 확인한 항목은 미확인으로 남기며, 이 문서 자체는 특정 공모전의 최신 상태를 보증하지 않는다.

## 4. 코드 탐색 지도

| 보고 싶은 것 | 시작 파일/폴더 | 무엇을 찾나 |
|---|---|---|
| 백엔드 시작과 API | `src/server.mjs`, `src/api-v1/` | HTTP 서버, 인증된 `/v1` API |
| 회사/프로젝트/업무 도메인 | `src/` | 데이터 원장, 상태 전이, 권한 정책 |
| 창업자 웹 화면 | `web/` | 포털·회사 화면·일정·메신저 UI |
| 외주 고객 웹/채팅 | 현재는 미구현 범위 | 내부 `web/messenger.*`를 고객용으로 오인하지 말고, 고객 인증·프로젝트별 데이터 분리·승인과 함께 별도 설계 |
| Discord 두 봇 실행 진입점 | `apps/discord/src/index.ts`, `apps/discord/src/guinyoon.ts` | 이벤트 핸들러, 시작 시 켜지는 서비스와 작업자 |
| Discord 명령 | `apps/discord/src/commands/` | slash command 및 버튼 라우팅 진입 |
| Discord 비즈니스 로직 | `apps/discord/src/services/` | 공고, 이메일, workflow, GitHub, 일정, Discord 표현 |
| 봇 설정 | `apps/discord/src/config.ts`, `apps/discord/.env.example` (있는 경우) | 환경변수 이름·기본값. 실제 `.env` 값을 문서나 로그에 복사하지 않는다 |
| 봇 프로세스 운영 설정 | `apps/discord/ecosystem*.cjs`, `apps/discord/Dockerfile*` | PM2/Docker의 프로세스 정의. 운영 활성 여부는 서버에서 별도 확인 |
| 서비스 간 계약 | `contracts/v1/` | 앱 간 API/event 데이터 모양과 공유 fixture |
| CLI·MCP·브라우저 확장 | `apps/cli/`, `apps/mcp/`, `apps/browser-extension/`, `apps/vscode/` | 백엔드 기능을 다른 입구에서 호출하는 클라이언트. 각 앱 README와 feature-list에서 활성 범위를 확인 |
| 검증·개발 도구 | `scripts/`, 루트 `package.json` | 저장소 구조 검사, 전체 테스트, feature-list 상태 검사 등 |
| 통합 프로그램 결정·설계 | `docs/program/` | 아키텍처, 요구사항, API, 계획, 진행 기록, 상태 원장 |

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

이 안내를 작성한 2026-12-14 기준 루트 README 인수인계 스냅샷은 2026-12-01, `HANDOVER.md` 갱신일은 2026-12-03이다. 두 문서의 D28·D29 등 과거 범위 정의는 최신 창업자 지시로 대체됐다. V1 현재 범위는 이 안내가 정의하며 최신 진행·검증 상태는 `PROGRESS.md`와 `feature-list.json`을 본다. 오래된 flow 문서에는 통합 전 `iseol/src/...` 경로가 남아 있을 수 있다. 운영상태·활성화된 환경 플래그·계정 인증·Discord 명령 등록은 소스코드만으로 단정하지 않는다. 별도 증거 없이 “운영 중”, “완전 자동”이라고 쓰지 않는다.

## 6. 안전 경계

- `.env`, Discord/Gmail/GitHub 토큰, OAuth 데이터, SQLite 운영 DB, 실제 개인정보는 Git·문서·로그에 넣지 않는다.
- 로컬 테스트와 운영 실행은 다른 일이다. 운영 DB/프로세스 재시작, 명령 등록, 외부 이메일·게시, 공식 접수, 약관 동의는 명시적 승인 및 결과 증빙이 필요하다.
- 공모전 초안을 검토용으로 전달한 것과 공식 사이트 접수는 다른 상태다. 접수증/공식 확인이 있어야만 “접수 완료”라고 한다.
- 외주 고객 계정·대화·파일은 Discord 공개 채널이나 공개 저장소에 올리지 않는다. 고객별 격리와 보존/삭제 정책이 구현되기 전에는 외부 고객 데이터를 수집하지 않는다.
- 프로젝트별 데이터는 project ID·version·digest로 연결하고, 서로 다른 공모전/고객 산출물을 섞지 않는다.

## 7. 다음으로 읽기

- [통합 프로그램 핸드북](program/README.md)
- [현재 인수인계](program/HANDOVER.md)
- [전체 설계](program/ARCHITECTURE.md)
- [기능 상태 원장](program/feature-list.json)
- [최신 진행 기록](program/PROGRESS.md)
- [공모전 workflow 구현](../apps/discord/src/services/project-workflow-planning.ts)
- [공모전 자동화 상세 시스템 안내](CONTEST-AUTOMATION.md)
- [공모전 기획 지식과 품질 기준](CONTEST-PLANNING-KNOWLEDGE.md)
- [공모전 브라우저 자동화 비교와 PoC](CONTEST-BROWSER-AUTOMATION.md)
- [이설 Discord 앱 안내](../apps/discord/README.md)
- [루트 프로젝트 README](../README.md)
