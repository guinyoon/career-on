# V1 검수 인계 요약

작성일: 2026-11-30

## 목적

업무가 `in_review` 상태에 도달했을 때 독립 검수자가 원본 업무 화면을 다시 조립하지 않도록, 저장된 업무 투영을 버전 고정된 Markdown 인계 자료로 제공한다.

## 구현

- `src/v1-review-handoff.mjs`: 순수 함수 `buildV1ReviewHandoffSummary`를 추가했다.
- `src/v1-founder-dashboard.mjs`: 창립자 업무 상세 투영에 검수 대기 업무의 `reviewHandoff`를 포함한다. 검수 대기 상태가 아니면 `null`이다.
- `web/portal.html`, `web/portal.js`, `web/portal.css`: 업무 상세에 요약 미리보기와 복사 버튼을 추가했다.
- `web/messenger.js`: 메신저 로그아웃 버튼에 실제 로그아웃 핸들러를 연결했다. 기존 로그아웃 함수는 세션·화면 정보를 초기화하지만 버튼 클릭 이벤트가 누락되어 있었다.

## 요약에 포함되는 항목

- 업무 ID와 버전, 프로젝트·분류, 상태, 직무, 마감일
- 등록된 출처 URL (공식성 및 최신성은 별도 검증)
- 업무 요청, 완료 기준, 제출 근거
- 차단 사유와 전용 검수 경로 제한
- 최근 실행 10건, 이벤트 10건, 변경 이력 10건
- 검수 체크리스트와 권한·판단 경계

## 안전 경계

- DB 스키마 변경이나 마이그레이션을 수행하지 않는다.
- 업무 상세 읽기 투영만 사용하며 원본 상태·버전·검수 기록을 변경하지 않는다.
- 메타데이터는 한 줄로 정규화하고 사용자 작성 본문은 인용 블록으로 감싼다. 목록과 필드 길이를 제한한다.
- `awaitingReview`는 상태가 검수 대기임을 뜻할 뿐, 현재 사용자의 검수 권한을 뜻하지 않는다. 실제 검수 권한은 기존 독립 검수 로직에서 별도로 확인한다.
- 전용 검수 경로가 필요한 항목은 요약에 표시하지만 일반 승인 경로를 열어 주지 않는다.
- 복사는 브라우저 사용자 동작일 뿐, 승인·보완·직원 권한·실행·외부 제출·결제·모델 호출을 수행하지 않는다.
- 로그아웃 시 요약 화면과 복사 상태를 비운다.

## 검증

- `test/v1-review-handoff.test.mjs`: 생성, 버전 결속, 목록/본문 제한, 줄바꿈 인젝션 방어, 미제출 상태, 잘못된 입력을 검증한다.
- `test/v1-founder-dashboard.test.mjs`: 검수 대기 투영과 전용 검수 차단을 확인한다.
- `test/manual-company-portal.browser.test.mjs`: 실제 Chromium에서 요약 표시, 클립보드 복사, 검수 완료 후 숨김, 로그아웃 화면 정리를 확인한다.

## 남은 운영 조건

인계 자료 생성은 독립 검수자를 대신하지 않는다. 실제 후보 평가·직원 활성화는 별도 검수 권한 및 사람의 판단을 거쳐야 한다.

## V1 GPT 독립 검수 통합

- `reviewer.html`, `reviewer.js`, `reviewer.css`를 V1 포털 정적 자산으로 등록했다.
- `/api/gpt-handoffs` 읽기, 상세, 감사 이력, 독립 검수, 최종 승인 API를 별도 reviewer 요청 경로로 연결했다.
- assessor authority에는 `people:assess`와 `work:review`, approver authority에는 `people:activate`와 `work:approve`를 함께 부여하도록 준비·활성화 절차를 갱신했다.
- 작성자는 자기 결과를 검수할 수 없고, reviewer는 최종 승인할 수 없으며, approver는 결과를 검수할 수 없다.
- 최종 승인 역시 실제 업무 완료나 실행 권한을 부여하지 않는다.
- 창립자 상단 메뉴에 `GPT 결과 검수`를 추가하고 직원 자격 심사와 구분했다.

## 검증 결과

- `npm run verify`: 종료 코드 0. JavaScript 386개 파일 구문 검사 통과, 168개 소스 모듈·368개 로컬 import에서 누락 0·순환 0, 전체 Node 테스트 종료 코드 0
- 실제 Chromium 기능 테스트 4개 통과: 창립자 포털, 메신저, 특별 지시, GPT 작업대
- V1 reviewer API 권한·정적 자산 테스트 포함 관련 단위 테스트 20개 통과
- `git diff --check`: 공백 오류 없음. Windows CRLF 변환 경고만 확인됨

## 라이브 반영 상태

- `scripts/v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal -Port 5190 -Check` 통과.
- 사전 점검: configuredWorkers=0, configuredCandidates=8, operationStarted=false, modelCalled=false.
- 기존 5190 프로세스는 이번 reviewer 라우트 통합 전 코드로 실행 중이다. 새 `/reviewer` 자산/API는 제어된 재시작 후 적용된다.
- 운영 상태를 임의로 종료하지 않았다. 창립자 확인 후 `scripts/restart-v1-founder-portal.ps1`의 `-ConfirmRestart` 절차로 백업 후 재시작한다.
