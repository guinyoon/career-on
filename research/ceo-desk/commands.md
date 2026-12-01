# AI CEO 운영 진입점
별도 관리자 UI 없이 ChatGPT가 연결된 로컬 저장소에서 읽고 처리한다.
- node research/ceo-desk/desk.mjs status — 전체 현황
- node research/ceo-desk/desk.mjs next — 프로젝트당 첫 준비 작업, 최대 10개
- node research/ceo-desk/desk.mjs packet CP01 — 업무·기존 근거·제약
- node research/ceo-desk/desk.mjs verify — 참조·의존성·연구 경계 확인
"진행해": 다음 업무를 조회하여 실제 조사. "전체 현황": 상태와 근거 보고. "이 공모전": 공식 식별자 및 중복 확인. "외주": 상세 명세·수용 조건·독립 검수·승인 확인.
실제 수행 후 work.json의 해당 항목에 증거·종료 시각·판정 기록. PASS 없이는 종속 업무 준비 완료로 간주하지 않는다. 기존안과 탈락 기록은 보존한다. 중요한 결정은 decisions.md에 기록한다. 출처 인덱스는 이전 조사 링크이며 재검증이 아니다.
제품 개발·CLI 자동 실행·운영 DB 변경·권한 부여·외부 제출은 승인 전 금지. 연결 불가 시 마지막 확인 상태만 보고한다.

## CEO 업무 병목 진단 (2026-12-01)
- `node research/ceo-desk/desk.mjs triage` — 한국 시간 기준 마감 분류와 업무별 선행 게이트 병목 분석.
- `node research/ceo-desk/desk.mjs triage CP01` — 단일 프로젝트.
- `node research/ceo-desk/desk.mjs triage --as-of 2026-12-01T13:39:00+09:00` — 특정 시점 재현.
- 마감일만 있는 경우 시각을 추정하지 않음. 미검증 마감은 별도 분류하고 회고 대상은 신규 제출 업무와 분리한다. 저장된 정보의 분류이며 공식 공고 실시간 재검증은 아니다.
- `bottlenecks`는 통과하지 않은 선행 작업과 그 작업 때문에 대기하는 후속 업무 수를 나타낸다. 여러 병목이 같은 후속 업무에 영향을 줄 수 있어 건수는 합산하지 않는다.
- `start`는 연구 단계의 의존성 충족만 의미한다. 실행 승인, 제출 승인, 직원 자격, 제품 변경 권한을 뜻하지 않는다. `status CP01`의 전체 집계는 전체 포트폴리오이며 프로젝트 상세만 필터링된다.
- 검사: `node --test research/ceo-desk/desk.test.mjs research/ceo-desk/triage.test.mjs`.
