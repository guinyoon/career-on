# 05. 개인 Career Studio — 실제 경력의 수집·검증·기업 맞춤 지원

> 실제 제출 당시 이력서·자소서·포트폴리오의 불변 기록, 지원 이력 및 개인 Notion 연동은 [12 상세 아카이브](12-SUBMISSION-ARCHIVE-NOTION.md), 화면은 [13](13-SCREEN-SPEC.md), API/SQL 초안은 [15](15-IMPLEMENTATION-CONTRACTS.md)을 참조한다.

## 목적
지원 시기에 기억을 끌어내어 자소서를 처음부터 쓰는 방식이 아니다. 평소 개발·공모전·디자인·외주·학습·수상·자격 등 실제 활동을 자동 수집하고, 본인 기여와 결과를 증거로 확인하며, 기업/직무/문항마다 맞춤 문서를 생산한다. 학생/고졸/마이스터고·인턴·공공기관·민간 개발직 등의 자격 조건을 공식 공고별로 판단한다. 사용자의 프론트엔드/기획 등 관심 직무는 비공개 profile에서 편집하고 단정하지 않는다. 진실성·자기 경험 기반·채용 규정 준수를 우선한다. 합격률이나 ATS 점수를 근거 없이 약속하지 않는다.

## 기존 계약 재사용과 경계
develop 기준 contracts/v1/activity.schema.json, portfolio-evidence.schema.json, portfolio-experience-candidate.schema.json 및 src/portfolio-evidence.mjs를 확인했다. 기존 PS-I1~I4, F-1/F-2는 원장상 done, F-4 in_progress. GET /v1/portfolio/evidence?projectId=&actorRef=&cursor=&limit= 은 studio principal, portfolio:read, project/actor grant를 확인하며 unreviewed/private 증빙만 제공한다. project.completed는 draft/unknown/publish:false 경험 후보. 이 결과를 본인 기여 확정으로 간주하지 않는다. activity aiAssisted의 "unknown"을 portfolio projection의 null로 변환하는 기존 계약을 유지한다.
기존 별도 Portfolio Studio의 D27 설계(React/Puck/Vite, 로컬 SQLite, Claim/Evidence/RoleAttribution, JSON Resume, 기존 편집기)는 참고 및 재사용 후보. 12-14 V1에서 별도 Studio/제브리스 통합이 제외된 상태이므로 별도 저장소나 원본을 임의 변경하지 않는다. 개인 모듈의 실제 배치·기존 Studio 재사용은 read-only inventory와 창립자 승인 후 결정. 공개 GUINYOON에는 합성 계약/어댑터/집계만, 개인 원본은 별도 vault. 개인 데이터를 회사·고객 검색, Notion 사내 페이지, Discord 공용 채널, 공개 GitHub, 외부 모델에 무단 전송하지 않는다.

## 하루의 기록
1. GitHub: 허용된 개인/팀 repo의 PR, issue, commit, review, CI, release, diff/결정 요약. webhook + 주기적 cursor reconciliation, 과거 backfill은 범위 승인. commit 수는 성과 자체가 아니다. author identity, 공동 기여, 자동 생성/AI 도움 여부 확인.
2. Figma: file/version/node, 디자인 변경, 댓글/승인, 디자인 시스템 토큰/컴포넌트, 화면 비교. 계정/기여를 확인하고 디자인 파일 전체 복제 금지.
3. Notion/문서/Discord: 기획/회의/의사결정/개발로그/회고, 본인이 직접 작성한 내용 및 개인 기록으로 전송이 허용된 요약만. 회사/고객 NDA 확인. 학교/수상/자격증·외주 결과는 공식 증빙 또는 사용자 입력. 사진·PDF·메일 등은 선택적으로 로컬 vault에 첨부, 자동 텍스트 추출은 제한·검수.
4. 학습/실습: 학습 주제, 직접 해결한 문제, 코드/노트/실험, 검증 여부. 단순 강좌 시청을 프로젝트 경험이나 숙련도로 바꾸지 않는다.
5. 매일 새 활동을 dedup하고 프로젝트별 타임라인에 저장. AI는 기록 중 업무 문제·행동·결과·개선/선택 이유를 추출하되 DRAFT 후보. 사용자는 사실/역할/숫자/공개 범위를 확인하는 수신함만 처리. 기존 사실 재사용, 소스 변경/취소는 관련 claim stale 표시.
6. 매주 회고: 새 경험 후보, 아직 부족한 근거, 기술/직무 태그, 후속 증빙 요청을 보여준다. 정확한 일정은 사용자 설정; 승인되지 않은 자동화는 실행하지 않는다.

