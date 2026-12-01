# 용어집 — 제브리스 · 통합 백엔드(구인윤 + 이설)

| 항목 | 값 |
|---|---|
| 문서 버전 | v0.2 (초안) |
| 기준일 | 2026-12-02 KST |
| 작성자 | Claude — **검토 대기** |
| 함께 보는 문서 | [REQUIREMENTS.md](REQUIREMENTS.md), [ARCHITECTURE.md](ARCHITECTURE.md), [HANDOVER.md](HANDOVER.md) |

## 0. 사용 규칙

1. **한 개념에는 한 단어.** 문서·화면 문구·커밋 메시지·이슈·Discord 공지에서 아래 "용어"만 쓴다. "사용 금지 동의어"는 같은 뜻으로 쓰지 않는다(다른 뜻으로 쓰는 경우는 그 용어 행을 따른다).
2. **코드 식별자는 영어, 사람이 읽는 글은 한국어 용어.** 예: 코드 `opportunity`, 문서 "기회". 식별자가 둘 이상이면 이 표의 "코드상 식별자"에 모두 적는다.
3. 새 용어가 필요하면 이 표에 먼저 추가하고 REQUIREMENTS.md에서 쓴다. 기존 용어 뜻을 바꾸면 맨 아래 변경 이력에 남긴다.
4. 경로 약어는 REQUIREMENTS.md §0.1과 같다: `[J]` = `jebris/src/main/java/jebris/` · `[JW]` = `jebris/src/main/webapp/` · `[I]` = `iseol-bot/src/` · `[C]` = `career-on-codex/src/`.
5. "코드상 식별자"에 **(제안)**이 붙은 것은 계약(ARCHITECTURE §3)에만 있고 코드에는 아직 없다. **(없음)**은 식별자가 없다는 뜻이다.

---

## 1. 서비스·사람

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 제브리스 | 학생이 직접 쓰는 메인 제품. Java Servlet/JSP 음성 비서. 개인 데이터의 원본을 가진다. | 자비스, JEBRIS 앱, 프론트(제품 전체를 가리킬 때) | 저장소 `jebris`, 패키지 `jebris.*` |
| 구인윤 | AI 가상회사 운영 프로그램. 통합 후 통합 백엔드의 핵심이다. | 커리어온(제품명으로), 회사 봇 | 저장소 `career-on`(작업본 `career-on-codex`) |
| 이설 | 공고 수집과 Discord 협업을 하던 봇. 통합 후 수집 코드는 통합 백엔드로, Discord 부분은 Discord 봇으로 나뉜다. | 이설봇(문서에서), iseol 서버 | 저장소 `iseol-bot` |
| 통합 백엔드 | 구인윤 + 이설 수집·기록을 합친 실행 프로그램 1개. 공고 후보·기회·업무·활동 기록의 원본을 가진다. | 서버(모호), API 서버, 구인윤 서버 | `career-on` 루트 `src/`, `server.mjs` |
| 백엔드 | "통합 백엔드"의 줄임말로만 쓴다. 제브리스의 Java 서버를 가리키지 않는다. | 제브리스 백엔드(→ "제브리스 서버") | — |
| Discord 봇 | 통합 후 `apps/discord`에서 도는 대화형 Discord 출입구. 자체 원장이 없다. | 이설(통합 후 봇만 가리킬 때), 디코봇 | `apps/discord` (제안) · 현재 `[I]index.ts` |
| 관리자 포털 | 창업자만 쓰는 구인윤 관리 콘솔. loopback에서만 연다. | 창업자 포털, founder portal(문서 본문에서), 대시보드(단독) | `[C]manual-company-portal.mjs`, `career-on-codex/scripts/v1-founder-portal.mjs` |
| 사용자(학생) | 제브리스에 가입해 기회를 찾고 준비하는 고등학생. | 유저, 고객, 회원(로그인 맥락 밖에서) | `Member` [J]dto/Member.java · 백엔드에서는 `userRef` |
| 회원 | 제브리스 로그인 계정. "사용자"의 계정 측면만 가리킨다. | 계정(단독) | `MEMBER` 테이블 `jebris/sql/02_schema.sql:19`, `memberId` |
| 팀원 | 같은 팀 프로젝트에 참여하는 사람(학생). Discord와 제브리스 양쪽에서 활동한다. | 멤버, 팀 사용자 | 이설 프로젝트 참여자 [I]services/projects.ts · 백엔드 (제안) |
| 창업자 | 프로그램 소유자. 승인 권한을 가진다. AI 직원·사용자와 다르다. | 대표, 관리자(사람을 가리킬 때), 사장 | 구인윤 `founder` 계열 이름 [C]manual-company-portal.mjs 등 |
| 직원(AI) | 구인윤 조직의 직책에 배정되어 업무를 수행하는 AI. 아카데미 자격을 통과해야 투입된다. | 에이전트(제품 문서에서), 봇, AI 팀원 | `[C]staff.mjs`, `[C]people.mjs`, `[C]roster.mjs` |
| 직책 | 조직의 역할 칸. 163개가 정의되어 있다. 예: `C-R004`(조사), `D-R008`(기획), `J-R005`(검수). | 롤, 포지션 | `[C]role-slots.json`, 직책 코드 `[C]contest-workflow.mjs:33-40` |
| 부서 | 직책을 묶은 조직 단위(조사·기획·디자인·개발·검수·재무·사업 등). | 팀(조직 단위로), 파트 | `[C]department-expertise.json`, `docs/department-operating-model.md` |
| 아카데미 | AI 직원 자격 시험과 실습. 할루시네이션 관문이며 학생 실기 연습 교재로도 쓴다. | 교육 센터, 트레이닝 | `[C]academy.mjs`, `[C]v1-academy-queue.mjs`, `[C]specialist-practice.json` |

