# GUINYOON V1 — 8인 교육·부서 자율 운영 리허설
Date: 2026-11-27

## 목적과 범위

실제 AI 모델 호출이나 유료 API 없이, 교육 게이트와 부서별 작업 위임·승인·실행·검수 대기 흐름을 격리된 임시 SQLite 데이터베이스에서 검증했다. 모든 입력과 직원은 테스트 픽스처이며, 실제 V1 스테이징 데이터베이스는 변경하지 않았다.

## 1. 8개 직무 교육 게이트 시뮬레이션

현재 선발된 8개 직무 슬롯 각각에 대해 별도의 후보자·등록 관리자·평가자를 생성했다. 공통 교육 1~5단계를 독립 평가자 역할의 테스트 픽스처가 검토한 뒤, 6단계 직무 실기 과제가 노출되는지 확인했다.

- 후보자: 8명
- 테스트 교육 제출 및 검토: 40건 (8명 × 5단계)
- 부서 간 지식 상담: 8건
- 6단계 직무 실기 과제 잠금 해제: 8명
- 후보 상태 유지: 8명
- 실제 활성화: 0명
- 업무 권한 부여: 0건
- 모델 호출·외부 실행·추가 비용: 0

이 결과는 교육 시스템의 상태 전이와 권한 게이트가 작동한다는 뜻이다. 테스트 픽스처의 PASS를 실제 AI 역량이나 실제 직원의 교육 이수로 간주하지 않는다.

## 2. 직무별 실기 배정

| 직무 | 역할별 실기 매뉴얼 | 캡스톤 시나리오 |
|---|---|---|
| A-R001 대표이사 | A-P01 사업 투자와 철수; A-P02 경영 지표 왜곡 방지; A-P03 의사결정 회고 | 제한 자원에서 3개 사업 비교 후 1개 철수 결정 |
| B-R001 경영전략·운영실장 | B-P01 업무 흐름과 병목; B-P02 전자행정과 위임전결; B-P03 운영 연속성 | 동시 사업의 마감 충돌 재계획 |
| C-R004 산업·시장 연구원 | C-P01 근거 중심 문헌·통계 조사; C-P02 실험·인과 분석; C-P03 예측과 시나리오 | 경기 변화가 고객·투자 가설에 미치는 영향 비교 |
| D-R008 기획 책임자 | D-P01 공고 적격성 및 변경 감지; D-P02 심사 항목별 증빙 설계; D-P03 제출 패키지 및 모의 심사 | 변경 공고에 맞춘 기획 및 제출 점검 |
| H-R002 소프트웨어 아키텍트 | H-P01 의미 있는 코드와 변경 리뷰; H-P02 아키텍처 및 기술 평가; H-P03 배포 및 비동기 신뢰성 | 권한 철회·네트워크 실패가 있는 서비스 구축 |
| J-R001 독립 감사실장 | J-P01 위험 기반 감사 및 시정; J-P02 AI 도구·권한 보안; J-P03 법무·권리 검토 | 근거와 권한 결함이 섞인 산출물 감사 |
| M-R001 인사·플랫폼운영실장 | M-P01 직무 역량 시험과 배치; M-P02 성과와 가상 보상; M-P03 커리온 자체 개선 | 도구 변경 및 실패 직원 재교육·재배치 |
| N-R001 정보보호책임자 | N-P01 관제·사고 대응; N-P02 AI/접근권한 및 개인정보 통제; N-P03 안전한 보안 시험·공급망 관리 | 악성 외부 문서와 권한 철회 사고 대응 |

각 매뉴얼은 역할별 절차, 중단 규칙, 산출물 필드, 검토 경계, 수용 시험을 포함한다. 실제 실기 제출과 독립 평가가 완료되기 전까지 권한은 부여되지 않는다.

## 3. 부서 자율 운영의 로컬 도구 리허설

B-R001과 C-R004를 대상으로 임시 V1 스테이징 DB를 새로 만들고, 각 직원에게 해당 태스크 권한을 별도로 부여했다. 창립자 역할의 작업 작성자와 도구 승인자는 분리했다. 두 부서는 고정 입력을 사용하는 sample-summary 로컬 도구만 실행했다.

- 실행 부서: B, C
- 직원 및 작업 권한: 2명 / 2건
- 도구 계획 및 독립 승인: 2건 / 2건
- 관리 사이클: 3회 + 동일 사이클 재호출 멱등성 확인
- 도구 실행 영수증: 2건
- 검수 대기 초안: 2건
- 최종 승인 또는 업무 완료: 0건
- 외부 모델 호출·Provider 예약·외부 효과·추가 비용: 0
- WIP 제한: 2 유지

초안은 검수 대기 상태로 남겼다. 검수 없이 자동으로 승인하거나 태스크를 완료하지 않았다.

## 4. 실제 스테이징과 리허설의 구분

실제 v1-rehearsal 작업공간은 테스트와 별도로 유지된다.

- 후보 직원: 8명
- 실제 기록된 stage 1 제출: 8건
- 독립 평가: 0건
- 활성 직원: 0명
- task grant: 0건
- 미해결 운영 이슈: 17건
  - D부서 공식 마감 확인: 8건
  - M부서 업무 권한 부여 전 검토: 9건

마감이 확인되지 않은 공모전 업무에 임의의 마감일을 넣지 않았다. 교육 미완료 후보에게 업무 권한을 부여하지 않았다. 위 이슈들은 자동 해소 대상이 아니라 증거·승인 대기 항목이다.

## 5. 보안 결정

모델 프롬프트에서 12개의 host-injected 도구가 확인됐다. CLI 기능 17개를 비활성화하고 MCP 서버를 0개로 설정해도 해당 도구는 남아 있었다. 따라서 실제 Codex 모델 호출은 계속 NO-GO다.

추가로 자동충전 상태, Provider 측 결제 통제, 생산 환경 외부 송신 차단, 독립 검수자 서명 키가 확인되지 않았다. 실제 AI 직원의 교육·실무 투입은 아직 승인하지 않았다.

## 검증 명령

- node --test test/v1-academy-department-simulation.test.mjs
- node --test test/v1-department-autonomy.test.mjs
- node --test test/codex-pilot-readiness.test.mjs

두 시뮬레이션은 임시 디렉터리에서만 실행되며 실제 v1-rehearsal 데이터베이스를 수정하지 않는다.


## Appendix A. Eight-department end-to-end autonomous control-plane simulation

A further isolated simulation covered all eight staffed first-role departments: A, B, C, D, H, J, M and N. Each department received one synthetic internal task and one active synthetic employee fixture. Each task used the deterministic local sample-summary tool, with a separate tool approver. The management service dispatched one task per cycle and enforced WIP=2. Separate reviewer and final-approver fixture identities reviewed and accepted the resulting drafts.

- Departments: 8 / 8
- Synthetic active workers: 8
- Task grants: 8
- Independently approved local tool plans: 8
- Tool execution receipts: 8
- Draft artifacts: 8
- Independent fixture reviews: 8
- Separate fixture final decisions: 8
- Completed tasks in the temporary simulation DB: 8
- Provider reservations: 0
- Model calls, external effects and additional spend: 0
- WIP limit: 2, maintained throughout
- Same-cycle replay: idempotent

The test uses synthetic academy completion and synthetic reviewer/approver identities in a disposable database. It demonstrates the workflow engine, not real AI competence, real employee qualification, or permission to run company work. No record in the actual v1-rehearsal workspace was changed.
