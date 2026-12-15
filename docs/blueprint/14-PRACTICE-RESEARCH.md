# 14. 실무 조사 및 기술 선택 기록 (2026-12-15)
조사 범위: 전문 제품 설계/개발/운영 지침, 채용 이력 관리 사례, Notion 공식 API, 기존 GUINYOON 코드. 공개 문서 및 README 수준 확인이며 설치/라이선스 전체 분석/실계정 PoC는 미실시. 외부 사례는 요구사항 설계의 참고이며 성능이나 유지보수를 보증하지 않는다.

| 출처 | 실제 확인한 패턴 | GUINYOON 채택 결정 | 검증 |
|---|---|---|---|
| [Google small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html), [review](https://google.github.io/eng-practices/review/reviewer/looking-for) | 작게 분해된 변경과 코드 리뷰 | 기존 feature ledger/worktree 유지; curriculum task마다 작은 diff, 테스트, 독립 리뷰 | CU task evidence |
| [Google Cloud ADR](https://docs.cloud.google.com/architecture/architecture-decision-records) | 결정과 배경/이력 보존 | ADR template: context, alternatives, decision, consequences, reconsider trigger, evidence | 변경 결정 trace |
| [GOV.UK user needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs), [prototype](https://www.gov.uk/service-manual/design/making-prototypes), [usability](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) | 사용자 문제→프로토타입→과제 기반 검증 | 13 UX workflow, 실제 task success 관측 | UX-05 |
| [GOV.UK design system](https://design-system.service.gov.uk/community/develop-a-component-or-pattern/), [criteria](https://design-system.service.gov.uk/community/contribution-criteria/) | 근거 있는 패턴/컴포넌트 검수 | 실제 재사용/상태/접근성/문서화 | DS-04/05/11 |
| [Figma team Dev Mode](https://www.figma.com/best-practices/how-figma-uses-dev-mode/), [Code Connect](https://www.figma.com/blog/introducing-code-connect/) | 디자인 변수와 구현된 컴포넌트 연결 | native node/variable/instance→code binding, Storybook 선택 | DS-07/09/13 |
| [Playwright best practices](https://playwright.dev/docs/best-practices), [locators](https://playwright.dev/docs/locators) | 독립 browser context, 사용자 지향 locator, 실제 결과 assertion | 합성 폼/실패 주입, 승인된 tab policy, role/label/testid 우선 | IT-02/03 |
| [AWS outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) | 상태 변경과 메시지 발행의 불일치 방지, 소비자 멱등 | 기존 outbox에 Notion projection 추가, uncertain reconcile | NA-03/04 |
| [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) | 환경별 승인 및 제한, plan 차이 | native protection 사용 가능 시 우선, private plan 제약 시 기존 승인 gate 유지 | release negative test |
| [Google SRE monitoring](https://sre.google/workbook/monitoring/), [toil](https://sre.google/workbook/eliminating-toil/) | 지연/트래픽/오류/포화 및 반복 업무 제거 | source health, queue lag, model/worker failure, sync drift, manual intervention | ops runbook |
| [Job Application Tracker](https://github.com/waddington/job-application-tracker), [project site](https://waddington.github.io/job-application-tracker/) | local-first, CV version, interview rounds, history, notes/files | 화면/데이터 패턴 참고; 프로젝트 사이트는 Apache-2.0 표기, 실제 SHA/license 검증 전 코드 채택 금지 | NA-01, UX-05 |
| [Ayushs6 tracker](https://github.com/Ayushs6/job-application-tracker), [mquadros job tracker](https://github.com/mquadros/job-tracker) | 제출 문서 per application, 버전 비교, pipeline | 기존 Studio에 정확한 제출 artifact archive 추가; 새 tracker 전체 도입 보류 | NA-09 |
| [Notion request limits](https://developers.notion.com/reference/request-limits), [webhooks](https://developers.notion.com/reference/webhooks), [views](https://developers.notion.com/reference/create-view), [files](https://developers.notion.com/guides/data-apis/uploading-small-files) | rate limits, 이벤트 후 조회, 뷰 API, 파일 lifecycle | REST v2026-03-11 기존 adapter 확장, private root, outbox/리비전, readback | NA-01~13 |
| [JSON Resume](https://jsonresume.org/schema), [Reactive Resume](https://github.com/reactive-resume/reactive-resume) | 경력 교환 구조/문서 편집 후보 | 기존 Studio 원장/증빙 중심, export/renderer 비교; 교환 포맷을 truth store로 쓰지 않음 | IT-13 |

## 채택하지 않는 방식
- Notion을 단일 DB로 삼아 업무와 제출 원본을 모두 관리: 원격 장애, 권한, 파일 버전/정합성 문제. SQLite/vault 원본 + Notion projection.
- 지원 tracker를 통째로 fork: 이미 경력 원장/프로젝트/공고/편집기 기반이 존재. 필요한 기능/UX만 참고. 검증된 라이선스와 구체적 부족 기능이 있을 때만 code reuse.
- Figma 캡처만으로 native design system 완료: 컴포넌트/변수 연결 및 실제 편집·코드 반영 별도 검증.
- 새 workflow 플랫폼, agent framework, vector DB를 선제 도입: 기존 durable queue/검색/SQLite 한계 실측 우선.
- 무차별 자동 지원/자동 외주 가격 확정: 실제 자격·문서/계약 및 책임, 사용자 가치 저하. 승인 및 개인/고객 데이터 경계 유지.

## 다음 기술 검증 기록 양식
Candidate, requirement, current implementation, alternative, upstream URL, pinned SHA/version, license/transitive, environment, test ID, input digest, observed output, elapsed/resource/cost, manual steps, failure mode, decision, fallback, reviewer, date. 승인된 코드/문서 증거 없는 경우 NOT_RUN. 외부 계정 기능 및 exact API schema는 PoC에서 재확인.