## 2. 기회·수집

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 공고 | 주최 측이 게시한 모집 안내 **문서 그 자체**(웹 페이지·첨부). 검증 여부와 무관하다. | 공지, 게시글, 공모(문서를 가리킬 때) | 공식 원문 캡처 `[C]notice-capture.mjs`, `[C]official-opportunity-discovery.mjs` · 이설 `Contest` [I]services/contests.ts:13 |
| 기회 | 공식 원문 검증을 거쳐 통합 백엔드 원장에 기록된, 학생이 지원할 수 있는 단위(공모전·장학금·대외활동·해커톤 등). revision을 가진다. 학생 화면에 나오는 것은 기회다. | 대회(일반명으로), 이벤트, 건, 공고(검증된 단위를 가리킬 때) | 계약 `opportunityId` (제안) · 제브리스 `OpportunityBrief.Opportunity` [J]service/OpportunityBrief.java:14 |
| 기회 종류 | 기회의 분류: 공모전, 장학금, 학생 지원, 해커톤, 실기 대회, 현장실습·인턴·대외활동. | 타입(한국어 문서에서), 장르 | 계약 `category` (제안) · 공식 출처 `categories` [C]official-opportunity-discovery.mjs:22 |
| 후보 | 수집기·GPT 리서치·비전·브라우저 확장이 찾아낸 **미검증** 항목. 기회가 되기 전 단계다. | 신규 공고, 새 공고(검증 전), 리스팅(단독) | `OpportunityCandidate` [I]services/opportunity-candidates.ts:4, `listingId`, `verification:"unverified"` · `candidate_unverified` [C]official-opportunity-discovery.mjs · `[C]v1-intake-candidates.mjs` |
| 리드 | 후보가 되기 전의 단서(제목 + 링크). GPT 리서치 리드, 주최 기관 홈페이지 단서가 있다. 리드는 후보로 바뀌어야 원장에 들어간다. | 팁, 제보, 힌트(→ `organizerUrlHint`와 혼동) | `OpportunityResearchLead` [I]services/opportunity-candidates.ts:20 · `organizer_homepage_lead` [C]official-opportunity-discovery.mjs:25 |
| 출처 | 후보나 원문을 얻은 곳. 포털(이설 7곳), 공식 기관, GPT 리서치로 나뉜다. | 소스(한국어 문서에서), 사이트, 수집처, 채널 | `ContestSource` [I]services/contests.ts:6 · `sourceId`·`OFFICIAL_OPPORTUNITY_SOURCES` [C]official-opportunity-discovery.mjs:22 · 계약 `sourceRefs` (제안) |
| 포털 | 여러 주최의 공고를 모아 보여주는 제3자 사이트(위비티·씽굿·콘테스트코리아·올콘·링커리어·대티즌·스펙토리). 포털 정보는 근거가 아니라 후보다. | 공식 사이트 | `SOURCES` [I]services/contests.ts:47 |
| 공식 출처 | 주최 기관이 직접 운영하는 사이트. 원문을 얻는 곳이다. | 주최 사이트(정의 없이), 공홈 | `OFFICIAL_OPPORTUNITY_SOURCES` [C]official-opportunity-discovery.mjs:22-35 |
| 원문 | 공식 출처에서 받은 공고 페이지·첨부의 **원본 바이트**와 digest. 기회 필드의 근거다. | 본문, 원본 공고, 스크랩 | `rawHtml`, `contentDigest`, `persistOfficialCapture` [C]official-opportunity-discovery.mjs:279 |
| 근거 | 기회 필드 값을 뒷받침하는 원문 위치(URL + locator + 확인 시각). | 증거(필드 근거를 가리킬 때), 출처(위치를 가리킬 때) | `fieldLedger` [C]official-opportunity-discovery.mjs:238 · 계약 `evidenceRefs` (제안) |
| 출처 상태 | 한 번의 수집에서 출처별 결과: `complete`(완료) · `partial`(부분 성공) · `failed`(실패) · `not_run`(미실행). 실패·부분·미실행은 "새 공고 없음"이 아니다. | 크롤링 결과, 성공 여부(이분법) | 계약 `sourceHealth` (제안) · 현재 `failedSources`, `partialSources` [I]services/contests.ts:539-540 |
| 상세 상태 | 후보 하나의 상세 페이지 조회 결과: `available` · `unavailable` · `not_fetched`. | — | `detailStatus` [I]services/opportunity-candidates.ts:15 |
| 수집 | 출처에서 후보를 가져오는 일. AI를 쓰지 않는다. | 크롤링, 스크래핑(문서에서), 긁기 | `collectOpportunityCandidateBatch` [I]services/contests.ts:556 |
| 검증 | 후보·기회의 필드를 공식 원문과 대조해 검증 상태를 정하는 일. | 확인(검증 의미로), 체크, 리뷰 | `reviewRequired`, `claims.*Verified` [C]official-opportunity-discovery.mjs:299, 332 |
| 검증 상태 | 기회 필드 하나의 상태: `verified`(원문 근거 있음) · `unknown`(확인 못 함, 값은 null) · `conflict`(근거끼리 다름). 후보 전체는 `unverified`. | 확정/미확정, 승인됨(검증 의미로) | `fieldLedger.*.status:'unknown'` [C]official-opportunity-discovery.mjs:238 · `verification:"unverified"` [I]services/opportunity-candidates.ts:17 |
| 기회 상태 | 기회 전체의 상태: `OPEN`(접수 중) · `NEEDS_REVIEW`(확인 필요) · `CANCELLED`(취소). 계약에서 확장될 수 있다. | 진행 중, 마감됨(상태로) | `OpportunityBrief.State` [J]service/OpportunityBrief.java:11 · 계약 `state` (제안) |
| 분류 미상 | 이설 수집기가 SW 공모전인지 판단하지 못한 후보. **기회 상태 `NEEDS_REVIEW`와 다른 개념이다.** | 확인 필요(이 뜻으로) | `topic:"needs_review"` [I]services/opportunity-candidates.ts:14 |
| revision | 기회의 변경 불가능한 판 번호. 원문의 의미 있는 내용이 바뀔 때만 1씩 오른다. D-day 변화로는 오르지 않는다. 기획안의 "버전"과 다르다. | 버전(기회에 대해), 개정판, 업데이트 | `revision` [J]service/OpportunityBrief.java:14 · 계약 `revision`, `revisionReason` (제안) |
| tombstone | 삭제된 기회를 지우지 않고 "삭제됨"으로 남기는 표시. | 삭제(행 삭제 뜻으로) | 계약 (제안) |
| 중복 후보 그룹 | 같은 기회일 **가능성**이 있는 후보들의 묶음. 사람이 확인하기 전에는 병합하지 않는다. | 중복 공고, 병합 그룹, 동일 공고 | `possibleDuplicates` [I]services/opportunity-candidates.ts:78-92 |
| 정규화 URL | fragment·추적 파라미터 처리 규칙을 적용한 URL. 첨부 fragment는 의미가 있을 수 있어 무조건 지우지 않는다. | 정리된 링크, 클린 URL | `httpsLink(..., stripFragment)` [I]services/opportunity-candidates.ts:22 · `canonicalUrl` [C]official-opportunity-discovery.mjs:317 |
| 배치 | 한 번에 접수되는 후보 묶음. `batchId`로 구분한다. | 묶음, 덤프, 업로드 | `batchId` (제안) · `intake_receipt.batch_id` [C]work.mjs:172, `[C]work-schema.mjs:30` |
| digest | 내용의 SHA-256 해시. 같은 내용인지 판단하는 기준이다. | 체크섬, 지문 | `contentDigest` [C]official-opportunity-discovery.mjs · payload digest (제안) |
| 충돌 | 같은 키(예: 같은 batchId)에 다른 digest가 들어온 상태. HTTP 409로 거부한다. | 오류(일반), 덮어쓰기 | `conflict(...)` [C]work.mjs · `DomainError(409)` (제안) |

