# 프로젝트 킷 (Project Kit) — 학생 공모전·해커톤·장학금 프로젝트 초기 산출물

상태: **제안 템플릿** (2026-12-01). 정책 승인·권한 부여·구현 완료를 뜻하지 않는다.
대상: 구인윤 가상회사가 제브리스 사용자의 실제 공모전·해커톤·장학금 프로젝트를 수행할 때.

## 1. 이 키트는 무엇인가

현업 시니어 팀이 프로젝트 시작 시 만드는 초기 산출물(요구사항 명세서, 플로우차트, 와이어프레임, ERD, API 명세, 기술 스택 결정, 개발 환경, Git 규칙, 테스트 계획, 마감 역산 일정, 위험, 규정 점검, 심사 기준 자가 점검, 제출 체크리스트, 회고)을 **같은 순서와 같은 품질 기준**으로 만들기 위한 양식 모음이다.

- 각 템플릿은 목적, 작성·검토 담당, 입력, 양식, **예시**(가상), 좋은 작성 기준, 증거 링크를 가진다.
- 이미 있는 회사 양식은 복제하지 않고 링크한다.
  - 큰 기술 결정: [ADR-TEMPLATE.md](../../architecture/ADR-TEMPLATE.md)
  - 동작 변경 의도·수락 기준: [CIR-TEMPLATE.md](../../architecture/CIR-TEMPLATE.md)
  - 다중 컨테이너 시스템 설계: [SYSTEM-DESIGN-TEMPLATE.md](../../architecture/SYSTEM-DESIGN-TEMPLATE.md)
  - 공모전 조사·기획 원칙: [contest-research-policy.md](../../contest-research-policy.md)
  - 부서 헌장·책임 경계: [department-operating-model.md](../../department-operating-model.md)
  - 통합 구조·계약(기회 revision, 활동 기록): [ARCHITECTURE.md](../../program/ARCHITECTURE.md) §3, §4.1
- 프로젝트마다 이 폴더를 복사해 `<프로젝트 폴더>/kit/`로 쓰고, 이 원본은 고치지 않는다(원본 개정은 리뷰를 거친다).

## 2. 공통 할루시네이션 가드 (모든 템플릿에 적용)

1. **대회 사실은 검증된 공고 revision만 근거로 쓴다.** 마감, 참가 자격, 주제, 분량, 파일 형식, 심사 기준, AI 사용 규정, 상금·장학 금액, 발표·본선 일정은 반드시 `공고 revision ID + 조항/페이지`를 함께 적는다.
   - revision ID 형식: 기회 계약의 `opportunityId@revision` ([ARCHITECTURE.md §3](../../program/ARCHITECTURE.md)) 과, 공모전 브리프의 `officialSourceIds`에 들어간 독립 검토(PASS) 출처 ID(`evidence_source`).
2. **모르면 `unknown/확인 필요`.** 공고에 없거나 모호한 값은 추측·관례·작년 공고로 채우지 않는다. `unknown/확인 필요`로 적고 확인 담당(예: D-R004)과 문의 초안을 남긴다.
3. **공고가 바뀌면 다시 대조한다.** 새 revision이 생기면 모든 문서의 "대회 사실" 행을 새 revision과 대조하고 버전을 올린다. 이전 revision 기준 행은 삭제하지 말고 취소선과 사유를 남긴다.
4. **사실·추정·제안을 구분한다.** 측정 결과, 가설, 예상 효과, 예시 데이터를 같은 문장에 섞지 않는다.
5. **예시는 가상이다.** 모든 템플릿의 "예시" 블록은 가상의 대회 「2027 가상 청소년 환경 해커톤」(공고 revision `OPP-EX-0001@r3`, 출처 `SRC-EX-01`)과 가상 서비스 「다시봄」(분리배출 도우미 웹앱)을 쓴다. 실제 대회 사실로 인용하지 않는다.
6. 시스템이 공식 사실을 보증하지 않는다는 점을 기억한다. 코드도 `officialFactsVerifiedBySystem:false`, `officialRequirementsVerified:false`, `submissionAuthorized:false`를 반환한다.

## 3. 트랙 선택

