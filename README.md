# Career On — GUINYOON Enterprise

> **제품 청사진 검토안 (2026-12-15):** [GUINYOON 전체 제품·개발 명세](docs/blueprint/README.md)에서 최종 목표, 화면, 데이터 구조, 두 봇, Figma·Notion·GitHub, 외주, 개인 커리어, 브라우저, 테스트 및 단계별 구현 계획을 확인할 수 있다. 이 브랜치는 검토안이며 기존 승인·보안·개발 규칙을 변경하지 않는다. 승인 전 현행 문서와 원장을 임의로 대체하지 않는다.
> **실행 교본:** [개발 커리큘럼](docs/curriculum/README.md) · [화면 상세 명세](docs/blueprint/13-SCREEN-SPEC.md) · [제출 기록 및 Notion 자동화](docs/blueprint/12-SUBMISSION-ARCHIVE-NOTION.md). 현재는 별도 설계 검토 브랜치이며 운영 코드와 승인 정책을 변경하지 않는다.


> **최종 인수인계 기준:** 2026-12-01 (KST)
> **통합 프로그램(제브리스·구인윤·이설) 진행 기준:** [`docs/program/`](docs/program/README.md) — 인수인계, 아키텍처, 작업 규칙, 작업 목록. 통합 작업 줄기는 `develop` 브랜치다.
> **기존 V1 작업 브랜치:** feat/v1-development-execution
> **상태:** 로컬 개발·V1 rehearsal 단계. 운영 완성 또는 무인 AI 회사로 승인된 상태가 아니다.

Career On은 AI·자동화 기반 회사 운영 플랫폼의 제품/회사명이다. GUINYOON은 현재 저장소와 운영 프로그램의 명칭이며, 천상천하유아독존은 자체 LLM 연구개발 트랙의 이름이다.

이 README는 현재 확인된 구현, 실제 검증 결과, 아직 연결되지 않은 기능, 출시 차단 조건과 Codex 인수인계 순서를 정리한다. 구현된 코드, 로컬 rehearsal, 실제 운영 권한, 모델 실행 승인을 서로 혼동하지 않는다.

> **처음 보는 사람은 [GUINYOON V1 시스템 안내](docs/GUINYOON-MAP.md)부터 읽으세요.** 여기서 현재 V1 범위와 네 단계(공모전→개발→외주→추가 자동화)를 정의합니다. 이 README의 인수인계·상태 부분과 `docs/program/PLAN.md`에는 과거 스냅샷/계획이 있으니 현행 범위로 사용하지 마세요.

공모전 자동화의 실제 단계 전이, 두 Discord 봇의 합의 규칙, 자료·토론 채널 게시, Gmail 게이트, 공식 접수와의 경계는 [공모전 자동화 시스템 로직](docs/CONTEST-AUTOMATION.md)에 정리되어 있습니다.

기획 품질 기준과 비공개 사례에서 추린 교훈은 [공모전 기획 지식](docs/CONTEST-PLANNING-KNOWLEDGE.md), 브라우저 자동화 비교와 오프라인 Playwright PoC는 [공모전 브라우저 자동화](docs/CONTEST-BROWSER-AUTOMATION.md)에 있습니다. PoC는 로컬 모의 양식 입력까지만 하며 실제 접수 기능은 제공하지 않습니다.