## 3. 일정·마감

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 마감 | 기회에 딸린 기한 하나. 한 기회는 여러 마감을 가진다. 각각 `deadlineId`·종류·정밀도·근거·상태를 가진다. | 데드라인, 기한, 마감일(하나뿐이라고 가정할 때) | 계약 `deadlines[]` (제안) · 현재 단일 `deadline` [J]service/OpportunityBrief.java:14 · `deadlineKst` [C]contest-workflow.mjs:16 |
| 마감 종류 | 마감의 의미 구분: 학교 추천 마감, 보호자 동의 마감, 학생 접수 마감, 서류 제출 마감, 본선, 결과 발표. "마감"이라고만 하면 학생 접수 마감을 뜻하지 않는다 — 종류를 함께 쓴다. | 1차·2차 마감(종류 없이) | 계약 `deadlines[].type` (제안) |
| 정밀도 | 마감 값이 얼마나 구체적인지: `date`(날짜만) · `datetime`(시각까지) · `unknown`. 날짜만 있는 마감에 임의 시각(23:59 등)을 붙이지 않는다. | 정확도 | 계약 `precision` (제안) |
| KST | 모든 날짜 판단의 기준 시간대(Asia/Seoul). | 한국 시간(코드 주석 외), 로컬 시간 | `ZoneId.of("Asia/Seoul")` [J]service/AssistantService.java:32 · `+09:00` [C]contest-workflow.mjs:16 |
| D-day | 오늘부터 마감까지 남은 날 수. 화면 파생값이며 **변경이 아니다.** | 남은 기간(변경 판단에 쓸 때) | 이설 기간 문자열에서 제거 [I]services/opportunity-candidates.ts:56 |
| 마감 변경 | 같은 마감의 날짜·시각 값이 새 revision에서 달라진 것. A→B→A는 변경 2회다. 확인 필요→접수 중 전환에서 값이 같으면 변경이 아니다. | 수정(일반), 업데이트 | `Kind.DEADLINE_CHANGED` [J]service/OpportunityBrief.java:12 |
| 개인 일정 | 사용자가 제브리스에 등록한 본인 일정. 제브리스 밖으로 나가지 않는다. | 스케줄, 캘린더(개인 일정 뜻으로) | `SCHEDULE` 테이블 `jebris/sql/02_schema.sql:30`, `Schedule` [J]dto/Schedule.java |
| 팀 일정 | 팀 프로젝트의 마감·준비 일정. 통합 백엔드가 원본이다. | 공유 일정, 팀 캘린더(데이터 뜻으로) | `calendar`, `calendar_history` 테이블 [C]work.mjs:180-181 |
| 준비 일정 | 마감에서 거꾸로 계산한 준비 단계 일정(마감 역산 일정). | 플랜, 타임라인(일정 뜻으로) | `[C]schedule-analysis.mjs` |