| 트랙 | 언제 | 쓰는 산출물 | 공모전 브리프 `outputs` (실제 값) |
|---|---|---|---|
| **A. SW 공모전 / 해커톤** | 동작하는 앱·웹·데이터·AI 산출물을 제출하거나 시연 | 01~15 전부 | `prototype` (+ 필요 시 `document`, `presentation`, `video`, `data`) |
| **B. 아이디어·창업 공모전** | 사업계획서·제안서·피칭 중심, 코드가 없거나 목업 수준 | 01(화면명 대신 "기능/섹션"), 02, 03(목업 수준), 06(도구 선택만), 10, 11, 12, 13, 14, 15 | `document`, `presentation` (+ 선택 `design`, `video`) |
| **C. 디자인 / 영상** | 포스터·UI 디자인·영상 출품 | 01(산출물 요구사항), 02(제작 흐름), 03(레이아웃·스토리보드), 08(파일·버전 규칙만), 09(검수 계획), 10, 11, 12, 13, 14, 15 | `design`, `video` |
| **D. 장학금·학생지원** | 서류·추천서·면접 중심 | [scholarship-track.md](scholarship-track.md) 하나 + 10, 11, 12(자격·서류 규정), 15 | 해당 없음 (코드에 장학금 전용 단계 없음 — 6절 불일치 참조) |
| **E. 실기 대회 연습** | 실제 출품이 아닌 대회 대비 연습(알고리즘·기능경기·해커톤 리허설) | 09(채점 기준 = 테스트), 10, 12(연습 규칙), 13, 15 | 해당 없음 (아카데미·전문 실습 사용, ARCHITECTURE §4.1) |

트랙이 섞이면(예: 창업 공모전 + 프로토타입 시연) 더 무거운 트랙(A)을 기준으로 하고 불필요한 산출물은 "해당 없음 + 사유"로 남긴다. 산출물을 조용히 빼지 않는다.

## 4. 산출물 순서와 단계 게이트 (기존 코드 단계에 정렬)

### 4.1 기존 단계 (코드에서 확인한 실제 이름)

공모전 프로젝트(`kind:'contest'`) — `src/contest-workflow.mjs` `contestStages()`:

| 단계 `stage` | 담당 role slot | 선행 | 코드상 수락 기준 요지 |
|---|---|---|---|
| (브리프) `propose` → `approve` | 제안자 ≠ 승인자 | — | 승인 checks: `officialRequirements`, `eligibility`, `aiRules`, `deadline`, `submissionFormat` 모두 PASS. `productionPolicy.aiUse`가 `application_allowed` / `application_allowed_with_limits`일 때만 단계 생성 (`unknown`, `application_prohibited`이면 제작 차단) |
| `research` | C-R004 | — | 원문 근거·반례·기존 대안 한계·확인 불가 항목, 사실/추정 분리 |
| `plan` | D-R008 | `research` | 문제-원인-해결-산출물-검증 논리, 대안 비교, 창립자 기획 승인. 이후 독립 actor의 `releasePlan`(contest_plan_release) 필요 |
| `output-document` | D-R013 | `plan` | 공식 문항·서식·분량, 주장별 근거 |
| `output-prototype` | H-R002 | `plan` | 구현·테스트 증거, 재현 방법, 실제/모의 기능 구분 |
| `output-presentation` | D-R010 | `plan` | 공식 시간·형식, 시연 실패 대안 |
| `output-video` | G-R012 | `plan` | 길이·해상도·형식, 저작권·자막·재생 |
| `output-design` | G-R010 | `plan` | 규격·해상도·원본·가독성·권리 |
| `output-data` | H-R016 | `plan` | 출처·전처리·재현·데이터 권리 |
| `audit` | J-R005 | 모든 `output-*` | 공식 요건 전수 대조, 오류·반례·저작권·테스트 증거. 제출 승인 아님 |
| `package` | D-R012 | `audit` | 실제 파일 목록·서식·페이지·용량·재생 확인. 제출은 별도 창립자 승인 |

개발 프로젝트(`kind:'development'`) — `src/development-workflow.mjs` `developmentStages()`:

