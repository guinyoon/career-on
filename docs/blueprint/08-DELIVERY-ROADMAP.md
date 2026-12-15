# 08. 파트별 구현 계획과 완료 조건

> BP-13/14/20~25/31~32/40~45의 도구 채택은 [09 기술 선정](09-TOOL-ADOPTION.md), [10 디자인 수용 기준](10-DESIGN-ENGINE-ACCEPTANCE.md), [11 실행 증명](11-INTEGRATION-PROOFS.md)의 PoC를 선행 조건으로 적용한다. 후보 설치나 MCP 연결만으로 기능 완료 처리하지 않는다.

> BP 작업을 [20단원 87개 CU 작업](../curriculum/README.md)으로 세분화했다. 공통 기록과 Notion 공모전 projection은 초기부터 가능하도록 의존 관계를 분리한다. 기존 원장의 활성 상태를 임의로 변경하지 않는다.

> **초기 구현 순서 개정:** [MVP FIRST](../curriculum/MVP-FIRST.md). 아래 Phase/Gate는 최종 완성 기준이며, 최초 개발은 영역별 최소 연결 경로를 우선한다. 공모전 L5나 모든 디자인 QA를 기다리며 독립적인 커리어·Notion·외주 MVP 작업을 차단하지 않는다. 실제 필수 의존성 및 승인·안전 기준은 유지한다.

## 우선순위 원칙
한 공모전의 수직 완주를 첫 목표로 하되 공통 activity/evidence 기록은 초기부터 보존해 나중에 개인 커리어를 자동 생성할 수 있게 한다. 모든 기능을 동시에 구현하지 않는다. 각 단계의 인터페이스·합성 테스트는 먼저 기획하되 운영 실행/통합은 승인된 의존성 이후. 아래 BP-ID는 제안 작업 분해 ID이며 기존 feature-list에 등록된 것으로 간주하지 않는다. 기존 작업 ID/acceptance/기록은 보존, 조율자가 매핑·새 항목 승인·정합화한다.

## Phase 0: 정합화/기준선
| ID | 개발/문서 작업 | 기존 참고 | 완료 조건 |
|---|---|---|---|
| BP-00 | README/AGENTS/GUINYOON-MAP/PLAN/CODEX/WORKFLOW/handbook 권위 관계 통일 | 현재 12-14 V1 범위, 과거 D29 | 현행 목표·범위·안전 정책 하나, 과거 지시 비활성 표시, 링크 검사 |
| BP-01 | 모든 브랜치/미커밋/코드·실배포 SHA/DB·계약/작업 원장 조사 | WORKFLOW, feature-list, PROGRESS | 기능별 구현/합성/실환경/승인 분리 표, 미확인 명시 |
| BP-02 | 기존 원장에 BP→기존 ID/REQ/owns/dependencies 매핑, 보류 scope 분류 | 125개 당시 원장 | 과거 제브리스/Studio 작업을 임의 실행/삭제/완료 변경하지 않음; 실제 제품 milestone 별도 |
| BP-03 | 테스트 fixture/환경/CI/evidence template, 비공개 자료 분리 | existing tests, GO-LIVE | L0~L3 baseline, staging 승인 절차, secret scan, 재현 가능 |
기존 root src 의존성 경계, 승인·worktree·병합 규칙 우선. D30 등 과거 정책과 충돌하면 설계 결정 요청. main은 release branch, 기존 develop 통합 유지. 기본 브랜치의 낡은 README는 별도 승인된 docs PR/방식으로 정리. develop 전체를 문서 때문에 main에 merge하지 않는다.

## Phase 1: 공모전·협업·실행
| ID | 파트 및 구현 단위 | 재사용 | 수용 기준 |
|---|---|---|---|
| BP-10 | source health/공식 원문/정정/마감/dossier, 후보와 검증 구분 | contest-feed, outbox, opportunity contracts | DC-02, 실제 공식 자료 1건, 실패/부분 분리 |
| BP-11 | 두 worker route/identity/lease/status/stop/restart | BOT-01/02, role-task ledger, mobile relay | DC-01/04/07/08/12 |
| BP-12 | 기획 후보/근거/feedback lifecycle/최종 합의 | BOT-03, planning-findings, 기획 지식 | DC-05/06/09, blocker 0, blind holdout |
| BP-13 | 산출물 renderer, form field mapping, package manifest | existing artifact/workflow, 기존 양식 자료 | 요구 양식의 실제 PDF/DOCX/HWPX/PPTX 중 필요한 포맷, 페이지/글자 수/근거, 실제 파일 QA |
| BP-14 | browser local agent/extension, 입력·readback/승인/receipt | X-7, contest-browser-agent | B0~B3, DC-10, 안전 중단/변경/권한 |
| BP-15 | 승인된 실제 한 건 complete/receipt/outcome, 회고 | schedule, Gmail outbox | DC-13, B4, 실제 L5 및 품질 평가; 외부 승인 불가 시 blocked |
| BP-16 | 활동·증빙 projection/decision log 자동 기록 | F-1/F-2/F-4/PS-I1~I4 | 개인정보 미포함 기록·기여 구분·권한·중복, 경력 vault에는 승인된 read-only import만 |
Gate 1: 실제 공고 하나가 수집→독립 기획→양 봇 같은 최종 승인→요구 산출물→사용자 검토/입력→공식 접수 또는 명시적 승인 대기/차단으로 이어짐. end-to-end 성공은 실제 접수증까지 확인됐을 때만 주장. mock/blocked를 성공으로 승격 금지.