## 4. 기획·승인·업무

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 준비 요청 | 사용자가 제브리스에서 특정 기회의 준비를 맡기는 요청. 익명 `userRef`와 최소 조건만 담는다. | 신청, 지원(→ 기회에 지원하는 행위와 혼동), 의뢰 | 계약 `prep request`, `requestId` (제안) |
| 기획안 | 준비 요청에 대해 구인윤이 만든 접근안 하나. 2~3개를 함께 만든다. `version`을 가진다. | 제안서(대회 제출 문서와 혼동), 아이디어, 플랜 | 계약 `proposal`, `proposalId` (제안) · 기획 단계 `stage:'plan'` [C]contest-workflow.mjs:33-35 |
| 기획안 버전 | 기획안의 판 번호. 보완 요청 뒤 수정되면 오른다. 기회의 revision과 다르다. | revision(기획안에 대해) | 계약 `version` (제안) |
| 체험 | 사용자가 같은 역할·과제로 현재 방식과 기획안 A·B(·C)를 2~3단계 상호작용으로 겪어 보는 것. 실제 사용자 검증을 대체하지 않는다. | 데모, 시연(→ 발표 연출과 혼동), 프로토타입(→ 개발 산출물) | (없음) |
| 시연 | 홀로그램 등으로 체험·발표를 연출하는 화면 표현. 체험의 표시 방식이다. | — | `[JW]js/holo.js` |
| 결정 | 기획안 버전에 대한 사용자의 판단 하나. 승인·보완·거절·보류 네 가지다. | 피드백(결정 뜻으로), 응답 | 계약 `decision` (제안) |
| 승인 | 결정 `approve`. 그 버전·범위·digest로 개발 업무를 정확히 1개 만든다. 외부 제출·결제·배포 승인과 별개다. | 확정, OK, 통과(→ 검수 통과와 혼동) | `approve` (제안) |
| 보완 | 결정 `rework`. 기획안을 고쳐 새 버전을 만들라는 요청. 업무를 만들지 않는다. | 수정 요청(문서 외 구어), 반려 | `rework` (제안) — 검수 결정에도 같은 단어가 있음 [C]work.mjs:149 |
| 거절 | 결정 `reject`. 그 기획안을 쓰지 않는다. 업무를 만들지 않는다. | 반려, 취소(→ 업무 취소와 혼동) | `reject` (제안) |
| 보류 | 결정 `defer`. 지금은 정하지 않는다. 업무를 만들지 않는다. **[미확인] ROADMAP P3은 `all_defer`로 적었다 — 표기 확정 필요.** | 대기, 나중에(→ "나중에 보기"와 혼동) | `defer` (ARCHITECTURE §3) / `all_defer` (ROADMAP P3) |
| 검수 | 업무 산출물을 제출자가 아닌 다른 주체가 확인하는 일. 결과는 `pass`(통과) 또는 `rework`(재작업). 사용자의 "승인"과 다르다. | 리뷰(→ AI 코드 리뷰와 혼동), 검토, 승인 | `review()`, `in_review`, `self review forbidden` [C]work.mjs:147-158 |
| AI 코드 리뷰 | 모델이 PR 코드를 읽고 의견을 다는 것. 기본 꺼짐. 검수를 대신하지 않는다. | 검수, 코드 검사 | `[I]services/review/gemini-review-provider.ts` |
| 업무 | 통합 백엔드 업무 원장(WorkStore)의 작업 단위 하나. Discord의 "작업 카드"도 통합 후 업무를 가리킨다. | 태스크, 할 일(→ 개인 일정과 혼동), 티켓 | `task` 테이블, `insertTask` [C]work.mjs · 이설 `project-task` [I]services/project-task.ts |
| 개발 업무 | 승인된 기획안에서 생긴, 코드를 만드는 업무. | 개발 작업, 잡 | 실행 `run` 테이블 [C]work.mjs:141 · `codex` 채널 [C]../research/ceo-desk/usage-routing.mjs:10 |
| 프로젝트 | 기회 하나를 준비하는 업무 묶음. 팀 협업의 단위다. | 과제(→ 대회 과제와 혼동), 레포(저장소를 가리킬 때만) | `project_id`, `insertProject` [C]work.mjs · 이설 `[I]services/projects.ts` |
| 업무 원장 | 업무·일정·검수의 유일한 원본 저장소. | DB(단독), 작업 목록 | `WorkStore` [C]work.mjs, `[C]store.mjs` |
| 개발 항목 | 이 프로그램을 **만드는** 작업 목록(`feature-list.json`)의 항목. 제품 안의 "업무"와 다르다. | 업무(개발 계획 뜻으로), 티켓 | `feature-list.json`의 ID(예: `S0-01`, `P1-A`) — 파일은 2026-12-01 작업본에 없음 [확인] |