| 단계 `key` | 담당 | 선행 | 요지 |
|---|---|---|---|
| (브리프) `propose` → `approve` | 제안자 ≠ 승인자 | — | 승인 checks: `ownership`, `scope`, `baseline`, `isolation` 모두 PASS. GitHub URL + 40자 base commit 필수 |
| `baseline` | H-R002 | — | 저장소·기준 커밋·작업 트리·소유권·환경·기존 테스트 확인. 코드 수정 없음 |
| `design` | H-R002 | `baseline` | 요구사항 → 인터페이스·위험·테스트 계획·롤백 추적 |
| `build-frontend` / `build-backend` / `build-mobile` / `build-data` / `build-ai` / `build-infra` | H-R005 / H-R008 / H-R006 / H-R016 / H-R010 / H-R014 | `design` | 격리 브랜치, 변경 파일·커밋·재현 가능한 테스트. merge·배포 없음 |
| `integration` | H-R018 | 모든 `build-*` | 실제 테스트 결과, 의존성, 실패, 보안·접근 경계 |
| `audit` | J-R005 | `integration` | 요구사항·코드·테스트 증거·라이선스 독립 검토, 자기 승인 금지 |
| `handoff` | B-R006 | `audit` | 검토된 커밋 ID, 테스트 증거, 마이그레이션·롤백. 배포는 별도 승인 |

모든 단계 산출물은 `artifact` 검토 checks `acceptance`, `evidence`, `safety`가 PASS이고 작성자·검토자·승인자가 서로 달라야 다음 단계 게이트가 열린다.

### 4.2 킷 산출물 ↔ 단계 매핑

| 게이트 | 기존 단계 | 이 단계에서 완성(초안 아님)되어야 하는 킷 산출물 |
|---|---|---|
| G-브리프 | 공모전 `propose`/`approve` | [12 규정·AI 정책](12-rules-and-ai-policy.md) (브리프 checks 5종 근거), [10 일정](10-schedule-wbs.md)의 확정 마감(KST), [11 위험](11-risks.md) 초안 |
| G-조사 | `research` | [01 요구사항](01-requirements.md)의 "문제·사용자·근거" 절, [11 위험](11-risks.md) 갱신 |
| G-기획 | `plan` + `releasePlan` | [01 요구사항](01-requirements.md), [02 워크플로우](02-workflow.md), [03 화면](03-screens.md)(저충실도), [06 기술 스택](06-tech-stack.md) 1차, [10 WBS](10-schedule-wbs.md), [13 심사 기준 대응표](13-judging-self-check.md) 초안 |
| G-개발 착수 | 개발 `baseline` (트랙 A만) | [07 개발 환경](07-dev-setup.md), [08 Git 규칙](08-git-conventions.md) |
| G-설계 | 개발 `design` | [04 ERD](04-erd.md), [05 API](05-api.md), [06 기술 스택](06-tech-stack.md) 확정, [09 테스트 계획](09-test-plan.md), [03 화면](03-screens.md) 고충실도 |
| G-구현 | 개발 `build-*` / 공모전 `output-*` | 09의 테스트 케이스 실행 기록, 01의 진행사항 갱신 |
| G-통합 | 개발 `integration` | 09 결과표(실제 명령·결과) |
| G-검수 | 공모전 `audit` (개발 `audit`) | [13 자가 점검](13-judging-self-check.md) 완료본, 12 재대조 |
| G-패키지 | 공모전 `package` (개발 `handoff`) | [14 제출 체크리스트](14-submission-checklist.md) — 실제 제출은 창립자 승인 |
| 종료 | (코드 단계 없음) | [15 회고](15-retrospective.md) |

트랙 A에서 `output-prototype` 단계 하나 안에 개발 프로젝트 단계 전체가 들어간다. 현재 코드에는 두 프로젝트를 잇는 연결 필드가 없으므로, 공모전 프로젝트의 `output-prototype` 산출물에 개발 프로젝트 ID와 `handoff` 산출물 digest를 직접 적는다(6절 참조).

## 5. RACI (제안)

부서 ID·이름은 `src/department-expertise.json`, role slot은 `src/role-slots.json` 기준이다. [department-operating-model.md](../../department-operating-model.md)와 같이 이 표는 **제안된 RACI 설계**이며 권한을 부여하지 않는다. 창립자 유보 결정(외부 제출·공개·결제·배포)은 항상 창립자에게 남는다. J는 자신이 만든 산출물을 검토하지 않는다.

