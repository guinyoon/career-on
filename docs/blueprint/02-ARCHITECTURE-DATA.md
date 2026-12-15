# 02. 아키텍처·데이터 저장 명세 (목표 계약)
현행 backend Node ESM / node:sqlite, Discord TypeScript, npm workspaces, 기존 /v1 API, 업무 원장을 재사용한다. DB를 하나로 물리적으로 합치거나 새 오케스트레이터를 무조건 도입하지 않는다. 현행 schema·권한·migration inventory가 선행된다. 아래 이름은 논리 모델이며 기존 테이블 매핑 전 신규 migration을 작성하지 않는다.

## 서비스 경계
```mermaid
flowchart LR
 A[Founder portal / Discord / CLI] --> B[Command and policy gateway]
 C[Customer web / Kakao / Discord] --> D[Customer intake adapter]
 D --> B
 B --> E[Project and workflow ledger]
 E --> F[Iseol role worker]
 E --> G[Guinyoon role worker]
 F --> H[Scoped tool adapters]
 G --> H
 H --> I[GitHub / Notion / Figma]
 H --> J[Local browser agent]
 E --> K[Artifact / Evidence / Audit]
 K -->|approved read-only projection| L[Private Career vault]
 L --> M[Career documents / applications]
```
서버 역할은 기존 배치를 먼저 조사. 하나의 workflow aggregate가 상태 권위 원본이다(Discord 카드는 projection). GitHub는 코드, Figma는 디자인 node/version, Notion은 요구/회의 문서, DB는 업무/승인/증거/연결 상태, 개인 vault는 경력 사실과 지원 문서의 원본. 서로 무제한 양방향 덮어쓰기 금지. 외부 ID와 revision을 저장한다.

## 논리 ERD
| Entity / 주요 필드 | 키/관계·불변식 |
|---|---|
| Workspace(id, kind, ownerRef, policyVersion) | enterprise/customer/personal 격리; 개인 vault는 물리적 DB 분리 |
| Project(id, workspaceId, kind, title, state, version, scopeRevision) | (workspace,id), version CAS; customer ownership |
| Task(id, projectId, parentId, requirementRefs, role, status, inputDigest, attempt, leaseGeneration, deadlineAt, budgetRef) | 작업별 멱등; owns 충돌 금지 |
| WorkflowRun(id, projectId, workflowType, stage, version, mode, deadlineAt) | 한 run의 단계별 checkpoint |
| RoleResult(id, runId, role, taskId, inputDigest, outputArtifactId, workerIdentity, modelRef, attempt, status) | 역할 구분; 실제 worker 결과만 |
| Finding(id, runId, reviewer, artifactRevision, severity, criterion, target, cause, impact, requestedChange, acceptanceCriteria, status) | evidence 연결; 안정 ID와 이전 버전 유지 |
| FindingResponse(id, findingId, author, position, changedArtifactId, rationale, evidenceRefs) | 해결은 독립 reviewer가 확인 |
| SourceObservation(id, workspaceId, sourceKind, sourceKey, url, revision, observedAt, effectiveAt, digest, health, accessClass) | source/version별 unique, unknown 보존 |
| Evidence(id, workspaceId, observationId, locator, claimText, factualStatus, limitations, digest) | 원문 위치; claim과 분리 |
| Artifact(id, workspaceId, projectId, kind, revision, mediaType, storageRef, sha256, bytes, classification, producerTaskId) | immutable bytes; 새 버전 별도 행 |
| Approval(id, actorRef, role, actionKind, targetRef, payloadDigest, expectedVersion, scope, expiresAt, status) | 하나의 정확한 외부 행위와 버전 결속, 변경 시 무효 |
| ExternalBinding(id, workspaceId, projectId, provider, externalId, revision, allowedActions) | provider + 외부 ID + tenant 검증 |
| ActionOutbox(id, workspaceId, action, target, payloadDigest, approvalId, state, attempt, providerReceiptRef) | idempotencyKey unique; uncertain 자동 재실행 금지 |
| AuditEvent(id, workspaceId, aggregateId, eventType, sequence, occurredAt, actorRef, correlationId, payloadDigest, safePayload) | append-only; sequence unique, 원문/토큰 제외 |
| CostEntry(id, workspaceId, runId, provider, units, amountMinor, currency, basis) | 실측/예상/미확인 구분; KRW 정수 |
| Incident(id, runId, category, errorCode, firstAt, lastAt, status, rootCause, fixRef, regressionRef) | 안전 오류 코드만; 비밀 로그 금지 |
개인 경력의 claim/evidence/application 스키마는 05. 공고의 세부 요건, form schema는 03/06. 모든 참조는 같은 tenant에 속하거나 명시적 읽기 projection 계약을 통과해야 한다.