## 저장 모델 (개인 vault SQLite, 원본 파일 외부 blob)
아래는 논리적 신규 제안; 기존 Studio DB를 검사하고 매핑한 뒤 migration. 모든 entity에 ownerRef, createdAt, updatedAt 및 필요한 version, visibility 적용. private 기본값.
| 테이블 | 주요 컬럼 | 관계/의미 |
|---|---|---|
| profile | ownerRef PK, displayName, contactRef, educationRefs, desiredRoleRefs, preferencesJson, locale | 개인 정보. 필드별 공개/블라인드 정책 |
| identity_binding | id, provider, externalActorRef, verificationMethod, verifiedAt, revokedAt | 본인 계정 확인, 개인 vault만 |
| source_cursor | id, provider, authorizedScopeRef, cursor, lastSuccessAt, lastErrorCode | incremental import, 연결 철회 |
| project | id, name, kind, summary, startAt/endAt, status, organizationRef, publicPermission, sourceProjectRef | 회사 원장 읽기 projection, NDA |
| activity | id, projectId, sourceKind, externalEventId, actorRef, occurredAt, action, revision, sourceUrl, digest, aiAssisted, rawRef, importStatus | (provider/source/actor/revision) unique; 원본 변경 추적 |
| evidence | id, activityId nullable, kind, sourceUrl nullable, artifactRef nullable, locator, observedAt, effectiveAt, digest, factualStatus, limitations | 원문 위치/문서/테스트 근거; 링크만으로 사실 확정 아님 |
| experience | id, projectId, title, problem, context, period, state, ownerDecision | 프로젝트 안의 실제 문제 해결 사례 |
| claim | id, experienceId, kind, statement, verificationStatus, attributionStatus, revision, visibility, approvedAt, revokedAt | 문장/사실 원자 단위, fact/metric/skill/award/role 구분 |
| claim_evidence | claimId, evidenceId, relation(supports/contradicts/context), reviewNote | M:N, 부정 근거 보존 |
| role_attribution | claimId, actorRef, contributionKind(self/team/AI/mixed/unknown), scope, evidenceRefs, confirmationStatus | 본인과 팀 결과, AI 지원 분리; 퍼센트 억지 산출 금지 |
| metric | claimId, name, beforeDecimal, afterDecimal, unit, sampleSize, environment, period, method, formula, resultDecimal, evidenceRefs, status | 실제/합성/목표 구분, 산식 및 동일 측정조건 |
| credential | id, kind, name, issuingBody, achievedAt, expiresAt, verificationStatus, evidenceId | 자격·학력·수상, 미확인/예정 분리 |
| skill | id, canonicalName, aliasesJson, category | 기술/역량 taxonomy |
| experience_skill | experienceId, skillId, claimRefs, proficiencyEvidence | 경험 근거 없이 능력 수준 부여 금지 |
| job_posting | id, canonicalCompanyId, externalPostingId, officialUrl, sourceRevision, title, role, employmentType, location, openAt, closeAt, timezone, precision, eligibilityStatus, sourceHealth, rawArtifactRef | 동일 공고/정정/재공고 구분 |
| job_requirement | id, postingId, revision, type(must/preferred/role/deliverable/rule), text, evidenceRef, verificationStatus | 공식 원문 locator |
| job_question | id, postingId, order, prompt, limit, limitUnit, required, blindRulesJson, sourceRef | 글자/바이트/공백 계산의 원문 |
| match | id, postingId, requirementId, claimId, rationale, status, missingReason | 자격 필터 후 관련 경험 비교, 근거 |
| application | id, postingId, postingRevision, state, selectedClaimRefs, ownerDecision, dueAt, currentPackageId | 사용자별 지원 중복 방지 |
| document_version | id, applicationId nullable, type, templateId, locale, contentJson, renderedArtifactRefs, inputDigest, outputDigest, createdBy, reviewState | master/기업별 파생본, 불변 revision |
| document_claim | documentVersionId, blockId, claimId, sentence, evidenceRefs | 사실 문장별 추적 |
| application_package | id, applicationId, revision, resumeVersionId, coverLetterVersionId, portfolioVersionId, attachmentManifest, formMappingRef, digest, reviewState | 요구 형식별 하나의 승인 package |
| application_event | id, applicationId, eventType, state, occurredAt, sourceRef, receiptRef, noteRef | 지원/서류/필기/면접/결과/철회 타임라인 |
| interview | id, applicationId, scheduleRef, questions, answerDraftRefs, actualNotesRef, review | 질문/경험 연결, 실제 면접 기록과 연습 분리 |
| privacy_grant | id, targetRef, purpose, recipient, expiresAt, revokedAt | 공개/제출/외부 모델 사용 범위 |
외부 파일: personal/blobs/sha256/... (immutable bytes), personal/documents/<applicationId>/<revision>/manifest.json 및 PDF/DOCX/HWPX 등. 경로는 임의로 외부에 응답하지 않는다. DB가 메타데이터 원본, JSON/Markdown은 호환 export. schemaVersion, ownerRef, source, provenance, digest 보존. 연락처/학교 등 민감한 식별 자료와 지원서 원본은 별도 암호화/ACL; 자격증 원본은 필요한 경우만 첨부. 공개 URL은 만료/회수 지원, 공개용 별도 artifact이며 원본 vault 열지 않음.

