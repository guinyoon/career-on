# ADR-013: 제브리스는 manifest + HTTP 확장으로 기능을 붙인다

Status: accepted (창업자 결정, 구현 전)
Date: 2026-12-01
Decision owner: 창업자
Reviewers: 독립 리뷰 대기
Related: docs/program/ARCHITECTURE.md §6, feature-list P2-B · F-14 · X-3

## Context

- [확인] 제브리스 `AssistantService.handle`은 모든 사용자 메시지를 flash-next에 보내 `{"intent","answer","schedule"}` JSON을 받는다 (`jebris/src/main/java/jebris/service/AssistantService.java`). 새 기능을 넣으려면 시스템 프롬프트와 본체 코드를 함께 고쳐야 한다.
- 앞으로 공고, 개발 기록(PR·Figma), 팀(스크럼·투표), 포트폴리오, 캘린더 등 기능이 계속 늘어난다. 이 기능들은 다른 언어로 된 다른 프로그램(구인윤 백엔드)에 있다.
- 창업자 요구: 기능은 전부 연결하되 프로그램은 분리하고, 제브리스 확장을 쉽게 만든다.

## Options considered

| 옵션 | 장점 | 단점 |
|---|---|---|
| A. 현상 유지 (본체에 직접 추가, LLM이 의도 판단) | 단순 | 메시지마다 AI 호출, 본체 비대화, 장애 전파 |
| B. Java 플러그인(JAR) 로딩 | 빠른 호출 | 다른 언어 기능을 붙일 수 없음, 클래스로더 보안 |
| **C. manifest(JSON) + HTTP 엔드포인트** | 언어 무관, 장애 격리, 권한을 확장 단위로 분리, MCP와 필드 호환 | 네트워크 지연, 확장 토큰 관리 |
| D. MCP를 내부 프로토콜로 직접 사용 | 표준 | Java Servlet 쪽 클라이언트 성숙도·운영 부담 [미확인] |

## Decision

옵션 C를 택한다.
- 확장 라우터는 **키워드·의도 규칙을 먼저 적용**한다. 규칙으로 고르지 못할 때만 flash-next로 의도를 판단한다.
- manifest 필드: `id, version, schemaVersion, displayName, keywords, intents, permissions, endpoint, auth, outputs, ai, timeoutMs`. 스키마는 `contracts/v1/extension-manifest`(P0-01)에 둔다.
- MCP 노출은 같은 manifest에서 생성할 수 있도록 필드를 맞추되, 별도 작업(X-3)으로 한다.

**Invariants:**
- 확장 실패는 본체 응답을 깨뜨리지 않는다 (타임아웃 후 안내 문구).
- 확장에는 최소 필드만 전달하고, 개인 프로필 전체는 보내지 않는다.

## Consequences

- 긍정: 새 기능 추가가 manifest와 서버 엔드포인트 추가로 끝난다. 명확한 요청은 AI 호출이 0회가 된다.
- 부정: 확장마다 토큰과 타임아웃을 관리해야 한다. 키워드 규칙의 오탐과 미탐을 테스트로 관리해야 한다.

## Security and privacy

- 확장 토큰은 확장별로 발급하고 permissions 범위만 허용한다.
- 응답의 텍스트는 신뢰하지 않는 데이터로 취급하고, 화면 출력 시 escape한다.
- 확장 응답을 그대로 LLM 프롬프트에 넣을 때는 인젝션 방어 규칙을 적용한다.

## Operations and observability

- 확장별 호출 수, 지연, 오류, 타임아웃을 기록한다.
- 장애가 난 확장은 circuit breaker로 일정 시간 건너뛴다.

## Migration and compatibility

- 기존 LLM 의도 경로는 fallback으로 유지한다.
- 기존 일정 추출 기능은 `calendar` 확장으로 옮기지 않고 본체 기능으로 남긴다 (개인 데이터이기 때문).

## Verification evidence

P2-B 로컬 커밋 `feba77b`의 합성 검증에서 일치한 질의 20건의 flash-next 호출은 0건이었다. 확장 오류와 시간 초과가 본체에 전파되지 않음을 확인했다. 운영 백엔드, 카드·오디오와 운영 지표는 미검증이다.

## Rollback

라우터를 비활성화하면 기존 LLM 경로로 복귀한다.

## Approval record

- Founder decision: 2026-12-01 승인 (대화 기록)
