# GUINYOON 제품 청사진 (검토안)
기준: 2026-12-15, develop d5a81d390b3716ded0a16292105d1d41ebe82c76. 이 브랜치는 제품 명세 검토용이다. 기존 코드/운영/승인 정책을 변경하지 않는다. 창립자 승인 및 기존 원장 정합화 후 활성 명세로 승격한다.

## 읽는 순서
| 문서 | 책임 |
|---|---|
| [01-PRODUCT](01-PRODUCT.md) | 최종 목표, 제품 범위, 화면, 사용자 시나리오 |
| [02-ARCHITECTURE-DATA](02-ARCHITECTURE-DATA.md) | 실행 구조, 저장 형식, API, 이벤트, 권한, 복구 |
| [03-CONTEST-AND-BOTS](03-CONTEST-AND-BOTS.md) | 공고 수집, 두 봇 기획, 검수, Discord 운영 |
| [04-DESIGN-DEV-OUTSOURCE](04-DESIGN-DEV-OUTSOURCE.md) | Notion/Figma/GitHub, 회사 웹, 상담·납품 |
| [05-CAREER-STUDIO](05-CAREER-STUDIO.md) | 실제 활동 기록, 기업별 포트폴리오·이력서·자소서, 지원 |
| [06-BROWSER](06-BROWSER.md) | 신청·웹폼, 로컬 브라우저, 제출 상태 |
| [07-TEST-RELEASE](07-TEST-RELEASE.md) | 실환경 테스트, 회귀·품질·보안·운영 게이트 |
| [08-DELIVERY-ROADMAP](08-DELIVERY-ROADMAP.md) | 파트별 작업 단위, 의존성, 기존 기능 재사용, 수용 기준 |
| [09-TOOL-ADOPTION](09-TOOL-ADOPTION.md) | 검증된 도구 선별, 라이선스, 자체 개발 기준 |
| [10-DESIGN-ENGINE-ACCEPTANCE](10-DESIGN-ENGINE-ACCEPTANCE.md) | 실제 Figma native 제작·웹 구현·디자인 QA |
| [11-INTEGRATION-PROOFS](11-INTEGRATION-PROOFS.md) | 도구별 실제 실행·산출물 검증 및 실패 대안 |
| [12-SUBMISSION-ARCHIVE-NOTION](12-SUBMISSION-ARCHIVE-NOTION.md) | 지원·공모전 실제 제출 기록, Notion DB·자동 동기화 |
| [13-SCREEN-SPEC](13-SCREEN-SPEC.md) | 22개 화면 상세, UX·와이어프레임·사용성 검증 |
| [14-PRACTICE-RESEARCH](14-PRACTICE-RESEARCH.md) | 전문가 실무·오픈소스·공식 API 조사 |
| [15-IMPLEMENTATION-CONTRACTS](15-IMPLEMENTATION-CONTRACTS.md) | 제출 이력·Notion SQL/API 계약 초안 |

**개발 순서:** [20개 단원 개발 커리큘럼](../curriculum/README.md) — 87개 작업, 실행 runbook, 역할별 prompt, 기계 판독용 계획. 검토안 승인 후 기존 원장에 매핑한다.

**초기 개발 우선순위:** [MVP FIRST](../curriculum/MVP-FIRST.md) — 전체 핵심 업무를 먼저 연결하고 실제 사용 후 고도화. 87개 CU는 상세 완성 기준으로 유지.

## 규범 관계
- 제품 목표/범위: 이 검토안 승인 후 01을 단일 기준으로 삼고 GUINYOON-MAP/AGENTS/PLAN/CODEX/handbook의 현행 지시를 정합화한다. 과거 원문은 이력으로 보존한다.
- 상태 원본: 기존 docs/program/feature-list.json. 새 작업 ID는 승인 후 조율자가 등록한다. 이 브랜치에서 done/acceptance를 수정하지 않는다.
- 보안/외부 효과: 기존 AGENTS, WORKFLOW, GO-LIVE, 실제 승인 및 더 제한적인 권한 조건을 유지한다. 상충 시 실행하지 않고 승인 요청한다.
- 현행 코드 탐색: [시스템 지도](../GUINYOON-MAP.md), [공모전 로직](../CONTEST-AUTOMATION.md), [브라우저 PoC](../CONTEST-BROWSER-AUTOMATION.md), [기획 지식](../CONTEST-PLANNING-KNOWLEDGE.md), [진행 기록](../program/PROGRESS.md), [경력 계약 설계](../program/PORTFOLIO-STUDIO.md).
- 이 공개 문서에는 실제 개인/고객의 이력서, 원본 경험, 비밀, 운영 DB, 상담 내용, 실제 접수증을 넣지 않는다. 예제는 합성 데이터다.
- 구현 상태: 확인된 코드/기록과 향후 제안을 구분한다. 실서버 접속 및 코드 실행은 이 문서 작업에서 수행하지 않았다.