부서: A 경영진, B 경영전략·운영실, C 세계전략연구소, D 공모전사업본부, E 트렌드사업본부, F 일반사업본부, G 크리에이티브센터, H 기술개발센터, I 재무회계실, J 독립감사실, K 영업·마케팅·홍보실, L 정보자산관리실, M 인사·플랫폼운영실, N 정보보호실.

| 산출물 | R (작성) | A (책임) | C (협의) | I (공유) | 독립 검토 |
|---|---|---|---|---|---|
| 01 요구사항 명세서 | D-R008 기획 책임자 (트랙 A: F-R011 프로덕트 매니저 공동) | D-R001 | C-R004, G-R002, H-R002 | B-R006 | J-R005 |
| 02 워크플로우 | G-R002 UX·UI 책임 | D-R008 | H-R002, F-R012 | B-R006 | J-R005 |
| 03 화면·와이어프레임 | G-R004 UI 디자이너 | G-R002 | H-R004, H-R006(접근성), D-R008 | B-R006 | G-R020 크리에이티브 QA → J-R005 |
| 04 ERD | H-R003 시스템·데이터 아키텍트 | H-R002 | H-R009, N-R010 IAM·개인정보 책임 | H-R007 | J-R005 |
| 05 API 명세 | H-R007 백엔드 책임 (H-R008) | H-R002 | H-R004, N-R006 AppSec | H-R018 | J-R005 |
| 06 기술 스택 결정 | H-R002 소프트웨어 아키텍트 | H-R001 | N-R007 공급망 보안, I-R004 원가·FinOps, H-R013 | B-R006 | J-R005 |
| 07 개발 환경 | H-R014 인프라·릴리스 엔지니어 | H-R013 | H-R012, N-R007 | 팀 전원 | J-R007 (격리·비밀) |
| 08 Git·커밋·PR 규칙 | H-R013 DevOps·SRE 책임 | H-R001 | H-R017, N-R007 | 팀 전원 | J-R005 |
| 09 테스트 계획 | H-R018 테스트·품질 엔지니어 | H-R017 | H-R002, N-R012 보안시험 책임 | B-R006 | J-R005 |
| 10 일정(WBS) | B-R006 PMO·운영조정 책임자 | B-R001 | D-R011 출품행정 책임, 각 단계 담당 | A-R002 | J-R002 |
| 11 위험 관리 | B-R006 | B-R001 | D-R004, N-R001, I-R005 | D-R001 | J-R002 |
| 12 규정·AI 사용 규정 | D-R004 참가 적격성 담당 (D-R011 공동) | D-R001 | N-R008 AI 보안, D-R002 | 팀 전원 | J-R006 준법·지식재산, J-R007 AI 통제 |
| 13 심사 기준 자가 점검 | D-R006 심사전략 분석가 | D-R001 | D-R008, 각 output 담당 | B-R006 | J-R005 산출물 품질·모의심사관 |
| 14 제출 체크리스트 | D-R012 원본서식·렌더 검수관, D-R014 제출·접수 담당 | D-R011 | G-R020, N-R011 | D-R001 | J-R005 → **창립자 제출 승인** |
| 15 회고 | B-R006 | B-R001 | 참여 role 전원 | L-R003 지식 큐레이터, M-R003 직무·교육 | J-R008 시정·이의제기 |
| 장학금 트랙 | D-R011 출품행정 책임 (D-R004 자격) | D-R001 | D-R013(자기소개서 편집), I-R005(금액·일정), N-R011(개인정보) | B-R006 | J-R004 사실·연구 검증관 → **창립자 제출 승인** |

주의: [department-operating-model.md](../../department-operating-model.md)는 D-R004가 현재 공석이라고 기록한다. 공석인 role을 가상의 신원으로 채우지 말고 "공석 — 대행: (실제 승인된 담당)" 으로 적는다.

## 6. 기존 단계 코드와의 불일치 (발견 사항, 2026-12-01 기준)