## 경험 JSON 예시 (합성)
```json
{"schemaVersion":1,"id":"exp-demo-001","projectId":"proj-demo","title":"검색 필터 UX 개선","period":{"start":"2026-01","end":"2026-02","precision":"month"},"problem":"필터 변경 시 사용자가 결과 갱신 여부를 알기 어려웠다.","claimRefs":["cl-demo-1"],"status":"draft","visibility":"private"}
```
```json
{"schemaVersion":1,"id":"cl-demo-1","experienceId":"exp-demo-001","kind":"action","statement":"필터 변경 시 로딩 상태와 오류 메시지를 구분하는 UI를 구현했다.","attribution":{"kind":"self","confirmationStatus":"unknown"},"verificationStatus":"unreviewed","evidenceRefs":["ev-demo-pr"],"visibility":"private"}
```
```json
{"schemaVersion":1,"claimId":"cl-demo-metric","name":"응답 시간","beforeDecimal":"400","afterDecimal":"280","unit":"ms","formula":"(before-after)/before*100","resultDecimal":"30","method":"합성 예시; 동일 기기/부하/표본 및 로그 확인 필요","basis":"synthetic","status":"unreviewed"}
```
이 예제는 실제 사용자 경험/성과가 아니다. 문서 생성에서 synthetic 및 unreviewed metric 사용 금지. 확인된 팀 성과는 팀 성과라고 표현하고 개인 행동과 분리. AI가 제안한 코드의 작성자/본인 검토·적용/팀 성과를 구분.

## 채용공고 수집과 적합성
공식 API 우선(고용24, 사람인, 공공기관 채용정보; API 승인/조건 확인), 공식 기업 채용 페이지 및 허용 공개 ATS (Lever/Greenhouse/Ashby 등). 기존 opportunity ledger를 재사용하고 job kind/상세 contract를 확장한다. 허용된 출처별 adapter, 수정/철회/마감, 부분 실패, pagination, backoff, source health. 모든 공고 수집을 보장하지 않는다. 학교 추천/고졸/졸업예정/전산/직무/자격증/연령 등 공식 자격을 확인. 우대와 필수 분리. 불명은 unknown, 사용자 확인 대기. 일별 리포트는 적합도·이유·마감·부족 자격; 직무가 안 맞는 무차별 신청 금지.
회사 dossier: 공식 채용/기업 홈페이지, 사업/서비스, 직무 설명, 실제 요구 역량, 전형, 우대, 문항/블라인드, 출처/발행·관찰 시점. 공고별 revision 고정. 기업별 전략은 근거가 있는 경험 선택, 직무 연결 및 문항 의도 해석. 검색/키워드/필터는 일반 코드, AI는 의미 매칭과 문장 작성. Match의 explainability: requirement id + claim id + rationale + 부족 근거. 개인이 해당하지 않는 요건을 충족했다고 표시 금지.

