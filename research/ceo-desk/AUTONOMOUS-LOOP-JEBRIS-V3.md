# V3.0 — 자율 순환 경영 및 J.E.B.R.I.S 연동 설계
2026-12-01 KST / 설계 및 오프라인 검증 / 현행 제품 운영 정책 변경 없음
## 1. 사용자 요구와 책임
시작 버튼을 누르면 회사가 업무를 스스로 선정하고, 중지 버튼을 누를 때까지 유효한 작업을 수행한다. 업무가 없으면 공모전/사업 탐색, 기존 결과 반증, 추가 근거 조사, 평가 기준 개선, 일정 정합성 검사를 진행한다. 동일 GPT 기반의 CEO/실무 역할을 우선한다. 로컬 LLM 및 별도 직원 계정은 제외한다.
사용자의 실제 중지 명령은 최우선이며, 추가 지출 기본 0원, 외부 발송/제출/배포/권한 변경 등은 별도 승인. 사용 한도 또는 인증 실패, 저장소 오류, 정책 위반 시에는 유효한 중지/대기 상태로 전환하고 원인을 표시한다. 중지를 누르지 않아도 안전 및 사용한도 제약은 적용된다.
## 2. 실제 실행 방식 (공식 문서 재검토)
우선 후보: Sign in with ChatGPT의 ChatGPT plan usage. OpenAI 공식 개발 문서는 로컬 개인 프로젝트와 오픈소스 앱에서 적격 Plus/Pro 계정의 구독 사용량으로 Responses 호출을 지원한다고 설명한다. 별도 권한 동의와 로컬 보안 저장 필요. 기존 ChatGPT 대화 접근은 지원하지 않는다. store:false, stream:true, 컨텍스트 직접 입력; 미지원 도구/필드 준수. 계정 적격성, 실제 모델/웹 검색 접근, 사용량 및 유료 크레딧 동작은 연결 전 검증 필요. 무제한 무료 호출을 전제하지 않고, 사용량 한도/비용 불명 시 중단한다. 원격 호스팅/유료 앱 전환 시 별도 승인 및 접근 확인.
대안: 공식 Codex app-server/SDK, 로컬 thread/resume, interrupt, 도구 제한. 사용자 요구가 별도 Codex 연동을 후순위로 둔 만큼 지금은 대안. Workspace Agents trigger API는 공개된 워크스페이스 에이전트용이고 일반 개인 채팅용이 아님. ChatGPT Work 이벤트 기반 작업은 지원되는 앱 이벤트 범위에서만 사용 가능; 현재 웹의 임의 버튼을 기존 대화에 연결하는 수단으로 가정하지 않는다.
구현은 인터페이스부터 분리한다: provider.run({context,task,abortSignal,runId}); provider.cancel(runId); provider.capabilities(); provider.usage(); provider.verifyAuth(). 문서의 미지원 기능을 요청하지 않는다. 인증 토큰을 브라우저, git, 로그, GPT 컨텍스트에 넣지 않음. 유료 API 키 자동 폴백 금지.
## 3. 실행 제어
관리자 인증 뒤 POST /company/runs/start, POST /company/runs/stop, GET /company/status (제안 경로). idempotency key, CSRF/Origin 확인, 역할·소유권 검증. 시작 성공은 요청 수락이며 모델 실행 확인과 구별. STOPPED→STARTING→RUNNING→STOPPING→STOPPED, WAITING_USAGE/WAITING_AUTH/BLOCKED/FAILED 별도. 세션 ID와 generation(중지/재개마다 증가), lease와 heartbeat, 실행 시각, 작업 수, 실제 마지막 성공, 현재 차단 이유, 비용/한도 상태를 저장.
중지: 새 작업 claim 차단, 실행 중 요청 취소 시도, 하위 프로세스 종료 확인, 체크포인트, 늦게 오는 이전 generation 결과 격리. 외부 시스템에서 이미 끝난 행동은 되돌렸다고 주장 금지. 재시작은 명시적 시작 후 미완료 체크포인트부터. 기본 세션 정지; 크래시/재부팅 시 자동 재가동하지 않음. 실행 중 UI 닫힘과 중지 명령은 구분(단, 허용된 실제 운영 정책 범위 내). 상태가 불확실하면 실행 중 표시 금지.
## 4. 회사 루프
Observe: 현재 시간(Asia/Seoul), 프로젝트/업무/자료/마감/특별지시/실행/사용량 확인.
Plan: 종료·보류·중복·기간 만료 제외. 사용자 우선 지시→임박한 공식 마감→의존성 해제→사업 가치. 발견/일정/품질 개선은 일정 주기로 공정하게 선정.
Execute: 구체 산출물 단위로 분해, 독립 읽기/조사 병렬; 동일 파일/프로젝트 변경은 직렬. 기본 하나의 모델 실행 슬롯, 성능·한도 검증 후 확대. 대기 중 상태만으로 실적을 집계하지 않는다.
Evaluate: 규정·출처·실현성·차별성·테스트·사용자 요구 비교. 원본 주장-근거 연결. 판정/정확도/테스트 미실행/반대 근거 저장.
Improve: 구체 결함과 새 증거가 있는 경우만 수정; 원래 결과 및 점수 보존. 개선이 반복되지 않으면 다른 업무로 전환. 동일 업무에서 2회 연속 개선 없음 또는 3회 수정(제안 초기값)이면 보류/전환, 무한 반복 금지.
Commit: generation 및 version 일치 확인, 원자적 결과·상태·이력 저장, 근거 없는 통과 금지. 계획/결과/독립 심사/제출 상태 별개.
Discover: 실행할 적격 업무가 없으면 새 공모전 탐색, 기존 기관/시장 반증, 평가 사례 확장, 일정 검사. 변경 없음이면 쿨다운 후 재탐색. 동일 링크/주최·공모명·회차로 중복 식별. 한전 KPS 기존 제외 조건 유지. 공식 원문 변경 우선, 기한의 date/instant 분리.
## 5. Loop + Harness + Graph engineering
Graph: 공모전 R0/R1/R2→R3→P1/P2→P3/P4→D1→Q1 등 의존성/게이트 유지. 신규 작업도 DAG.
Loop: 업무 결과 개선, 증거 갱신, 사업 발굴/우선순위, 전체 운영 회고라는 네 가지 반복을 분리. 각 사이클에 목표·관측·행동·결과·실패원인·다음 시도 기록.
Harness: 구조화 입출력, 도구 권한 allowlist, 비용/한도/정지, 격리, lease, 관찰 가능성, 검증, 재개. 모델이 정책·권한 자체를 변경하지 않도록 분리.
Evals: 고정 평가 세트 + 실제 오류에서 얻은 회귀 사례 + 별도 검증 세트. 모델 점수와 결정론 검사 분리. 잘못된 자격 승인, 잘못된 마감, 근거 누락, 중복, 날짜만 있는 공고 시각 추측, stale approval, 중지 후 결과 commit 등을 측정. 개선 제안은 diff/검증을 기록해 검토 후 반영. 자동으로 자체 평가 기준 낮추거나 테스트 삭제/우회 금지.
근거: OpenAI Agent Improvement Loop, Anthropic Building Effective Agents, OpenAI Sign in with ChatGPT cookbook 및 preview limitations.
## 6. 공모전 및 일정
공식 공고 수집→참가가능성→중복→기관 적합성→기존 기술→연구/기획/PoC→제출물. 공모전 AI 규칙/저작권 확인. 날짜/시각/장소/출처/공고 개정 이력/제출·발표·본선 상태를 기록. 참가 가능성 불명은 HOLD. 후보 일정과 확정 일정 분리. 사내 일정은 자동 생성/갱신, 개인 일정과 겹치면 알림/조정 후보. 개인 일정 변경/외부 일정 추가는 범위 및 승인 정책에 맞게 수행. 정확한 마감 시간 없으면 시간 미확인; 23:59를 만들지 않는다. 일정 버전 및 외부 eventId 매핑, 취소 기록 보존.
## 7. JEBRIS 현재 확인과 방향
GitHub yeondon125/jebris main, README 및 AssistantService/ScheduleDAO/ChatApiServlet/TodayApiServlet 확인. PR #1, #2 모두 merged. Java/JSP/Servlet/Tomcat, Oracle JDBC, Jeb flash-next 및 supertonic, Web Speech API. PR1 웹캠/MediaPipe 동작 및 박수 호출, PR2 홀로그램. AssistantService의 intent는 chat/add_schedule/query_schedule이고 최근 6개 대화와 14일 일정 입력; ScheduleDAO는 member_id 기준 조회·변경. 기존 intent를 그대로 회사 명령에 확장하면 자유로운 LLM 출력으로 권한 있는 작업을 직접 수행할 위험이 있으므로 명시적 typed company command 및 서버 권한 검증을 추가하는 설계.
제브리스 = 개인 비서 / 커리온 = 사업 원장·회사 실행 권한 / 구인윤 = 제어 및 실행 엔진. 제브리스 Oracle과 커리온 SQLite 직접 공유 금지. 서비스별 별도 데이터/인증. 토큰은 서버 측 보관. 초기 읽기 전용 company.status, company.upcoming, company.report. 다음 company.start/stop/instruction (창립자 인증, 확인 UI 또는 명시적 음성 의도, 재생/중복 방지, 서명/nonce/만료, idempotency). company.stop 최우선. 음성 응답은 실제 API 결과에서 생성; 가동 확인 불가하면 모른다고 말함.
학교 서버의 JEBRIS가 개인 PC의 localhost에 직접 닿지 않으므로 초기 로컬 JEBRIS 및 로컬 GUINYOON에서 검증. 이후 허용된 인증 터널 또는 사용자 승인된 중계 서비스. 공용 인터넷에 관리 API 직접 노출 금지. 최소 권한 연결, 개인정보 전체/마이크·영상·비밀키를 회사로 전송하지 않음. 일정은 회사 eventId/revision/상태/공식출처만 주고받으며 개인 일정은 가용 시간 또는 충돌 여부만 최소 공유(사용자 동의).
## 8. 계약 초안
Command: commandId, action(enum status/start/stop/instruction), founderId(서버 인증에서 도출), issuedAt, expiresAt, idempotencyKey, optional instruction bounded text. 일반 텍스트/LLM 출력/웹 내용은 명령 권한이 아님.
Status: runId,generation,state,providerConnected,activeTask,completedArtifacts,blockedReason,lastHeartbeat,lastVerifiedAt,usageState,spendConfirmed,sourceVersion.
CalendarEvent: sourceSystem,eventId,revision,title,kind,startsAt(nullable),localDate,timezone,precision,status(tentative/confirmed/cancelled),sourceUrl,updatedAt. date-only 시간 미설정. 개인 일정으로의 미러링은 별도 연동 승인/중복 검증.
Events: run.started/stopped, task.claimed/result_received/reviewed, schedule.changed, approval.required, quota.blocked. 중복 전송 허용/수신 멱등, 순서·버전 확인.
## 9. 인수 및 개발 순서
P0 (이번): 공식 연동 조사, JEBRIS 현재 코드/PR 확인, 상태/루프/계약 설계, 오프라인 상태 제어 모의 검증.
P1: 공식 인증 흐름 PoC (사용자 실제 동의, 모델 검색, 비용/한도 확인, 1회 응답, 취소/실패). 계정 연결 없는 가동 성공 표기 금지.
P2: 기존 연구 desk와 모델 어댑터 연결, durable state/lease/stop, 결과 기록, 단일 실제 연구 사이클. G0/G1 및 승인된 구현 범위 검증.
P3: 반복 작업 3회 이상, 유휴 탐색, 일정 등록·수정·취소, 품질 평가 및 새 근거 기반 개선, 재시작/중지/한도 회귀 테스트. 제품 웹 시작·중지 버튼과 실제 동작 연결.
P4: JEBRIS 상태/일정 read-only, 이후 명령형 연동과 사용자 승인/인증, 취소 및 중복 시험.
P5: 운영 품질 회고/테스트 보강, 실제 사용량 관찰. 자율 운영의 성과와 시험 증거가 있는 범위에서만 출시.
## 10. 참고 URL (2026-12-01 확인)
https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
https://developers.openai.com/blog/codex-as-a-platform
https://developers.openai.com/workspace-agents/trigger-runs
https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt
https://developers.openai.com/cookbook/examples/agents_sdk/agent_improvement_loop
https://www.anthropic.com/engineering/building-effective-agents
https://github.com/yeondon125/jebris/pull/1
https://github.com/yeondon125/jebris/pull/2
https://github.com/yeondon125/jebris/blob/main/README.md
https://github.com/yeondon125/jebris/blob/main/src/main/java/jebris/service/AssistantService.java
https://github.com/yeondon125/jebris/blob/main/src/main/java/jebris/dao/ScheduleDAO.java
