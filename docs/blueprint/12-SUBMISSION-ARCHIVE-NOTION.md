# 12. 제출 이력·Notion 자동 아카이브 구현 교본
상태: 설계 검토안. 2026-12-15 develop 기준 apps/discord/src/services/notion.ts는 Notion-Version 2026-03-11, 페이지 URL 파싱과 GET page만 확인했다. 실제 database/page 작성, view, sync, file upload는 신규 구현/실증 대상. 기존 승인, privacy, separate Studio 범위는 유지.

## 목표: 제출 당시의 진실을 영구적인 기록으로 보존
관심 공고와 실제 지원은 별개다. 작성 중인 문서와 제출된 문서도 별개다. 회사/직무/공고 revision/제출 시각/제출 채널/정확한 파일 bytes/문항별 제출 값/공식 receipt/후속 일정/결과를 한 application 또는 contest entry에 연결한다. 제출 후 master resume이나 기획서를 편집해도 과거 제출 버전을 변경하지 않는다. 동일 공고에 정정 재제출이 허용되면 attempt를 추가하고 이전 attempt를 보존한다. 메일로 검토본을 보냈다는 이유로 공식 접수로 표시하지 않는다.
실제 기록은 SQLite와 private blob store가 원본. Notion은 읽기 좋은 projection과 사용자 메모/회고의 작업 공간. 공개 Notion/GitHub/Discord 공유 금지. 개인 채용/개인 공모전은 개인 Notion root, 고객/회사 업무는 회사 root로 분리. Notion에는 사용자가 승인한 정보만 동기화. 원본 첨부는 기본 private vault; 명시적으로 승인된 파일만 Notion upload. 정정, 삭제, export, 외부 복제본 회수 한계 표시.

## 1. 정확한 제출 패키지
기존 05의 application/document_version/artifact 모델에 매핑한다. 새 테이블 중복 생성 금지. 다음 논리 계약은 review 후 실제 migration.
- submission_attempt: id, owner_ref, target_kind(job|contest|general), target_id, target_revision, attempt_no, package_id, package_digest, destination, channel(web|email|manual), status(prepared|authorized|sending|uncertain|submitted_verified|owner_reported|rejected|withdrawn), prepared_at, authorized_at, sent_at nullable, receipt_ref nullable, source_observation_ref, previous_attempt_id, version. UNIQUE(owner_ref,target_kind,target_id,attempt_no).
- submission_item: attempt_id, item_id, type(resume|cover_letter|portfolio|proposal|presentation|code|form_answer|other), artifact_id nullable, immutable_revision, submitted_name, media_type, size_bytes, sha256, question_id nullable, text_blob_ref nullable, visibility. PRIMARY KEY(attempt_id,item_id). 최소 하나의 artifact 또는 text snapshot. exact form snapshot 보관(비밀번호, OTP, hidden session 제외).
- submission_event: id, attempt_id, event_type, sequence, occurred_at, observed_at, source_kind, evidence_ref, status_from, status_to, safe_note. UNIQUE(attempt_id,sequence); append only.
- result_event: attempt_id, stage, outcome, observed_at, official_at nullable, source_ref, followup_at, verification_status. 결과 변경 시 새 event.
- notion_binding: tenant, connection_id, entity_kind, entity_id, data_source_id, page_id nullable, last_synced_revision, last_synced_digest, last_remote_edit, state, last_error, next_retry_at. UNIQUE(tenant,connection_id,entity_kind,entity_id); page_id 중복 연결 차단.
- notion_outbox: id, tenant, entity_id, entity_revision, operation, projection_digest, idempotency_key UNIQUE, state, attempt, available_at, lease_generation, error_code. 별도 DB 사이에서는 durable source event/cursor로 재생; 같은 DB 내에서만 business state와 outbox를 하나의 transaction으로 기록.
- sync_conflict: binding_id, local_revision, remote_revision, local_digest, remote_digest, changed_fields, resolution_state, reviewed_by. user note 필드와 시스템 소유 필드를 구분.
FK는 동일 owner/tenant key를 포함. CAS revision, 외부 id unique, UTC timestamp와 원래 timezone/precision, 파일 digest sha256, bytes integer. 원본 불변, 정정은 새 revision. 개인정보 삭제 시 legal/consent retention에 따라 blob/reference/Notion 복제본 처리, 감사 기록에는 개인 식별값 제거. 백업의 삭제 만료도 안내.

