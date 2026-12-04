# 통합 아키텍처

상태: **목표 설계** (2026-12-01). 구현 여부는 feature-list.json을 기준으로 한다.
기존 구인윤 단독 아키텍처 기준선은 [../architecture/README.md](../architecture/README.md)에 있다. 이 문서는 그 위에 통합 구조를 더한다.

## 1. 시스템 맥락 (C4 Context)

```mermaid
flowchart LR
  Student[학생 · 팀원] --> Jebris[제브리스<br/>메인 앱]
  Student --> Discord[Discord<br/>봇 · 웹훅]
  Dev[개발 중인 팀 / AI 도구] --> Plugins[개발 플러그인<br/>MCP · GitHub Action · Figma · VS Code · 브라우저]
  Founder[창업자] --> Portal[구인윤 관리자 포털]
  Jebris -- 확장 API --> Backend[통합 백엔드<br/>구인윤 + 이설 수집]
  Discord -- 백엔드 API --> Backend
  Plugins -- 백엔드 API --> Backend
  Portal --> Backend
  Backend --> Sources[공고 출처<br/>포털 · 공식 기관 · GPT 리드]
  Backend --> GH[GitHub · Figma]
  Backend --> AI[AI Hub flash-next · 로컬 모델<br/>규칙으로 안 될 때만]
  Jebris --> JAI[AI Hub flash-next · supertonic<br/>대화 · 음성]
```

## 2. 컨테이너 (실행 단위)

| 실행 단위 | 저장소 / 위치 | 기술 | 소유 데이터 |
|---|---|---|---|
| **제브리스** | `jebris` | Java 17 · Servlet/JSP · Tomcat 10.1 · Oracle | 회원, 개인 프로필, 개인 일정, 대화 기록, 개인 알림함, 사용자 결정(관심·저장·승인 클릭) |
| **통합 백엔드** | `career-on` 루트 (`src/`, 진입점 `src/server.mjs`) | Node 22 ESM · SQLite · 외부 의존성 0 | 공고 후보·검증 revision, 출처 상태, 프로젝트·업무·일정(팀), 기획안·승인 원장, 활동 기록(GitHub·Figma), 회사 조직·아카데미·재무, 감사 로그 |
| **Discord 봇** | `career-on/apps/discord` (npm workspace, 이설에서 이동) | Node · TypeScript · discord.js | 자체 원장 없음. 길드·채널 설정과 Discord↔백엔드 사용자 연결 정도만 보유 |
| **관리자 포털** | `career-on` (기존 founder portal) | Node · loopback | 백엔드와 동일 DB를 범위 제한 API로 사용 |
| **개발 플러그인** | `career-on/apps/*` 또는 별도 패키지 (X 단계) | 각 플랫폼 | 없음 (백엔드 API 클라이언트) |

원칙:
- **데이터 원본은 하나다.** 같은 사실을 두 곳에 쓰지 않는다. 다른 실행 단위는 API로 읽고 쓴다.
- **장애를 분리한다.** 봇, 플러그인, 제브리스 중 하나가 죽어도 백엔드의 수집과 기록은 계속된다. 백엔드가 죽으면 각 클라이언트는 "지금 불러오지 못함"으로 정직하게 답한다.
- **개인정보는 제브리스에만 있다.** 백엔드에는 제브리스 사용자의 익명 참조 ID와 요청에 필요한 최소 조건만 보낸다.

## 3. 인터페이스 (계약)

모든 계약은 `schemaVersion`을 가진다. 호환이 깨지는 변경은 새 버전으로 추가하고, 소비자 계약 테스트를 먼저 갱신한다. 계약 원본은 `career-on/contracts/v1/`(P0-01)에 JSON Schema로 둔다. 각 저장소의 테스트는 같은 fixture를 쓴다.