## 5. 기록·알림·연결

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 활동 기록 | GitHub·Figma에서 온 사실 하나(commit·PR·CI·디자인 버전·댓글). 프로젝트·업무에 연결된다. GitHub·Figma 연결의 주목적이다. | 로그(단독), 히스토리, 커밋 로그(전체를 가리킬 때) | 계약 `activity`, `activityId`, `kind` (제안) · 이설 `[I]services/github-commit-feed.ts`, `[I]services/figma.ts` |
| 감사 로그 | 상태를 바꾼 쓰기마다 주체·시각·버전을 남기는 기록. 활동 기록과 다르다. | 활동 기록(감사 뜻으로), 히스토리 | `calendar_history` 등 [C]work.mjs:181 |
| 이벤트 | 통합 백엔드에서 일어난 사실 하나를 클라이언트에 알리는 메시지. `eventId`로 중복을 제거한다. | 알림(→ 사용자 알림과 혼동), 메시지 | 계약 `eventId, type, subjectRef, occurredAt, payload` (제안) |
| outbox | 이벤트·웹훅을 같은 트랜잭션에서 먼저 저장해 두는 발송 대기 테이블. | 큐(단독), 발송함 | `work_outbox` [C]work-schema.mjs:20, [C]work.mjs:59 |
| 멱등 | 같은 키와 같은 내용으로 여러 번 요청해도 결과·부작용이 한 번과 같은 성질. | 중복 무시(뜻을 좁힐 때) | 계약 `idempotencyKey` (제안) · 현재 배치 단위 `alreadyImported` [C]work.mjs:172 |
| replay | 장애 복구 뒤 outbox의 미발송 이벤트를 순서대로 다시 보내는 것. | 재처리(정의 없이) | (없음) |
| unknown 외부 결과 | 외부 호출의 성공 여부를 알 수 없는 상태(timeout 등). 조사 전에는 재전송하지 않는다. | 실패(이 상태를 가리킬 때) | (없음) |
| 알림 | 사용자에게 보여 주는 통지 하나. 종류: 새 추천, 마감 변경, 확인 필요, 취소, 마감 임박, 상태 변화. | 노티, 푸시(→ 전달 방식일 뿐) | `OpportunityBrief.Kind`, `Notice` [J]service/OpportunityBrief.java:12, 23 |
| 알림함 | 제브리스 안에 영속 저장되는 사용자 알림 목록. 푸시가 꺼져도 남는다. | 인박스, 메시지함 | (없음) |
| 푸시 | 알림함 항목을 기기로 밀어 보내는 전달 방식(Web Push 등). 사용자가 직접 켜야 한다(opt-in). | 알림(전달 방식 뜻으로) | (없음) |
| 브리핑 | 새 추천·임박 마감·준비 현황을 묶어 한 번에 전하는 알림(아침 브리핑 등). | 요약 리포트, 다이제스트 | (없음) — 원재료 `[C]v1-company-cycle.mjs` |
| 방해 금지 시간 | 사용자가 정한, 푸시·음성 알림을 보내지 않는 시간대(quiet hours). | 무음 시간, 수면 모드 | (없음) |
| 웹훅 | 통합 백엔드가 Discord로 보내는 **발신 전용** 알림 경로. URL은 비밀값이다. GitHub가 보내오는 웹훅은 "GitHub 웹훅"으로 구분한다. | 봇 메시지(웹훅 뜻으로) | Discord 웹훅 (제안) · GitHub 웹훅 수신 `[I]services/github-webhook.ts`, `[I]services/webhook-server.ts` |
| 수집 상태판 | 출처별 마지막 성공·실패·부분 성공을 보여 주는 화면. | 모니터링 페이지(단독) | (없음) |
| 통합 질의 | "최근 PR 요약해줘"처럼 여러 기록을 묶어 묻는 제브리스 질문. 키워드 규칙 → 코드 조회 → 요약만 AI 순서로 처리한다. | 자연어 검색, 챗 질의 | 의도 예: `devlog.pr_summary` (ARCHITECTURE §6) |