### 저장 예시 (합성)
```json
{"schemaVersion":1,"attemptId":"sub-demo-1","targetKind":"job","targetId":"app-demo-1","targetRevision":"posting-r2","attemptNo":1,"packageDigest":"sha256:<computed>","destination":"https://example.invalid/apply","status":"submitted_verified","sentAt":"2026-12-15T01:00:00Z","items":[{"kind":"resume","documentVersionId":"doc-demo-v3","submittedName":"resume.pdf","sha256":"<computed>","blobRef":"private:demo-resume"},{"kind":"cover_letter","documentVersionId":"doc-demo-v2","questionId":"q-1","textBlobRef":"private:demo-answer","sha256":"<computed>"}],"receiptRef":"private:demo-receipt","result":"unknown"}
```
샘플 placeholder digest는 실제 계약에서 허용하지 않는다. 승인 digest는 canonical manifest + target revision + destination + field values + artifact byte hash로 계산. 실제 전송 직전 readback. 암호화된 파일 보관/복구는 02에 따른다.

## 2. Notion 정보 구조 (한국어 표시명, stable ID는 별도)
두 개의 private root를 명시적으로 선택, 권한 검증 후만 provision. 기존 페이지·DB를 자동 수정/삭제하지 않는다.
| root / DB | 속성 및 관계 | 기본 뷰 |
|---|---|---|
| Personal / 기업 | 기업명(title), CompanyID(text), 공식URL(url), 산업(select), 메모(user text) | 전체, 관심 기업 |
| Personal / 채용공고 | 공고명, PostingID, 기업(relation), 공식URL, 직무, 고용형태, 자격상태, 마감(date), 원문revision, source health | 새 공고, 지원 가능, 마감 7일, 미확인 |
| Personal / 입사지원 | 제목(기업·직무), ApplicationID, 공고 relation, 단계(status/select), 마지막 지원(date), 다음 일정(date), 제출 회차(number), 문서 버전(summary), 결과, 증빙 상태, 상세 링크, 개인 메모 | 칸반, 전체 표, 캘린더, 후속조치, 면접, 종료 |
| Personal / 제출 기록 | 제출명, AttemptID, 지원 relation, 버전/회차, 채널, 제출일, 상태, PackageDigest, private artifact link, 승인 첨부(files 선택), receipt 상태 | 최근 제출, 미확인, 회차별 |
| Personal / 경력·경험 | 경험명, ExperienceID, 프로젝트 relation, 역할, 검증상태, 기술, 기간, 요약, vault link | 검수 필요, 검증 완료, 프로젝트 |
| Personal / 면접·일정 | 제목, EventID, 지원 relation, 전형, 일시, 결과, 준비 링크 | 캘린더, 이번 주, 복기 |
| Personal / 개인 공모전 | 제목, ContestID, 주최, 공식URL, 단계, 마감, 결과발표, 프로젝트/제출 relation, 수상 상태, 근거 링크 | 기획 중, 마감, 접수 완료, 결과, 회고 |
| Personal / 공모전 제출 | 제출명, AttemptID, ContestID relation, 제출일, revision, 산출물, receipt 상태, 결과 | 최신, 결과 대기, 아카이브 |
| Company / 프로젝트 | 제목, ProjectID, 고객/업무유형, 상태, 일정, 요구사항 revision, Notion/Figma/GitHub refs | 진행, 승인, 완료 |
| Company / 요구사항·결정·검수 | ID, project relation, 담당, 상태, evidence refs, 버전 | 미해결, 리뷰, 완료 |
개인 공모전의 실제 분류는 사용자가 지정; 회사 공모전은 별도의 회사 DB/접근 경계. Notion relation 연결은 같은 root/권한 내에서만. 공식 데이터 source ID와 database ID 구분. property name 대신 provisioning 시 얻은 property ID 매핑 저장. status 쓰기 지원 제약이면 select로 대체하고 ADR 기록. table/board/calendar/filter/sort view는 공식 views API capability probe 후 만들며 미지원이면 수동 생성 지침 제공. 뷰의 미지원으로 데이터 자동 기록을 중단하지 않는다.