향후 4단계 확장에는 사용자 근거를 바탕으로 한 포트폴리오·채용공고별 지원 자료 준비와 결과 추적이 포함됩니다. 현재는 미구현이며 [시스템 안내의 단계 4](docs/GUINYOON-MAP.md#v1에-포함)에 범위와 사용자 승인 경계를 기록했습니다.

---

## 0. Codex 인수인계 — 가장 먼저 읽을 것

Codex는 **가능하면 이 저장소의 동일한 로컬 폴더**를 열어야 한다.

    Set-Location "C:\Users\user\Documents\GUINYOON\career-on-codex"

현재 작업 폴더에는 이번 문서 인수인계와 별개인 수정·신규 파일이 다수 남아 있다. 문서 정리 직전 기준 git status 항목은 약 300개였으며, 이번 인수인계 커밋은 README와 로컬 상태 폴더 보호 규칙만 포함한다. 나머지 로컬 작업은 의도적으로 별도 보존한다.

- Codex가 같은 로컬 폴더를 열면 미커밋 변경과 신규 파일을 볼 수 있다.
- GitHub에서 새로 clone한 작업 폴더에는 이 미커밋 변경이 포함되지 않는다.
- 로컬 변경을 잃지 않도록 git reset --hard, git clean, 무단 stash, 무단 checkout, 전체 파일 덮어쓰기, 무차별 git add -A를 금지한다.
- 먼저 git status --short, git diff --stat, git ls-files --others --exclude-standard로 실제 상태를 확인하고 기존 변경을 분류한다.
- 변경의 작성자나 목적을 확인할 수 없으면 삭제·되돌리기보다 보존하고 근거를 기록한다.

### Codex 시작 순서

1. AGENTS.md를 읽는다.
2. 이 README 전체를 읽는다.
3. 아래 설계·운영·보안 문서를 읽는다.
4. 현재 브랜치, HEAD, 원격, 전체 미커밋 변경을 읽기 전용으로 조사한다.
5. npm run verify를 다시 실행해 기준선을 갱신한다.
6. 미커밋 변경을 기능별로 분류한 후, 작은 단위로 통합·테스트한다.
7. 보안 NO-GO를 우회하지 않는다. 실제 Codex 모델 호출은 별도 보안 검수와 창립자 승인 전까지 금지한다.

### Codex에 전달할 작업 지시문

아래 내용을 Codex 첫 지시로 사용한다.

> 이 저장소의 개발을 이어받아라. 먼저 AGENTS.md와 README.md를 전부 읽고, docs/의 최신 V1 release gate, Codex preflight, parallel integration, official opportunity discovery 문서를 읽어라.
>
> 첫 단계는 코드 수정이 아니라 현재 상태 파악이다. 현재 브랜치와 HEAD, 원격 추적 상태, 300개 안팎의 기존 modified/untracked 항목을 조사하되 어떠한 파일도 초기화·삭제·stash·checkout·덮어쓰기 하지 마라. 미커밋 변경은 사용자 작업일 수 있으므로 먼저 분류하고 보존하라.
>
> 현재 npm run verify 기준은 408개 JavaScript 파일 구문 검사 통과, 177개 소스 모듈, 399개 로컬 import, 누락 0·순환 0, Node 테스트 630개 중 618 통과·실패 0·환경 의존 skip 12개다. 반드시 다시 실행해 현재 결과를 확인하라.
>
> 최우선 개발은 research/ceo-desk/의 DevelopmentDesk·scoped workspace·Git diff 검증을 기존 V1 업무/프로젝트/감사 체계와 중복 저장소 없이 통합하는 것이다. 그 다음 실제 OS 수준 격리 환경, Codex 전용 계정/프로필, 승인된 실행 워커, 취소·복구·증거 수집, 독립 검수 흐름을 연결하라.
>
> 현재 scoped workspace는 파일 복사 도구일 뿐 OS sandbox가 아니다. executionAuthorized=false, externalAuthorized=false, productionAuthorized=false를 유지하라. 기존 Codex first-call 보안 검수는 FAIL/NO-GO다. host-injected tool inventory, functions.exec 중첩 도구, Windows sandbox/WSL 격리, egress, provider-side billing, 서명된 reviewer/release evidence를 독립적으로 해결하기 전까지 모델 실행을 시도하거나 차단을 우회하지 마라.
>
> 한 번에 10개까지 병렬 작업할 수 있지만, 파일 충돌·리소스 한도·작업별 격리·lease·취소·재시도·unknown outcome 복구를 먼저 보장하라. 모든 결과는 실제 diff, 테스트 로그, SHA-256, 근거 출처로 검증하고, 독립 검수와 창립자 승인 전에는 merge·배포·외부 제출·결제하지 마라.
>
> 사용자에게는 관찰된 사실, 추정, 미검증 사항, 실패를 구분해 보고하라. 테스트를 약화하거나 성공 결과를 만들어내지 마라. Jebris 연동과 자체 LLM 고도화는 확장성을 고려하되 현재 최우선 범위에 넣지 마라.

---

## 1. Git / 저장소 상태

| 항목 | 2026-12-01 확인값 |
|---|---|
| 저장소 | https://github.com/guinyoon/career-on |
| 로컬 브랜치 | feat/v1-development-execution |
| 확인한 HEAD | 5168c56 — harden local model admission and provider pilot |
| 기준 원격 | origin/main |
| origin/main 대비 기존 로컬 커밋 | 140개 앞섬 |
| 기존 원격 feature branch | 확인 시점에 없음 |
| 인수인계 문서 커밋 | README 및 로컬 상태 폴더 ignore 규칙만 별도 커밋 |
| 미커밋 작업 | 문서 커밋 대상에서 제외하고 로컬에 보존 |

이번 GitHub 게시 대상은 main이 아니라 feat/v1-development-execution 개발 브랜치다. feature branch를 새로 게시하면 이 브랜치에 이미 존재하는 커밋 이력도 함께 게시된다. main으로 merge하거나 배포하지 않는다.

### 로컬 상태 및 비밀정보

- .enterprise-data/, .enterprise-staging/, .enterprise-models/는 로컬 운영 데이터·자격증명·모델 저장 경계다.
- .ceo-research-state/는 개발 루프 SQLite, 로그, endurance 결과, 임시 작업공간 등 로컬 런타임 상태다. Git에 올리지 않는다.
- .env, SQLite 파일, 토큰, DPAPI 데이터, Windows Credential Manager 값, Codex 인증 프로필을 커밋하지 않는다.
- 이번 문서 작업에서 branch의 추적 파일명을 검사했으며 .env·토큰·SQLite·개인키 형태의 파일명은 발견되지 않았다. 일반적인 API/GitHub 개인키 패턴 검사도 일치 항목이 없었다. 이는 모든 종류의 비밀정보가 없다는 보증은 아니다.
- .ceo-research-state/는 .gitignore에 추가해 이후 실수로 stage되는 것을 방지한다.

---

## 2. 제품 목표와 운영 원칙

목표는 창립자가 포털에서 Start를 누르면 회사가 승인된 범위에서 조사·기획·개발·검증·일정 관리를 수행하고, Stop을 누르면 신규 작업을 중단하며 실행 중 작업을 안전하게 정리하는 것이다.

### 핵심 운영 원칙

1. 창립자 우선: 창립자가 직접 등록한 업무가 자율 조사보다 우선한다.
2. 최대 10개 병렬: 동시 실행 상한은 10개다. 실제 운영에서는 CPU·메모리·디스크·네트워크·작업 충돌에 따라 더 낮게 제한해야 한다.
3. 할 일 없으면 탐색: 공모전·해커톤·기업/기관 공식 홈페이지·공공기관 공고·기술/시장 동향을 탐색하되, 단일 신호를 확정 사실로 승격하지 않는다.
4. 근거 우선: 모든 중요한 주장에 원문, 출처, 시각, locator, digest, 검증 상태를 보존한다.
5. 모델과 결정론적 로직 분리: 큐·상태·권한·검증·계산은 코드로 처리한다. LLM은 필요성이 입증되고 보안 승인된 작업에만 사용한다.
6. 실제 실행과 계획 구분: task 생성, 직원 후보, 계정 연결, 프롬프트 생성은 실제 모델 실행이나 직원 업무 완료가 아니다.
7. 외부 효과 차단: 제출·메일·결제·구매·배포·외부 연락은 각각 별도 승인과 검증 없이는 수행하지 않는다.
8. 무한 루프 방지: WIP 상한, 중복 제거, cooldown, 재시도 상한, 종료 조건, 자원 한도, circuit breaker를 둔다.
9. 감사 가능성: 작업 요청·배정·시작·취소·결과·검수·승인·재작업을 추적 가능하게 기록한다.
10. 실패를 숨기지 않음: 실패·미확인·대기·중단·부분 성공을 별도 상태로 보여준다.

### 명칭과 향후 확장

- Career On: 제품/회사 목표
- GUINYOON: 운영 프로그램 및 저장소
- 천상천하유아독존: 자체 LLM 연구개발 트랙. 현재 회사 운영 자동화의 필수 실행 엔진으로 사용하지 않는다.
- Jebris: 사용자의 개인 비서 AI. 현재 통합하지 않는다. 향후에는 안정된 API/event contract를 통해 일정·알림·개인 컨텍스트를 연동할 수 있도록 경계를 고려하되, 최신 Jebris 구현이나 데이터 구조를 추정해 선반영하지 않는다.

---

## 3. 현재 구현된 주요 영역

아래는 저장소 코드와 문서에 구현·검증 기록이 있는 영역이다. 모든 기능이 현재 실행 중인 포털에 반영되어 있다는 뜻은 아니다. 라이브 프로세스가 최신 소스보다 이전 버전일 수 있다.

### 3.1 회사 운영 / 창립자 포털

- Windows 로컬 기반 회사 운영 서버와 창립자 전용 포털
- 창립자 인증, 수동 Start/Stop, 운영 세션 상태
- 특별 지시 접수 및 링크 기반 업무 등록
- 프로젝트·업무 큐·부서/직무 라우팅·선행 조건
- 목록 / Kanban / Schedule 작업 보기
- 업무 상세 Inspector, 프로젝트 상세, 실행·변경·검수 이력
- 업무 상태 변경, 버전 충돌 방지, 사유·근거 필수 조건
- 창립자 주의 필요 업무, 지연/임박 일정, 미배정·차단·검수 대기 알림
- 검색 가능한 활동/감사 보고서
- 운영 이력과 중단된 호스트 감지. 알 수 없는 결과를 자동 재실행하지 않는다.

주요 코드: src/manual-company-portal.mjs, src/v1-founder-dashboard.mjs, src/v1-operation-session.mjs, src/v1-operation-journal.mjs, web/portal.*.

### 3.2 부서·직원·권한·교육

- 14개 부서 운영 모델과 163개 계획 직무 슬롯
- 직원 후보·역할·교육·재검증·자격 상태 관리
- 7단계 교육/평가 및 별도 독립 검수 콘솔
- 직원 작업 포털, task-scoped grant, 권한 만료/회수
- 같은 프로젝트·같은 직무에 한정된 제한적 일괄 배정
- 직원 작업 시작·근거 제출·검수 대기 흐름
- 제출은 완료 승인이 아니다. 독립 검수와 최종 승인 권한을 분리한다.
- 서비스 워커 계정은 결정론적 런타임 신원이며 자격을 갖춘 AI 직원으로 간주하지 않는다.

**계획 슬롯 163개는 채용·활성화된 직원 수가 아니다.** 최신 기록상 8명은 교육 후보이며 실제 역량 검증·독립 심사가 완료되지 않았다.

주요 코드: src/people.mjs, src/academy.mjs, src/academy-evidence.mjs, src/v1-staff-portal.mjs, src/v1-review-authority.mjs.

### 3.3 사내 메신저 및 GPT Plus 업무 전달

- 전사/부서/프로젝트 채널
- 직원별 계정·배정 이력과 업무 전달 감사 기록
- GPT Plus 수동 복사/붙여넣기 프롬프트 생성
- 결과 등록, 결과 무결성 확인, 독립 검수, 별도 최종 승인
- 세션 종료 시 화면 민감 상태 제거 및 늦게 도착한 응답 차단
- 직원은 현재 task-scoped grant가 유효한 채널만 접근 가능

**현재 GPT 연결은 수동 전달이다.** ChatGPT Plus 세션을 백그라운드에서 자동 호출하거나 OpenAI API를 사용하는 기능이 아니다. 결과 등록도 GPT가 실제로 실행했다는 독립 증거를 자동 생성하지 않는다.

주요 코드: src/gpt-handoffs.mjs, src/ai-assignments.mjs, src/agent-accounts.mjs, src/company-communication.mjs, web/messenger.*, web/gpt-workbench.js.

### 3.4 일정 / 공모전 업무

- 월간 달력, 내부 프로젝트 milestone, task due date projection
- 날짜 정밀도 보존: 날짜만 있는 마감은 임의의 시각으로 바꾸지 않는다.
- 공식 일정은 출처·확인 시각·근거를 요구한다.
- 일정 변경은 버전 검사와 이력 기록을 사용한다.
- 공모전 특별 지시를 프로젝트·업무·직무 단위로 분해한다.
- 공식 근거 확인, 적격성, 마감, AI 사용 조건, 저작권, 개인정보, 제출 형식을 구분한다.

### 3.5 공식 공고·기회 탐색

src/official-opportunity-discovery.mjs는 등록된 공식 HTTPS 출처를 대상으로 제한된 읽기 전용 수집을 수행한다.

구현된 보호 장치:
- 등록된 호스트만 허용
- HTTPS, URL·응답 크기 제한
- DNS 공인 IP 확인 및 선택 IP 고정
- redirect 거부
- 같은 호스트 링크만 보존
- 첨부파일은 후보 링크만 추출하고 자동 실행/다운로드하지 않음
- 원문 스냅샷과 SHA-256 digest 보존
- 마감·참가 자격·상금·AI 정책 등은 candidate_unverified로 기록
- 별도 검증 전까지 field ledger의 상태는 unknown

**현재 수집은 전체 기업 홈페이지를 빠짐없이 검색하는 범용 크롤러가 아니다.** 등록된 출처와 제한된 검색 계획을 대상으로 한다. 공식 홈페이지·기관별 sitemap/RSS/API 확장은 앞으로 할 일이다.

### 3.6 교육·독립 검수·출시 게이트

- /training: 후보 교육 요청과 응답 접수
- /academy: 7단계 독립 교육 심사
- /reviewer: 독립 검수와 최종 승인 역할 분리
- 결과 digest, 버전, 작성자·검수자·승인자 구분
- 작성자 자기 검수 차단, reviewer와 approver 권한 분리
- 사람의 실제 신원·역량·독립성 증거가 없으면 권한 활성화 금지

관련 문서:
- docs/DEV-v1-training-console-and-release-verification-2026-11-30.md
- docs/DEV-v1-review-handoff-summary-2026-11-30.md
- docs/DEV-v1-founder-controls-audit-release-readiness-2026-11-30.md

---

## 4. 최신 개발 — 자율 조사 루프와 개발 업무 관리

이번 개발 세션에서 추가한 주요 코드는 research/ceo-desk/ 아래에 있다. 이 영역은 현재 연구/개발용 로컬 모듈이며 V1 창립자 포털과 완전히 통합된 제품 기능으로 간주하지 않는다.

### 4.1 CompanyLoop

주요 파일:
- research/ceo-desk/company-loop.mjs
- research/ceo-desk/company-loop-jobs.mjs
- research/ceo-desk/company-loop-server.mjs
- research/ceo-desk/company-loop-ui.js
- research/ceo-desk/company-loop.css
- research/ceo-desk/company-loop-endurance.mjs

구현:
- 기본 상태는 STOPPED
- 창립자 Start/Stop 버튼으로 실행 세션 제어
- 최대 10개 병렬 작업
- 동일 그룹 작업 직렬화 및 cooldown
- 작업 실패를 기록하고 다른 작업은 계속 처리
- Stop 시 AbortSignal 전달, 늦게 도착한 결과 폐기
- SQLite 실행 이력
- idle 상태에서 가장 빠른 다음 cooldown까지 대기
- 같은 SQLite DB에 두 엔진이 동시에 소유권을 갖지 못하도록 owner fence 추가
- loopback HTTP 서버, bearer token, same-origin 검사, 보안 응답 헤더

현재 job 종류에는 공식 출처 수집, 공고 후보 탐색, 일정 확인, 품질 감사, 프로젝트 근거 감사 등이 있다.

이 루프는 결정론적 작업 엔진이다. **실제 LLM 호출·Codex 실행·유료 호출·외부 제출을 하지 않는다.** 회사 포털의 운영 세션과 완전히 통합된 것도 아니다.

개발용 콘솔은 별도 포트 5191을 사용하며 현재 package.json npm script에는 등록되어 있지 않다. 수동 실행은 다음과 같다.

    node research/ceo-desk/company-loop-server.mjs --open

실행 시 STOPPED 상태로 열어야 하며, 기존 실행 DB나 프로세스 상태를 확인한 뒤 사용한다.

### 4.2 DevelopmentDesk

주요 파일:
- research/ceo-desk/development-desk.mjs
- research/ceo-desk/development-cli.mjs
- research/ceo-desk/development-desk.test.mjs
- research/ceo-desk/development-parallel.test.mjs
- research/ceo-desk/development-workflow.test.mjs

구현:
- SQLite 기반 개발 업무 저장소
- 작업 명세와 기준 Git commit 고정
- 동일 명세 중복 방지
- 업무 상태와 이벤트 이력 저장
- Codex에 전달할 수 있는 manual_handoff 패킷 생성
- 최대 10개 활성 handoff, 중첩 파일 scope 충돌 차단
- 재작업 횟수 제한 및 업무 취소
- 결과 수신 시 task ID·attempt·base commit·파일 scope 검사
- 근거 평가는 수행하되 전달된 근거의 출처 신뢰를 자동으로 보증하지 않음
- 결과 수신 후 상태는 review_required; 자동 승인하지 않음

### 4.3 Scoped workspace

주요 파일:
- research/ceo-desk/scoped-workspace.mjs
- research/ceo-desk/scoped-workspace.test.mjs

현재 구현은 승인된 base commit에서 허용된 파일만 별도 디렉터리로 복사한다. dirty working-tree 파일, scope 밖 파일, .env 등 제한된 경로는 포함하지 않는다.

**중요: 이것은 OS 수준 sandbox가 아니다.**
프로세스 격리, 권한 격리, 네트워크 차단, host tool 제한을 제공하지 않는다. osSandbox=false, executionAuthorized=false, productionAuthorized=false가 현재 상태다. 이 workspace에서 Codex를 실행해도 안전하다고 판단하면 안 된다.

### 4.4 Git diff 검증

주요 파일:
- research/ceo-desk/git-review.mjs
- research/ceo-desk/git-review.test.mjs

검사 항목:
- 기준 commit과 candidate commit이 존재하는지
- candidate가 기준 commit의 직접 자식인지
- 실제 Git diff 경로가 승인된 scope 안에 있는지
- 보고된 changedPaths와 실제 변경 경로가 일치하는지
- 일반 파일 모드만 허용하고 실행 파일·바이너리·비정상 경로를 거부하는지
- 크기 제한과 diff digest 기록

이 검증은 실제 변경 경로와 commit lineage를 검사한다. **테스트를 실행하거나 코드의 정확성을 증명하는 독립 검수는 아니다.** 테스트 실행, 결과 로그 검증, 독립 reviewer, 최종 승인 절차가 별도로 필요하다.

### 4.5 DevelopmentDesk CLI

    # 업무 목록
    node research/ceo-desk/development-cli.mjs list

    # 특정 업무 상세
    node research/ceo-desk/development-cli.mjs inspect <task-id>

    # 작업 명세 JSON으로 업무 생성
    node research/ceo-desk/development-cli.mjs plan <spec.json>

    # Codex 수동 전달 패킷 생성
    node research/ceo-desk/development-cli.mjs handoff <task-id>

    # 기준 commit에서 허용 파일만 분리 workspace로 내보내기
    node research/ceo-desk/development-cli.mjs workspace <task-id>

    # Codex 결과 JSON 등록 (필요 시 sources JSON 추가)
    node research/ceo-desk/development-cli.mjs receive <task-id> <result.json> [sources.json]

    # candidate commit의 실제 Git diff 검사
    node research/ceo-desk/development-cli.mjs verify-diff <task-id> <candidate-commit>

    # 검수 후 재작업 요청
    node research/ceo-desk/development-cli.mjs rework <task-id> <reason>

    # 업무 취소
    node research/ceo-desk/development-cli.mjs abandon <task-id> <reason>

CLI 상태 DB와 작업 workspace는 .ceo-research-state/ 아래에 생성된다. 해당 디렉터리는 로컬 전용이며 Git에 포함하지 않는다. node:sqlite experimental warning이 출력될 수 있다.

**현재 미완료 통합:** DevelopmentDesk는 기존 V1 WorkStore/업무 큐/포털/CompanyLoop에 단일 업무 저장소로 완전히 통합되지 않았다. Codex 자동 호출도 연결되지 않았다. 기존 V1 업무 모델을 먼저 조사하고 중복 task/project store를 만들지 않는 방식으로 통합해야 한다.

---

## 5. 최신 검증 결과

### 5.1 전체 검증 — 2026-12-01

실행 명령:

    npm run verify

실제 종료 코드: 0

| 검증 항목 | 결과 |
|---|---:|
| JavaScript 구문 검사 | 408개 파일 통과 |
| 소스 모듈 | 177개 |
| 로컬 import | 399개 |
| 누락 import | 0 |
| import cycle | 0 |
| Node 테스트 전체 | 630개 |
| 통과 | 618개 |
| 실패 | 0개 |
| 환경 의존 skip | 12개 |

npm run verify는 정적 프로젝트 검사 후 node --test를 수행한다. 이 결과는 코드 테스트 기준이며 실제 Codex 실행·운영 보안 승인·외부 서비스 성공을 의미하지 않는다.

### 5.2 CompanyLoop 실제 병렬 smoke

실행 시간: 10초. 별도 로컬 테스트 DB를 사용했다.

| 지표 | 결과 |
|---|---:|
| 최대 동시 실행 | 10 |
| 전체 작업 시도 | 28 |
| 결과 수신 | 24 |
| 실패 | 4 |
| 추가 모델 호출 | 0 |
| 추가 지출 | 0원 |

실패 4건은 등록 URL 또는 후보 URL이 redirect되어 기존 fail-closed 정책에 의해 거부된 사례다.

- official:naver-d2
- official:kps-home
- candidate:kdn-home
- candidate:fipa-3s

작업 종류별로는 공식 출처 수집 14건 중 12건 결과 수신, 공고 탐색 6건 중 4건 결과 수신, 품질 감사 2건, 일정 1건, 프로젝트 근거 감사 5건이 결과를 반환했다.

이는 **10초 smoke test**이지 장시간 endurance 검증이 아니다. redirect를 무조건 허용하지 말고 공식 canonical URL을 확인해 registry를 갱신하거나, 안전한 redirect 검증 정책을 별도 설계해야 한다.

### 5.3 검증되지 않은 것

- 30분 이상 연속 실행 및 장시간 자원 안정성
- 실제 Codex 모델 호출과 결과 반환
- Windows OS 수준 sandbox 안에서의 실행
- 모든 host-injected tool의 제거·allowlist 증명
- 실제 네트워크 egress 차단 및 provider-side 결제 통제
- 독립 보안 검수 PASS
- 실제 직원 자격·독립 reviewer·approver 활성화
- 실제 공모전 하나의 조사부터 제출 산출물 승인까지 end-to-end 완료
- 운영 DB의 destructive failover/recovery drill
- 최신 소스 변경분이 현재 실행 중인 포털 프로세스에 반영되었는지 여부

---

## 6. 현재 운영 상태와 출시 차단

아래 인력·DB·보안 상태는 docs/DEV-v1-release-gate-status-2026-11-30.md 등 **2026-11-30에 기록된 마지막 release-gate snapshot** 기준이다. 새로 확인하지 않은 수치를 현재 라이브 상태로 단정하지 않는다.

### 인력 / 검수

- 14개 service-worker identity는 결정론적 워커 신원이다. 자격을 갖춘 AI 직원 14명이 있다는 뜻이 아니다.
- 교육 후보 8명은 실제 역량과 독립 심사가 완료되지 않은 후보 상태다.
- 8명 stage-one 결과는 독립 검수 대기 기록이 있다.
- 실제 독립 assessor / reviewer / final approver는 아직 등록·활성화되지 않은 것으로 기록되어 있다.
- 실제 task-scoped grant와 업무 배정은 별도 권한 승인 대상이다.

### GPT / Codex / 모델

- GPT Plus: 수동 prompt/result handoff 경로 구현. 실제 업무의 end-to-end 사용은 아직 검증되지 않았다.
- OpenAI API 유료 예산: 마지막 기록 기준 0 KRW.
- Codex 계정 프로필과 pilot preflight 관련 코드가 존재하지만, 실제 first model turn은 보안 게이트에서 NO-GO다.
- 이전 preflight에서 host-injected tool, functions.exec 중첩 도구, 추가 활성 feature flag, Windows sandbox backend, network egress, provider-side billing enforcement, installed-release integrity 문제가 기록되었다.
- 최신 코드의 runtime tool policy도 실제 host capability attestation 없이는 통과하지 않도록 fail-closed 처리한다.
- WSL preflight의 일부 통과 결과는 독립 보안 검수 PASS를 대신하지 않는다.
- local Qwen smoke는 별도 실험이다. 출력은 untrusted이며 회사 업무 능력이나 실행 권한을 증명하지 않는다.
- 모델 호출, 유료 fallback, 자동 결제, 외부 연락·제출·배포를 보안 차단 우회로 활성화하지 않는다.

### 출시 전 필수 조건

1. 실제 OS 수준 격리 환경의 허용/거부 동작을 독립 검증한다.
2. host/native tool inventory를 빠짐없이 확인하고 functions.exec 등 중첩 도구를 제한한다.
3. 파일·프로세스·네트워크·자격증명·리소스 한도를 각각 증명한다.
4. provider-side billing/credit/recharge 제어를 실제 증거로 검증한다.
5. 독립 reviewer key, 서명, one-use release approval 및 revocation을 구현·검증한다.
6. 실제 신원·역량·독립성을 갖춘 사람을 assessor/reviewer/approver로 지정한다.
7. 교육 후보는 7단계 평가와 독립 심사 전 직원으로 승격하지 않는다.
8. 승인된 실제 업무 하나를 조사→개발/산출물→테스트→독립 검수→최종 승인까지 완료한다.
9. 백업·복구·취소·unknown outcome을 운영과 분리된 환경에서 리허설한다.

관련 문서:
- docs/DEV-v1-codex-pilot-preflight.md
- docs/DEV-v1-pilot-review-fail-closed.md
- docs/DEV-v1-integrated-preflight-2026-11-27.md
- docs/DEV-v1-release-gate-status-2026-11-30.md
- docs/DEV-v1-founder-controls-audit-release-readiness-2026-11-30.md

---

## 7. 앞으로 해야 할 개발 — 우선순위와 완료 기준

### P0 — Codex로 넘기기 전에 반드시 해야 할 것

#### P0-1. 로컬 변경 기준선과 기능 분류

- 현재 modified/untracked 파일 전체를 기능 단위로 분류한다.
- src/, scripts/, web/, test/, docs/, research/ 간 의존 관계를 확인한다.
- 같은 기능의 중복 구현, 오래된 실험 코드, 실행 중인 프로세스와 소스 버전 차이를 조사한다.
- 기존 300개 안팎의 변경을 무단 삭제·초기화·일괄 stage하지 않는다.
- 기능별로 작은 commit을 만들고 각 commit에 목적·테스트·rollback을 기록한다.

완료 기준: 모든 변경 파일에 목적/소유 작업/테스트 상태가 연결되고, 미분류 파일 0개 또는 미분류 사유가 기록된다.

#### P0-2. DevelopmentDesk를 기존 업무 시스템에 통합

- 기존 WorkStore, project/task, CompanyLoop, audit journal 구조를 먼저 분석한다.
- DevelopmentDesk를 별도 업무 DB로 방치하지 말고 기존 업무 ID·프로젝트·버전·이벤트에 연결한다.
- 창립자 포털에서 개발 업무 생성·우선순위·담당·상태·결과·검수·재작업·취소를 확인할 수 있게 한다.
- task 상태와 실제 프로세스 실행 상태를 분리한다.
- 10개 병렬 제한, 파일 scope 충돌 방지, lease, timeout, cancellation, retry, crash recovery, unknown outcome을 통합한다.
- 업무 중복 생성, stale version, 늦은 결과, 프로세스 재시작, DB 동시 접근을 테스트한다.

완료 기준: 단일 업무 원장, 영속 이력, 중복 방지, 최대 10개 동시 실행, 안전한 Stop/복구가 실제 UI/API/DB에서 동일한 상태로 확인된다.

#### P0-3. 실제 OS sandbox 구축

현재 scoped workspace는 파일을 복사하는 단계다. 실행 격리를 대신하지 않는다.

- 기존 Codex container/WSL 관련 구현과 실패 기록을 먼저 재검토한다.
- 별도 OS identity와 전용 workspace를 사용한다.
- 읽기/쓰기 허용 경로를 작업별로 제한한다.
- host credentials, .enterprise-data, .enterprise-staging, SSH, browser profile, personal files 접근을 차단한다.
- network는 기본 deny, 필요한 공식 출처만 명시적 allowlist.
- process tree, CPU, RAM, disk, wall-clock, output size를 제한한다.
- symlink, junction, path traversal, hardlink, reparse point, child process, named pipe, localhost/metadata endpoint, DNS rebinding, egress, sandbox escape를 테스트한다.
- 종료 시 프로세스·cgroup/job object·임시 파일을 확인하고 정리한다.

완료 기준: 독립된 보안 검수자가 허용·거부 테스트와 정확한 설치본 digest를 확인하고 PASS를 기록한다. 설정 파일의 sandbox=true 문자열만으로 통과 처리하지 않는다.

#### P0-4. Codex 연결 및 승인된 개발 실행

- 사용자 인증은 전용 Codex profile/account에서 수행한다.
- API key를 소스·프롬프트·로그에 넣지 않는다.
- 실제 host tool inventory와 effective runtime policy를 확인한다.
- 작업별로 허용된 tool만 노출한다.
- Codex가 변경할 수 있는 경로를 scope로 제한한다.
- 결과는 base commit, candidate commit, 실제 diff, 테스트 로그, evidence digest와 묶는다.
- Codex 결과를 곧바로 완료로 보지 않는다. 독립 검수와 창립자 승인이 필요하다.
- 실제 실행 전에는 별도의 explicit authorization과 비용/사용량 확인을 수행한다.

완료 기준: 승인된 테스트 업무 한 건을 격리 환경에서 실행하고, 결과 회수·diff 확인·테스트·독립 검수·거절/재작업까지 end-to-end로 재현한다. 보안 게이트가 하나라도 불명확하면 NO-GO를 유지한다.

#### P0-5. 장시간 병렬 운영 검증

- 10개 병렬 실행을 최소 30분 이상 반복 검증한다.
- 성공/실패/취소/시간초과/재시도/중복/unknown outcome을 각각 검증한다.
- 최대 동시성, slot utilization, idle ratio, CPU/RAM, RSS, DB lock, queue latency를 기록한다.
- 4xx/5xx, redirect, DNS 실패, rate limit, source timeout, stale snapshot을 분리한다.
- Stop 후 신규 작업이 시작되지 않고 늦은 결과가 반영되지 않는지 확인한다.
- host 재부팅/프로세스 강제 종료 후 journal과 lease 복구를 확인한다.

완료 기준: 반복 soak test 결과와 실패 원인, 자원 상한, 복구 결과가 보존되고 치명적인 미분류 실패가 0건이다.

### P1 — 회사 운영 품질과 공모전 탐색 완성

#### P1-1. 공모전/해커톤 발견 범위 확대

- 공모전 포털뿐 아니라 기업·공기업·공공기관·정부·재단·대학의 공식 홈페이지를 조사한다.
- 기관별 notice board, RSS, sitemap, 공식 API, 보도자료, 행사 페이지를 등록한다.
- 공식 원문 URL과 주최기관을 우선하고 aggregator는 발견 신호로만 사용한다.
- redirect는 무조건 허용하지 않는다. 공식 canonical URL과 redirect chain을 독립 확인한 후 registry를 갱신한다.
- 2026-12-01 smoke에서 redirect로 실패한 4개 source key를 재검토한다.
- 주최기관, 참가 자격, 학년, 팀 구성, 지역, 마감, 발표/본선, AI 사용, 저작권, 개인정보, 참가비, 제출물 형식을 구조화한다.
- 동일 공고의 URL 변형·재게시·수정 공고를 stable identity로 deduplicate한다.

#### P1-2. 첨부파일과 근거 추출

- PDF, HWP, HWPX, DOCX, XLSX 등 첨부파일을 별도 bounded download pipeline으로 수집한다.
- 파일 크기, MIME, 확장자, CRC, archive expansion, macro/embedded object, malware 검사 경계를 둔다.
- 페이지·표·문단·항목 locator를 유지한다.
- 원문 스냅샷 digest와 추출 결과 digest를 연결한다.
- 인용 문장, 근거 위치, source version, observed time을 보존한다.
- 파싱 실패나 OCR 불확실성은 unknown으로 남긴다.

#### P1-3. 할루시네이션 방지·평가 엔진

- 중요한 주장마다 verified, candidate_unverified, unknown, contradicted, stale 상태를 분리한다.
- 공식 원문과 독립된 두 번째 출처를 대조한다.
- 마감·자격·상금·AI 정책은 최신 공고와 수정 공지를 확인한다.
- 반대 근거와 누락된 정보도 함께 기록한다.
- 근거 없는 요약/계산/날짜 추론을 거부한다.
- 모델 출력은 untrusted input으로 취급하고 자동 승인에 사용하지 않는다.
- 평가 데이터셋과 regression seed를 유지해 parser·prompt·model 변경 시 품질 저하를 검출한다.

#### P1-4. 일정 자동 관리

- KST 기준 날짜·시각과 날짜만 제공된 마감을 구분한다.
- 접수 마감, 질의 마감, 발표, 본선, 시연, 이동/숙박 등 이벤트 유형을 구분한다.
- source URL, 확인 시각, 변경 이력, confidence를 달력에 표시한다.
- 마감 변경 감지와 알림은 별도 승인된 채널에서 수행한다.
- 일정이 불명확하면 임의 날짜/시간을 생성하지 않는다.

#### P1-5. 자기 개선 루프

- 반복 발견 → 우선순위 평가 → 업무 생성 → 조사/개발 → 검증 → 독립 평가 → 개선 backlog 반영.
- 반복 동일 finding, 같은 질문 반복, 최대 개선 depth 도달 시 종료한다.
- WIP 상한, cooldown, 실패 backoff, circuit breaker, 일일 작업 예산을 적용한다.
- 품질 개선을 이유로 scope·권한·비용 한도를 스스로 높이지 못하게 한다.
- 자동 commit, merge, deploy, 외부 제출은 하지 않는다.

#### P1-6. UI 통합

- 5191 개발용 Research Console 기능을 5190 창립자 운영 포털의 정식 작업/활동 화면에 통합한다.
- 중복 dashboard와 별도 task list를 만들지 않는다.
- 현재 상태, 실제 실행, 대기/차단/검수, 근거, 다음 액션을 같은 원장에서 표시한다.
- 390px 모바일, 키보드 접근성, stale connection, 로그아웃 후 민감 상태 제거를 유지한다.

### P2 — 장기 확장

- Codex를 시작으로 다른 개발 에이전트/공급자를 동일한 승인·격리 인터페이스로 추가한다.
- Claude 등은 현재 연결된 것으로 간주하지 않고 후속 provider adapter로 설계한다.
- Jebris는 최신 코드와 API를 다시 확인한 뒤 개인 비서용 일정·알림·컨텍스트 연동을 별도 프로젝트로 진행한다.
- 자체 LLM 천상천하유아독존은 데이터·평가·추론 비용·모델 성능이 검증되기 전까지 후순위 연구 트랙으로 둔다.
- 실제 사용자/공모전 1건을 끝까지 처리한 후 회사의 운영 KPI와 상용화 가능성을 평가한다.

---

## 8. 실행 명령과 로컬 주소

### 기본 검증

    npm test
    npm run verify
    npm run verify:portal-browser
    powershell -ExecutionPolicy Bypass -File .\scripts\verify-all.ps1
    git diff --check

verify-all.ps1는 로컬 Windows/브라우저/도구/Docker 환경 의존 검사를 포함한다. 설치된 의존성과 고정 이미지가 없으면 환경 의존 결과를 구분해 기록한다.

### 메인 서버와 창립자 포털

    # 메인 회사 웹 서비스
    npm start

    # 창립자 V1 rehearsal 포털
    npm run company:portal

    # 비밀번호/DPAPI/DB/절전 감지 preflight
    npm run company:portal:check

    # 백그라운드 포털
    npm run company:portal:background
    npm run company:portal:background:status
    npm run company:portal:background:stop

관찰된 loopback 주소:
- http://127.0.0.1:5186 — 메인 회사 웹 서비스
- http://127.0.0.1:5190 — 창립자 포털
- http://127.0.0.1:5186/messenger — 메신저
- http://127.0.0.1:5186/company — 읽기 전용 경영 관제
- http://127.0.0.1:5190/training — 교육 콘솔
- http://127.0.0.1:5190/academy — 독립 교육 검수
- http://127.0.0.1:5190/reviewer — 독립 reviewer/approver

2026-12-01 확인 시 5186과 5190 loopback listener가 존재했다. listener가 있다는 사실은 현재 소스가 해당 프로세스에 반영되었다는 증거가 아니다. 포털 재시작은 기존 운영 세션·관리자 인증·백업 상태를 확인한 뒤 전용 restart 절차로 수행한다. 이미 운영 중인 프로세스를 임의로 종료하지 않는다.

기존 DB가 있으면 npm run init을 실행하지 않는다. 스키마 변경은 명시적 backup·migration·integrity check 절차를 사용한다.

### 공모전/공식 출처 CLI

    npm run company:official-discovery:init
    npm run company:official-discovery:list
    npm run company:official-discovery:plan
    npm run company:official-discovery:capture
    npm run company:official-discovery:capture-all
    npm run company:official-discovery:status

기본 대상은 .enterprise-staging이며 운영 DB에 대한 무단 변경을 하지 않는다.

### 회사 자동 운영 상태

    npm run company:auto:status
    npm run company:auto:brief
    npm run company:auto:trend
    npm run company:auto:opportunities

company:auto:install과 무인 스케줄러 경로는 현재 정책상 비활성화되어 있다. 운영 자동화는 창립자가 인증된 포털에서 Start를 눌렀을 때만 허용된 범위에서 시작해야 한다.

---

## 9. 핵심 문서 인덱스

### 운영·제품·UX
- docs/PRODUCT-SPEC-AI-COMPANY-OPERATING-PLATFORM-2026-11-29.md
- docs/PRODUCT-NAMING-DECISION-2026-11-29.md
- docs/AUTONOMOUS-OPERATIONS-2026-11-29.md
- docs/department-operating-model.md
- docs/UX-ARCHITECTURE-FOUNDER-OPERATIONS-2026-11-30.md
- docs/UX-ARCHITECTURE-DECISIONS-2026-11-30.md

### 최신 V1 통합·검수
- docs/DEV-v1-parallel-integration-2026-11-30.md
- docs/DEV-v1-service-dispatch-and-cancellation-2026-11-30.md
- docs/DEV-v1-parallel-pass-2026-11-30-operations-history-integrity.md
- docs/DEV-v1-review-handoff-summary-2026-11-30.md
- docs/DEV-v1-founder-controls-audit-release-readiness-2026-11-30.md
- docs/DEV-v1-training-console-and-release-verification-2026-11-30.md
- docs/DEV-v1-release-gate-status-2026-11-30.md

### 공모전·공식 자료
- docs/CONTEST-AUTOMATION.md
- docs/CONTEST-PLANNING-KNOWLEDGE.md
- docs/CONTEST-BROWSER-AUTOMATION.md
- docs/DEV-v1-official-opportunity-discovery-2026-11-30.md
- docs/DEV-v1-contest-discovery-expansion-backlog-2026-11-29.md
- docs/contest-discovery-regression-seeds-2026-11-29.json
- docs/DEV-v1-calendar-integration-2026-11-30.md
- docs/DEV-v1-special-instructions-2026-11-29.md

### Codex·보안·운영
- docs/DEV-v1-codex-pilot-preflight.md
- docs/DEV-v1-pilot-review-fail-closed.md
- docs/DEV-v1-integrated-preflight-2026-11-27.md
- docs/DEV-v1-current-blocker-triage-2026-11-29.md
- docs/DEV-v1-operations-runbook-2026-11-28.md
- docs/DEV-v1-staging-schema-v12-migration-2026-11-29.md
- docs/architecture/ADR-007-unattended-deterministic-company-cycles.md
- docs/architecture/ADR-008-deterministic-service-workers.md
- docs/architecture/ADR-009-local-first-enterprise-runtime-boundary.md
- docs/architecture/ADR-010-employee-provider-routing.md
- docs/architecture/ADR-011-background-founder-portal.md

### 자체 LLM 연구
- docs/LLM-RESEARCH-CHARTER-CHEONSANG-2026-11-29.md
- docs/LLM-PROGRESS-2026-11-29.md
- research/cheonsang-llm/README.md

---

## 10. Definition of Done — 완성 판정 기준

Career On을 완성 또는 자율 운영 가능이라고 표현하려면 최소한 아래가 모두 충족되어야 한다.

- [ ] 전체 기능이 단일 프로젝트/업무 원장과 감사 이력으로 연결된다.
- [ ] 최대 10개 병렬 작업이 자원 한도와 충돌 방지 아래 안정적으로 작동한다.
- [ ] Start/Stop, 취소, crash recovery, unknown outcome 처리가 검증된다.
- [ ] Codex 실행이 OS 수준 격리와 실제 host tool inventory 검증을 통과한다.
- [ ] 모델 호출 비용·사용량·외부 네트워크 제한이 실제 증거로 검증된다.
- [ ] 모든 코드 변경이 실제 diff, 테스트 로그, immutable base commit과 연결된다.
- [ ] 독립 reviewer와 final approver가 분리되고 실제 권한 증거가 있다.
- [ ] 공식 공고의 참가 자격·마감·제출 조건이 최신 원문과 연결된다.
- [ ] PDF/HWP/HWPX/DOCX 등 제출물 검사가 재현 가능하다.
- [ ] 실제 공모전 하나를 접수부터 산출물·독립 검수까지 완료한다.
- [ ] 백업·복구·보안·장시간 endurance가 독립 검수에서 통과한다.
- [ ] 외부 제출·결제·배포는 각기 별도 창립자 승인과 감사 기록이 남는다.

**현재는 이 Definition of Done을 충족하지 않는다.** 이 문서의 목적은 현재 상태를 과장하지 않고 다음 개발자가 정확히 이어받게 하는 것이다.

---

*Last updated: 2026-12-01 KST. Re-run the verification commands before relying on this snapshot.*

## 이설 Discord 앱

이설은 [`apps/discord`](apps/discord/README.md)에서 별도 프로세스로 실행합니다. 구인윤 루트 `src/`는 Node 기본 모듈과 내부 코드만 사용합니다.

### W-2 local Studio entry
Founder-only navigation opens an explicitly entered http://127.0.0.1:port root in a separate noopener/noreferrer tab. Studio performs its existing local same-origin authentication; portal tokens, user data, cookies and Studio content are not proxied. The address is held in memory and cleared on logout. There is no automatic server start or connection probe. Invalid/external URLs, path/query/fragment/credentials and localhost aliases are refused. Start Studio locally yourself before using the link; this code does not change actual env/token/principal/grant or operational settings. Studio root user navigation needs its separately guarded local shell change. API authentication/CSRF remain independent. Synthetic browser verification lives in Studio; only aggregate results are recorded here. Risk privacy requires a new founder push confirmation; PS-I5 approval does not authorize W-2.

W-2 founder confirmation (2026-12-05): candidate446f54c privacy/develop push explicitly approved; evidence.founderConfirmed2026-12-05. Approval covers local-navigation code/synthetic acceptance only. Actual tokens/settings/operational connection/publication/submission/deployment remain forbidden.
