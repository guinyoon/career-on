# ADR-012: 이설을 구인윤 저장소로 통합하고 실행은 분리한다

Status: accepted (창업자 결정, 구현 전)
Date: 2026-12-01
Decision owner: 창업자
Reviewers: 독립 리뷰 대기
Related: docs/program/ARCHITECTURE.md §2, feature-list P1-C · P1-D; GUINYOON/HANDOVER.md §1의 "독립 유지" 원칙을 이 ADR이 대체한다

## Context

- [확인] 이설(`sunwoo162/iseol-bot`, 창업자 본인 저장소)은 TypeScript Discord 봇이다. 공고 수집(`src/services/contests.ts`, `opportunity-candidates.ts`)과 GitHub·Figma·캘린더·스크럼·리뷰, 음악·음성 기능을 담고 있다. 의존성은 10개다 (`package.json`).
- [확인] 구인윤(`guinyoon/career-on`)은 외부 의존성 0의 Node 22 ESM이다. SQLite 업무 원장과 공식 출처 수집(`src/official-opportunity-discovery.mjs`)을 가진다.
- 두 저장소가 같은 공고를 각자 수집하고 각자 기록한다. 별도 프로그램으로 두면 후보 전달 API, 인증, outbox, 계약 버전 관리가 필요하다. 이 경로에서 중복과 누락 위험이 생긴다.
- 창업자 결정: 제브리스가 메인이고, 이설과 구인윤은 보조 프로그램이며 합쳐도 된다. 구인윤의 조직 구조는 그대로 유지한다.

## Decision drivers

- 공고 원장을 하나로 만든다 (중복·누락을 구조적으로 제거).
- 구인윤 핵심의 외부 의존성 0과 보안 경계를 유지한다.
- Discord 장애가 수집·기록을 멈추지 않게 한다.
- 구인윤 기존 파일과 조직 구조를 보존한다 (추가만 허용).

## Options considered

| 옵션 | 장점 | 단점 |
|---|---|---|
| A. 현상 유지 (두 저장소, HTTP 계약) | 독립 배포 | 원장 2개, API·outbox·인증 추가 구현, 중복 위험 |
| B. 단일 프로세스로 완전 병합 | 가장 단순 | 무거운 의존성이 핵심에 섞임, 봇 장애가 백엔드로 전파 |
| **C. 단일 저장소 + npm workspace `apps/discord` + 별도 프로세스** | 원장 1개, 의존성 분리, 장애 분리 | workspace 설정, TS/JS 혼재 |

## Decision

옵션 C를 택한다.
- 이설의 수집·GitHub·Figma·기록 도메인 로직은 백엔드(`src/` 하위 새 모듈)로 이동한다.
- Discord 표시·명령 코드는 `apps/discord`로 이동한다.
- 봇은 백엔드 API만 호출하며 자체 원장을 갖지 않는다.
- 음악·음성 채널 기능은 삭제한다.

**Invariants (P1-C 이설 이동 PR에 한정):**
- 이동 PR에서 구인윤 기존 파일은 `package.json`, `package-lock.json`, `README.md`와 명시된 결함 수정 파일 말고는 바뀌지 않는다. 통합 전후 SHA-256 대조로 증명한다.
- 루트 `package.json`의 `dependencies`는 비어 있다.

**Non-goals:** 제브리스 통합, DB 엔진 교체.

## Consequences

### Positive
- 후보 → 검증 → 기록이 같은 트랜잭션 안에서 처리된다.
- 이설↔구인윤 API가 불필요해진다.

### Negative and trade-offs
- 저장소가 커진다.
- 이설의 Git 이력은 원 저장소에 남는다. 이동한 파일에는 출처 커밋 SHA를 기록한다.
- TypeScript가 `apps/discord`에만 존재한다.

### Risks and mitigations
- 운영 중인 봇 전환 위험: 통합본은 테스트 통과 후 창업자 승인으로 전환한다 (HANDOVER B3).
- 원 저장소는 보존하고 아카이브 여부는 나중에 결정한다.

## Security and privacy

- 봇 토큰, Google OAuth, GitHub 토큰은 `apps/discord` 환경 변수에만 둔다. 백엔드는 봇 전용 principal로 범위를 제한한다.
- Discord 공개 채널에 개인정보를 표시하지 않는다.

## Operations and observability

- 두 프로세스는 각각 헬스 엔드포인트를 둔다. 이설에는 기존 `integration-health`가 있다 [확인 tests/integration-health.test.ts].
- 봇이 다운돼도 웹훅 알림(X-1)은 백엔드에서 계속 나간다.

## Migration and compatibility

순서:
1. P0-04로 이설 테스트를 토큰 없이 통과시킨다.
2. 코드를 `apps/discord`로 복사하고 출처를 기록한다.
3. 음악·음성 기능을 삭제한다.
4. workspace를 구성한다.
5. 수집 로직을 백엔드로 이동한다 (P1-D).

봇 데이터(`data/` JSON 상태)의 이동 계획은 `docs/program/erd/iseol.md`에 있다.

## Verification evidence

구현 전이다. 수락 기준은 feature-list P1-C에 있다.

## Rollback

통합 PR을 revert한다. 원 이설 저장소와 운영 봇은 전환 전까지 그대로이므로 서비스 영향이 없다.

## Approval record

- Founder decision: 2026-12-01 승인 (대화 기록)
- Technical review: 대기