## 문서 생성
- Master resume: 실제 profile/credential/claim 기반 원본, JSON Resume는 export format (https://jsonresume.org/schema), 내부 원장은 증빙/기여/버전이 있으므로 그대로 대체하지 않음.
- 기업 맞춤 이력서: 공고에 필요한 경험/역량 순서, 요약·프로젝트·기술·자격·학력은 규정에 따라; 관련 없는 항목 제거, 사실 불변. 한국 기업 자체 폼/HWPX/DOCX/PDF 별도 adapter. 
- 포트폴리오: 표지/직무 소개/핵심 경험 목록/프로젝트 상세(문제→내 역할→선택/대안→구현/디자인→결과/근거→회고), 스크린샷/architecture/링크 중 공개 허용만, 기업별 2~4개 핵심 사례 제안(실제 수는 요구 형식 우선). PDF 및 승인된 웹 공개본. 단순 기술 나열 대신 고객/사용자 가치와 실제 의사결정 설명.
- 자소서: 공고 원문 질문별 답변; STAR(상황·과제·행동·결과) 또는 문제 해결 흐름, 회사/직무와 연결. 문항별 길이/공백/바이트/줄바꿈, 동일 경험 반복, 과장/근거 없는 주장, 블라인드 금지 정보(기관별 규정) 검사. 회사별 표현 변경은 가능하되 경험/수치 추가 금지.
- 면접 준비: 공고/자소서/프로젝트 근거 기반 PT/기술/인성 예상 질문·꼬리질문, 본인 답변 및 검증 로그. 실제 인터뷰와 AI 예상 구분.
- 편집기: 기존 Puck/React editor 재사용 후보, section/block JSON, drag reorder, autosave, undo, preview, template/version. Renderer: HTML/CSS print + Playwright PDF, DOCX 생성/템플릿, HWPX XML/템플릿 보존 별도 PoC(지원되지 않는 포맷은 수동 넘김). PDF 폰트/페이지 나눔/한글 텍스트 추출 및 접근성 확인. 이미지/도식은 Figma/디자인 엔진 재사용. Reactive Resume, Resume Matcher, JSON Resume는 기능·라이선스·버전 검증 후 채택, 기존 Studio와 중복 개발 금지.
문서 블록 예:
```json
{"schemaVersion":1,"type":"cover_letter","postingRevision":"job-demo-r1","blocks":[{"id":"b1","questionId":"q1","text":"검증된 경험을 이용해 작성할 답변 초안","claimRefs":["cl-demo-1"],"reviewState":"draft"}],"templateVersion":"template-demo-v1","locale":"ko-KR"}
```
AI 호출에 보내는 데이터는 목적별 최소화/승인; 원문 고객 자료·개인 식별값 제거. 두 봇은 회사 분석/문장/근거 검토를 별도 세션에서 수행하고 정확히 동일 문서 package digest를 검수. 사실/기여는 최종적으로 사용자 확인 필요. 사용자 편집 변경 시 검수 재실행.

## 화면/상태
개인 홈: 신규 경험 후보, 증빙 누락, 지원 마감/진행, 최근 작성 문서. 경험 타임라인: 프로젝트/기간/기술/역할 필터, 좌측 경험 목록 중앙 상세, 우측 증거·claim 승인. 회사 카드: 공고 원문·자격·적합 근거·부족 역량·지원 기한. 지원 작업대: 좌측 문항/요건, 중앙 문서 편집/preview, 우측 근거·블라인드/분량/표현 검사. 최종 승인: 제출 목적·수신처·개인정보·첨부·form readback·버전. 결과 보드: 관심→검토→준비→검수→승인대기→지원확인/UNKNOWN→서류→필기→면접→결과/철회. 메일 수신은 허용 계정/필터와 별도 승인; 캘린더 동기화도 scope 관리.
## 수용 테스트
- 같은 PR/webhook 반복 수신 → 활동 1개, 정정은 revision; 다른 actor/tenant의 기록 차단.
- 팀/AI/개인 기여 및 모르는 값이 구분되고 검증 전 문장·수치 export 차단. source revoke 뒤 관련 문서 stale/재검수.
- 동일 경험으로 합성 민간 프론트 직무와 공공기관 블라인드 직무 2개에 서로 다른 문서 생성, 원래 사실/수치 보존. 금지 정보 0, 문항 길이 위반 0, 근거 없는 사실 0.
- PDF 한글 글꼴/페이지/텍스트 추출/링크 검증. 지정 양식 원본 구조 보존, 지원 전 정확한 첨부 및 form mapping.
- 두 봇 승인 digest 변경 시 승인 무효, 수신처/개인정보 전송은 명시 승인. 테스트 사이트에서 제출/receipt, 실패·중복·timeout 처리; 실제 채용 지원은 별도 승인.
- 원본 개인 자료가 공개 Git/회사 검색/고객 workspace/로그에 노출되지 않음. 내보내기·삭제·백업 복구·권한 회수 검증.
