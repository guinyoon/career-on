# 15. 구현 계약 초안: 제출 기록·Notion 동기화·API
검토용 명세. 실제 SQL migration이나 배포 가능한 API 구현이 아니다. 02/05/12의 논리 모델에 구체적인 불변식을 추가한다. existing contracts/v1, schema versions, workspace/actor grant 및 기존 submission/schedule data를 읽고 mapping한 후 채택. 독립 개인 vault에서만 실제 개인정보를 처리한다.

## 1. SQLite 초안 (독립 archive fixture용)
아래는 기존 table을 덮어쓰지 않는 독립 설계 예시. owner_ref를 복합 FK에 포함. 실제 migration 이름/버전은 CU-01-02에서 확정. SQLite foreign_keys ON; 파일 내용은 private blob store. digest는 lower-case 64 hex로 검사. 수정 가능한 상태와 immutable payload 분리.
```sql
PRAGMA foreign_keys=ON;
CREATE TABLE archive_attempt (
 owner_ref TEXT NOT NULL, attempt_id TEXT NOT NULL,
 target_kind TEXT NOT NULL CHECK(target_kind IN ('job','contest','general')),
 target_id TEXT NOT NULL, target_revision TEXT NOT NULL,
 attempt_no INTEGER NOT NULL CHECK(attempt_no > 0),
 destination TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('web','email','manual')),
 package_digest TEXT NOT NULL CHECK(length(package_digest)=64 AND package_digest NOT GLOB '*[^0-9a-f]*'),
 status TEXT NOT NULL CHECK(status IN ('prepared','authorized','sending','uncertain','submitted_verified','owner_reported','rejected','withdrawn')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 prepared_at TEXT NOT NULL, sent_at TEXT, receipt_ref TEXT,
 PRIMARY KEY(owner_ref,attempt_id),
 UNIQUE(owner_ref,target_kind,target_id,attempt_no),
 CHECK(status <> 'submitted_verified' OR (sent_at IS NOT NULL AND receipt_ref IS NOT NULL))
);
CREATE TABLE archive_item (
 owner_ref TEXT NOT NULL, attempt_id TEXT NOT NULL, item_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('resume','cover_letter','portfolio','proposal','presentation','code','form_answer','other')),
 revision_ref TEXT NOT NULL, submitted_name TEXT NOT NULL, media_type TEXT NOT NULL,
 byte_count INTEGER NOT NULL CHECK(byte_count>=0),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
 blob_ref TEXT NOT NULL, question_id TEXT,
 PRIMARY KEY(owner_ref,attempt_id,item_id),
 FOREIGN KEY(owner_ref,attempt_id) REFERENCES archive_attempt(owner_ref,attempt_id)
);
CREATE TABLE archive_event (
 owner_ref TEXT NOT NULL, attempt_id TEXT NOT NULL, sequence INTEGER NOT NULL CHECK(sequence>0),
 event_id TEXT NOT NULL, event_type TEXT NOT NULL, observed_at TEXT NOT NULL,
 status_from TEXT, status_to TEXT NOT NULL, evidence_ref TEXT, safe_note TEXT,
 PRIMARY KEY(owner_ref,attempt_id,sequence), UNIQUE(owner_ref,event_id),
 FOREIGN KEY(owner_ref,attempt_id) REFERENCES archive_attempt(owner_ref,attempt_id)
);
CREATE INDEX archive_attempt_by_target ON archive_attempt(owner_ref,target_kind,target_id,attempt_no DESC);
CREATE INDEX archive_attempt_by_status ON archive_attempt(owner_ref,status,prepared_at);
CREATE TABLE notion_binding_draft (
 owner_ref TEXT NOT NULL, connection_id TEXT NOT NULL,
 entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL,
 data_source_id TEXT NOT NULL, page_id TEXT,
 synced_revision INTEGER NOT NULL DEFAULT 0, projection_digest TEXT,
 state TEXT NOT NULL CHECK(state IN ('unbound','pending','synced','conflict','blocked','uncertain')),
 last_error_code TEXT, PRIMARY KEY(owner_ref,connection_id,entity_kind,entity_id),
 UNIQUE(owner_ref,connection_id,page_id)
);
CREATE TABLE notion_outbox_draft (
 owner_ref TEXT NOT NULL, event_id TEXT NOT NULL, connection_id TEXT NOT NULL,
 entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL, entity_revision INTEGER NOT NULL,
 projection_digest TEXT NOT NULL, idempotency_key TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','leased','done','retryable','blocked','uncertain','cancelled')),
 attempt INTEGER NOT NULL DEFAULT 0, lease_generation INTEGER NOT NULL DEFAULT 0,
 available_at TEXT NOT NULL, safe_error_code TEXT,
 PRIMARY KEY(owner_ref,event_id),
 UNIQUE(owner_ref,connection_id,idempotency_key),
 FOREIGN KEY(owner_ref,connection_id,entity_kind,entity_id)
 REFERENCES notion_binding_draft(owner_ref,connection_id,entity_kind,entity_id)
);
CREATE INDEX notion_outbox_ready ON notion_outbox_draft(owner_ref,state,available_at);
```
완전한 DDL이 아님: 실제 migrations에서 owner identity FK, exact timestamp validation, existing artifact FK, receipt evidence, role grants, consent/deletion, application and contest relation, immutable trigger 또는 service-level transaction, transition constraints, event append-only, backup retention까지 구현. archive_item은 authorization 이후 일반 update/delete 금지; 법적 삭제는 별도 audited path. SQL CHECK만으로 업무 state machine을 보장하지 않는다. 
Transaction A: prepare manifest/item blobs 존재/hash 확인→attempt+items+event→commit. Transaction B: approval exact digest/version, state CAS→authorized+event. External submit 실행 후 transaction C: receipt 검증→submitted_verified+event+projection outbox; timeout이면 uncertain+event. Notion remote mutation을 SQLite transaction 안에서 오래 기다리지 않는다. DB와 외부 파일 write는 staging + reconcile/garbage collection(활성 참조 보존)로 관리.