| # | 불일치 | 영향 | 킷의 임시 처리 |
|---|---|---|---|
| 1 | 프로젝트 `kind`는 `development`, `contest`, `business`, `research`, `internal`뿐이다 (`src/work.mjs`). 장학금·실기 연습 전용 kind/단계가 없다 | 트랙 D·E는 단계 게이트가 코드로 강제되지 않음 | 장학금은 `contest` 브리프의 `outputs:['document']`로 근사하거나 수동 체크로 운영. 코드 추가는 별도 승인 |
| 2 | 공모전 `output-prototype`(H-R002) 단일 단계와 개발 프로젝트 단계(`baseline`…`handoff`)를 잇는 필드가 없다 | 요구사항→ERD→API→테스트 추적이 두 원장에 나뉨 | output-prototype 산출물에 개발 프로젝트 ID·`handoff` digest 기재 |
| 3 | 개발 브리프는 GitHub URL과 40자 `baseCommit`을 요구한다 | 해커톤 첫날(빈 저장소)에는 개발 프로젝트를 만들 수 없음 | 초기 커밋(README·LICENSE·.gitignore) 후 개발 브리프 제안 |
| 4 | 공모전 단계 작업의 `dueDay`가 모두 공고 마감일로 설정된다 (`approve`에서 `b.deadlineKst.slice(0,10)`) | 마감 역산 내부 마일스톤이 작업 원장에 반영되지 않음 | 10-schedule-wbs.md의 내부 마감을 별도 관리 |
| 5 | `schedule-analysis.mjs`는 작업 24개 이하, 분 단위, `calendarModeled:false`, `resourceCapacityModeled:false` | 휴일·수업·인원 제약 미반영 | WBS에 수동 달력 보정 열 추가 |
| 6 | 공모전 브리프에 심사 기준 전용 필드가 없다 (`requirements` 자유 텍스트) | 13 자가 점검이 구조화된 근거를 받지 못함 | 13에서 공고 revision 조항을 직접 인용 |
| 7 | `delivery-preflight.mjs`는 형식 10종(pdf, zip, docx, xlsx, pptx, hwpx, hwp, png, jpeg, mp4), 최대 20파일·합계 64MB만 검사하고 `documentLayoutVerified:false`, `videoPlaybackVerified:false`, `officialRequirementsVerified:false` | 레이아웃·재생·공식 요건은 사람이 확인해야 함; mov·gif·apk 등은 검사 불가 | 14에 수동 확인 항목 분리 |
| 8 | 개발 단계 `title`/`acceptance`는 영어, 공모전 단계는 한국어 | 보고서 용어 혼재 | 킷은 코드 키(`baseline` 등)를 그대로 인용 |
| 9 | 부서명 표기 차이: JSON `B 경영전략·운영실` / 문서 `B — 전략·운영실`, JSON `J 독립감사실` / 문서 `J — 독립 감사실` | 용어집 혼선 | 킷은 JSON 표기를 따름 |
| 10 | 활동 기록(GitHub·Figma) 계약은 ARCHITECTURE.md에서 "목표 설계" 상태 | 증거 링크 자동 수집 여부 미확인 | 증거 링크는 URL·커밋 SHA를 수동 기재, 자동 기록 여부는 `unknown/확인 필요` |

## 7. 파일 목록

| 파일 | 산출물 |
|---|---|
| [01-requirements.md](01-requirements.md) | 요구사항 명세서 + 용어집 |
| [02-workflow.md](02-workflow.md) | 워크플로우(플로우차트) |
| [03-screens.md](03-screens.md) | 화면 레이아웃·와이어프레임 |
| [04-erd.md](04-erd.md) | ERD |
| [05-api.md](05-api.md) | API 명세 |
| [06-tech-stack.md](06-tech-stack.md) | 기술 스택 결정 |
| [07-dev-setup.md](07-dev-setup.md) | 개발 환경 세팅 |
| [08-git-conventions.md](08-git-conventions.md) | Git·커밋·PR 규칙 |
| [09-test-plan.md](09-test-plan.md) | 테스트 계획 |
| [10-schedule-wbs.md](10-schedule-wbs.md) | 일정(마감 역산 WBS) |
| [11-risks.md](11-risks.md) | 위험 관리 |
| [12-rules-and-ai-policy.md](12-rules-and-ai-policy.md) | 대회 규정·AI 사용 규정 체크 |
| [13-judging-self-check.md](13-judging-self-check.md) | 심사 기준 자가 점검 |
| [14-submission-checklist.md](14-submission-checklist.md) | 제출 체크리스트 |
| [15-retrospective.md](15-retrospective.md) | 회고 |
| [scholarship-track.md](scholarship-track.md) | 장학금·학생지원 경량 트랙 |
