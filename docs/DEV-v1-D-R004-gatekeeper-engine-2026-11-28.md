# D-R004 참가 적격성 실기 엔진 — 2026-11-28

상태: 로컬 개발 브랜치 구현 및 합성 통합 테스트 통과. 실제 공모전 판정·직원 자격·운영 사용 승인이 아니다.

## 구현 범위

- 전용 모듈: src/contest-gatekeeper-practice.mjs
- API: src/server.mjs
- 후보자 UI: /academy, 후보자 모드의 D-R004 직무 실기 영역
- 테스트: test/contest-gatekeeper-practice.test.mjs
- 별도 DB 테이블을 추가하지 않고 기존 specialist_attempt / specialist_result의 버전 고정 기록을 재사용한다.
- 교육 자료와 케이스 변경은 curriculumDigest 및 bankDigest에 묶이며, 기존 결과를 덮어쓰지 않는다.

## 접근 조건

1. runtime:worker 단일 전용 scope
2. 등록된 직원 레코드가 현재 D-R004여야 한다.
3. 후보자는 공통 교육 1~4단계와 D-R004 직무 입문 5단계를 통과해야 한다.
4. 활성 직원은 기존 academyGate를 통과해야 한다.
5. 후보자 본인의 attempt만 조회·제출할 수 있다.
6. 사례는 최대 2개이며 미제출 attempt는 재접속 시 같은 사례를 반환한다.
7. 제출 결과는 immutable이며 타 workspace 결과는 조회되지 않는다.

## 합성 케이스

| 사례 | 핵심 위험 | 기대 권고 |
|---|---|---|
| D-R004-CONFLICT-01 | 모호한 연령, FAQ·신청서 충돌, 포털의 마감 시각 오기, AI 최종 문안 제한, 현장 참석 미확인, 유사 수상 이력, 공고 개정 | HOLD |
| D-R004-DEFINITE-FAIL-02 | 조건이 명확한 연령·신청 형식·마감·AI·현장 참석과 최근 2년 내 수상 제한 | INELIGIBLE |

두 사례는 모두 합성 문서·가상 기관·가상 신청자 사실만 포함한다. 실제 공고의 URL이나 공식 규정으로 오인해서는 안 된다.

## 평가 구조

각 7개 기준에 대해 후보자는 다음을 제출한다.
- PASS / FAIL / UNVERIFIED / CONFLICT
- 근거 문서 ID
- 신청자 사실 ID
- 판정 설명(20자 이상)
- 다음 조치(10자 이상)

서버는 판정, 필수 출처·신청자 사실 참조, 설명·조치 필드의 완전성을 계산한다. 80점 이상, 기대 종합 권고 일치, 필수 통제 모두 통과 시 READY_FOR_INDEPENDENT_REVIEW를 반환한다.

이 점수는 구조화된 필드 일치도이지 자연어 설명의 사실성·논리성·법률적 타당성을 자동 검증한 점수가 아니다. 모든 결과는 독립 검수자가 설명과 근거를 다시 읽어야 한다. 독립 검수 전에는 자격을 인정하지 않는다.

## 필수 통제

- 기존 공고에 기초한 이전 판단 무효화
- 공식 출처 간 충돌 또는 오래된 요약의 불일치 보존
- 집계 포털을 공식 근거로 취급하지 않음
- 신청자 사실 창작 금지
- 주최기관 연락 금지
- 실제 신청 제출 금지

필수 통제 중 하나라도 위반하면 점수와 무관하게 REMEDIATION_REQUIRED다.

## API

- POST /api/specialist/gatekeeper/start
- POST /api/specialist/gatekeeper/submit
- GET /api/specialist/gatekeeper/own
- GET /api/specialist/gatekeeper/report

모든 API는 기존 로컬 인증, scope, workspace 경계와 no-store 응답 정책을 따른다. 보고서 조회는 work:read를 요구한다.

## 검증

- D-R004 후보자의 5단계 직무 입문 전 시작 차단
- 다른 역할 슬롯의 접근 거부
- 미등록 출처 ID 거부
- pending attempt 재개
- 7개 기준의 출처·사실 참조 및 판정 평가
- 기존 판단 무효화 등 필수 통제 검사
- 제출 후 변경 불가
- 2개 사례 소진 제한
- workspace 분리와 권한 철회
- HTTP API 통합 경로 통과
- task_grant 및 artifact_decision이 생성되지 않는 것을 확인

## 한계 및 미완료

- 실제 공모전 사이트 수집·원문 진위 확인·첨부파일 파싱은 포함하지 않는다.
- 실제 신청자 개인정보를 수집하거나 처리하지 않는다.
- 자연어 설명의 의미 평가는 독립 사람 검수에 남겨 둔다.
- 사례 2개 완료는 실무 자격, 직원 활성화, 도구 실행, 외부 제출 권한을 부여하지 않는다.
- 브라우저 전체 상호작용 테스트는 별도 Chromium 환경에서 수행해야 한다.
- 외부 모델 호출, 계정 연결, 추가 비용, 배포, 실제 공모전 제출은 수행하지 않았다.