## 6. 확장·출입구

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 확장 | 제브리스 본체에 붙는 기능 하나. manifest 한 장 + HTTP 엔드포인트로 이루어진다. 초기 확장: `opportunity`, `devlog`, `team`, `portfolio`, `calendar`. | 플러그인(→ 외부 개발 도구 출입구와 혼동), 모듈, 앱 | `jebris/extensions/<id>.json` (제안) |
| manifest | 확장의 신원·키워드·의도·권한·엔드포인트·출력·AI 사용·timeout을 적은 JSON. | 설정 파일, 스펙 | 필드 `id, version, schemaVersion, displayName, keywords, intents, permissions, endpoint, auth, outputs, ai, timeoutMs` (ARCHITECTURE §6, 제안) |
| 확장 라우터 | 입력을 받아 키워드·의도 규칙으로 확장을 고르는 제브리스 부품. 규칙으로 못 고를 때만 AI를 쓴다. | 디스패처, 의도 분류기(AI 뜻으로) | (없음) — 현재 의도는 매번 모델이 판단 [J]service/AssistantService.java:67-103 |
| 의도 | 사용자 입력이 원하는 동작의 이름. | 인텐트(한국어 문서에서), 명령 | 현재 `chat`, `add_schedule`, `query_schedule` [J]service/AssistantService.java:153 · manifest `intents` (제안) |
| 출입구 | 통합 백엔드에 접근하는 클라이언트 하나: 제브리스, Discord 봇, Discord 웹훅, MCP 서버, GitHub Action/App, Figma 플러그인, VS Code 확장, 브라우저 확장, ICS 구독, CLI. 출입구마다 토큰과 권한이 따로다. | 채널(→ Discord 채널과 혼동), 클라이언트(단독), 진입점 | (없음) |
| 플러그인 | 외부 개발 도구용 출입구(MCP·GitHub Action·Figma·VS Code·브라우저 확장)를 묶어 부르는 말. 제브리스 "확장"과 다르다. | 확장(이 뜻으로), 애드온 | `career-on/apps/*` (제안, X 단계) |
| 계약 | 실행 단위 사이 데이터 형식. `schemaVersion`을 가지며 JSON Schema로 둔다. 후보·기회·준비 요청·기획안·결정·이벤트·manifest·활동 기록 8종. | 인터페이스(단독), 스펙, 포맷 | `career-on/contracts/v1/` (제안, 폴더 없음 [확인]) |
| userRef | 제브리스 사용자를 가리키는 익명 참조 ID. 통합 백엔드는 실제 회원 ID를 모른다. | 사용자 ID, memberId(백엔드에서) | 계약 `userRef` (제안) |
| 토큰 | 출입구·확장마다 따로 발급하는 인증 비밀값. | 키(→ AI Hub 키와 혼동), 비번 | manifest `auth: "extension-token"` (제안) · 이설 `DISCORD_TOKEN` |

## 7. AI

| 용어 | 정의 | 사용 금지 동의어 | 코드상 식별자 |
|---|---|---|---|
| 규칙 우선 | 규칙·코드로 처리할 수 있는 일에 AI를 쓰지 않는 원칙(ADR-014, D8). | AI 절약 모드 | `local_engine`, `modelRequired:false` [C]../research/ceo-desk/usage-routing.mjs:8 |
| AI 0회 | 해당 처리 경로에서 모델 호출 수가 0이라는 뜻. 테스트로 측정한다. | 노AI, 오프라인 | `modelCalled:false` [C]official-opportunity-discovery.mjs:277 |
| AI Hub | 학교가 제공하는 OpenAI 호환 모델 서비스. flash-next(대화), supertonic(음성), embeddinggemma-2(임베딩). | 제브 API(문서에서), GPT(→ 별도 서비스) | `jeb.baseUrl`, `jeb.chatModel`, `jeb.ttsModel` [J]service/JebService.java:30-33 |
| flash-next | AI Hub의 대화 모델. 실사용 기본 후보. | LLM(모델 이름 대신), 제브 | `chatModel = "flash-next"` [J]service/JebService.java:32 |
| supertonic | AI Hub의 음성 합성 모델. | TTS(모델 이름 대신) | `ttsModel = "supertonic"` [J]service/JebService.java:33 |
| GPT 리서치 | 실제 검색 도구가 있는 GPT로 숨은 공식 공고 리드를 찾는 일. 결과는 리드이며 확정이 아니다. | AI 검색, 자동 검색 | 출처 값 `"GPT 리서치"` [I]services/opportunity-candidates.ts:68 |
| 로컬 모델 | AI Hub 장애·한도 소진 때 대체하거나 민감 데이터를 처리하는 로컬 실행 모델. | 오프라인 AI, 자체 LLM(→ 연구용 천상과 혼동) | `[C]offline-model.mjs` |
| 할루시네이션 관문 | 근거 없는 확정을 막는 검증 단계 전체(형식 검증, 원문 인용 대조, 아카데미 자격). | 환각 필터 | (없음) |
| 캐시 키 | 같은 AI 결과를 재사용하는 기준: source revision + task intent + rules version + model config. | 해시(단독) | manifest `ai.cacheKey` (제안) |

---

## 8. 혼동 주의 (같은 단어, 다른 뜻)

