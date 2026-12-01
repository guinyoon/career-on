# ADR-014: 규칙 우선, AI는 규칙으로 안 되는 곳에만

Status: accepted
Date: 2026-12-01
Decision owner: 창업자
Related: ADR-001 code-first, docs/program/ARCHITECTURE.md §7, GUINYOON/HANDOVER.md §4, feature-list P2-B · P4-A · F-14

## Context

- [확인] 구인윤은 이미 code-first 원칙(ADR-001)을 따른다. `research/ceo-desk/usage-routing.mjs`가 후보 접수, 중복, 자격 규칙, 마감 비교, 알림 등을 `local_engine`(모델 0회)으로 분류한다.
- [확인] 제브리스는 모든 메시지마다 flash-next를 호출한다. 이설의 리뷰 기능은 Gemini를 호출한다 (`src/services/review/gemini-review-provider.ts`).
- [확인 GUINYOON/HANDOVER.md §4] AI Hub 한도는 flash-next 하루 10,000크레딧이고, 최대 10개 키가 계정 한도를 공유한다. 기본 플레이그라운드 호출은 1회에 약 123크레딧을 썼다. 출력을 제한한 API 호출은 3건에 약 8.33크레딧이었다.
- 창업자 원칙: 규칙과 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다. 할루시네이션을 금지한다.

## Decision

세 프로그램 모두 아래 정책을 따른다.
1. **AI 0회 영역**은 코드로만 처리한다. 범위는 ARCHITECTURE §7 목록이다. 이 경로에는 "모델 호출 0" 회귀 테스트를 둔다.
2. **AI 사용 영역**의 모든 호출은 공통 규칙을 거친다.
   - 관련 문단만 보낸다.
   - 출력 토큰 상한을 둔다.
   - 짧은 추출은 thinking을 끈다.
   - 결과는 형식 검증과 원문 인용 대조를 통과해야 쓴다.
   - 캐시 키 = source revision + task intent + rules version + model config.
   - 재시도에는 상한과 circuit breaker를 둔다.
   - 한도가 소진되면 대기하거나 수동 확인으로 전환한다.
3. **최종 결정은 코드가 한다.** 권한, 상태 전이, 자격 확정, 마감 확정을 모델 출력만으로 바꾸지 않는다.
4. AI 리뷰(Gemini 등)는 기본으로 끈다. 켜면 사용량을 회계에 기록한다.
5. 크레딧 사용량은 구인윤 재무(`finance`)에 기록하고, 예산 초과 시 경보한다.

## Consequences

- 긍정: 비용과 지연이 줄고, 결과를 재현할 수 있으며, 할루시네이션이 들어올 경로가 줄어든다.
- 부정: 규칙을 유지보수하는 비용이 든다. 규칙이 놓치는 자연어 요청은 fallback 경로가 필요하다.

## Verification evidence

- 정책 문서화만 했다.
- 회귀 테스트 "규칙 경로 모델 호출 0"은 P2-B와 P4-A 수락 기준에 포함했다.

## Rollback

해당 없음 (정책). 개별 경로 변경은 ADR로 기록한다.
