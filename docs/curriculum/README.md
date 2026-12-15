# GUINYOON 개발 커리큘럼 (검토안)
20개 단원 / 87개 작업 / 168개 선행 관계. 제품 청사진에서 실행 단위로 분해한 제안이며 현재 feature-list의 공식 작업 상태가 아니다. 모든 task PROPOSED. BP/기존 ID는 매핑하여 중복 개발하지 않는다.
- [00~04 기존 시스템·공통·AI·Discord·기획](00-04-tasks.md)
- [05~09 피드백·문서·브라우저·공모전·Notion](05-09-tasks.md)
- [10~14 Figma·개발·홈페이지·외주·경력](10-14-tasks.md)
- [15~19 채용·개인 업무·운영·R&D·통합](15-19-tasks.md)
- [작업 계약 JSON](task-plan.json), [검증기](validate-plan.mjs), [실행·실환경 runbook](runbooks.md), [역할별 프롬프트 계약](prompt-contracts.md)
- [제품 전체 문서](../blueprint/README.md), [화면 명세](../blueprint/13-SCREEN-SPEC.md), [Notion·제출 기록](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

## 우선순위 개정 (2026-12-15)
**[MVP FIRST — 전체 연결 우선](MVP-FIRST.md)** 를 먼저 읽는다. 초기에는 모든 업무의 최소 작동 경로를 연결하고, 기존 87개 CU는 완성/고도화 교본으로 유지한다. 초기 착수는 MVP의 실제 필수 의존성을 기준으로 조율하되 기존 완료·보안·승인 기준은 약화하지 않는다.

## 실행 절차
1. 창립자가 청사진/범위를 승인하기 전에는 읽기/설계 검토만. CU-00-01에서 현행 기준선 확인. 조율자가 CU→BP→기존 task/REQ/owns 매핑. 새로운 task ID를 기존 feature-list에 넣기 전에 validator/권한/상태를 검토한다. 기존 done을 자동 취소하거나 가짜 done을 생성하지 않는다.
2. 작업자는 의존 작업의 실제 evidence 및 현재 코드 SHA를 확인한다. 순번이 아닌 DAG 기준. 실제 계정 접근/외부 효과가 막혀도 독립 합성 작업은 진행 가능. 실제 gate를 통과한 것으로 간주하지 않는다. Career의 기본 activity 기록 및 Notion archive는 초기부터 개발 가능하고, 실제 개인 Studio 연동은 별도 승인.
3. 작업 시작 전에 exact files, API contract, migration plan, 집중 테스트 파일/명령, 라이선스, 예상 예외, rollback을 작업 카드에 확정. CU는 변경 범위를 너무 넓게 잡는 경우 더 작은 PR로 분해. 기존 코드로 충족하면 재구현하지 말고 증거 제시.
4. 승인된 isolated worktree에서 fail-first regression → 최소 구현 → targeted test → 전체 기존 회귀 → 독립 리뷰 → required finding 해결 → 증거 등록. 테스트를 약화하거나 근거를 생성하지 않는다.
5. 개발 결과 보고: task ID, base/head SHA, owns, actual files, 요구사항/계약, 설계 결정, 테스트 명령/exit/실측 수치, 실패/skip, artifact hash, reviewer/remaining finding, security/privacy, rollback, external effect, 다음 가능한 task. 조율자만 feature-list/PROGRESS를 변경.
6. 문서·계획 자체를 검증하려면 `node docs/curriculum/validate-plan.mjs`. 출력은 DAG/구조 검증뿐이며 소프트웨어 실행·기능 완성을 의미하지 않는다.
7. 실제 제출/배포/외부 전송/개인 데이터·계약/결제는 기존 승인 범위. 정책 충돌 시 중단. 실제 접근 불가능하면 BLOCKED와 정확한 요구 조건을 기록한다.