### 입사지원 상세 페이지 템플릿 (자동 생성)
상단: 기업·직무, 현재 전형, 지원일, 마감, 다음 할 일, 원문 링크, 자격/블라인드 요약. 
1. 지원 전략: 회사 조사/직무 요구사항/선택한 경험/미충족 요건.
2. 제출 당시 문서: 회차별 immutable manifest, 이력서/자소서/포트폴리오 파일명·버전·digest, 보호된 원본 열기, 제출한 문항 그대로(개인 동의 범위). 최신 문서와 비교 버튼은 앱으로 연결.
3. 접수·진행 이력: 시각/상태/증거, 접수증 확인 또는 사용자 신고, 정정/철회.
4. 면접: 일정, 당시 제출 문서 기준 질문, 답변 준비, 실제 면접 복기.
5. 결과/회고: 실제 합격·불합격/미응답, 개선할 경험/문서, 다음 지원에 적용할 내용.
6. 사용자 메모: 자유 편집, sync worker가 덮어쓰지 않음.

### 공모전 상세 페이지 템플릿
상단: 공고명·주최·참가 유형·공식 요강/정정/마감·결과일·현재 단계. 
1. 공식 요건과 심사기준, 근거/확인 필요. 2. 후보 아이디어/선정·폐기 이유. 3. 이설/구인윤 독립안과 핵심 피드백·해결 기록(원본 protected link). 4. 확정 아이디어/기획서·디자인·GitHub/발표자료. 5. 제출 회차별 실제 파일/폼 답변/receipt. 6. 결과·수상·실제 증빙. 7. 회고 및 재사용 가능한 기획 지식(개인정보 없는 승인 요약). 8. 사용자 메모. 초안 및 검토 메일은 실제 접수와 구분.

## 3. 구현 순서
NT-01 inventory: 기존 NotionService 및 project link 사용처/권한 테스트 읽기, v2026-03-11 호환 및 실제 capabilities 검증. 공식 REST/SDK 비교, 이미 있는 fetch adapter 재사용. raw error body 로그 대신 code/trace; 토큰은 secret store.
NT-02 provisioning: 승인된 root 조회→DB/data source/속성 계획 dry run→사용자 확인→생성/ID 기록→relation 연결→필요 view→readback. 이미 생성된 ID 있으면 재사용; timeout 후 parent+stable entity marker를 조회해 reconcile, 불명확하면 uncertain.
NT-03 projection: domain event→allowlisted property/block DTO; owner/tenant/consent 검사→outbox. 변화 없는 digest skip; system blocks와 user notes 분리. DB가 원본. 관리 블록 ID를 기록해 patch하고 거대한 페이지 재생성 금지.
NT-04 writer: rate limiter(초기 제안 평균 2rps/connection, Notion documented 평균 3rps 및 workspace 제한 아래), Retry-After 429/529, capped exponential jitter, 401/403 중단, 400 수정 요청, read idempotent retry, mutation timeout/5xx는 먼저 조회. 3회 retry 기본 제안은 운영 실측 후 확정. lease fencing 및 per binding serialization. API 요청 전 안전 payload preview.
NT-05 readback/reconciliation: 반환 page_id/property/block 확인; last_synced_revision/digest commit. 원격 수정은 webhook 검증 + re-fetch; webhook event 자체는 내용의 권위 원본 아님. 누락 대비 주기적 reconciliation (초기 1시간 제안, 설정 가능), cursor 및 overlap dedup. 오래된 이벤트가 새 상태를 덮지 않게 한다.
NT-06 file upload: 승인된 Notion copy만, file upload object 생성→bytes 송신→page/block/property attach→readback. MIME/size/plan 제한 확인; 파일 SHA/원본은 vault에 보관, 만료 download URL을 영구 링크로 저장하지 않는다. 보호된 앱 link는 인증/권한 재검증; 외부 접근 불가하면 metadata only. 실제 원본은 로컬에서 열 수 있어야 함.
NT-07 conflict/privacy: 사용자 메모 유지, 시스템 값의 원격 수정을 change proposal로 기록. Notion 접근 철회 시 job 정지/오류 표시. 사용자 승인 후 projection 삭제/보관, 실제 외부 삭제 한계 명시. 공개 공유 토글/사내 root 혼입 금지. 미연동이어도 앱의 업무/기록은 계속.
NT-08 backfill/운영: 기존 공모전/지원 이력은 사용자 승인 원본으로 backfill preview. 실제 제출 증거 없는 경우 owner_reported/unknown 유지. 동일 ID replay 중복 없음. sync 상태/마지막 성공/누락/충돌을 앱과 Discord 개인 알림에 표시. 일일 요약/주간 회고, 마감 알림은 opt-in 설정.