| 단어 | 뜻 1 | 뜻 2 | 규칙 |
|---|---|---|---|
| needs_review / NEEDS_REVIEW | 이설 후보 `topic`: SW 여부 분류 미상 | 제브리스 기회 상태: 확인 필요 | 문서에서는 "분류 미상"과 "확인 필요"로 구분해 쓴다 |
| rework | 사용자 결정 "보완"(기획안) | 검수 결과 "재작업"(업무) | 기획안이면 "보완", 업무면 "재작업" |
| version / revision | 기획안 버전, WorkStore 낙관적 잠금 `expectedVersion` | 기회 revision | 기회에는 revision만 쓴다 |
| 리뷰 | AI 코드 리뷰 | 검수 | "리뷰"는 AI 코드 리뷰에만 쓴다 |
| 확장 | 제브리스 확장 | VS Code 확장·브라우저 확장(출입구) | 출입구는 "VS Code 확장"처럼 앞에 도구 이름을 붙인다 |
| 웹훅 | Discord로 보내는 발신 웹훅 | GitHub가 보내오는 수신 웹훅 | 수신은 "GitHub 웹훅"으로 쓴다 |
| 작업 | 이설 "작업 카드"(= 업무) | 개발 항목(feature-list) | 제품 안에서는 "업무", 개발 계획에서는 "개발 항목" |
| 보류 / 나중에 보기 | 기획안 결정 `defer` | 기회 카드의 사용자 결정 | 기회 카드는 "나중에 보기" |

---

## 9. 변경 이력

| 버전 | 날짜 | 작성자 | 변경 내용 | 승인 |
|---|---|---|---|---|
| v0.1 | 2026-12-01 | Claude | 최초 작성. ARCHITECTURE·HANDOVER·ROADMAP·INTEGRATION-PLAN과 세 저장소 코드 식별자 확인 | 검토 대기 |
| v0.2 | 2026-12-02 | Codex | 창업자가 제공한 7개 분야 실무·학습 용어 84개와 연습 문서 연결 | 로컬 반영 |

## 10. 개발팀 실무·학습 용어

여기서는 팀 회의, 코드 리뷰, 운영 및 IT 행정에서 접하는 표현을 익힌다. 제품 화면과 제품 명세에는 앞 절의 표준 용어를 적용한다. 개발 태스크의 상태는 `feature-list.json`에서 확인한다. 회의와 산출물 훈련은 [실무 연습](PRACTICE.md)에서 이어간다.

### 10.1 프로젝트 관리

| 용어 | 뜻 |
|---|---|
| 로드맵 (Roadmap) | 프로젝트 전체 방향과 계획 |
| 마일스톤 (Milestone) | 중요한 중간 목표의 달성 지점 |
| 스프린트 (Sprint) | 정해진 기간에 작업을 수행하고 결과를 검토하는 개발 주기 |
| 백로그 (Backlog) | 처리할 작업의 목록 |
| 에픽 (Epic) | 여러 태스크를 묶는 큰 기능 단위 |
| 태스크 (Task) | 개별적으로 수행할 작업 |
| 어사이니 (Assignee) | 작업에 책임을 맡은 사람 |
| 스코프 (Scope) | 프로젝트나 작업의 범위 |
| 블로커 (Blocker) | 다음 작업을 진행할 수 없게 하는 문제 |
| 리소스 (Resource) | 작업에 필요한 인력, 시간, 장비 등의 자원 |
| 우선순위 (Priority) | 작업의 중요도와 처리 순서 |
| 맨먼스 (Man-Month) | 한 사람이 한 달에 수행하는 작업량을 나타내는 추정 단위 |

### 10.2 개발과 코드

| 용어 | 뜻 |
|---|---|
| 디펜던시 (Dependency) | 코드나 작업이 다른 구성 요소나 선행 작업에 의존하는 관계 |
| 컨벤션 (Convention) | 팀이 합의한 코드 작성 규칙이나 관례 |
| 레거시 (Legacy) | 오래전부터 사용 중인 시스템이나 코드 |
| 리팩토링 (Refactoring) | 외부 동작을 유지하면서 내부 구조를 개선하는 일 |
| 보일러플레이트 (Boilerplate) | 반복해서 작성하는 정형 코드 |
| 하드코딩 (Hardcoding) | 값을 코드 안에 직접 고정하는 방식 |
| 코드 스멜 (Code Smell) | 코드 구조에 문제가 있을 수 있음을 보여주는 징후 |
| 사이드 이펙트 (Side Effect) | 함수나 실행이 외부 상태에 미치는 영향 |
| 기술 부채 (Technical Debt) | 현재 기술 선택이 향후 변경이나 유지에 만드는 추가 비용 |
| 오버엔지니어링 (Overengineering) | 요구사항보다 지나치게 복잡하게 설계하는 일 |
| 디프리케이티드 (Deprecated) | 더 이상 사용을 권장하지 않는 상태 |
| 워크어라운드 (Workaround) | 근본 해결 전까지 쓰는 우회 방법 |

### 10.3 GitHub와 코드 리뷰

| 용어 | 뜻 |
|---|---|
| PR (Pull Request) | 코드 변경을 검토하고 반영해 달라는 요청 |
| LGTM | Looks Good To Me. 검토한 범위에서 괜찮다는 의견 |
| Nit | 사소한 수정 의견 |
| WIP | Work In Progress. 작업 진행 중 |
| RFC | Request For Comments. 제안에 대한 의견 요청 |
| Approve | 변경사항을 승인하는 행위 |
| Resolve | 문제나 리뷰 의견을 해결 상태로 처리하는 행위 |
| Conflict | 코드 변경이 충돌해 자동으로 합칠 수 없는 상태 |
| Squash | 여러 커밋을 하나로 합치는 Git 작업 |
| Revert | 이전 변경을 취소하는 새 커밋을 만드는 Git 작업 |
| Regression | 변경이 기존 동작에 일으킨 문제 |
| Breaking Change | 기존 사용 방식이나 호환성을 깨는 변경 |