## 파일/DB 포맷
- DB SQLite (FK ON, WAL은 운영 환경 조사 후, busy timeout, transaction, migration checksum); 서버별 DB와 writer 권한 명시. 단일 작성자 또는 승인된 coordinator API로 쓰기; 네트워크 공유 디스크에 SQLite 무작정 배치 금지.
- 외부 객체 계약 JSON Schema 2020-12, 버전 필수. 기존 contracts/v1 및 AJV/기존 validator를 우선 사용. 호환되지 않는 변경은 v2/adapter + fixture. 기존 v1 필드 의미 변경 금지.
- 정형 원장 SQLite, 실제 문서 원본 content-addressed blob store(파일시스템 우선, sha256 path, ACL), 기획/의사결정 Markdown, 문서 블록 JSON, 디자인 토큰 JSON(DTCG 방식), 산출 PDF/DOCX/HWPX/PPTX/PNG, 증거의 byte digest. JSONL은 내보내기/회귀 재생 용도; 별도 진실 원본 아님. CSV는 선택적 내보내기.
- 예시 경로(런타임, Git 외부): enterprise/{db,blobs,staging,backup,logs}; personal/{vault.sqlite,blobs,documents,backup}; customer별 tenant key로 저장·검색·캐시·백업 격리. 실제 위치는 환경 설정에서 확인. 임시 파일도 동일 권한, 만료 삭제.
- ID는 기존 ID 규격 재사용, 시간 UTC ISO 8601+원래 timezone/precision, 돈 정수 minor units, 지표 decimal 문자열+단위/기간/표본/산식. 텍스트 UTF-8. Digest는 정규화 JSON 규약 또는 원본 bytes 기준을 각각 명시. SHA는 무결성이지 진실성/서명 아님.
- 비밀은 OS credential manager/secret store, DB에는 secretRef만. 개인 자료는 OS ACL/디스크 암호화와 별도 백업 암호화 검토; SQLite 자체가 암호화됐다고 주장 금지. 로그에는 ID, 오류 코드, 시각, 결과만. 사용자 제공 원문/토큰/접수정보는 공개 Git 제외.
- 보존: 운영/고객 계약에 맞춰 기간과 삭제 권한을 확정. 제안 기본값: 디버그 14일, 안전 운영 로그 90일, 증빙/감사 및 계약 자료는 법/계약/사용자 설정에 따라; 무기한 보관 기본 금지. 개인 삭제/내보내기/백업 만료와 접근 철회 지원. 실제 retention 미승인.

## 계약 및 상태
기존 command catalog(W-3)를 이용하고 새 기능은 입력/출력/schema, scope, idempotency, 승인 요구, errorCode를 등록한다. 목표 command 예: contest.verify, planning.review, artifact.render, design.syncPreview, dev.run, customer.intake, career.importEvidence, career.buildApplication, browser.prepare/submit. 이름은 기존 카탈로그 대조 후 확정; 현재 동작 API라고 주장하지 않는다.
기존 GET /v1/portfolio/evidence, GET /v1/opportunities, project.completed 이벤트는 05에서 그대로 재사용한다.
상태 공통: queued→leased→running→review_required→approved→completed; failed_retryable/blocked/cancelled/uncertain 분기. Workflow stage, task execution, artifact quality, external receipt 상태는 각각 분리. 승인/실행/영수증을 같은 boolean으로 표현하지 않는다. 이벤트와 상태 변경은 가능한 같은 transaction/outbox에 넣고 외부 전송은 재조정. timeout 뒤 실제 효과 조회 전 반복 금지. CAS, lease fencing, idempotency, restart recovery를 검증한다.
합성 event 예:
```json
{"schemaVersion":1,"eventId":"evt-example-01","type":"artifact.reviewed","workspaceId":"ws-example","projectId":"proj-example","aggregateVersion":4,"correlationId":"run-example","occurredAt":"2026-12-15T00:00:00Z","actorRef":"role-reviewer","payload":{"artifactId":"art-example","revision":2,"decision":"changes_required","findingRefs":["PF-example"]}}
```
최종 승인 digest는 artifact manifest, 요구사항 revision, 대상 및 정확한 payload에 묶인다. 작업 권한은 역할별 최소 scope·만료·회수. tool output과 페이지/PR/고객 채팅은 untrusted data. 외부 실행은 sandbox+egress+budget, 모델의 자기 승인 금지.

## 검증/복구
migration 전 읽기 inventory, 백업 hash·FK·integrity, 합성 복원·실패 rollback, 배포 호환성. 실제 DB 이전은 별도 승인. backup restore는 격리 환경에서 먼저 확인. 이벤트 replay에서 외부 효과 발생 금지. 운영자가 원인·증거·복구 담당·승인 SHA를 볼 수 있어야 한다. 권한 부정 테스트(다른 tenant/actor/만료 토큰/변경 digest), 재시작·동시 claim·중복 이벤트·부분 실패를 07에 연결한다.