## 2. 목표 API/command 계약
기존 /v1 command catalog/error envelope와 scope 확인 후 경로 이름 확정. 아래는 제안된 API로 현재 호출 불가. 모든 요청 tenant를 인증 principal로 resolve, body의 ownerRef를 신뢰하지 않음. idempotency key + expectedVersion for writes; 같은 key 다른 body 409. 
| method / path (제안) | request | response | error / policy |
|---|---|---|---|
| POST /v1/submissions/prepare | targetKind,id,revision,packageRef,destination,channel | attemptId,version,packageDigest,state,preview | 400 invalid, 403 scope, 409 stale, 422 missing evidence |
| GET /v1/submissions/:id | auth + owner scope | attempt metadata, items, event timeline, receiptStatus | 404 not found incl other owner; no secret paths |
| POST /v1/submissions/:id/authorize | expectedVersion,packageDigest,approvalRef | authorized state / version | 409 changed manifest, 403 unauthorized |
| POST /v1/submissions/:id/reconcile | expectedVersion,receiptEvidenceRef,verificationMode | verified/owner_reported/uncertain | 422 invalid receipt; no fabricated success |
| GET /v1/applications | cursor,limit,status,companyRef | items,nextCursor,sourceHealth | owner-only, cursor bound to filter and principal |
| GET /v1/applications/:id/submissions | cursor | attempts with immutable version refs | cross-tenant 404 |
| GET /v1/artifacts/:id/content | short-lived scoped access | bytes with media type/hash | no raw path, revoked grant deny |
| POST /v1/notion/provision-plan | approvedRootRef,workspaceKind | dryRun mapping & expected changes | root shared/public mismatch BLOCKED |
| POST /v1/notion/projection/preview | entityKind,id,revision | allowed property/block DTO, digest | personal field scope |
| GET /v1/notion/sync-status | entityRef/cursor | binding status, lastSync, safe error | no token/raw remote response |
| POST /v1/notion/reconcile | bindingId,expectedVersion | sync preview/change proposal | uncertain mutation no blind retry |
Submission execution via approved browser action, not generic HTTP endpoint blindly clicking. Actual state transition restricted to coordinator/role/grant. Documents/receipt private by default.

## 3. Proposed response / projection examples
```json
{"schemaVersion":1,"applicationId":"app-demo","postingRevision":"posting-demo-r2","stage":"interview","attempts":[{"attemptId":"sub-demo","attemptNo":1,"status":"submitted_verified","sentAt":"2026-12-15T01:00:00Z","documents":[{"kind":"resume","revisionRef":"resume-v3","artifactRef":"artifact-demo"}],"receiptStatus":"verified"}],"notion":{"state":"pending","lastSyncedRevision":null,"lastErrorCode":null}}
```
```json
{"schemaVersion":1,"entityKind":"application","entityId":"app-demo","entityRevision":3,"workspaceKind":"personal","propertyValues":{"title":"기업 A · 개발","stage":"면접","documentVersions":"이력서 v3 / 자소서 v2","receiptStatus":"verified"},"systemBlocks":[{"key":"submission-history","kind":"summary","text":"제출 회차 1"}],"privateArtifactRefs":[],"userNoteOwnedBy":"user"}
```
위 예시는 fixture, 실제 지원 기록 아님. projection은 승인된 최소 metadata만; 문항 원문/개인 연락처/receipt ID/파일을 자동 복사하지 않는다. Notion API property IDs와 actual API response/SDK type은 provisioning readback에서 mapping. 
## 4. 필수 테스트
- SQL fixture: FK cross owner denied, duplicate attempt_no rejected, invalid digest/state rejected, verified without receipt rejected, query sorted, transaction rollback. 실제 migration old data preservation.
- service: immutable archive bytes after master edit; invalid state transitions, stale version, missing approval, changed hash/destination, duplicate event, wrong actor, unknown outcome. 
- projection: same revision skip, higher revision update, stale event no rollback, Notion request failure no lost local state, remote notes preserved, privacy projection allowlist, uncertain create reconcile.
- UI: UI-11/12 exact submitted file version vs latest master, comparison, unknown status, sync failure and retry action; UI-16 contest archive.
- Contract test before integration; actual DB migration, actual API writes, user Notion connection and deployment not performed in this design turn.