### 10.4 기획과 제품 개발

| 용어 | 뜻 |
|---|---|
| MVP | Minimum Viable Product. 핵심 가치를 검증하는 최소 기능 제품 |
| PoC | Proof of Concept. 기술이나 아이디어의 실현 가능성을 검증하는 작업 |
| 프로토타입 (Prototype) | 제품의 형태와 동작을 미리 확인하는 시제품 |
| 유스케이스 (Use Case) | 사용자가 시스템을 사용하는 구체적인 상황과 흐름 |
| 유저 스토리 (User Story) | 사용자 관점으로 표현한 기능 요구사항 |
| 페르소나 (Persona) | 목표 사용자를 대표하는 가상의 인물 |
| 페인 포인트 (Pain Point) | 사용자가 겪는 구체적인 불편이나 문제 |
| KPI | Key Performance Indicator. 핵심 성과 지표 |
| OKR | Objectives and Key Results. 목표와 그 달성을 확인할 핵심 결과 |
| 피드백 루프 (Feedback Loop) | 결과를 확인하고 다음 개선에 반영하는 순환 과정 |
| 피벗 (Pivot) | 사업이나 제품의 핵심 방향을 바꾸는 결정 |
| 온보딩 (Onboarding) | 신규 사용자나 팀원의 적응을 돕는 과정 |

### 10.5 기술 설계와 의사결정

| 용어 | 뜻 |
|---|---|
| 트레이드오프 (Trade-off) | 한 가지 이점을 얻기 위해 감수하는 다른 비용이나 제약 |
| 오버헤드 (Overhead) | 핵심 작업 외에 추가로 발생하는 비용 |
| 병목 (Bottleneck) | 시스템 전체 처리량이나 진행 속도를 제한하는 부분 |
| 확장성 (Scalability) | 작업량이 늘어날 때 이를 감당할 수 있는 능력 |
| 가용성 (Availability) | 서비스를 정상적으로 이용할 수 있는 정도 |
| 유지보수성 (Maintainability) | 시스템을 수정하고 관리하기 쉬운 정도 |
| 상호운용성 (Interoperability) | 서로 다른 시스템이 연동해 작동할 수 있는 능력 |
| 결합도 (Coupling) | 구성 요소가 서로 의존하는 정도 |
| 응집도 (Cohesion) | 한 구성 요소 안의 기능이 서로 관련된 정도 |
| 벤더 락인 (Vendor Lock-in) | 특정 업체의 기술이나 서비스에 종속되는 현상 |
| ADR | Architecture Decision Record. 아키텍처 결정과 근거를 남기는 기록 |
| SPOF | Single Point of Failure. 고장 나면 전체 기능에 영향을 주는 단일 장애 지점 |

### 10.6 배포와 운영

| 용어 | 뜻 |
|---|---|
| 스테이징 (Staging) | 실제 운영과 비슷한 조건을 갖춘 검증 환경 |
| 프로덕션 (Production) | 실제 사용자가 사용하는 운영 환경 |
| 프로비저닝 (Provisioning) | 인프라와 자원을 사용할 수 있게 준비하는 과정 |
| 롤백 (Rollback) | 변경 전 상태로 되돌리는 작업 |
| 롤아웃 (Rollout) | 새 버전이나 기능을 배포하는 과정 |
| 마이그레이션 (Migration) | 데이터나 시스템을 다른 환경 또는 구조로 옮기는 과정 |
| 핫픽스 (Hotfix) | 긴급한 문제에 적용하는 수정 |
| 인시던트 (Incident) | 서비스 운영에 영향을 주는 사고 |
| 포스트모템 (Postmortem) | 장애 이후 원인과 개선 조치를 분석하는 기록 |
| 런북 (Runbook) | 운영 작업이나 장애 대응 절차를 담은 문서 |
| 온콜 (On-call) | 장애가 발생했을 때 대응할 수 있도록 대기하는 근무 체계 |

### 10.7 공공기관 전산직과 IT 행정

| 용어 | 뜻 |
|---|---|
| ISP | 정보화 전략 계획 |
| ISMP | 정보시스템 마스터플랜 |
| RFP | 제안요청서 |
| SI | 시스템 통합 및 구축 |
| SM | 시스템 운영 및 유지보수 |
| 감리 | 정보시스템 사업의 적정성과 품질을 점검하는 활동 |
| 검수 | 납품 결과물이 요구사항을 충족하는지 확인하는 과정 |
| SLA | 서비스 수준 협약 |
| 과업지시서 | 수행할 업무의 범위와 내용을 명시한 문서 |
| 산출물 | 사업이나 업무를 통해 만들어진 결과물 |
| 발주처 | 사업이나 업무를 요청하는 기관 |
| 수행사 | 발주받은 사업을 수행하는 업체 |
| 현행화 | 기존 정보나 문서를 현재 상태에 맞게 갱신하는 작업 |
