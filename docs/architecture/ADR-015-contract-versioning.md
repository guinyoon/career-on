# ADR-015: 서비스 간 계약은 JSON Schema로 버전 관리하고, 소비자 테스트가 먼저 바뀐다

Status: accepted (창업자 승인 2026-12-01, D15)
Date: 2026-12-01
Decision owner: 창업자 (제안자: 조율자)
Related: docs/program/ARCHITECTURE.md §3, docs/program/API.md, feature-list P0-01 · P0-02 · P0-03

## Context

- 통합 후에도 제브리스(Java), 통합 백엔드(Node), `apps/discord`(TS), 외부 플러그인은 서로 다른 언어로 된 다른 프로그램이다.
- 같은 데이터(기회, 마감, 승인)를 각자 해석하면 날짜 정밀도, unknown 값, 멱등 키 같은 의미가 어긋난다. 이번 인수인계에서 발견한 결함 두 개(배치 충돌 무시, 출처 단위 비교)도 의미 정의가 비어 있던 곳에서 나왔다.

## Options considered

| 옵션 | 판단 |
|---|---|
| 문서(표)로만 정의 | 실행으로 검증되지 않아 금방 어긋난다 |
| OpenAPI 전체 도입 + 코드 생성 | Java Servlet·의존성 0 Node 환경에서 생성기 부담이 크다 [가정] |
| **JSON Schema 파일 + 공유 fixture + 각 언어의 경량 검증 테스트** | 의존성 없이 시작할 수 있고, 나중에 OpenAPI로 묶을 수 있다 |

## Decision

- 계약 원본은 `career-on/contracts/v1/*.schema.json`이다. fixture는 `contracts/v1/fixtures/{valid,invalid}/`에 둔다.
- 모든 메시지에 `schemaVersion`을 둔다.
  - 필드 추가(선택 필드)는 같은 버전에서 허용한다.
  - 필드 삭제, 의미 변경, 필수화는 새 메이저 버전(`v2/`)으로 한다.
- **변경 순서:**
  1. 스키마와 fixture를 바꾸는 PR
  2. 모든 소비자 계약 테스트 갱신
  3. 생산자 변경
  4. 구버전 지원 종료 공지 (최소 1개 릴리스 유지)
- 공통 규칙:
  - 시간은 ISO-8601 + 오프셋으로 쓴다.
  - 날짜만 있는 값은 `YYYY-MM-DD`와 `precision:"date"`로 쓰고, 기준 시간대는 `Asia/Seoul`이다.
  - 미확인 값은 `null` + 상태 `unknown`이다. 추측한 값을 넣지 않는다.
  - 식별자는 불변이다. 정정은 새 revision으로 한다.
- 멱등: 쓰기 요청은 `idempotencyKey` 또는 `batchId` + payload digest를 가진다. 같은 키에 다른 digest가 오면 409다.

## Consequences

- 계약 PR이 먼저 들어가야 하므로 순서가 생긴다. 그래서 WORKFLOW §3에서 계약 작업은 단독으로 진행하게 했다.
- 언어마다 경량 검증기를 둔다. 구인윤은 의존성 0을 유지해야 하므로 필요한 JSON Schema 부분 집합만 구현한다.

## Verification evidence

P0-01 로컬 브랜치 `4d76792`에서 계약 8종과 공유 정의 1개를 작성하고 정상 12건, 비정상 10건과 시나리오 3건을 검증했다. 소비자·서비스 경계 검증은 P0-02/P0-03에 남는다.

## Rollback

새 버전 디렉터리를 제거하고 이전 버전을 유지한다. 구버전을 지우기 전까지 롤백 비용은 낮다.