## Phase 2: 디자인 및 개발 자동화
| ID | 작업 | 의존/기존 | 완료 |
|---|---|---|---|
| BP-20 | Notion PRD/요구사항/ADR sync adapter | BP-00/01, 기존 integrations | 생성/수정 sandbox page, version conflict, 권한 |
| BP-21 | Design scanner/토큰 및 DesignSpec schema | BP-13/14, 04 | 기존 테스트 웹 desktop/mobile 분석, stable component mapping |
| BP-22 | Figma native 제작 PoC/bridge | BP-21 | editable frames/components/variables/auto layout, 수정/버전/권한 검증 |
| BP-23 | UI/UX review/QA/code mapping | BP-22 | 디자인→Storybook/코드→visual + a11y, 실제 개선 근거 |
| BP-24 | 승인 명세→Issue/task→격리 실행→PR/CI | P4-B, BOT-04, F-18 | OS sandbox/security, diff/test/review, approval digest |
| BP-25 | 개발 release/preview/UAT/rollback, GitHub audit | BP-24 | 실패 복구, 승인된 preview, 요구사항별 증거 |
Gate 2: 자체 테스트 웹사이트 1개에서 Notion→Figma→GitHub→테스트→preview 전체. 외부 계정/편집 권한/모델 실행은 별도 승인, 실패를 문서 완성으로 대체 금지.

## Phase 3: 외주 사업
| ID | 작업 | 의존 | 완료 |
|---|---|---|---|
| BP-30 | 회사 공개 홈페이지/문의 및 고객 인증·포털 | Gate 2 | 접근성/반응형, 공개 허가 포트폴리오, tenant 분리 |
| BP-31 | 웹/Discord 고객 상담 어댑터, ticket inbox | BP-30 | synthetic 대화→요구 초안, 고객 격리, 중복 메시지 없음 |
| BP-32 | 카카오 공식 채널 챗봇/스킬, 상담 handoff | BP-31 | 테스트 채널 권한/콜백/timeout/rate limit, 사람 이관 |
| BP-33 | 범위·견적·계약 승인/변경 요청 | BP-31 | 고객·창립자 버전 합의, 임의 견적 확정 금지 |
| BP-34 | 외주 디자인/개발 재사용, 고객 시연/수락/납품 | BP-23/25/33 | synthetic 고객 업무 완주/수락/납품 manifest |
| BP-35 | 운영·유지보수·정산·수익·법적 조건 | BP-34 | 실제 승인된 pilot, 회고·비용·계약/개인정보 정책 |
Gate 3: 합성 고객 1건 full E2E, 별도 승인된 실제 고객 1건은 외부 업무 가능성과 품질 평가 후.

## Phase 4: 커리어 및 개인 웹 업무
| ID | 작업 | 의존/기존 | 완료 |
|---|---|---|---|
| BP-40 | 기존 개인 Studio read-only inventory와 승인된 배치/격리 | PS-M0/M1/M3, 05 | 비공개 원본 보존, 기존 데이터/계약 매핑, 개인 ACL |
| BP-41 | 활동 import/cursor/evidence/claim/role attribution/metric | BP-16/40 | 일별 수집 및 draft 검수, 중복/정정/AI/팀 기여 구분 |
| BP-42 | 채용 source adapters, 공고/기업 dossier 및 match | BP-10/41, job-feed | 고졸/학생/공공/민간 자격 및 우대, 공식 revision·부분 실패 |
| BP-43 | master/기업별 이력서·자소서·포트폴리오 편집/템플릿 | BP-41/42, 기존 Studio | 두 상이한 직무, 사실/근거·길이/블라인드, PDF/공식 양식 QA |
| BP-44 | 지원 관리·브라우저 매핑/승인·면접/결과 | BP-14/43 | 모의 지원/receipt/결과, 개인정보 외부 전송 gate |
| BP-45 | 일반 신청 task template 및 사이트별 조건/권한 | BP-14 | 행사/교육/근무 등 모의 workflow, 승인 실사이트 1건 |
Gate 4: 사용자 원본/개인 vault 검증, 별도 배치 승인, 기업별 문서 품질 비교, 실제 지원/일반 신청은 사용자 지정 건에 별도 승인. 별도 Portfolio Studio/제브리스 프로젝트를 자동 재활성화하지 않는다.

## 지속적인 R&D/운영
실제 incident 또는 반복 수작업을 개선 backlog로 등록. 원인·증거·빈도·영향·기존 대안·비용·개선 목표. 공식 도구/OSS 먼저 조사, 버전/license/SBOM/권한/유지보수/보안/운영비를 기록. 최소 PoC→독립 리뷰→실측/회귀→승인된 release. 필요한 bridge/renderer/scanner/agent를 자체 개발. 실패 개선을 이유로 권한을 스스로 올리지 않는다. 예산/리드타임/성공률/품질/개입 수를 추적한다.

## 개발 AI 실행 계약
각 task 시작 시 요구사항·기존 구현·관련 테스트·owns·의존·승인 확인, 설계 선택/수용 조건 작성, 작은 worktree/브랜치, 단위 및 통합 검증, 독립 review, evidence 및 원장 조율자 보고. PR/merge/deploy는 기존 승인 규칙. 완료는 해당 요구사항을 증명하는 테스트와 실제 산출물, 필요한 층위(L0~L5) 충족; 부분 구현/외부 승인 미확인=partial/blocked. 
상태 원본은 기존 feature-list.json. 새 목표/진행도는 기존 원장과 요구사항 매핑 뒤 milestone 보고서로 생성; 101/125 같은 과거 분모를 전체 제품 완성률로 쓰지 않음. 이 청사진은 검토안이므로 승인 전 기존 개발/보안 지시를 무효화하지 않는다.