## 4. 테스트 (모두 NOT_RUN)
| ID | fixture/action | expected |
|---|---|---|
| NA-01 | 같은 지원서를 버전 v3로 제출, master v4 생성 | 제출본 v3 bytes/digest 유지, v4 자동 대체 0 |
| NA-02 | 실제 제출 timeout, 공식 receipt 없음 | uncertain, 재클릭 0, Notion에도 미확인 |
| NA-03 | 동일 submission event 3회 전달/worker restart | attempt 1개, Notion page 1개, revision 일치 |
| NA-04 | Notion create 성공 후 응답 유실 | stable ID로 재조회, 찾지 못하면 uncertain, 무조건 재생성 0 |
| NA-05 | 429 Retry-After, 529, 403, invalid property | backoff/중단/구체적 원인, 원장 보존 |
| NA-06 | 개인/회사 root 바꾸기 및 다른 owner | 외부 전송 0, 접근 거부 |
| NA-07 | Notion 사용자 메모 작성 후 시스템 동기화 | 메모 byte/content 유지, 소유 필드 변경만 |
| NA-08 | 사용자가 시스템 상태를 임의 변경 | change proposal; 공식 상태 자동 변경 0 |
| NA-09 | 제출 패키지에 DOCX/PDF 및 폼 답변, receipt | private blob readback hash 일치, 승인된 첨부만 |
| NA-10 | 공모전 검토 메일만 발송 | draft delivery 기록, 실제 접수 status 아님 |
| NA-11 | 지원/공모전 결과 정정, 늦게 도착한 이벤트 | 순서/원본 이력 보존, 현재 상태 정확 |
| NA-12 | 새 private Notion sandbox root에 DB/페이지/뷰/관계 실제 생성 | 실제 ID/읽기/변경/회수, 지원/공모전 각각 1개 page, 실제 개인 정보 없음 |
| NA-13 | backfill 재실행 및 export/삭제 요청 | 중복 0, 원장과 projection 일치, retention 및 삭제 증거 |
필수 실환경 NA-12는 실제 Notion sandbox 계정/권한 승인 후만. 현재 사용자 Notion을 생성하거나 수정하지 않는다.

## 5. 조사 근거
- Notion API: https://developers.notion.com/reference/request-limits (connection 평균 3rps, workspace 제한, 429/529 Retry-After), https://developers.notion.com/reference/webhooks (변경 신호 후 API readback), https://developers.notion.com/reference/create-view (view 생성과 권한), https://developers.notion.com/guides/data-apis/uploading-small-files (file upload lifecycle).
- AWS transactional outbox: https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html. DB·외부 알림 dual write 실패를 분리하고 소비자 멱등 적용.
- Job tracker reference: https://github.com/waddington/job-application-tracker (CV version, history, interviews, files), https://github.com/Ayushs6/job-application-tracker (resume version analytics), https://github.com/mquadros/job-tracker (per-application resume attachment). 참조 UI/기능 패턴이며 코드 채택/라이선스는 별도 PoC. 소규모 프로젝트를 운영 핵심 dependency로 바로 쓰지 않는다.