| 계약 | 방향 | 핵심 필드 · 규칙 |
|---|---|---|
| **후보 (candidate)** | 수집기 → 백엔드 원장 (통합 후에는 내부 함수, 외부 플러그인은 HTTP) | `schemaVersion, batchId, producer, observedAt, sourceHealth(complete/partial/failed/not_run), listingId, title, sourceUrl, organizerUrlHint, attachments, evidenceRefs`. 같은 batchId와 같은 payload digest는 멱등 성공이다. 같은 batchId에 다른 digest면 409 충돌이다 |
| **기회 (opportunity)** | 백엔드 → 제브리스·Discord·플러그인 | `opportunityId, revision, state, category, sourceRefs, observedAt, verifiedAt, eligibility[](조건·검증 상태), deadlines[](deadlineId, type, date/datetime, timezone, precision, evidenceRefs, state), revisionReason`. 미확인 값은 `null`과 `unknown`으로 둔다. 삭제는 tombstone이나 상태 전이로 처리한다 |
| **준비 요청 (prep request)** | 제브리스 → 백엔드 | `requestId, opportunityId, revision, userRef(익명), minimalConditions, requestedAction` → `taskId, state` 반환 |
| **기획안 (proposal)** | 백엔드 → 제브리스 | `proposalId, version, opportunityRevision`, 역할·목표·제약, 현재 방식과 2~3개 대안, 2~3단계 체험, 근거와 가정 구분, 비용·부담, 범위, 완료 기준, 대회 AI 규정 |
| **승인 (decision)** | 제브리스 → 백엔드 | `proposalId, version, scope, digest, decision(approve/rework/reject/defer), userRef, idempotencyKey`. 같은 승인 키는 개발 업무를 1개만 만든다 |
| **이벤트 (event feed)** | 백엔드 → 모든 클라이언트 | cursor 기반 조회, `eventId, type, subjectRef, occurredAt, payload`. 수신 측은 eventId로 중복을 제거한다. 웹훅 발송은 outbox와 제한된 재시도로 처리한다 |
| **확장 manifest** | 제브리스 ↔ 확장 제공자 | [§6](#6-제브리스-확장-구조) 참조 |
| **활동 기록 (activity)** | GitHub·Figma → 백엔드 | `activityId, source, repo/file, actorRef, kind(commit/pr/ci/design_version/comment), occurredAt, url, projectId, taskId, aiAssisted(bool/unknown)` |

## 4. 기능별 역할 (빠지는 기능 없음)

### 4.1 구인윤 가상회사 = 학생 대신 일하는 AI 팀
조직 구조(`src/role-slots.json` 직책 163개, `department-expertise.json`, `professional-contracts.json`, `specialist-practice.json`, `docs/department-operating-model.md`)는 바꾸지 않는다. 이설에서 온 기능은 이 조직의 도구로 편입된다.

| 기능 | 통합 후 역할 | [요구사항](REQUIREMENTS.md) |
|---|---| --- |
| 부서·직원·역할 | 공모전마다 조사·기획·디자인·개발·검수 담당을 배정한다. 진행 상태를 제브리스와 Discord에 표시한다 | REQ-CO-001, REQ-CO-002, REQ-CO-003 |
| 아카데미·전문 실습 | AI 직원 자격 시험(할루시네이션 관문). 학생 실기 대회 연습 커리큘럼으로도 쓴다 | REQ-CO-004, REQ-CO-005 |
| 협업·상담·사내 소통 | 기획안을 만들 때 부서 간 협의를 하고, Discord 부서 채널에 표시한다 | REQ-CO-006, REQ-TEAM-017 |
| 개선·재검증 | 공고 누락이나 오판의 원인을 기록하고 재발 방지책을 재검증한다 | REQ-CO-007 |
| 재무·현금흐름 | 장학금·상금·참가비·인쇄비를 예측하고 AI Hub 크레딧 예산을 관리한다 | REQ-CO-008, REQ-CO-009 |
| 사업·전환 분석 | 창업·아이디어 공모전의 가설을 검증하고 출품 서비스 사용자 테스트를 분석한다 | REQ-CO-010, REQ-CO-011 |
| 인쇄 검사 (`card-preflight`) | 포스터·명함·발표 자료를 출력 전에 검사한다 | REQ-CO-012 |
| 모의투자 | 경제·금융 공모전과 데이터 분석 프로젝트의 자료로 쓴다 | REQ-CO-013 |
| 운영 사이클·브리핑·지표 | 제브리스 아침 브리핑과 Discord 일일 보고의 원재료다 | REQ-CO-014, REQ-TEAM-018 |
| 관리자 포털·대시보드 | 창업자용 관리 콘솔이다 | REQ-CO-015 |
| Codex 컨테이너·WSL·샌드박스 | 승인된 개발을 격리 환경에서 실행한다 (P4) | REQ-DEV-010, REQ-DEV-011 |
| 자원·온도·절전 방지 | 병렬 작업과 야간 수집의 안정성을 관리한다 | REQ-CO-016 |
| 로컬 모델 | AI Hub 장애·한도 소진 때 대체하고, 민감 데이터는 로컬에서 처리한다 | REQ-AI-018, REQ-AI-019 |
| 지식·RAG | 지난 공모전을 재사용하고 제브리스 답변의 근거로 쓴다 | REQ-CO-017, REQ-AI-020 |
| 트렌드 감시 | 기획안의 "왜 지금" 근거다 | REQ-CO-018 |
| 제출물 검사·무결성 | 제출 형식을 검사하고 제출 버전을 증명한다 | REQ-DEV-018, REQ-DEV-019 |
| 공고 수집·검증 | 공식 원문과 수정 이력의 원본이다 | REQ-OPP-001, REQ-OPP-002, REQ-OPP-020, REQ-OPP-021, REQ-OPP-022, REQ-OPP-023, REQ-OPP-024, REQ-OPP-025, REQ-OPP-026, REQ-OPP-027 |
| 업무 원장·일정 분석·복구 | 모든 기록의 원본, 마감 역산 일정, 장애 복구 | REQ-CO-019, REQ-FEAT-008, REQ-OPS-009 |

### 4.2 이설 → 통합 백엔드 + Discord 봇

| 기능 | 이동 위치 | 역할 | [요구사항](REQUIREMENTS.md) |
|---|---|---| --- |
| 음악·음성 채널 | — | **삭제** (D4) | REQ-TEAM-002 |
| 공고 수집 (`contests`, `opportunity-candidates`, `fetch-fallback`, `contest-time`) | 백엔드 수집 모듈 | 포털을 넓게 훑는 수집. 공식 원문 검증과 같은 원장에 기록한다 | REQ-OPP-001, REQ-OPP-002 |
| GitHub, 커밋 피드, 자동화, 웹훅 | 백엔드 기록 모듈 (Discord 표시부는 봇에 남김) | 활동 기록, PR·CI 상태, 제브리스 "PR 요약" | REQ-DEV-001, REQ-DEV-005, REQ-JEB-028 |
| Figma | 백엔드 기록 모듈 | 디자인 버전 기록 | REQ-DEV-002 |
| CI/PR 리뷰 (`review/`, Gemini) | 백엔드 | 테스트·lint 결과는 자동으로, AI 리뷰는 기본 꺼짐 | REQ-DEV-006, REQ-DEV-007 |
| 프로젝트·업무·스크럼·Notion | 백엔드 원장 + 봇 UI | 팀 협업. 제브리스와 Discord 양쪽에서 쓴다 | REQ-TEAM-003, REQ-TEAM-006, REQ-TEAM-007, REQ-TEAM-013 |
| Google 캘린더 | 백엔드 (팀 마감) | 개인 일정은 제브리스 | REQ-TEAM-014 |
| 공모전 피드·대상 매칭·투표·재게시 | 봇 | Discord 알림, 참가 대회 투표 | REQ-TEAM-008, REQ-TEAM-011, REQ-TEAM-012 |
| `job-feed` (합성·오프라인 분류) | 백엔드 | 현장실습·인턴·대외활동 피드 | REQ-OPP-032 |
| `guild-reset`, `command-help`, 프로젝트 허브 UI | 봇 | Discord 서버 관리 | REQ-TEAM-009, REQ-TEAM-015 |

### 4.3 제브리스

| 기능 | 역할 | [요구사항](REQUIREMENTS.md) |
|---|---| --- |
| 음성 대화 (Web Speech, flash-next, supertonic) | 핵심 입출력, 아침 음성 브리핑 | REQ-JEB-001, REQ-JEB-002, REQ-JEB-016, REQ-JEB-017 |
| 회원·개인 일정·`/api/today`·대화 기록 | 개인 데이터의 원본 | REQ-JEB-003, REQ-JEB-004, REQ-JEB-005, REQ-JEB-006, REQ-SEC-001 |
| `OpportunityBrief` | 추천과 변경 알림 판단 | REQ-NOTI-001, REQ-NOTI-002, REQ-NOTI-003, REQ-NOTI-004, REQ-NOTI-005 |
| 박수 `clap.js` | 손 없이 호출 | REQ-JEB-020, REQ-JEB-021 |
| 제스처 `gestures.js` | 카드 넘기기, 기획안 A/B 비교 | REQ-JEB-022, REQ-JEB-023 |
| 비전 `vision.js` | 공고 포스터 촬영 → 원문 추출 → 후보 접수 | REQ-JEB-024, REQ-JEB-025 |
| 홀로그램 `holo.js` | 기획안 체험·시연, 발표 연출 | REQ-JEB-026, REQ-PLAN-008, REQ-PLAN-009, REQ-PLAN-010 |

### 4.4 추가 기능 (F 항목)
| 기능 | [요구사항](REQUIREMENTS.md) |
|---|---|
| 활동 포트폴리오 | REQ-FEAT-001, REQ-FEAT-002 |
| 팀원별 기여 | REQ-FEAT-003 |
| 스크럼 자동 작성 | REQ-FEAT-004 |
| AI 사용 증빙 | REQ-FEAT-005 |
| 회고 → 지식 | REQ-FEAT-006 |
| 정기 대회 사전 알림 | REQ-FEAT-007 |
| 마감 역산 일정 | REQ-FEAT-008 |
| 학사일정 연동 | REQ-FEAT-009 |
| 서류 체크리스트 | REQ-FEAT-010 |
| 심사 기준 자가 점검 | REQ-FEAT-011 |
| 결과 발표 추적 | REQ-FEAT-012 |
| 수집 상태판 | REQ-FEAT-013 |
| 팀원 모집 | REQ-FEAT-014 |
| 통합 질의 | REQ-JEB-028, REQ-JEB-029, REQ-JEB-030, REQ-JEB-031, REQ-JEB-032, REQ-JEB-033 |

## 5. 출입구 (클라이언트)

| 출입구 | 역할 | 권한 원칙 | [요구사항](REQUIREMENTS.md) |
|---|---|---| --- |
| 제브리스 | 메인 앱 | 사용자 인증 | REQ-JEB-003, REQ-SEC-016 |
| Discord 봇 | `/공고`, `/내일정`, `/업무 완료`, `/스크럼`, `/투표`, 프로젝트 허브 | 봇 전용 토큰. 기록은 백엔드에 남긴다 | REQ-TEAM-004, REQ-TEAM-005, REQ-TEAM-006, REQ-TEAM-007, REQ-TEAM-008, REQ-TEAM-009, REQ-TEAM-010 |
| Discord 웹훅 | 마감 임박, 공고 수정·취소, 수집 실패, CI, 검수 대기, 수상 알림 | 발신 전용. URL은 비밀로 관리한다 | REQ-EXT-028, REQ-NOTI-020, REQ-NOTI-021, REQ-NOTI-022, REQ-NOTI-023, REQ-NOTI-024, REQ-NOTI-025 |
| MCP 서버 | 개발 중인 AI 도구가 규정·승인 범위·마감을 조회하고 진행 상황을 기록한다 | 읽기 전용부터 시작한다 | REQ-EXT-019, REQ-EXT-020, REQ-EXT-021 |
| GitHub Action/App | PR마다 제출 형식·금지 파일·AI 규정·테스트를 점검하고 기록을 연결한다 | 규칙 검사, AI 0회 | REQ-EXT-022, REQ-DEV-006, REQ-DEV-007 |
| Figma 플러그인 | 규격·심사 기준·마감 표시, 버전 기록 | | REQ-EXT-023 |
| VS Code 확장 | 현재 업무, D-day, 체크리스트 | | REQ-EXT-024 |
| 브라우저 확장 | 공고 페이지에서 바로 후보 접수 | 공식 원문 검증은 똑같이 거친다 | REQ-EXT-025 |
| ICS 구독 | 구글·애플 캘린더 | 읽기 전용 | REQ-EXT-026 |
| CLI | 조회, 내보내기, 자동화 | | REQ-EXT-027 |

공통 원칙:
- 계산은 백엔드에서 한 번만 하고 결과를 나눠 보낸다. 출입구가 늘어도 AI 호출은 늘지 않는다.
- 출입구마다 토큰과 권한 범위가 따로다.
- 쓰기 권한은 승인을 받은 뒤에만 연다.

## 6. 제브리스 확장 구조

```
입력(음성·텍스트·제스처·박수) → 확장 라우터(키워드·의도 규칙, AI 0회) → 확장 호출(HTTP) → 출력(음성·카드·알림함)
                                       └ 규칙으로 못 고르면 그때만 flash-next로 의도 판단
```

manifest (`jebris/extensions/<id>.json`):

```json
{
  "id": "devlog",
  "version": "1.0.0",
  "schemaVersion": 1,
  "displayName": "개발 기록",
  "keywords": ["PR", "풀리퀘", "커밋", "CI", "디자인 바뀐"],
  "intents": ["devlog.pr_summary", "devlog.ci_status", "devlog.design_changes"],
  "permissions": ["project:read", "activity:read"],
  "endpoint": "${CAREERON_API}/ext/devlog",
  "auth": "extension-token",
  "outputs": ["voice", "card"],
  "ai": { "use": "summary_only", "cacheKey": ["pr.headSha", "intent"] },
  "timeoutMs": 3000
}
```

- 확장이 장애면 해당 기능만 실패하고 본체는 정상 동작한다.
- 확장에는 요청에 필요한 최소 필드만 보낸다.
- 같은 manifest에서 MCP 도구 정의를 생성할 수 있게 필드를 맞춘다 (X 단계).
- 초기 확장: `opportunity`, `devlog`, `team`, `portfolio`, `calendar`.

## 7. AI 사용 정책 (ADR-014 요약)

**AI 0회로 처리:** 수집(HTTP/RSS/API), URL 정규화, 키워드·규칙 필터, 중복 후보, 날짜·정밀도 비교, 자격 규칙(unknown 지원), 상태·권한, 정렬·집계, 일정·알림 스케줄, 멱등성·감사, 테스트 실행, diff와 인용 대조, 사용량 회계, 표준 문구 템플릿, 확장 라우팅(키워드).

**AI 사용:**
- 숨은 공고 검색 리드: 실제 검색 도구가 있는 GPT만 쓴다.
- 비정형 원문에서 조건과 인용 후보를 추출한다.
- 상충하는 근거를 비교한다.
- 기획과 체험 초안을 쓴다.
- 요약 문장을 다듬는다.
- 승인된 코드를 작성하고 리뷰한다.

**호출 규칙:**
- 관련 문단만 보낸다.
- 출력 토큰 상한을 두고, 짧은 추출은 thinking을 끈다.
- 출력은 형식 검증과 원문 인용 대조를 통과해야 쓴다.
- 같은 입력(source revision + task intent + rules version + model config)의 결과는 캐시를 재사용한다.
- 재시도에는 상한과 circuit breaker를 둔다.
- 한도가 소진되면 대기하거나 수동 확인으로 전환한다.
- **최종 결정권은 코드에 있다.**

## 8. 보안·운영 기준

- 외부 텍스트와 모델 출력은 신뢰하지 않는다. 프롬프트 인젝션, SSRF/DNS rebinding, redirect, 첨부 archive bomb·매크로를 각각 테스트한다.
- 비밀값은 Git에도, 모델 프롬프트에도 넣지 않는다. Windows DPAPI(`windows-credential-vault`), 환경변수, 서버 `/etc/jebris/*.env`를 쓴다.
- 멱등 키, outbox, 제한된 재시도, 장애 후 replay를 갖추고, unknown 외부 결과는 조사하기 전까지 재전송하지 않는다.
- 백업과 복구 리허설은 기존 `recovery` 모듈을 확장한다.


### W-1 포털 직접 사용 경계 (2026-12-04)

기존 창립자 admin 인증 → same-Origin POST/JSON → 고정 action 게이트웨이(`src/portal-workspace.mjs`) → loopback v1 서비스 인증 → 기존 workspace 공고·소유자 준비/결정 원장으로 연결한다. 서비스 토큰과 익명 owner 바인딩은 서버에만 있다. 새 DB·마이그레이션·외부 실행·AI 호출은 추가하지 않는다. 공고 목록은 기존 OpportunityRevisionStore.list를 노출하며 source 없는 기본 API는 503이다. 제브리스와 같은 v1 원장을 사용하므로 동일 요청/결정은 같은 결과로 재생된다. 기존 Enterprise 인증 영역과 v1 인증을 교환하지 않는다. 미설정 gateway는 기존 업무·일정·팀 패널에 영향을 주지 않는다.


### F-19/F-20 비동기 읽기와 승인 snapshot (2026-12-04)

기존 prep-request의 optional prepare 훅만 네트워크 공개 읽기를 await하며 transaction은 잡지 않는다. 이후 기존 동기 accept transaction이 현재 revision·멱등을 재검사한다. PlanningKit은 출처 메타데이터와 규정 대조·커리큘럼을 proposal digest에 고정하고, 기존 decision→preparationWork→WorkStore 신뢰 경로가 승인된 snapshot만 복제한다. 일반 API task 입력에서 승인 snapshot을 받지 않는다. 새 schema/table·운영 migration·외부 실행자는 도입하지 않는다. F-18용 builder는 승인 업무 snapshot을 계약화할 뿐 자동 생성/큐 발행을 활성화하지 않는다.


### F-18 전용 큐와 합성 실행 경계 (2026-12-04)

승인/업무 원장 read-only loader → dedicated provision_job queue → generation/lease claim → 동일 marker lookup → 단계별 synthetic provider → fenced receipt 순서다. 세부 프로젝트 내용은 공용 이벤트 피드에 넣지 않는다. 큐 파일과 Enterprise/Personal DB를 혼용하지 않으며 기본 dispatch는 꺼져 있다. 실행기는 단계 전 unknown을 먼저 기록하고, 외부 결과 불명은 조회·대사 전 재생성하지 않는 기존 outbox 원칙을 재사용한다. 생성 코드/결과가 실제 외부 API와 동일하다고 주장하지 않는다. GO-LIVE 전에 운영 source binding/폴링·명시적인 공급자 연결·권한/배포·취소/복구 정책을 별도로 고정해야 한다.
