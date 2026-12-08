# API 명세

상태: 2026-12-01 작성. **1부는 코드에서 직접 확인한 현재 동작**, **2부는 [ARCHITECTURE.md §3·§6](ARCHITECTURE.md#3-인터페이스-계약) 계약에서 도출한 목표 설계([제안])** 이다.

표기 규칙
- `file:line` 은 해당 저장소 루트 기준 경로다. career-on은 `career-on-codex` 작업 사본, 제브리스는 `jebris`, 이설은 `iseol-bot` 이다.
- **[관찰]** 코드에서 확인한 사실, **[제안]** 승인되지 않은 설계 제안, **[미확인]** 코드만으로 확정하지 못한 사항.
- 비밀값(API 키, 토큰, OAuth refresh token, 웹훅 secret)은 이 문서에 적지 않는다. 설정 키 이름만 적는다.

---

# 1부. 현재 엔드포인트 (코드 기준)

## 1.1 career-on 통합 백엔드 — `src/server.mjs`

### 1.1.1 공통 동작 [관찰]

| 항목 | 내용 | 근거 |
|---|---|---|
| 실행 | `node src/server.mjs` 직접 실행 시 `127.0.0.1:5186`, 데이터 `.enterprise-data` | `src/server.mjs:360-365` |
| 다른 실행 경로 | V1 staging (`scripts/v1-staging.mjs serve <root> [port]`)이 같은 `makeServer`를 다른 루트·포트(기본 0=임의)로 띄운다. 외부 리서치 fetcher는 차단 | `scripts/v1-staging.mjs:13-18`, `src/v1-staging.mjs:94` |
| 호스트 제한 | `Host`가 `127.0.0.1`/`localhost`(포트 선택)가 아니면 403 `local host required`. `Origin`이 있으면 `http://<Host>`와 같아야 함, 아니면 403 `origin forbidden` | `src/server.mjs:80-81` |
| 보안 헤더 | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, 엄격 CSP, `Referrer-Policy: no-referrer` | `src/server.mjs:73-76` |
| 인증 | `Authorization: Bearer <token>`. 토큰은 정확히 43자 base64url(`[A-Za-z0-9_-]{43}`), DB에는 해시만 저장, `active=1` principal만 통과. 실패 시 401 `unauthorized`. **정적 파일을 제외한 모든 경로가 인증을 먼저 요구**한다(404 경로도 토큰이 없으면 401) | `src/server.mjs:87-88`, `src/store.mjs:132-136` |
| 권한 | 각 도메인 메서드가 `store.require(p, '<scope>')`로 매 호출마다 DB의 현재 scope를 다시 확인. 없으면 403 `forbidden` | `src/store.mjs:138-142`, `src/store.mjs:47` |
| scope 목록 | `calendar:read/write`, `work:read/write/review/approve`, `runtime:worker`, `people:manage/assess/grant/activate`, `provider:assess/review`, `resource:report`, `management:operate/delegate`, `knowledge:read/curate`, `finance:read/record/review`, `reward:propose/approve`, `performance:read`, `business:research/propose/review/approve/read`, `creative:configure/review`, `tool:configure/approve`, `evidence:record/review/grant/read`, `workflow:configure/approve`, `research:plan/approve/execute/read`, `contest:release-plan`, `development:approve`, `delivery:inspect`, `development:inspect`, `chat:read/write/manage`, `agent-account:read/manage` (총 51개) | `src/store.mjs:41` |
| 워크스페이스 격리 | principal의 `workspace`로 모든 조회·쓰기를 한정 | `src/store.mjs:134-141` |
| 요청 본문 | POST/PUT 본문은 `Content-Type: application/json` 필수(아니면 415 `JSON required`), 최대 16384 byte(초과 413 `request too large`), 파싱 실패 400 `invalid JSON` | `src/server.mjs:63-69` |
| 오류 응답 | `{"error": "<message>"}`. `DomainError`는 그 status, 그 외 예외는 500 `internal error`. 매칭 경로 없음 404 `not found` | `src/server.mjs:356-357` |
| 성공 응답 | JSON, `Content-Type: application/json; charset=utf-8`. 생성은 대부분 201, 그 외 200 | `src/server.mjs:77` |
| 필드 검증 | 대부분의 쓰기는 `exact(input,[...])`/`fields(input,[...])`로 허용 필드 외 키를 400으로 거부 | 각 모듈, 아래 표의 "본문" 열 근거 |
| 상관관계 ID·Rate limit·버전 | 없음 [관찰]. 응답에 correlation id, `schemaVersion`, 버전 prefix가 없다 | `src/server.mjs` 전체 |
| 시각 표현 | 일정 입력은 `dateKind`(`unknown/day/time`), `time`이면 offset 명시 ISO-8601 필수, KST 날짜로 정규화. 업무·일정 `updatedAt`은 ISO 문자열, 채팅 `createdAt`은 epoch ms 정수 → **혼재** | `src/store.mjs:60-67,77-86`, `src/company-communication.mjs:145,166` |

멱등성 패턴 [관찰]
- **requestKey 원장**: 같은 (workspace, actor, operation, requestKey)에 같은 본문 digest면 저장된 결과를 그대로 반환, 다른 digest면 409 `request key already used with different data` (`src/work.mjs:61-69`). 프로젝트·업무 생성에 사용.
- **채팅 메시지**: `(workspace, author, requestKey)` 유일. 같은 내용이면 `replayed:true`, 다르면 409 (`src/company-communication.mjs:153-180`).
- **낙관적 잠금**: PUT은 `expectedVersion`이 현재 version과 다르면 409 `version conflict` (`src/work.mjs:85-89`, `src/store.mjs:149-166`).
- **digest 확인**: 검토·승인 계열은 본문 `digest`가 현재 산출물 digest와 같아야 한다(예: `src/quality.mjs:66,84`, `src/business.mjs:96,111`).

### 1.1.2 정적 화면 (인증 없음) [관찰]

`GET` 22개: `/`, `/calendar.js`, `/style.css`, `/work.js`, `/ops.js`, `/command`, `/command.js`, `/command.css`, `/academy`, `/academy-operations.js`, `/academy-operations.css`, `/messenger`, `/messenger.js`, `/messenger.css`, `/gpt-workbench.js`, `/gpt-result-import.mjs`, `/reviewer`, `/reviewer.js`, `/reviewer.css`, `/company`, `/company.js`, `/company.css` — `src/server.mjs:83-86` (파일은 `web/`, `src/server.mjs:42-62`). 응답은 HTML/JS/CSS 원문.

### 1.1.3 API 엔드포인트 (195개) [관찰]

열 설명: **Scope** 는 메서드 안의 `require` 근거(`모듈:라인`). "worker 전용"은 `runtime:worker` 단일 scope principal만 허용(scope가 2개 이상이면 403 `dedicated worker required`). **본문** 은 허용 필드 근거. 공통 오류(400/401/403/404/409/413/415/500)는 1.1.1을 따르며, 표의 "특이 오류"에는 코드가 명시적으로 던지는 것만 적는다.

#### (1) 회사 메신저 `/api/chat`

| # | 메서드 · 경로 | 라우트 | Scope | 요청 | 응답 · 특이 오류 · 멱등 |
|---|---|---|---|---|---|
| 1 | GET `/api/chat/channels` | `server.mjs:89` | `chat:read` (`company-communication.mjs:132`) | — | 200 `{channels:[{id,name,kind,department,projectId,createdBy,createdAt,unreadCount,memberCount}]}` 본인이 멤버인 활성 채널만 |
| 2 | POST `/api/chat/channels` | `server.mjs:90` | `chat:manage` (`:62`) | `{name,kind,department,projectId,memberPrincipalIds}` (`:63`) | 201 채널 객체 |
| 3 | GET `/api/chat/people` | `server.mjs:91` | `chat:manage` (`:56`) | — | 200 `{people:[{employeeId,principalId,roleSlot,state,self}]}` (`:55-60`) |
| 4 | POST `/api/chat/channels/{CH-uuid}/messages/{MSG-uuid}/read` | `server.mjs:92-93` | `chat:read` + 채널 멤버 (`:181-185`) | 본문 없음 | 200 읽음 영수증. 404 `message not found`. upsert라 반복 호출 안전 |
| 5 | GET `/api/chat/channels/{CH}/messages?limit=&beforeAt=&beforeId=` | `server.mjs:94-101` | `chat:read` + 멤버 (`:143`) | `limit` 1~100(기본 50), 커서는 `beforeAt`(epoch ms)+`beforeId` 둘 다 또는 둘 다 없음 | 200 `{messages:[...오래된→최신], nextCursor:{createdAt,id}|null}`. 400 `compound message cursor required`/`invalid message page`/`invalid message cursor`. 비멤버는 404 `channel not found` (`:47-52`) |
| 6 | POST `/api/chat/channels/{CH}/messages` | `server.mjs:102` | `chat:write` + 멤버 (`:154`) | `{body,requestKey,replyToId|null}` (`:155`) | 201 `{id,channelId,authorId,replyToId,body,createdAt,replayed}`. requestKey 멱등, 내용 다르면 409 `message request key conflict` |
| 7 | POST `/api/chat/channels/{CH}/members` | `server.mjs:103-104` | `chat:manage` (`:97`) | `{principalIds}` (`:98`) | 200 |
| 8 | POST `/api/chat/channels/{CH}/members/{principalId}/revoke` | `server.mjs:105-106` | `chat:manage` (`:118`) | 본문 없음 | 200 |
| 9 | POST `/api/chat/channels/{CH}/archive` | `server.mjs:107-108` | `chat:manage` (`:127`) | 본문 없음 | 200 |

#### (2) AI 계정 · 배정 · GPT 핸드오프 · 특별 지시

| # | 메서드 · 경로 | 라우트 | Scope | 요청 | 응답 · 비고 |
|---|---|---|---|---|---|
| 10 | GET `/api/ai-assignments/{employeeId}/audit` | `server.mjs:109-112` | `agent-account:read` (`ai-assignments.mjs:24`) | — | 200 `{history}` |
| 11 | GET `/api/ai-assignments` | `server.mjs:113` | `agent-account:read` (`ai-assignments.mjs:13`) | — | 200 `{assignments}` |
| 12 | POST `/api/ai-assignments` | `server.mjs:114` | `agent-account:manage` (`ai-assignments.mjs:29`) | `{employeeId,provider,model}` (`:30`) | 200 |
| 13 | GET `/api/gpt-handoffs` | `server.mjs:115` | `work:review` 또는 `work:approve` (`gpt-handoffs.mjs:61,141-143`) | — | 200 `{handoffs}` |
| 14 | POST `/api/gpt-handoffs` | `server.mjs:116` | `work:write` + `agent-account:manage` (`gpt-handoffs.mjs:83`) | `{employeeId,taskId,expectedTaskVersion,requestKey}` (`:84`) | 201. requestKey 멱등 [미확인: 충돌 status 세부] |
| 15 | GET `/api/gpt-handoffs/{GHT-uuid}/audit` | `server.mjs:117-120` | review/approve (`:150-153`) | — | 200 `{history:[{id,actor,action,at,detail}]}` 최대 100건 |
| 16 | GET `/api/gpt-handoffs/{GHT}` | `server.mjs:121-122` | review/approve (`:145-148`) | — | 200 상세. 404 `handoff not found` |
| 17 | POST `/api/gpt-handoffs/{GHT}/result` | `server.mjs:123` | `work:write` + `agent-account:manage` (`:156`) | `{responseText,requestKey}` (`:157`) | 200 |
| 18 | POST `/api/gpt-handoffs/{GHT}/review` | `server.mjs:123` | `work:review` (`:174`) | `{decision,note}` (`:175`) | 200 |
| 19 | POST `/api/gpt-handoffs/{GHT}/approve` | `server.mjs:123` | `work:approve` (`:195`) | `{note}` (`:196`) | 200 |
| 20 | GET `/api/agent-accounts` | `server.mjs:124` | `agent-account:read` (`agent-accounts.mjs:47`) | — | 200 `{accounts}` |
| 21 | POST `/api/agent-accounts` | `server.mjs:133` | `agent-account:manage` (`:29`) | `{employeeId,provider,accountLabel,accountRef,authMethod,requestedScopes}` (`:30`) | 201 |
| 22 | GET `/api/agent-accounts/activity?employeeId=` | `server.mjs:134` | `agent-account:read` (`:132`) | query `employeeId` | 200 `{activity}` |
| 23 | POST `/api/agent-accounts/{PAC-uuid}/cli-status` | `server.mjs:135-146` | `agent-account:manage` (`server.mjs:137`) | 본문 없음 | 200 `{account,modelCalled:false,executionAuthorized:false}`. 404 `provider account not found`, 409 `Codex CLI session is not configured` |
| 24 | POST `/api/agent-accounts/{PAC}/cli-usage` | `server.mjs:147-151` | 동일 | 본문 없음 | 200 `{usage,...}`. 409 `interactive Codex login required` |
| 25 | POST `/api/agent-accounts/{PAC}/cli-disconnect` | `server.mjs:152-154` | 동일 | 본문 없음 | 200 `{account,profile,...}` |
| 26 | POST `/api/agent-accounts/{PAC}/revoke` | `server.mjs:156-157` | `agent-account:manage` (`agent-accounts.mjs:87`) | 본문 읽지 않음 (`json(req)`은 activity 분기에서만 평가) | 200. 잘못된 id 400 (`agent-accounts.mjs:88`) |
| 27 | POST `/api/agent-accounts/{PAC}/activity` | `server.mjs:156-157` | worker (`agent-accounts.mjs:102`) | `{taskId,runId,generation,providerRequestId,model,action,status,inputDigest,outputDigest,inputTokens,outputTokens,costMicros,currency,metadata}` (`:103`) | 200 |
| 28 | GET `/api/special-instructions` | `server.mjs:125` | `work:read` (`special-instructions.mjs:181`) | — | 200 `{instructions}` |
| 29 | POST `/api/special-instructions` | `server.mjs:126` | `work:write`+`work:read` (`:130`) | `{requestKey,instruction,links}` (`:131`) | 201. requestKey 멱등 |
| 30 | GET `/api/special-instructions/{SI-uuid}/audit` | `server.mjs:127-128` | `work:read` (`:188`) | — | 200 `{history}` |
| 31 | POST `/api/special-instructions/{SI}/reconcile` | `server.mjs:129-130` | `work:write`+`work:read` (`:201`) | 본문 없음 | 200 |
| 32 | GET `/api/special-instructions/{SI}` | `server.mjs:131-132` | `work:read` (`:185`) | — | 200 |

#### (3) 창작 · 리서치 · 사업 · 재무 · 지식

| # | 메서드 · 경로 | 라우트 | Scope | 본문 |
|---|---|---|---|---|
| 33 | POST `/api/creative/brief` (201) | `server.mjs:158` | `creative:configure` (`creative.mjs:21`) | `{taskId,brief}` (`creative.mjs:21`) |
| 34 | GET `/api/creative/artifacts/{id}` | `server.mjs:159-160` | `creative:review` (`creative.mjs:38`) | — |
| 35 | POST `/api/creative/artifacts/{id}` (검토) | `server.mjs:161` | `creative:review` (`creative.mjs:44`) | `{digest,rubric,mandatory,evidence}` (`:44`) |
| 36 | GET `/api/research/jobs` | `server.mjs:162` | `research:read` (`research-execution.mjs:60`) | — |
| 37 | POST `/api/research/jobs` (201) | `server.mjs:163` | `research:plan` (`:34`) | `{projectId,projectVersion,sourceKey,purpose,expiresAt}` (`:34`) |
| 38 | POST `/api/research/execute-next` | `server.mjs:164` | `research:execute` (`:70`) | 본문 없음. **외부 HTTP 호출**(주입된 fetcher) |
| 39 | GET `/api/research/jobs/{id}` | `server.mjs:165-166` | `research:read` (`:64`) | — |
| 40 | POST `/api/research/jobs/{id}/approve` | `server.mjs:167` | `research:approve` (`:49`) | `{digest}` (`:49`) |
| 41 | POST `/api/research/jobs/{id}/adopt` | `server.mjs:167` | `evidence:record` (`:102`) | 본문 없음 |
| 42 | GET `/api/business/signals` | `server.mjs:168` | `business:read` (`business.mjs:130`) | — → `{signals}` |
| 43 | POST `/api/business/signals/from-evidence` (201) | `server.mjs:169` | `business:research`+`evidence:read` (`:65`) | `{sourceId,digest,sourceKind}` |
| 44 | POST `/api/business/signals` (201) | `server.mjs:170` | `business:research` (`:53`) | `{sourceUrl,sourceKind,observedAt,claim,limitations}` |
| 45 | GET `/api/business/hypotheses` | `server.mjs:171` | `business:read` (`:126`) | — → `{hypotheses}` |
| 46 | POST `/api/business/hypotheses` (201) | `server.mjs:172` | `business:propose` (`:82`) | `{title,problem,customer,existingAlternative,hypothesis,experiment,successCriterion,stopCriterion,signalIds,additionalSpendKrw}` |
| 47 | POST `/api/business/hypotheses/{id}/review` | `server.mjs:173-174` | `business:review` (`:96`) | `{digest,checks,evidence}` |
| 48 | POST `/api/business/hypotheses/{id}/approve` | `server.mjs:173-174` | `business:approve` (`:111`) | `{digest,decision,reason}` |
| 49 | GET `/api/finance/report` | `server.mjs:175` | `finance:read` (`finance.mjs:35`) | — |
| 50 | POST `/api/finance/entries` (201) | `server.mjs:176` | `finance:record` (`:11`) | `{projectId,kind,amountKrw,evidenceRef}` |
| 51 | POST `/api/finance/entries/{id}/review` | `server.mjs:177-178` | `finance:review` (`:23`) | `{decision,reason}` |
| 52 | POST `/api/rewards/pool` (201) | `server.mjs:179` | `reward:propose` (`:48`) | `{taskId,taskVersion,points,reason}` |
| 53 | POST `/api/rewards/approve` | `server.mjs:180` | `reward:approve` (`:59`) | `{taskId,taskVersion}` |
| 54 | GET `/api/performance` | `server.mjs:181` | `performance:read` (`:69`) | — |
| 55 | GET `/api/knowledge/report` | `server.mjs:182` | `knowledge:read` (`knowledge.mjs:33`) | — |
| 56 | GET `/api/knowledge?projectId=` | `server.mjs:183` | `knowledge:read` (`:18`) | — → `{records}` |
| 57 | POST `/api/knowledge/{id}/quarantine` | `server.mjs:184-185` | `knowledge:curate` (`:23`) | `{reason}` (`:24`) |

#### (4) 근거(evidence) · 실행 단계 연결

| # | 메서드 · 경로 | 라우트 | Scope | 본문 |
|---|---|---|---|---|
| 58 | GET `/api/evidence?projectId=` | `server.mjs:186` | `evidence:read` (`evidence.mjs:46`) | — → `{sources}` |
| 59 | POST `/api/evidence` (201) | `server.mjs:187` | `evidence:record` (`:19`) | `{projectId,sourceUrl,title,excerpt,observedAt,limitations}` |
| 60 | POST `/api/evidence/grants` (201) | `server.mjs:188` | `evidence:grant` (`:58`) | `{sourceId,taskGrantId,expiresAt,reason}` |
| 61 | GET `/api/evidence/{id}` | `server.mjs:189-190` | `evidence:review` (`:51`) | — |
| 62 | POST `/api/evidence/{id}/review` | `server.mjs:191` | `evidence:review` (`:32`) | `{digest,checks,reason}` |
| 63 | POST `/api/evidence/{id}/quarantine` | `server.mjs:191` | `evidence:review` (`:106`) | `{reason}` |
| 64 | POST `/api/evidence/grants/{id}/revoke` | `server.mjs:192-193` | `evidence:grant` (`:99`) | 본문 없음 |
| 65 | POST `/api/runs/{runId}/search` | `server.mjs:194-195` | worker (`evidence.mjs:74`) | JSON [미확인: 필드] |
| 66 | POST `/api/runs/{runId}/sources` | `server.mjs:196-197` | worker (`evidence.mjs:110`) | `{generation}` |

참고 [관찰]: `GET /api/evidence/grants`는 `sourceRoute` 정규식에 `id=grants`로 매칭되어 근거 상세 조회로 처리된다 (`server.mjs:189-190`).

#### (5) 대회 · 개발 워크플로 · 대조 · 개선 · 자문

| # | 메서드 · 경로 | 라우트 | Scope | 본문 |
|---|---|---|---|---|
| 67 | GET `/api/development-workflow/{projectId}` | `server.mjs:198-199` | `work:read` (`development-workflow.mjs:100`) | — |
| 68 | POST `/api/development-workflow/{projectId}` (201, 제안) | `server.mjs:200` | `workflow:configure` (`:68`) | `normalize(input)` 형식 [미확인: 필드, `development-workflow.mjs:67-68`] |
| 69 | POST `/api/development-workflow/{projectId}/approve` (201) | `server.mjs:200` | `development:approve`+`work:write` (`:80`) | `{projectVersion,digest,reason,checks:{ownership,scope,baseline,isolation}}` (`:81`) |
| 70 | GET `/api/contest-workflow/{projectId}` | `server.mjs:201-202` | `work:read` (`contest-workflow.mjs:166`) | — |
| 71 | POST `/api/contest-workflow/{projectId}` (201, 제안) | `server.mjs:203` | `workflow:configure` (`:114`) | `{projectVersion,officialSourceIds,deadlineKst,eligibility,aiRules,submissionFormat,requirements,outputs,participationNotes,productionPolicy,judgingCriteria?,stageDueDays?}` (`:15`) |
| 72 | POST `/api/contest-workflow/{projectId}/approve` (201) | `server.mjs:203` | `workflow:approve`+`work:write` (`:128`) | `{projectVersion,digest,checks,reason}` (`:129`) |
| 73 | POST `/api/contest-workflow/{projectId}/release-plan` (201) | `server.mjs:203` | `contest:release-plan` (`:152`) | `{projectVersion,artifactId,digest,reason}` (`:153`) |
| 74 | GET `/api/reconciliation` | `server.mjs:204` | `work:read` (`reconciliation.mjs:65`) | — |
| 75 | POST `/api/reconciliation/{run\|research}/{id}/review` | `server.mjs:205-206` | `work:review` (`:41`) | `{reason}` |
| 76 | POST `/api/reconciliation/{run\|research}/{id}/approve` | `server.mjs:205-206` | `work:approve` (`:53`) | `{digest,reason}` |
| 77 | GET `/api/improvement` | `server.mjs:207` | `work:read` (`improvement.mjs:57`) | — |
| 78 | POST `/api/improvement/{id}/plan` | `server.mjs:208-209` | `people:assess` (`:23`) | `{changePlan}` |
| 79 | POST `/api/improvement/{id}/review` | `server.mjs:208-209` | `people:assess` (`:39`) | `{candidateId,digest,decision,reason}` |
| 80 | GET `/api/consultations` | `server.mjs:210` | `work:read` (`consultation.mjs:50`) | — → `{requests}` |
| 81 | POST `/api/consultations` (201) | `server.mjs:211` | `workflow:configure` (`:22`) | `{taskId,taskVersion,sourceTaskId,sourceVersion,question}` |
| 82 | POST `/api/consultations/{id}/approve` | `server.mjs:212-213` | `workflow:approve` (`:40`) | `{digest}` |
| 83 | POST `/api/runs/{runId}/stage-handoff` | `server.mjs:214-215` | worker (`ops.mjs:167`) | `{generation,artifactId,digest}` |
| 84 | POST `/api/runs/{runId}/consultations` | `server.mjs:216-217` | worker (`consultation.mjs:54`) | `{generation}` |

공모전 브리프의 선택 필드 `judgingCriteria`은 최대 50개 항목의 배열이다. 각 항목은 `criterion`, `scoring`, `sourceRevision`을 갖는다. 확인된 배점은 승인된 원문 근거의 `{sourceId,digest}`를 요구한다. 배점이 미확인이면 `unknown`을 쓰고 근거가 없으면 `sourceRevision: null`을 쓴다. 근거 리비전이 브리프와 일치하지 않으면 409로 거부한다. 브리프 조회와 작업 단계 문맥에서 같은 배열을 읽을 수 있다.

공모전 브리프의 선택 필드 `stageDueDays` (F-7b)는 내부 마일스톤 날짜의 맵이다. 예: `{"research":"2026-12-04","plan":"2026-12-05"}`. 키는 선택한 산출물에 따라 생성되는 `research`, `plan`, `output-document` 등, `audit`, `package`만 허용한다. 날짜는 실제 `YYYY-MM-DD`이며 공식 KST 마감일 이하여야 한다. 생략한 단계는 공식 마감일을 사용하고, 이 기본값을 포함해 모든 선행 단계 날짜가 후행 단계 날짜 이하여야 한다. 잘못된 키·날짜·의존 순서는 저장 전에 400으로 거부한다. 승인된 브리프와 함께 불변이며 단계 업무의 `dueDay` 및 단계 실행 검증에 같은 값을 사용한다. 기존 브리프는 본문과 digest가 유지된다. 달력은 내부 업무 날짜와 정확한 공식 마감 시각을 각각 표시한다. 내부 목표일 경과 자체로 실행을 차단하지 않으며 공식 마감과 기존 독립 검수는 그대로 적용한다. 역산 일정은 사용자가 검토한 값을 입력하며 휴일·근무시간·담당자 자원 배분을 자동 반영하지 않는다.

**POST `/api/contest-workflow/{projectId}/judging-self-check`** (F-10) — `work:read` 권한으로 같은 작업 공간의 마감 전 승인 브리프를 대조한다. 본문은 `{briefDigest, checks:[{criterionNumber, artifactId, digest, location}]}`이다. `criterionNumber`는 원문 순서의 1부터 시작하는 번호이며, `checks: []`로 빈 점검표를 열 수 있다. 200은 항목별 공식 출처 ID·digest·URL, 공개 배점 또는 `unknown`, 승인 산출물 참조와 근거 상태를 반환한다. `evidence_linked`는 산출물 ID·digest 일치를 뜻하고 `location`은 사용자가 제시한 위치다. 브리프 마감이 지나거나 브리프·산출물의 현재 승인 상태가 바뀌면 409다. 점수·순위를 예측하거나 업무를 저장하지 않는다.

**공식 첨부 후보 격리 저장 (P1-H, 로컬 명령)** — 운영자가 검토한 공개 링크 한 개를 `node scripts/notice-capture.mjs capture-attachment <격리 루트> <등록 공고 키> <링크>`로 요청한다. 공고와 동일한 HTTPS origin의 공개 IPv4에만 연결한다. DNS부터 전송까지 최대 10초이며, 리다이렉트와 전송 압축을 거부한다. 첨부는 최대 8 MiB의 PDF 후보, 기존 HTML 캡처는 최대 1 MiB다. PDF 헤더와 끝 표식을 검사한 뒤 격리 루트에 원본 바이트를 저장한다. `node scripts/notice-capture.mjs verify-attachment <격리 루트> <ID>`는 저장본의 로컬 무결성을 확인한다. 파일은 파싱·렌더링·압축 해제 없이 보관하며, 문서 안전성·출처 진위·공식 사실은 별도 검토가 필요하다.

#### (6) 직무 실습 · 전문성 · 아카데미 · 재검증

| # | 메서드 · 경로 | 라우트 | Scope | 본문 |
|---|---|---|---|---|
| 85 | POST `/api/specialist/gatekeeper/start` | `server.mjs:218` | worker, 역할 `D-R004` (`contest-gatekeeper-practice.mjs:104-113`) | 본문 없음 |
| 86 | POST `/api/specialist/gatekeeper/submit` | `server.mjs:219` | 동일 | `{attemptId,assessment}` (`:82`) |
| 87 | GET `/api/specialist/gatekeeper/own` | `server.mjs:220` | 동일 (`:155`) | — |
| 88 | GET `/api/specialist/gatekeeper/report` | `server.mjs:221` | `work:read` (`:161`) | — |
| 89 | POST `/api/specialist/start` | `server.mjs:222` | worker (`specialist-practice.mjs:25-33`) | 본문 없음. 변형 2회 소진 시 409 |
| 90 | POST `/api/specialist/submit` | `server.mjs:223` | worker | `{attemptId,answers:[{id,choice}×2]}` (`:47`) |
| 91 | GET `/api/specialist/own` | `server.mjs:224` | worker (`:62`) | — |
| 92 | GET `/api/specialist/report` | `server.mjs:225` | `work:read` (`:64`) | — |
| 93 | GET `/api/professional/expertise?department=` | `server.mjs:226` | `work:read` (`professional.mjs:27`) | — |
| 94 | GET `/api/professional/consultation?from=&to=` | `server.mjs:227` | `work:read` (`:28`) | — |
| 95 | GET `/api/academy/consultation?to=` | `server.mjs:228` | worker·candidate (`academy.mjs:39-44,49`) | —. 404 `collaboration study not available` |
| 96 | GET `/api/professional` | `server.mjs:229` | `work:read` (`professional.mjs:24`) | — |
| 97 | GET `/api/professional/roles/{A-N}-R{3자리}` | `server.mjs:230-231` | `work:read` (`:29`) | — |
| 98 | GET `/api/professional/practices/{A-N}-P{2자리}` | `server.mjs:232-233` | `work:read` (`:30`) | — |
| 99 | GET `/api/academy/practice/{A-N}-P{2자리}` | `server.mjs:234-235` | candidate (`academy.mjs:50-54`) | —. 404 `practice not available` |
| 100 | GET `/api/academy/report` | `server.mjs:236` | `work:read` (`academy.mjs:142`) | — → `{enrollments}` |
| 101 | GET `/api/academy/packet` | `server.mjs:237` | candidate (`:45-47`) | — |
| 102 | GET `/api/academy/remediation-pending` | `server.mjs:238` | `people:assess` (`:133`) | — → `{attempts}` |
| 103 | GET `/api/academy/pending` | `server.mjs:239` | `people:assess` (`:138`) | — → `{attempts}` |
| 104 | POST `/api/academy/submit` (201) | `server.mjs:240` | candidate (`:55-58`) | `{stage,body}` (`:56`) |
| 105 | POST `/api/academy/{employeeId}/enroll` | `server.mjs:241-242` | `people:manage` (`:25`) | 본문 없음 |
| 106 | POST `/api/academy/{attemptId}/review` | `server.mjs:241-242` | `people:assess` (`:92`) | `{digest,rubric,mandatory,evidence}` |
| 107 | POST `/api/academy/{attemptId}/remediate` | `server.mjs:241-242` | `people:assess` (`:111`) | `{digest,rubric,mandatory,evidence}` |
| 108 | GET `/api/workflow/dependencies` | `server.mjs:243` | `work:read` (`dependencies.mjs:60`) | — → `{plans}` |
| 109 | POST `/api/workflow/dependencies` (201) | `server.mjs:244` | `workflow:configure` (`:32`) | `{taskId,taskVersion,dependsOn}` |
| 110 | POST `/api/workflow/dependencies/approve` | `server.mjs:245` | `workflow:approve` (`:49`) | `{taskId,taskVersion,digest}` |
| 111 | GET `/api/revalidation/report` | `server.mjs:246` | `work:read` (`revalidation.mjs:105`) | — |
| 112 | GET `/api/revalidation/packet` | `server.mjs:247` | worker (`:32-41`) | — |
| 113 | GET `/api/revalidation/pending` | `server.mjs:248` | `people:assess` (`:56`) | — |
| 114 | POST `/api/revalidation/open` (201) | `server.mjs:249` | `people:manage` (`:17`) | `{employeeId,kind,reason}` |
| 115 | POST `/api/revalidation/submit` (201) | `server.mjs:250` | worker (`:43-44`) | `{caseId,body}` |
| 116 | POST `/api/revalidation/{id}/review` | `server.mjs:251-252` | `people:assess` (`:60`) | `{digest,rubric,mandatory,evidence}` |
| 117 | POST `/api/revalidation/{id}/release` | `server.mjs:251-252` | `people:grant` (`:76`) | `{attemptId,digest,reason}` |
| 118 | POST `/api/revalidation/{id}/triage` | `server.mjs:251-252` | `people:assess` (`:92`) | `{disposition,reason}` |

#### (7) 직원 · 서비스 워커 · 권한 부여 · 직책

| # | 메서드 · 경로 | 라우트 | Scope | 본문 |
|---|---|---|---|---|
| 119 | GET `/api/employees/qualification-pending` | `server.mjs:253` | `people:assess` (`people.mjs:19`) | — |
| 120 | GET `/api/employees/activation-pending` | `server.mjs:254` | `people:activate` (`:23`) | — |
| 121 | GET `/api/employees` | `server.mjs:255` | `work:read` (`:17`) | — → `{employees}` |
| 122 | POST `/api/employees` (201) | `server.mjs:256` | `people:manage` (`:27`) | `{roleSlot,principalId}` |
| 123 | GET `/api/service-workers` | `server.mjs:257` | `people:manage` (`:73`) | — → `{serviceWorkers}` |
| 124 | POST `/api/service-workers` (201) | `server.mjs:258` | `people:manage` (`:48`) | `{roleSlot,principalId,allowedTools}` (`serviceSpec`, `people.mjs:11`) |
| 125 | POST `/api/service-workers/provision` (201) | `server.mjs:259` | `people:manage` (`:65`) | 같은 `serviceSpec`. `runtime:worker` 단일 scope principal 토큰을 새로 발급(`people.mjs:66-67`) — 응답에 토큰 포함 여부 [미확인] |
| 126 | POST `/api/service-workers/{id}/grant` | `server.mjs:260-261` | `people:grant` (`:77`) | `{taskId,expectedVersion,expiresAt,evidence}` |
| 127 | POST `/api/service-workers/{id}/suspend` | `server.mjs:260-261` | `people:grant` (`:183`) | 본문 없음 |
| 128 | POST `/api/employees/{id}/assess` | `server.mjs:262-266` | `people:assess` (`:98`) | `{criteria,evidence}` (criteria 값 PASS/FAIL/UNVERIFIED, `:100`) |
| 129 | POST `/api/employees/{id}/activate` | `server.mjs:262-266` | `people:activate` (`:114`) | 본문 없음 |
| 130 | POST `/api/employees/{id}/grant` | `server.mjs:262-266` | `people:grant` (`:125`) | `{taskId,expectedVersion,expiresAt,evidence}` |
| 131 | POST `/api/employees/{id}/suspend` | `server.mjs:262-266` | `people:grant` (`:183`) | 본문 없음 |
| 132 | POST `/api/grants/{id}/revoke` | `server.mjs:267-268` | `people:grant` (`:175`) | 본문 없음 |
| 133 | GET `/api/staff/roster` | `server.mjs:269` | `work:read` (`staff.mjs:58`) | — |
| 134 | GET `/api/staff/slots` | `server.mjs:270` | `work:read` (`:53`) | — |
| 135 | GET `/api/staff/assignments` | `server.mjs:271` | `work:read` (`:84`) | — |
| 136 | GET `/api/staff/service-grant-readiness` | `server.mjs:272` | `work:read` (`:65`) | — |

#### (8) 검토함 · 산출물 · 알림 · 관리 · 조정

| # | 메서드 · 경로 | 라우트 | Scope | 본문 · 비고 |
|---|---|---|---|---|
| 137 | GET `/api/review-inbox/summary` | `server.mjs:273` | `work:read` (`pipeline.mjs:33`) | → `{reviewPending,approvalPending,externalAuthorized:false}` |
| 138 | GET `/api/review-inbox?stage=review\|approve` | `server.mjs:274` | stage별 `work:review`/`work:approve` (`pipeline.mjs:28-31`) | 400 `invalid review stage` |
| 139 | GET `/api/artifacts` | `server.mjs:275` | `work:read` (`quality.mjs:60`) | → `{artifacts}` |
| 140 | POST `/api/artifacts` (201) | `server.mjs:276` | `work:write` (`:29`) | `{runId}` |
| 141 | POST `/api/artifacts/{id}/inspect-repository` | `server.mjs:277-278` | `development:inspect`+`work:review` (`:74`) | `{digest}` (`:75`) |
| 142 | POST `/api/artifacts/{id}/inspect-package` | `server.mjs:279-280` | `delivery:inspect`+`work:review` (`:65`) | `{digest}` (`:66`) |
| 143 | GET `/api/artifacts/{id}` | `server.mjs:281-282` | `work:read` (`:63`) | — |
| 144 | POST `/api/artifacts/{id}/review` | `server.mjs:283` | `work:review` (`:118`) | `{digest,checks,reason}` (checks 값 PASS/FAIL/UNVERIFIED, `:119-121`) |
| 145 | POST `/api/artifacts/{id}/decide` | `server.mjs:283` | `work:approve` (`:83`) | `{digest,expectedVersion,decision,reason}` (`:84`) |
| 146 | GET `/api/reminders` | `server.mjs:284` | `calendar:read`+`work:read` (`ops.mjs:28,44`) | → `{reminders}` |
| 147 | POST `/api/reminders/ack` | `server.mjs:285` | `calendar:read` (`ops.mjs:49`) | `{key}` |
| 148 | GET `/api/company/readiness` | `server.mjs:286` | `work:read` (`company-readiness.mjs:18`) | — |
| 149 | GET `/api/management/report` | `server.mjs:287` | `work:read` (`coordination.mjs:93`) | — |
| 150 | GET `/api/coordination/inbox` | `server.mjs:288` | worker 직원 (`coordination.mjs:55-59`) | → `{department,assigned,handoffs,externalAuthorized:false}` |
| 151 | POST `/api/coordination/delegate` (201) | `server.mjs:289` | `management:delegate` (`:33`) | `{issueKey,employeeId,expiresAt,evidence}` |
| 152 | POST `/api/coordination/decision` | `server.mjs:290` | worker 직원 (`:61-77`) | `{grantId,requestKey,action(acknowledge/progress/escalate),evidence}`. requestKey 멱등(`replayed:true`), 불일치 409 |
| 153 | POST `/api/coordination/handoff/ack` | `server.mjs:291` | 부서장 worker (`:79-90`) | `{issueKey,issueEpoch}`. 409 `stale issue` |
| 154 | POST `/api/coordination/delegation/{id}/revoke` | `server.mjs:292-293` | `management:delegate` (`:48`) | 본문 없음 |
| 155 | GET `/api/management` | `server.mjs:294` | `work:read` (`management.mjs:25`) | — |
| 156 | POST `/api/management/tick` | `server.mjs:295` | `management:operate` (`management.mjs:32`) | 본문 없음 |

#### (9) 자원 · 공급자(provider) · 실행(run) · 도구

| # | 메서드 · 경로 | 라우트 | Scope | 본문 · 비고 |
|---|---|---|---|---|
| 157 | GET `/api/resources/optimization` | `server.mjs:296` | `work:read` (`server.mjs:296`) | 감시 미설정이면 `{enabled:false,executionAuthorized:false}` |
| 158 | GET `/api/resources` | `server.mjs:297` | `work:read` (`resources.mjs:19`) | → `{devices}` |
| 159 | POST `/api/resources/sample` | `server.mjs:298` | `resource:report` 단일 scope 장치 principal (`resources.mjs:7-8`) | `validateSample` 형식 [미확인: 필드], 실패 400 `invalid telemetry` (`resources.mjs:9`) |
| 160 | GET `/api/providers/readiness` | `server.mjs:299` | `work:read` (`provider-readiness.mjs:9`) | → `{readiness}` |
| 161 | POST `/api/providers/{codex\|claude\|opencode\|orca}/readiness` | `server.mjs:300-301` | `provider:assess` (`:18`) | `{checks,evidence,version}` (`:20`) |
| 162 | POST `/api/providers/{p}/readiness/review` | `server.mjs:300-301` | `provider:review` (`:38`) | `{reason}` (`:39`) |
| 163 | POST `/api/providers/{p}/readiness/revoke` | `server.mjs:300-301` | `provider:review` (`:54`) | 본문 없음 |
| 164 | GET `/api/providers` | `server.mjs:302` | `work:read` (`providers.mjs:15`) | — |
| 165 | POST `/api/runs/{runId}/reserve` | `server.mjs:303-304` | worker (`providers.mjs:20`) | `{provider,generation}` (`:21`) |
| 166 | GET `/api/runs` | `server.mjs:305` | `work:read` (`ops.mjs:101`) | → `{runs}` |
| 167 | POST `/api/runs` (201, 대기열 추가) | `server.mjs:306` | `work:write` (`ops.mjs:79`) | `{taskId,expectedVersion,priority}` |
| 168 | GET `/api/tools` | `server.mjs:307` | `work:read` (`local-tools.mjs:41`) | — |
| 169 | POST `/api/tools/plan` (201) | `server.mjs:308` | `tool:configure` (`:18`) | `{taskId,taskVersion,tool,input}` |
| 170 | POST `/api/tools/approve` | `server.mjs:309` | `tool:approve` (`:30`) | `{taskId,taskVersion,digest}` |
| 171 | POST `/api/runs/claim-v1-baseline` | `server.mjs:310` | worker (`ops.mjs:117`) | 정확히 `{taskId:"DEV-<36hex>"}` 아니면 400 `exact baseline task required` |
| 172 | POST `/api/runs/claim-v1-package` | `server.mjs:311` | worker | 정확히 `{taskId:"CST-<36hex>"}` |
| 173 | POST `/api/runs/claim-v1` | `server.mjs:312` | worker | 본문 없음 → `{claim}` |
| 174 | POST `/api/runs/claim-tool` | `server.mjs:313` | worker | 본문 없음 |
| 175 | POST `/api/runs/{runId}/execute-tool` | `server.mjs:314-315` | worker (`local-tools.mjs:45`) | `{generation}` |
| 176 | POST `/api/runs/claim-synthetic` | `server.mjs:316` | worker | 본문 없음 |
| 177 | POST `/api/runs/claim` | `server.mjs:317` | worker | 본문 없음 |
| 178 | POST `/api/runs/{runId}/heartbeat` | `server.mjs:318-319` | worker (`ops.mjs:181`) | `{generation,checkpoint}` |
| 179 | POST `/api/runs/{runId}/finish` | `server.mjs:318-319` | worker (`ops.mjs:185`) | `{generation,outcome,result}` |

`generation`은 claim 세대 번호로, 오래된 worker의 heartbeat/finish를 막는 fencing token 역할을 한다 [관찰: 필드 존재, 세부 검증은 `ops.mjs:180-190`].

#### (10) 프로젝트 · 업무 · 일정

| # | 메서드 · 경로 | 라우트 | Scope | 요청 | 응답 · 오류 · 멱등 |
|---|---|---|---|---|---|
| 180 | GET `/api/projects` | `server.mjs:320` | `work:read` (`work.mjs:52`) | — | 200 `{projects:[{id,version,updatedAt,...data}]}` |
| 181 | POST `/api/projects` | `server.mjs:321` | `work:write` (`work.mjs:79`) | `{requestKey, project:{title,kind,department,sourceUrl,notes,duplicateCandidate,status}}` (`work.mjs:22,79`) | 201 `{id:"PRJ-uuid",version:1,updatedAt,...}`. requestKey 멱등, 같은 sourceUrl 재등록 409 (`work.mjs:73`) |
| 182 | GET `/api/projects/{id}/observations` | `server.mjs:325` | `work:read` (`ops.mjs:55`) | — | `{observations}` |
| 183 | GET `/api/projects/{id}/tasks` | `server.mjs:326` | `work:read` (`work.mjs:53`) | — | `{tasks}` |
| 184 | POST `/api/projects/{id}/tasks` | `server.mjs:327` | `work:write` (`work.mjs:107`) | `{requestKey, task:{title,department,roleSlot,dueDay,description,acceptance}}` (`work.mjs:32,107`) | 201. requestKey 멱등 |
| 185 | GET `/api/projects/{id}/history` | `server.mjs:328` | `work:read` (`work.mjs:54`) | — | `{history}` |
| 186 | GET `/api/projects/{id}` | `server.mjs:329` | `work:read` (`work.mjs:51`) | — | 프로젝트 |
| 187 | PUT `/api/projects/{id}` | `server.mjs:330` | `work:write` (`work.mjs:86`) | `{expectedVersion, project:{...}}` | 200. 409 `version conflict`/`terminal project`, 400 `kind and source are immutable` (`work.mjs:85-92`) |
| 188 | GET `/api/tasks/{id}/history` | `server.mjs:335` | `work:read` | — | `{history}` |
| 189 | POST `/api/tasks/{id}/transition` | `server.mjs:336` | `work:write` (`work.mjs:130`) | `{expectedVersion,status,reason,evidence}` | 200 |
| 190 | POST `/api/tasks/{id}/review` | `server.mjs:337` | `work:review` (`work.mjs:148`) | `{expectedVersion,decision,reason}` | 200 |
| 191 | PUT `/api/tasks/{id}` | `server.mjs:338` | `work:write` (`work.mjs:120`) | `{expectedVersion, task:{...}}` | 200 / 409 |
| 192 | GET `/api/calendar?month=YYYY-MM` | `server.mjs:340-348` | `calendar:read` (`store.mjs:176`); 업무 마감 투영은 `work:read` 없으면 조용히 생략 | — | 200 `{events:[기록 일정 + 업무 마감 투영 + 대회 brief 투영]}`. 승인된 brief로 대체된 portal 일정은 `supersededByApprovedBrief:true` 표시 |
| 193 | POST `/api/calendar` | `server.mjs:349` | `calendar:write` (`store.mjs:146`) | `{projectId,title,kind,dateKind,start,end,sourceType,sourceUrl,checkedAt,condition,attendance,venue,travelNote,notes,status,evidence,resultEvidence}` (`store.mjs:79`) | 201. 규칙: official은 URL·확인 시각·근거 필수, portal 단독 confirmed 불가 (`store.mjs:88-96`). 프로젝트 없으면 404, 중복 후보 미해결이면 409 (`store.mjs:157-161`) |
| 194 | GET `/api/calendar/{uuid}/history` | `server.mjs:350-351` | `calendar:read` (`store.mjs:184`) | — | `{history}` |
| 195 | PUT `/api/calendar/{uuid}` | `server.mjs:352-355` | `calendar:write` (`store.mjs:150`) | `{expectedVersion,event:{...}}` | 200. 409 `version conflict` |

## 1.2 career-on 창업자 포털 — `src/manual-company-portal.mjs` (+ `scripts/v1-founder-portal.mjs`)

### 1.2.1 공통 동작 [관찰]

| 항목 | 내용 | 근거 |
|---|---|---|
| 실행 | `node scripts/v1-founder-portal.mjs <root> <workspace> [port=5190]`, `127.0.0.1`만 바인딩 | `scripts/v1-founder-portal.mjs:34,185` |
| 호스트·Origin | `Host`가 정확히 `127.0.0.1:<실제포트>`가 아니거나 Origin 불일치 → 403 `{error:'local_only'}`. 쓰기(POST/PUT)는 Origin과 `Content-Type: application/json`이 **둘 다** 필수, 아니면 403 `origin_required` | `src/manual-company-portal.mjs:71`, 예: `:183,199` |
| 인증 | `Bearer [A-Za-z0-9_-]{20,128}`. 창업자(admin) 토큰은 `adminSecret`와 SHA 해시 timing-safe 비교. 직원·검토자 토큰은 career-on principal 토큰으로 위임 처리 | `:61-62,75`, `scripts/v1-founder-portal.mjs:143-147,170` |
| 인증 실패 제한 | 원격 주소별 실패 5회(기본) → 60초(기본) 동안 429 `{error:'rate_limited'}` + `Retry-After` | `:59,68` |
| 오류 응답 | `{error:'<snake_case 코드 또는 도메인 메시지>'}`. 미구성 기능 503 `*_unavailable`, 미허용 메서드 405, 본문 초과 413 `body_limit`, 비JSON 400 `invalid_json`, 내부 오류 500 `portal_unavailable` | `:75-345` |
| 타임아웃 | `requestTimeout=10000ms`, `headersTimeout=5000ms` | `:347` |
| 정적 화면 | GET 21개(인증 없음): `/`, `/portal.js`, `/portal-view.mjs`, `/architecture-map.mjs`, `/session-idle.mjs`, `/portal.css`, `/messenger`, `/messenger.js`, `/messenger.css`, `/gpt-workbench.js`, `/gpt-result-import.mjs`, `/academy`, `/academy-operations.js`, `/academy-operations.css`, `/training`, `/training.js`, `/training-batch.mjs`, `/training.css`, `/reviewer`, `/reviewer.js`, `/reviewer.css`. `/messenger`는 `?portal=1` 없으면 302 | `:5,73-74` |

### 1.2.2 엔드포인트 (고유 경로·메서드 63개 + 검토자 분기 5개) [관찰]

| 그룹 | 메서드 · 경로 | 인증 | 본문 한도 · 비고 | 근거 |
|---|---|---|---|---|
| 메신저(9) | 1.1.3 (1)과 같은 `/api/chat/*` 9개 | 직원 principal 토큰 (`chatRequest`) | 8192 byte. 쓰기는 Origin 필수 | `:76-106` |
| 직원 업무 | GET `/api/portal/staff` | 직원 토큰(admin이면 403) | — | `:107-111` |
| | POST `/api/portal/staff/tasks/{id}/start`, `/submit` | 직원 토큰 | 4096 byte, 본문에 `action` 덧붙여 위임 | `:112-121` |
| 아카데미 권한(6) | GET `/api/portal/academy/pending`, GET `/api/portal/employees/qualification-pending`, GET `/api/portal/employees/activation-pending`, POST `/api/portal/academy/{id}/review`, POST `/api/portal/employees/{id}/assess`, POST `/api/portal/employees/{id}/activate` | 평가 권한 principal 토큰 | 16384 byte | `:122-143` |
| 관리자 확인 | GET `/api/portal/admin/verify` → `{authorized:true,heartbeatTriggered:false}` | admin | — | `:144-147` |
| 교육 준비(3) | GET `/api/portal/training/candidates`, POST `/api/portal/training/prepare`, POST `/api/portal/training/{sha256 hex}/submit` | admin | 16384 byte | `:148-164` |
| GPT 결과 검토자(5) | GET `/api/gpt-handoffs`, GET `/{id}/audit`, GET `/{id}`, POST `/{id}/review`, POST `/{id}/approve` | **admin이 아닌** 검토자 토큰. 토큰 workspace가 포털 workspace와 다르면 403 | 4096 byte | `:166-189`, `scripts/v1-founder-portal.mjs:170-178` |
| (이하 전부 admin, 호출 시 `operation.heartbeat()`) | | | | `:190-191` |
| 공식 출처 발견(2) | GET `/api/portal/official-discovery`, POST `/api/portal/official-discovery/capture` `{sourceIds:[1~4개]}` | admin | 2048 byte | `:192-202` |
| 일정(4) | GET `/api/portal/calendar?month=`, POST `/api/portal/calendar`(201), GET `/api/portal/calendar/{uuid}/history`, PUT `/api/portal/calendar/{uuid}` | admin | 16384 byte. 필드는 1.1.3 #193과 같음 [추정: 같은 Store 사용] | `:203-226` |
| AI 작업공간(16) | GET/POST `/api/agent-accounts`, GET `/api/agent-accounts/activity?employeeId=`, POST `/api/agent-accounts/{id}/revoke`, GET/POST `/api/ai-assignments`, GET `/api/ai-assignments/{id}/audit`, GET/POST `/api/gpt-handoffs`, GET `/api/gpt-handoffs/{id}/audit`, GET `/api/gpt-handoffs/{id}`, POST `/{id}/result`(65536 byte), POST `/{id}/review`, POST `/{id}/approve`, GET `/api/projects`, GET `/api/projects/{id}/tasks` | admin | 기본 8192 byte | `:227-261` |
| 아키텍처(2) | GET `/api/portal/architecture`, GET `/api/portal/architecture/{doc}` | admin | — | `:262,306` |
| 업무 처리(5) | POST `/api/portal/tasks/{id}/review`, POST `/api/portal/tasks/{id}/transition`, POST `/api/portal/tasks/{id}/grants`(201), POST `/api/portal/grants/bulk`(201), POST `/api/portal/grants/{id}/revoke` (본문 정확히 `{}`) | admin | 4096 / 4096 / 4096 / 8192 / 128 byte | `:263-301` |
| 조회(4) | GET `/api/portal/tasks/{id}`, GET `/api/portal/projects/{id}`, GET `/api/portal/admin` → `{operation,company,automation,dashboard}`, GET `/api/portal/brief` | admin | 없으면 404 `not_found` | `:302-308` |
| 특별 지시(5) | GET `/api/portal/instructions`, POST `/api/portal/instructions`(201, 65536 byte), POST `/api/portal/instructions/{SI}/reconcile` (`{}`), GET `/api/portal/instructions/{SI}/audit`, GET `/api/portal/instructions/{SI}` | admin (명령 principal로 위임) | | `:309-331` |
| 운영 제어(3) | POST `/api/portal/shutdown`, POST `/api/portal/start`, POST `/api/portal/stop` (본문 정확히 `{}`) | admin | 16 byte. start/stop 충돌 409 `operation_conflict` | `:332-343` |

## 1.3 career-on 기타 HTTP 리스너 [관찰]

| 리스너 | 동작 | 근거 |
|---|---|---|
| Codex egress relay | 컨테이너 내부 `0.0.0.0:8080`. 일반 HTTP 요청에는 항상 405 + `Connection: close`(CONNECT 터널용 relay로 추정 [미확인]). 제한 시간 후 자동 종료 | `src/codex-egress-relay.mjs:11`, `src/codex-container-account.mjs:80`, `src/codex-egress-probe.mjs:5` |
| UI 검증 스크립트 | `scripts/verify-*-ui.mjs`가 테스트용으로 서버를 띄운다 | `grep createServer\|listen` 결과 |

외부 공개 API로 쓰지 않는 내부 도구이므로 2부 계약 대상에서 제외한다.

## 1.4 제브리스 — Java Servlet (`jebris`)

### 1.4.1 공통 동작 [관찰]

| 항목 | 내용 | 근거 |
|---|---|---|
| 배포 서술자 | `web.xml`에는 서블릿 매핑 없음(기본 서블릿 UTF-8, 세션 120분, 404/500 → `error.jsp`). 매핑은 모두 `@WebServlet`/`@WebFilter` | `src/main/webapp/WEB-INF/web.xml:24-49` |
| 인코딩 | `EncodingFilter` `/*` 요청·응답 UTF-8 | `src/main/java/jebris/filter/EncodingFilter.java:13-22` |
| 인증 | 세션 속성 `loginMember`(`Web.LOGIN_MEMBER`). `LoginFilter`가 `/main`, `/schedule`, `/history`, `/mypage`, `/api/*` 보호. API는 401 `{"ok":false,"error":"로그인이 필요해요."}`, 화면은 `/login`으로 리다이렉트 | `filter/LoginFilter.java:17-36`, `util/Web.java:14-19` |
| 세션 고정 방지 | 로그인 성공 시 기존 세션 무효화 후 새 세션 | `controller/LoginServlet.java:50-56` |
| CSRF | 토큰 검증 코드 없음 [관찰: `Web.java`에 csrf/token 문자열 없음]. 폼 POST는 세션 쿠키만으로 처리됨 → 위험 항목 | `util/Web.java` 전체 |
| 요청 형식 | 폼 파라미터(`req.getParameter`). JSON 본문 아님 | `Web.java:48-58` |
| JSON 응답 | `Web.json(resp,status,body)` | `Web.java:41` |
| 요청 보호 | 로그인 시도 제한, `X-Request-Id` 대화 멱등, 준비 공고 리비전 검증 | `LoginAttemptLimiter`, `ChatApiServlet`, `PreparationClient` |

### 1.4.2 엔드포인트 (14개 Servlet, GET/POST 25개와 JSP 진입점) [관찰]

| # | 메서드 · 경로 | 인증 | 요청 | 응답 · 오류 | 근거 |
|---|---|---|---|---|---|
| 1 | POST `/api/chat` | 세션 | 폼 `text`(1~500자), `voice=true\|false` | 200/502 JSON `{ok,answer,intent,audio(base64 mp3\|null),ttsError,scheduleChanged,error}`. 빈 질문·500자 초과 400 `{ok:false,error}`. `intent`는 `chat`/`add_schedule`/`query_schedule`. **부수효과**: `add_schedule`이면 SCHEDULE INSERT, 매 호출 CHAT_LOG INSERT. `X-Request-Id`가 있으면 회원별로 10분간 성공 응답을 재사용. 키 없는 요청은 재전송 시 중복 가능 | `controller/ChatApiServlet.java:20-42`, `service/AssistantReply.java:26-35`, `service/AssistantService.java:79-115,153-162` |
| 2 | GET `/api/today` | 세션 | — | 200 `{ok:true,items:[{id,title,memo,date,time,today,status,overdue}]}` 오늘(KST 00:00)부터 8일 미만 구간. DB 오류 500 `{ok:false,error}` | `controller/TodayApiServlet.java:23-56` |
| 3 | GET `/schedule?q=&status=&edit=` | 세션 | `status`∈PLANNED/DONE/CANCELED, `edit`=일정 번호 | JSP `schedule`. 수정 대상 없으면 flash + `/schedule` 리다이렉트 | `controller/ScheduleServlet.java:30-48` |
| 4 | POST `/schedule` | 세션 | `action`=`add\|update\|status\|delete`, `id`, `title`(≤100), `startAt`(`LocalDateTime` ISO, offset 없음), `memo`(≤500), `status`, `backQ`, `backStatus` | PRG: flash + `/schedule?...` 리다이렉트. 검증 실패 시 JSP 재표시. `add`는 1분 이전 과거 시각 거부 | `ScheduleServlet.java:50-166` |
| 5 | GET `/history?q=` | 세션 | 검색어 | JSP `history` | `controller/HistoryServlet.java:23-36` |
| 6 | POST `/history` | 세션 | `action=delete&id=` 또는 `action=clear` | flash + `/history` 리다이렉트 | `HistoryServlet.java:38-55` |
| 7 | GET `/join` | 없음 | — | JSP `join` | `controller/JoinServlet.java:23-26` |
| 8 | POST `/join` | 없음 | `loginId`(`[A-Za-z0-9_]{4,20}`), `memberName`(1~20), `voice`(M1~M5,F1~F5), `password`(8~64), `passwordConfirm` | 성공 시 `/login` 리다이렉트. 중복 아이디·검증 실패는 JSP 재표시 | `JoinServlet.java:28-87` |
| 9 | GET `/login` | 없음 | — | 로그인 상태면 `/main` 리다이렉트 | `controller/LoginServlet.java:23-30` |
| 10 | POST `/login` | 없음 | `loginId`, `password` | 성공 시 세션 생성 + `/main`. 실패 메시지는 아이디·비밀번호 구분 없음. 로그인 시도 제한은 `LoginAttemptLimiter` 적용 | `LoginServlet.java:32-64` |
| 11 | POST `/logout` | 없음 | — | 세션 무효화 + `/login` | `controller/LogoutServlet.java:17-25` |
| 12 | GET `/logout` | 없음 | — | 405, `Allow: POST` | `LogoutServlet.java:27-30` |
| 13 | GET `/main` | 세션 | — | JSP `main`, 최근 대화 10건 | `controller/MainServlet.java:16-34` |
| 14 | GET `/mypage` | 세션 | — | JSP `mypage` | `controller/MyPageServlet.java:23-26` |
| 15 | POST `/mypage` | 세션 | `action=profile`(`memberName`,`voice`) / `password`(`currentPassword`,`newPassword`,`newPasswordConfirm`) / `withdraw`(`password`) | flash + 리다이렉트. 탈퇴 시 MEMBER DELETE(CASCADE) | `MyPageServlet.java:28-82` |
| 16 | GET `/inbox` | 세션 | 목록 필터 | 알림함 JSP, 백그라운드 동기화 요청 | `controller/InboxServlet.java:29` |
| 17 | POST `/inbox` | 세션·CSRF | 읽음 또는 모두 읽음 폼 | 처리 뒤 알림함으로 이동 | `controller/InboxServlet.java:58` |
| 18 | GET `/api/inbox` | 세션 | 목록 또는 읽지 않은 수 | 회원 범위 알림 데이터 | `controller/InboxApiServlet.java:30` |
| 19 | POST `/api/inbox` | 세션·CSRF | 알림 읽음·모두 읽음 | 갱신된 읽지 않은 수 | `controller/InboxApiServlet.java:56` |
| 20 | GET `/api/preparation` | 세션 | 상태, 보존 요청, 버전 지정 비교·서류·마감·일정 조회 | 회원 연결 확인, 오래된 공고는 409 | `controller/PreparationApiServlet.java:28`, `extension/PreparationClient.java` |
| 21 | POST `/api/preparation` | 세션·CSRF | 공고 준비 또는 digest·버전 지정 결정 | 준비 결과·결정·업무 ID | `controller/PreparationApiServlet.java:23` |
| 22 | GET `/briefing` | 세션 | — | 브리핑 JSP | `controller/BriefingServlet.java:39` |
| 23 | POST `/briefing` | 세션·CSRF | 설정 폼 | 설정 저장 후 이동 | `controller/BriefingServlet.java:61` |
| 24 | GET `/api/briefing` | 세션 | — | 브리핑 JSON | `controller/BriefingApiServlet.java:41` |
| 25 | POST `/api/briefing` | 세션·CSRF | 선택 음성 | 음성 결과 | `controller/BriefingApiServlet.java:59` |
| — | `/` → `index.jsp` (welcome file) | 없음 | — | [미확인: 내용] | `web.xml:9-11`, `src/main/webapp/index.jsp` |

### 1.4.3 제브리스 → AI Hub 아웃바운드 [관찰]

| 호출 | 형식 | 근거 |
|---|---|---|
| 기본 URL | 설정 키 `jeb.baseUrl`(코드에 기본값 존재), 환경변수 `JEB_BASEURL`이 우선 | `service/JebService.java:30`, `util/AppConfig.java:9-36` |
| 인증 | `Authorization: Bearer <jeb.apiKey>` (값은 `config.properties` 또는 `JEB_APIKEY`). 키가 비었거나 `YOUR_`로 시작하면 호출하지 않고 오류 | `JebService.java:29,75-80` |
| POST `{base}/chat/completions` | OpenAI Chat Completions 호환. 본문 `{model:jeb.chatModel(기본 flash-next), messages, max_tokens(답변 600), temperature:0.6, stream:false, chat_template_kwargs:{enable_thinking:false}}`. 응답 `choices[0].message.content`. 타임아웃 120초 | `JebService.java:20,36-62`, `AssistantService.java:67` |
| POST `{base}/audio/speech` | OpenAI Audio Speech 호환. `{model:jeb.ttsModel(기본 supertonic), input(≤2000자), voice(M1 기본), lang:"ko", speed:1.1, response_format:"mp3"}` → mp3 바이트. 타임아웃 90초 | `JebService.java:21,63-72` |
| 연결 타임아웃 | 10초 | `JebService.java:26-28` |
| 오류 매핑 | 비200 → `JebException(status, 안내문)`: 401 키 오류, 403 권한, 429 사용량, 502/503 서버 바쁨. 타임아웃 504, 연결 실패 0 | `JebService.java:84-118` |
| 재시도 · 캐시 | 없음 [관찰] | — |

## 1.5 이설 — 통합 TypeScript Discord 봇 (`apps/discord`)

### 1.5.1 HTTP 리스너 [관찰]

현재 HTTP 라우트는 `apps/discord/src/services/webhook-server.ts:400–478`에서 분기한다. 리스너는 선택 기능을 설정한 경우에 시작한다.

| 메서드 · 경로 | 인증·조건 | 응답·처리 |
|---|---|---|
| GET `/healthz` | 리스너가 시작된 경우 | 연동 상태 JSON, `Cache-Control: no-store` |
| GET `/google/oauth/callback` 또는 설정된 콜백 경로 | Google 기능과 일회용 OAuth state | 연결 결과. 토큰은 암호화한 `google-oauth.enc`에 보관 |
| POST `/github/events` | GitHub 기능, HMAC 서명, 이벤트와 delivery 헤더 | 최대 2 MiB. 신규 또는 동일 전달 202, 충돌 409, 서명 오류 401, 잘못된 JSON/헤더 400, 초과 413, 저장소 오류 503 |
| POST `/v1/mobile/entry` | `mobileOps.apiOptions` 구성, Bearer principal. source는 token resolver에서 결정; canonical `{schemaVersion,requestId,idempotencyKey,command,payload,issuedAt?,ttlMs?}` | common entry adapter가 catalog/scope/payload/TTL/멱등을 검증하고 202 결과 envelope 또는 4xx/503 오류를 반환. Jebris token은 별도 owner 승인 identity가 있어야 하며 `command:approve`가 없음 |
| POST `/v1/mobile/commands` · GET `/v1/mobile/commands/pending` · GET `/v1/mobile/commands/{id}` · POST `/v1/mobile/commands/{id}/confirm` | mobile API Bearer principal; confirmation은 같은 owner subject + `command:approve` + 표시한 catalog version | SQLite command 원장의 레거시 submit, owner pending list, subject-scoped status, version-bound confirmation |
| GET `/v1/mobile/workers/{workerId}` | mobile API Bearer principal + `factory:read` | heartbeat 기반 online/lastSeen 상태 |
| POST `/v1/remote/workers/{workerId}/heartbeat` 또는 `/claim` · POST `/v1/remote/commands/{id}/result` | worker Bearer credential; worker ID 및 lease token 확인 | outbound worker가 heartbeat/claim/result를 사용한다. 이 리스너는 listener를 직접 bind하지 않으며 `WEBHOOK_HOST` 기본값은 `127.0.0.1`; 외부 연결은 별도 HTTPS proxy가 필요 |
| 그 외 | — | 404 |

모바일 API는 해당 자격이 설정되고 Discord integration server가 시작될 때만 주입된다. 사용자 command route는 `MOBILE_OPS_OWNER_API_TOKEN` 또는 `MOBILE_OPS_JEBRIS_API_TOKEN`, worker route는 worker ID/token pair가 필요하다. 실제 자격·owner mapping과 외부 proxy는 기본 미설정/off이다. Jebris caller는 `JEBRIS_MOBILE_COMMAND_API`와 `JEBRIS_MOBILE_COMMAND_OWNER_MEMBER_IDS`가 추가로 있어야 활성화된다. 운영 활성화와 실기기 검증은 별도 승인 대상이다.

### 1.5.2 Discord 명령 표면 [관찰]

통합본 전역 등록은 `project`, `contest`(v2), `github`, `scrum`, `recruit`(F-13) 5개다. 등록 구현은 `apps/discord/src/register-commands.ts`에 있다. 독립 보존본의 음악·음성 명령은 이 목록에 없다.

### 1.5.3 아웃바운드 통합 [관찰]

| 대상 | 방식 | 사용처 · 주기 | 근거 |
|---|---|---|---|
| Discord | `discord.js` gateway client: `channels.fetch`, `guilds.fetch`, 채널 생성, embed·버튼 메시지 | 전 기능 | `package.json:24`, 예 `webhook-server.ts:27-106` |
| GitHub REST (Octokit) | `repos.get`, `repos.createWebhook`/`listWebhooks`/`deleteWebhook`, `repos.getContent`/`createOrUpdateFileContents`(리뷰 workflow 설치), `issues.create`/`update`(업무↔이슈), `orgs.createInvitation`, `users.getByUsername`, `pulls.list`/`listFiles`/`createReview`, `actions.listWorkflowRunsForRepo`/`listWorkflowRunArtifacts`/`downloadArtifact`, `issues.listMilestones` | 프로젝트 설정, 업무, PR 리뷰, CI 리뷰 수집 | `services/github.ts:86-226`, `github-automation-source.ts:20-84`, `review/github-review.ts:43-84` |
| GitHub REST (fetch) · GraphQL | `GET /users/{u}`, `GET /repos/{o}/{r}/events?per_page=100`, GraphQL(기여 달력) | 커밋 피드 60초 폴링, 프로필 카드 | `github-user.ts:7-8,158,230`, `github-commit-feed.ts:11,217` |
| GitHub 자동화 폴링 | PR·CI·milestone 폴링 60초 | | `github-automation-polling.ts:16,174` |
| Google Calendar (`googleapis`) | `calendars.insert/delete`, `events.insert/get/patch/delete/list(maxResults 25)`, 시간대 `Asia/Seoul`, scope `https://www.googleapis.com/auth/calendar` | 업무·milestone·Discord 일정 동기화 | `calendar/google-calendar.ts:24-59`, `calendar/google-oauth.ts:7` |
| Figma REST | `GET https://api.figma.com/v1/files/{key}/versions`, `GET .../comments?as_md=true`, 헤더 `X-Figma-Token` | 5분 폴링 → 새 이름 있는 버전·댓글을 Discord로 | `figma.ts:1,66,80,92`, `webhook-server.ts:21,108-157` |
| Notion REST | `GET https://api.notion.com/v1/pages/{id}`, `Notion-Version: 2026-03-11`, Bearer | 5분 폴링 → `last_edited_time` 변경 알림 | `notion.ts:2,69-72`, `webhook-server.ts:159-179` |
| Gemini (`@google/genai`) | `models.generateContent`, 기본 모델 `gemini-3.7-flash` | PR 코드리뷰 | `review/gemini-review-provider.ts:35,52-53` |
| 공모전 출처 | wevity, thinkcontest, contestkorea, detizen 등 HTML 수집 | 1시간 폴링 | `contests.ts:50-88`, `contest-feed.ts:25,805` |
| 취업 공고 | 검증된 입력의 오프라인 분류 | 현장실습·인턴·대외활동 분류 | `apps/discord/src/services/job-feed.ts` |

---

# 2부. 목표 API v1 [제안]

계약 원본은 [contracts/v1](../../contracts/v1/README.md)에 있다. 아래 **[구현 확인]** 항목은 V15 기준 로컬 코드에서 확인한 동작이다. 그 외 최종 목표와 예시는 **[제안]** 이다. 계약 변경은 승인과 소비자 계약 테스트를 거친다.

## 2.1 공통 규약

### 2.1.1 기본
- **기준 경로**: `https://<backend>/v1`. 개발은 기존과 같이 loopback(`127.0.0.1`)만. 기존 `/api/*`는 그대로 두고(내부·포털용) `/v1`을 외부 클라이언트(제브리스·Discord·플러그인) 전용으로 새로 연다.
- **형식**: 요청·응답 `application/json; charset=utf-8`. ICS 피드만 `text/calendar`.
- **[구현 확인] 본문 제한** — 기본 64 KiB, `POST /v1/candidates/batches` 1 MiB. 초과는 413 `body_limit`.
- **필드 이름**: JSON은 `camelCase`. ID는 접두사+UUID(`OPP-…`, `REV-…` 대신 정수 revision). enum 값은 `snake_case` 소문자.
- **schemaVersion**: 모든 응답 최상위와 이벤트 payload에 `schemaVersion`(정수, 현재 `1`). 요청 본문에도 필수(`candidates`, `decisions`, `activity`). 서버는 모르는 major를 422 `unsupported_schema_version`으로 거부.
- **알 수 없는 필드**: 요청은 거부(400 `unknown_field`) — 현재 `exact()` 관행 유지. 응답 소비자는 자신이 아는 필드만 추려 검사하고 모르는 필드는 저장하거나 전달하지 않는다. 발행 스키마는 공개 필드를 명시하는 데 사용한다.
- **미확인 값**: 값을 모르면 `null`, 판정은 `"unknown"`. 빈 문자열로 대체 금지.

### 2.1.2 시각
- **시점(instant)**: ISO-8601 + offset 필수. 서버 출력은 `+09:00`(KST)로 통일. 예: `"2026-12-10T18:00:00+09:00"`. offset 없는 입력은 400 (현재 `store.mjs:60-61` 규칙과 동일).
- **날짜 정밀도**: 마감이 날짜만 알려진 경우 `{"date":"2026-12-10","datetime":null,"timezone":"Asia/Seoul","precision":"date"}`. `precision` ∈ `unknown|date|minute`. 날짜만 있는 값에는 시각을 추가하지 않는다. 월까지만 확인된 값은 원문 증빙으로 보존한다.
- epoch ms는 외부 계약에 쓰지 않는다(현재 채팅 `createdAt` epoch ms는 `/api` 내부용으로 남긴다).

### 2.1.3 인증·권한
| 주체 | 자격 | 범위 예 |
|---|---|---|
| 클라이언트 서비스(제브리스 서버, Discord 봇, 플러그인) | `Authorization: Bearer <principal token>` — 현재 principal 체계(43자, 해시 저장, 매 호출 재검증) 재사용 | `opportunity:read`, `event:read`, `prep:write`, `proposal:read`, `decision:write`, `team:read`, `team:write`, `activity:ingest`, `activity:read`, `candidate:ingest`, `calendar:feed`, `webhook:manage`, `ai-usage:report`(제브리스 주체 전용, [구현 확인] P4-C) |
| 제브리스 확장 | 확장별 extension token (manifest `auth:"extension-token"`), manifest `permissions`와 같은 scope만 | `project:read`, `activity:read` 등 |
| Discord 봇 | 봇 전용 principal token(서버 간). Discord bot token은 Discord API에만 쓰고 백엔드에는 보내지 않는다 | `team:*`, `opportunity:read`, `event:read` |
| 최종 사용자 | 백엔드에 직접 오지 않는다. 제브리스·봇이 익명 `userRef`(예 `usr_<hash>`)만 전달 | — |

- 출입구(클라이언트)마다 토큰을 따로 발급하고, 쓰기 scope는 승인 후에만 부여한다(ARCHITECTURE §5 공통 원칙).
- 토큰은 Git·프롬프트·로그에 남기지 않는다. 회전은 신규 발급 → 병행 → 구 토큰 `active=0`.

**[구현 확인] 원격 접근** — 기본값은 루프백이다. 원격 요청은 `CAREERON_V1_ALLOWED_HOSTS`에 등록된 DNS 이름을 사용하고, 루프백이나 `CAREERON_V1_TRUSTED_PROXIES`에 등록된 프록시 IP에서 전달돼야 한다. 프록시는 `X-Forwarded-Proto: https`를 설정하고 실제 요청 주소를 `X-Forwarded-For` 끝에 추가한다. 설정이 유효하지 않으면 원격 경로가 거부된다. `CAREERON_V1_EXTENSION_MANIFESTS`는 확장 manifest의 JSON 배열이며 확장 토큰의 권한은 해당 manifest의 `permissions` 범위 안으로 제한된다.

**[X-7 제안, 창업자 결정 대기] 브라우저 Origin** — `/v1`은 `Origin` 헤더가 있는 요청을 403 `forbidden`으로 거부한다. 예외는 다음 세 조건을 **모두** 만족할 때 하나뿐이다. (1) `Origin`이 `CAREERON_V1_EXTENSION_ORIGINS`(쉼표 구분 확장 ID, 각 `[a-p]{32}`, 최대 8개)에 있는 ID의 `chrome-extension://<id>`와 정확히 같다. (2) 요청이 `POST /v1/candidates/batches`다. (3) 인증된 주체가 `plugin:browser-extension`이다. 변수가 비어 있거나 항목 하나라도 형식이 틀리면 아무 Origin도 허용하지 않는다. 경로·메서드는 인증 전에, 주체는 인증 직후 라우트 조회 전에 검사한다. CORS 헤더는 보내지 않고 OPTIONS도 처리하지 않는다(호스트 권한을 받은 확장 페이지는 CORS 대상이 아니고, 일반 웹 페이지는 계속 실패해야 한다). 운영 값 설정은 창업자 승인 사항이다(GO-LIVE §5).

### 2.1.4 오류 봉투
```json
{
  "schemaVersion": 1,
  "error": {
    "code": "idempotency_conflict",
    "message": "같은 batchId에 다른 내용이 이미 등록되었습니다.",
    "details": { "batchId": "B-2026-12-01-01", "storedDigest": "sha256:…" },
    "retryable": false
  },
  "correlationId": "c0a8…"
}
```

| status | code 예 | 의미 |
|---|---|---|
| 400 | `invalid_json`, `unknown_field`, `invalid_field`, `idempotency_key_required` | 형식 오류 또는 쓰기 키 누락 |
| 401 | `unauthorized` | 토큰 없음·무효 |
| 403 | `forbidden`, `scope_required` | scope 부족, 워크스페이스 불일치 |
| 404 | `not_found` | 대상 없음(권한 없는 대상도 404로 숨김 — 현재 채팅 `member()` 관행) |
| 405 | `method_not_allowed` | 지원하지 않는 메서드, `Allow`에 허용 메서드 표시 |
| 409 | `idempotency_conflict`, `cursor_expired`, `revision_conflict` | 같은 키로 다른 내용 요청, 만료됐거나 다른 피드의 이벤트 커서 |
| 413 / 415 | `body_limit`, `json_required` | 본문 |
| 422 | `rule_violation`, `unsupported_schema_version`, `personal_data_forbidden` | 업무 규칙 위반, 지원하지 않는 버전, 개인정보 입력 |
| 429 | `rate_limited` | `Retry-After`(초) 필수 |
| 500 | `internal_error`, `contract_violation` | 서버 실패, 저장 데이터가 계약에 맞지 않아 반환을 차단함 |
| 503 | `unavailable` | 의존 장애·유지보수. `Retry-After` 포함 |

`source_unavailable`는 후속 엔드포인트의 오류 코드 제안이다.

### 2.1.5 상관관계 ID
- 요청 헤더 `X-Correlation-Id`(UUID, 선택). 없으면 서버가 생성. 모든 응답 헤더와 오류 본문에 `correlationId`. 감사 로그·outbox·하위 호출(AI 호출 포함)에 같은 값을 전달.

### 2.1.6 멱등성
- 쓰기(POST)는 `Idempotency-Key` 헤더(8~80자 `[A-Za-z0-9_-]`) 필수. 저장 키 = (principal, operation, key). 같은 키·같은 본문 digest → **첫 응답을 그대로**(status 포함) 반환하고 `Idempotent-Replayed: true` 헤더. 같은 키·다른 digest → 409 `idempotency_conflict`. 보존 기간 30일. (현재 `work_request` 원장 `work.mjs:61-69`를 일반화)
- 계약 자체에 키가 있는 경우(후보 `batchId`, 승인 `idempotencyKey`, 준비 요청 `requestId`)는 그 필드가 우선하고 헤더는 같은 값이어야 한다(다르면 400).

### 2.1.7 페이지네이션
- 목록은 커서 기반: `?limit=`(1~100, 기본 50) `&cursor=<opaque>`. 응답 `{"items":[…],"nextCursor":"…"|null}`. 커서는 정렬 키(예 `(updatedAt,id)`)를 base64url로 감싼 불투명 문자열이며 24시간 유효. 오프셋 페이지는 쓰지 않는다.
- [구현 확인] 이벤트와 후보 원장은 각 엔드포인트의 커서 규칙을 사용한다. 이벤트 커서는 피드의 보존 기간과 세대에 따르고, 후보 원장 커서에는 시간 만료가 없다.

### 2.1.8 Rate limit [제안 수치]
| 주체 | 읽기 | 쓰기 | 비고 |
|---|---|---|---|
| 제브리스 서버 | 600/분 | 120/분 | 사용자 수 증가 시 조정 |
| Discord 봇 | 300/분 | 60/분 | |
| 확장 토큰 | 60/분/확장 | 10/분/확장 | manifest `timeoutMs` 3000 준수 |
| 플러그인·활동 수집 | 120/분 | 600/분(배치) | GitHub 이벤트 폭주 대비 |
| 인증 실패 | 원격 주소별 5회/60초 후 429 | | 현재 포털 규칙(`manual-company-portal.mjs:68`) 재사용 |

응답 헤더: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. 초과 시 429 + `Retry-After`.

### 2.1.9 버전·폐기 정책
- 경로 major(`/v1`). 하위 호환 추가(선택 필드, 새 enum 값은 소비자가 `unknown` 처리 가능할 때만, 새 엔드포인트)는 같은 major에서 한다.
- 비호환 변경은 `/v2`로 추가하고 `/v1`은 **최소 90일** 병행. 폐기 예정 응답에 `Deprecation: true`, `Sunset: <RFC 9110 날짜>`, `Link: <…/v2/…>; rel="successor-version"` 헤더.
- 순서: `contracts/vN` JSON Schema 갱신 → 소비자 계약 테스트(제브리스 JUnit, 봇 node test, 백엔드 node test가 같은 fixture) 갱신 → 서버 구현 → 소비자 전환 → 구버전 제거.

## 2.2 엔드포인트

### 2.2.1 후보 수집 (candidate ingest)

**POST `/v1/candidates/batches`** — scope `candidate:ingest`. 외부 수집 플러그인용(통합 후 내부 수집기는 함수 호출).

요청
```json
{
  "schemaVersion": 1,
  "batchId": "B-iseol-contest-2026-12-01T09",
  "producer": "iseol.contest-feed@2.0.0",
  "observedAt": "2026-12-01T09:00:12+09:00",
  "sourceHealth": "partial",
  "candidates": [
    {
      "listingId": "wevity:12345",
      "title": "2026 청소년 AI 아이디어 공모전",
      "sourceUrl": "https://example.org/contest/12345",
      "organizerUrlHint": "https://organizer.example.org",
      "attachments": [{ "name": "요강.pdf", "url": "https://…", "sha256": null }],
      "evidenceRefs": ["ev:html:sha256:…"]
    }
  ]
}
```
- `sourceHealth` ∈ `complete|partial|failed|not_run`. `candidates` 최대 200개. 본문 최대 1 MiB.
- 서버는 정규화된 본문의 `payloadDigest = sha256(canonical JSON)`을 계산.

응답
- 201 처음 등록: `{"schemaVersion":1,"batchId":"…","payloadDigest":"sha256:…","accepted":37,"duplicates":3,"rejected":[{"index":5,"code":"invalid_url"}]}`
- 200 같은 `batchId` + 같은 digest: 첫 응답과 동일 + `Idempotent-Replayed: true`.
- 409 `idempotency_conflict`: 같은 `batchId`, 다른 digest(§3 계약).
- 422 `rule_violation`: `sourceHealth=failed`인데 후보가 있음 등.
- 후보는 원장에만 들어가고 기회(opportunity)는 검증 후 별도 revision으로 생긴다.

**GET `/v1/candidates/batches/{batchId}`** — 처리 결과 재조회(scope 동일).

**[구현 확인] GET `/v1/candidates/ledger?limit=&cursor=`** — `opportunity:read` 스코프를 가진 `discord` 또는 `jebris` 주체만 접근할 수 있다.

- 쿼리를 생략하면 `kind: "candidate-ledger-export"`에 전체 `candidates`를 반환한다.
- 전체 응답의 `possibleDuplicates`는 서로 다른 후보 2건 이상을 묶은 검토 제안이다. 각 그룹은 `canonicalUrl`, `normalizedTitle`, `members`(각각 `producer`, `listingId`)를 반환한다. URL의 경로·쿼리·fragment와 제목의 연도·회차를 유지한다. 주최기관 URL 단서는 같은 제목과 URL을 직접 관찰한 비-GPT 후보가 있을 때만 사용한다. 이 응답을 만들어도 후보·원본 링크·첨부·기회 revision은 그대로 보존된다.
- `limit` 또는 `cursor`를 보내면 `kind: "candidate-ledger-page"`, `items`, `nextCursor`를 반환한다. 기본 50개, 허용 범위 1–100개다. 소비자는 마지막 페이지에서 `nextCursor: null`을 받는다.
- 두 응답 모두 `schemaVersion`, `generatedAt`, `latestRunAt`, `allSourcesComplete`, `incompleteSources`, `sources`를 담는다. 각 페이지는 `producer`, `listingId` 순이며, 앞쪽에 새로 들어온 항목은 다음 전체 순회 때 읽는다.

### 2.2.2 기회 (opportunity)

**GET `/v1/opportunities`** — scope `opportunity:read`.
PS-I3 보완: query는 `state`(`open|needs_review|closed|cancelled`), `kind`(`scholarship|sw_contest`), `since`(offset 포함 ISO 시각, 최신 snapshot의 updatedAt 기준), `limit`(기본50,1–100), `cursor`다. 설정된 workspace의 최신 revision을 ID순으로 읽고 필터를 적용하며, 최대10,000개 scan budget을 넘으면503이다. v2커서는 ID·state·kind·since에 묶이고 다른필터/기존v1커서는400이므로 새조회부터 재개한다. 응답은 items·nextCursor·hasMore와 snapshotRefs{opportunityId,revision,digest,officialSources}; digest는 canonical JSON sha256이고 officialSources는 원장 sourceRefs의 official 항목만이다. 별도 원문본문/검증사실을 만들어내지 않는다. 소스미설정503, 계약위반500. MCP list_opportunities와 CLI opportunities가 동일GET을 제공한다. 기존 포털 query 범위는 state/cursor/limit을 유지한다.

```json
{
  "schemaVersion": 1,
  "items": [{
    "schemaVersion": 1,
    "opportunityId": "OPP-7f2c…",
    "revision": 4,
    "state": "open",
    "category": "contest",
    "title": "2026 청소년 AI 아이디어 공모전",
    "sourceRefs": [{ "kind": "official", "url": "https://…", "checkedAt": "2026-12-01T10:02:00+09:00" }],
    "observedAt": "2026-12-01T09:00:12+09:00",
    "verifiedAt": "2026-12-01T10:05:00+09:00",
    "eligibility": [
      { "condition": "school_level", "value": "high_school", "verification": "verified", "evidenceRefs": ["ev:…"] },
      { "condition": "team_size_max", "value": null, "verification": "unknown", "evidenceRefs": [] }
    ],
    "deadlines": [{
      "deadlineId": "DL-…", "type": "application",
      "date": "2026-12-20", "datetime": "2026-12-20T18:00:00+09:00",
      "timezone": "Asia/Seoul", "precision": "minute",
      "evidenceRefs": ["ev:…"], "state": "confirmed"
    }],
    "revisionReason": "deadline_changed",
    "updatedAt": "2026-12-01T10:05:00+09:00"
  }],
  "nextCursor": null
}
```
- 마감의 `changedAtRevision`을 제공하면 해당 마감 날짜가 바뀐 revision을 담는다. `state:"conflict"`이면 날짜와 시각은 `null`이고 상충하는 근거는 `evidenceRefs`에서 확인한다. `precision:"minute"`이면 서울 시간으로 바꾼 `datetime`의 날짜와 `date`가 같아야 한다.
- 삭제는 없다. 취소·중복 병합은 `state` 전이(`cancelled`, `merged` + `mergedInto`) 또는 tombstone(`{schemaVersion:1, opportunityId, revision, state:"tombstone"}`)으로 내려준다.

**GET `/v1/opportunities/{opportunityId}`** — 최신 revision. `?revision=N`이면 그 revision. 응답 헤더 `ETag: "OPP-…:4"`. `If-None-Match` 일치 시 304.

**GET `/v1/opportunities/{opportunityId}/preparation-plan`** (F-7) — `opportunity:read` 권한으로 현재 공고의 준비 일정을 미리 본다.

- `revision`, `deadlineId`, `tasks`는 필수다. `tasks`는 URL 인코딩한 JSON 배열이다. 단계마다 `id`, `durationMinutes`, `predecessors`를 보낸다. 최대 24단계, 디코딩한 JSON 문자열은 10,000자까지 허용한다. `bufferMinutes` 기본값은 0이다.
- `format=json`(기본)은 제브리스용 일정 데이터, `format=discord`는 메시지 미리보기 JSON, `format=ics`는 `text/calendar`를 반환한다. 세 형식 모두 같은 단계 구간을 사용한다. Discord 발송, 캘린더 등록, 원장 변경은 발생하지 않는다.
- 현재 리비전이 다르면 409 `revision_conflict`와 `latestRevision`을 반환한다. 열려 있고 검증된 공고와 선택한 확정 마감이 필요하다. 날짜만 확인된 경우 서울 기준 해당 날짜 시작을 계획 기준으로 쓰고, 입력한 예상 시간으로 역산한다.

**GET `/v1/opportunities/{opportunityId}/preparation-checklist`** (F-9) — `opportunity:read` 권한으로 현재 공고의 서류 체크리스트를 읽는다. 공식 근거로 검증한 추천서·동의서·증명서 상태와 학교 추천 마감을 반환한다. 누락·미확인·충돌 조건은 `unknown`이다. 학교 추천 마감에는 학생 접수 마감을 대신 쓰지 않는다. 삭제된 공고는 404다.

**GET `/v1/opportunities/{opportunityId}/revisions?cursor=&limit=`** — revision 이력 `[{revision, revisionReason, verifiedAt, diff:{changedFields:[…]}}]`. 오래된 revision도 보존(알림을 revision 키로 만들기 때문).

오류: 404, 410 `gone`은 쓰지 않음(tombstone으로 대체).

### 2.2.3 이벤트 피드

수집 실패는 `GET /v1/events?types=collection.failed`의 작업공간 전용 스트림에서 읽는다. `event:read` 토큰 주체와 `CAREERON_V1_COLLECTION_EVENT_BINDINGS=[{principalId,workspace}]`가 모두 필요하다. 설정 누락·잘못된 설정·미허용 주체는 503이며 다른 작업공간의 커서는 409다. 이 스트림은 다른 type과 혼합할 수 없고, 기본 공용 피드의 커서와 별도로 저장한다.

`collection.failed`는 `{schemaVersion:1,eventId,sequence,occurredAt,type:"collection.failed",subjectRef:{kind:"collection_run",id},payload:{schemaVersion:1}}`이다. 순번은 작업공간별로 증가하고, 실행 관측 시각은 UTC ISO 8601로 정규화한다. 출처·배치 ID·URL·오류 원문을 담지 않는다. 실패 접수 트랜잭션이 `(workspace,producer,observedMs)` 영수증과 이벤트를 함께 저장하므로 보존 삭제 뒤의 늦은 실패 배치도 다시 발행하지 않는다.

이 저장소는 Enterprise schema V17이 필요하다(V16 + P1-K2 Discord 상태 테이블). 기존 DB는 서버가 자동 변경하지 않으며, 운영자는 별도 승인 후 `scripts/migrate-enterprise-data-v17.mjs --plan`과 `--apply`로 검토·백업·검증을 수행한다. V16 스크립트는 V17 코드에서 실행을 거부한다. 이번 구현 검증은 임시 합성 DB만 사용한다.

**[구현 확인] GET `/v1/events?cursor=<cursor>&limit=&types=`** — `event:read` 스코프. 기존 `after` 별칭도 받는다. `cursor`와 `after`를 동시에 보내면 400이다. `limit`은 1–100이며 기본 50이다.
```json
{
  "schemaVersion": 1,
  "items": [{
    "schemaVersion": 1,
    "eventId": "EVT-…", "sequence": 18234,
    "type": "opportunity.revised",
    "subjectRef": { "kind": "opportunity", "id": "OPP-7f2c…", "revision": 4 },
    "occurredAt": "2026-12-01T10:05:00+09:00",
    "payload": { "schemaVersion": 1, "revisionReason": "deadline_changed", "previousRevision": 3 }
  }],
  "nextCursor": "c2VxOjE4MjM0",
  "hasMore": false
}
```
- type 예: `opportunity.created|revised|state_changed`, `prep.task_state_changed`, `proposal.published`, `decision.recorded`, `team.task_changed`, `team.scrum_submitted`, `team.vote_finalized`, `activity.recorded`.
- 수신 측은 `eventId`로 중복을 제거하고 빈 페이지에서도 문자열 `nextCursor`를 저장한다. 피드 보존 기간은 기본 30일이다. 보존 기간이 지난 커서나 다른 피드 세대의 커서는 409 `cursor_expired`로 거부된다. 원본 스냅샷과 다시 동기화하고 커서 없이 읽기 시작한다. 형식이 틀리거나 미래 순번을 가리키는 커서는 400 `invalid_field`다.
- 페이로드는 최소 정보. 상세는 해당 리소스를 다시 GET.

### 2.2.4 웹훅 발송 (outbox)

**POST `/v1/webhooks/subscriptions`** — scope `webhook:manage`. `{"url":"https://…","types":["opportunity.revised"],"description":"제브리스 알림"}` → 201 `{subscriptionId, secretRef}`. 서명 secret은 생성 시 한 번만 별도 안전 경로로 전달(응답 본문에 평문을 넣는 방식은 쓰지 않는다 — [미정]).
**GET `/v1/webhooks/subscriptions`**, **DELETE `/v1/webhooks/subscriptions/{id}`**, **GET `/v1/webhooks/deliveries?subscriptionId=&state=&cursor=`**, **POST `/v1/webhooks/deliveries/{deliveryId}/redeliver`**.

발송 규칙
- 이벤트를 같은 트랜잭션에서 `outbox`에 기록 → 발송 worker가 전달. 본문은 이벤트 피드 항목과 같다.
- 헤더: `X-CareerOn-Event-Id`, `X-CareerOn-Delivery-Id`, `X-CareerOn-Timestamp`, `X-CareerOn-Signature: sha256=<HMAC(secret, timestamp + "." + body)>`. 수신 측은 5분 넘은 timestamp를 거부.
- 재시도: 2xx 외에는 지수 백오프(1m, 5m, 30m, 2h, 6h) 최대 5회 후 `dead`. 4xx(429 제외)는 즉시 `dead`. 결과 불명(timeout)은 재시도하되 수신 측이 `eventId`로 중복 제거.

**Discord 작업자 (X-1)**

- `makeServer(store, {discordWebhook: {db, send}})`에 별도 outbox SQLite 연결과 승인된 전송기를 주입한다. 일반 서버 실행에는 전송기가 설정되지 않는다. 검수는 루프백 가짜 HTTP 서버를 쓴다.
- 작업자는 `GET /v1/events`와 동일한 이벤트 로그를 읽고, 큐 항목과 읽은 위치를 함께 커밋한다. 별도 채널의 작업자에는 별도 DB를 사용한다. 기본 구독은 공고 이벤트이며, 결정 이벤트 `decision.recorded`는 신뢰된 전용 피드에 대해 `includeDecisions: true`로 선택한다. Discord에는 고정 알림 문구와 이벤트 ID만 보내고 멘션을 차단한다.
- 발송은 최대 5회 시도한다. 명시적 429만 제공된 지연과 백오프 중 긴 시간 뒤 재시도한다. 제공된 지연 동안 같은 목적지의 새 발송도 보류한다. 2xx는 `sent`, 요청이 거부된 4xx는 `dead`, 408·5xx·응답 유실·만료된 발송 권한은 `unknown`으로 기록한다. `unknown`은 자동 발송을 반복하지 않는다. 피드 세대가 달라지거나 보존 기간의 공백이 생기면 작업자는 커서를 진행하지 않는다.
- `server.discordWebhook.runOnce()`로 합성 검수에서 주기를 기다리지 않고 실행할 수 있다. 주기 실행은 서버가 수신을 시작할 때 동작한다. 종료할 때 `await server.discordWebhook.stop()`으로 진행 중인 전송을 정리한 뒤 outbox DB를 닫는다. 운영 전송 설정과 실제 발송에는 별도 승인이 필요하다.

### 2.2.5 준비 요청 (prep request)

**POST `/v1/prep-requests`** — 제브리스 서비스 인증과 `prep:write` 필요.
```json
{
  "schemaVersion": 1,
  "requestId": "PRQ-3b1e…",
  "opportunityId": "OPP-7f2c…",
  "revision": 4,
  "userRef": "usr_9c1f…",
  "minimalConditions": { "schoolLevel": "high_school", "teamSize": 3 },
  "requestedAction": "draft_proposal"
}
```
- 로컬 브랜치에서 요청과 기획안 두 개가 같은 트랜잭션으로 저장되면 201과 `{schemaVersion,requestId,taskId,state:"proposal_ready",updatedAt,proposalIds}`를 반환한다. `taskId`는 준비 요청 원장 식별자다. 실제 WorkStore 업무 연결은 후속 작업이다.
- `Idempotency-Key`는 본문의 `requestId`와 같아야 한다. 같은 작업 공간·요청 ID·내용은 200과 `Idempotent-Replayed: true`를 반환한다. 같은 ID에 다른 내용이면 409 `idempotency_conflict`다. 준비 요청의 재전송은 이 도메인 원장에 묶여 있으며 공통 30일 멱등 응답 캐시의 만료를 적용하지 않는다.
- 최신 공고 revision과 다르면 409 `revision_conflict`와 `details.latestRevision`를 반환한다. 개인정보 필드는 공통 라우터에서 422로 거부한다. `minimalConditions`에는 학교급과 팀 규모만 허용한다.
- **GET `/v1/prep-requests/{requestId}?userRef=…`** — 제브리스 서비스 인증과 `prep:write` 필요. 제브리스 서버가 인증된 사용자로부터 익명 참조를 결정한다. 다른 요청자 또는 작업 공간의 기록은 404다.
- 준비 요청 원장이 연결되지 않은 환경에서는 503이다. 기본 서버를 켤 때 `CAREERON_V1_PREPARATION_DIR`(이미 존재하는 절대 경로)와 `CAREERON_V1_PREPARATION_WORKSPACE`를 함께 넣으면 지정 디렉터리의 `preparation.sqlite`를 사용한다. 그 작업 공간의 공고 revision을 같은 파일에서 조회한다. 기존 파일의 SQLite application ID가 준비 원장과 일치해야 하며, 다른 공고 조회 소스를 동시에 지정하면 시작하지 않는다. 합성 검증은 기존 `OpportunityRevisionStore.ingest`로 임시 파일에 공고를 넣었다. 격리 V1 스테이징은 같은 환경 변수를 받아도 이 준비 원장을 열지 않는다. 운영 공고 공급과 원장 백업의 연결은 남아 있다.

제브리스 로컬 작업본은 **POST `/api/preparation`** 폼의 `opportunityId`, `revision`을 받아 기존 CSRF 검사를 적용한다. **GET `/api/preparation?requestId=…`**는 같은 로그인 세션에서 조회한다. 제브리스는 로그인 회원에게 연결된 익명 참조를 조회해 전달하고, `CAREERON_API`와 `JEBRIS_CAREERON_SERVICE_TOKEN`으로 백엔드에 접속한다. POST의 요청 ID는 제브리스가 익명 사용자 참조·공고 ID·revision으로 생성한다. 브라우저의 회원 ID·익명 참조·요청 ID 입력은 사용하지 않는다. GET은 응답으로 받은 요청 ID로 조회한다. 성공 응답에는 `ok: true`가 포함된다.

### 2.2.6 기획안 (proposal)

**GET `/v1/proposals/{proposalId}?userRef=…&version=`** — 제브리스 서비스 인증과 `proposal:read` 필요. 요청자 및 작업 공간이 일치할 때 읽을 수 있으며 `version`은 선택이다. 버전을 생략하면 원장의 최신 기획안을 반환한다.
```json
{
  "schemaVersion": 1,
  "proposalId": "PRP-…", "version": 2, "opportunityRevision": 4,
  "digest": "sha256:…",
  "role": "…", "goal": "…", "constraints": ["…"],
  "currentApproach": "…",
  "alternatives": [{ "title": "…", "tradeoffs": "…" }],
  "trialSteps": [{ "step": 1, "description": "…" }],
  "evidence": [{ "claim": "…", "evidenceRefs": ["ev:…"] }],
  "assumptions": ["…"],
  "cost": { "timeHours": 12, "moneyKrw": 0, "burden": "low" },
  "scope": { "in": ["…"], "out": ["…"] },
  "doneCriteria": ["…"],
  "contestAiRules": { "allowed": "unknown", "evidenceRefs": [] },
  "createdAt": "2026-12-02T09:00:00+09:00"
}
```
- **GET `/v1/proposals?userRef=&opportunityId=&cursor=`** 목록.

### 2.2.7 승인 (decision)

**POST `/v1/decisions`** — 제브리스 서비스 인증과 `decision:write` 필요. 요청과 같은 `Idempotency-Key` 헤더를 보낸다.
```json
{
  "schemaVersion": 1,
  "proposalId": "PRP-…", "version": 2,
  "scope": "development",
  "digest": "sha256:…",
  "decision": "approve",
  "userRef": "usr_9c1f…",
  "idempotencyKey": "DEC-usr_9c1f-PRP-…-v2"
}
```
- 같은 준비 공간의 기획안 요청자만 결정할 수 있다. 다른 요청자는 403, 기획안 없음 또는 다른 공간은 404다.
- 결정은 최신 기획안 버전·digest와 현재 유효한 공고 revision을 사용한다. 불일치는 각각 409 `version_conflict`, `stale_proposal`, `revision_conflict`다. 계약의 `scope`는 `development`만 허용한다.
- 첫 기록은 201과 `{"schemaVersion":1,"decisionId":"DEC-…","createdTaskIds":[]}` 형식으로 반환한다. 같은 키·본문은 200과 `Idempotent-Replayed: true`를 반환한다. 아직 업무를 만들지 못한 결정은 재요청에서 작업 생성을 재시도할 수 있다. 같은 키로 유효한 다른 결정을 보내면 409 `idempotency_conflict`다. 해당 버전에 최종 결정이 있거나 같은 버전을 다시 보류하면 409 `already_decided`다. 첫 보류 이후 최종 결정을 기록할 수 있다.
- SW 대회 승인은 먼저 준비 DB에 결정과 업무 생성 의도를 함께 기록한다. WorkStore 연결이 꺼져 있으면 `createdTaskIds: []`와 `pendingWorkIntentId`를 반환한다. 장학금 승인, 보완, 거절, 보류에는 개발 의도가 없다.
- 운영자가 서버 코드에서 같은 작업 공간의 작성 주체와 기존 공모전·개발 프로젝트를 명시적으로 연결하면 `createdTaskIds`에 실제 WorkStore의 `TASK-…` 식별자 한 개가 들어간다. 생성 직전에 기획안과 공고의 현재 버전을 검사한다. 준비 DB는 첫 연결 대상을 고정하며, 기록 저장에 실패해도 WorkStore의 멱등 영수증으로 같은 업무를 돌려준다. 연결 대상이 바뀐 미완료 기록은 503으로 응답한다. 업무 실행은 별도 경로다. 서버에서 X-1 작업자와 `includeDecisions: true`를 명시한 경우 같은 이벤트 피드에 결정 ID와 발생 시각만 발행한다. 준비 원장 영수증을 저장하기 전에 요청이 실패해도 같은 이벤트 ID를 사용한다. 발행 보존 기간을 넘긴 결정은 재발행하지 않는다. 전송은 주입된 전송기가 담당한다.
- 보완 뒤에는 신뢰된 서버 코드가 변경된 기획안을 같은 ID의 다음 버전으로 저장할 수 있다. 기존 버전은 조회할 수 있으며 새 버전만 결정의 대상이 된다. 기획안 수정·발행 HTTP API는 없다.

### 2.2.8 활동 기록 (activity)

**POST `/v1/activity`** — scope `activity:ingest`(GitHub Action, Figma 플러그인, Discord 봇의 웹훅 중계).
```json
{
  "schemaVersion": 1,
  "items": [{
    "activityId": "gh:delivery:72d3…",
    "source": "github", "repo": "org/frontend",
    "actorRef": "gh:octocat",
    "kind": "pr",
    "occurredAt": "2026-12-01T21:10:00+09:00",
    "url": "https://github.com/org/frontend/pull/12",
    "projectId": "PRJ-…", "taskId": null,
    "aiAssisted": "unknown"
  }]
}
```
- `kind` ∈ `commit|pr|ci|design_version|comment`, `aiAssisted` ∈ `true|false|"unknown"`. Figma는 `repo` 대신 `file`.
- `activityId`가 자연 멱등 키(GitHub delivery id, commit sha, Figma version id). 이미 있으면 `duplicates`로 집계, 내용이 다르면 해당 항목만 `rejected:[{code:"idempotency_conflict"}]`. 최대 500개/요청.
- 202 `{"accepted":n,"duplicates":m,"rejected":[]}`.
- **GET `/v1/projects/{projectId}/activity?kind=&since=&cursor=`** — scope `activity:read`.

**[구현 확인] F-1 활동 원장과 포트폴리오**

- `CAREERON_V1_ACTIVITY_DIR`에 미리 만든 절대 경로의 전용 실제 디렉터리를 지정한다. `activity.sqlite`는 전용 application ID와 버전으로 구분하며 디렉터리 링크·DB/sidecar 하드링크·미표식 기존 DB는 거부한다. 설정이 없거나 잘못되면 관련 API는 503이다. 최초 파일 생성·스키마·표식 초기화 중 프로세스가 중단되면 미표식 파일을 자동으로 덮어쓰지 않고 503으로 닫는다. 운영자는 파일을 보존한 채 격리 경로를 점검하고 새 전용 디렉터리에서 재초기화한다. 운영 디렉터리 설정과 실제 데이터 연결은 별도 승인 대상이다.
- `CAREERON_V1_ACTIVITY_PROJECT_GRANTS`는 `[{"principalId":"jebris","workspace":"fixture","projectId":"PRJ-1"}]` 형태다. 같은 주체·프로젝트의 중복 설정은 거부한다. 토큰 scope와 현재 Enterprise 프로젝트·업무 소속을 확인한다. 타 작업공간·미허용 프로젝트·다른 프로젝트의 업무는 404다.
- POST는 `Idempotency-Key`가 필수이며 최대 1 MiB, 계약상 최대 500건이다. 배치 전체의 계약·권한을 저장 전에 확인한다. 요청 영수증과 활동 저장은 같은 전용 DB 트랜잭션이다. 같은 요청은 최초 응답과 `Idempotent-Replayed: true`를 재생하고, 같은 키의 다른 본문은 409다. 영수증 보존은 기존 정책대로 30일이다.
- 활동의 자연 키는 `(workspace,projectId,activityId)`다. 같은 키·같은 정규화 digest는 duplicates, 다른 내용은 `rejected:[{index,code:"idempotency_conflict"}]`로 집계한다. 성공 응답은 202 `{schemaVersion,accepted,duplicates,rejected}`다. 외부 공급자 호출은 수행하지 않는다.
- GET 활동 조회의 `kind`, `since`(포함 ISO 시각), `cursor`, `limit`(기본 50·최대 100)을 지원한다. 응답은 `{schemaVersion,projectId,items,nextCursor}`이며 items는 계약 필드와 `digest`, `stage`를 담는다. 실제 시각과 activityId 순으로 정렬하고 커서는 작업공간·프로젝트·필터에 묶는다. 현재 같은 프로젝트 버전의 contest_stage로 확인된 단계만 표시하고 나머지는 unknown이다. Date.parse로 표현할 수 없는 윤초 시각은 400이다.
- GET `/v1/projects/{projectId}/portfolio`는 같은 activity:read 권한·조회 조건으로 `{schemaVersion,projectId,sentences,nextCursor,generatedWithAi:false}`를 반환한다. 각 문장은 기록된 출처·종류·시각만 서술하고 `citations:[{activityId,url}]`, `aiAssisted`, `stage`를 보존한다. 현재 페이지의 근거만 사용하며 모델 호출은 0회다. 클라이언트는 다음 커서로 이어 읽는다.

**[로컬 구현] X-4 / X-5 활동 소비자 (운영 비활성)**

- `apps/figma-plugin`은 수동 가져온 브리프를 표시하고 명시 확인된 Figma version 결과로 F-1 영수증 JSON만 만든다. 네트워크·자동 POST·토큰·프로필·캔버스 쓰기는 없고 실제 private Figma 설치/파일 smoke는 승인 대기다. 규격·심사 기준·KST 마감·미확인 최신성을 표시한다.
- `apps/github-action`은 기존 F-4 선택 제출본 증빙 GET과 F-1 `POST /v1/activity` 계약을 재사용한다. 기본 snapshot 오프라인 점검·로컬 보고서/CI 영수증이며 API 읽기와 기록은 각각 명시 선택이다. 기록은 보호된 push/manual ref와 승인된 `activity:ingest`/프로젝트 grant를 요구한다. 모든 PR은 backend 자격 사용을 차단한다. 새 v1 경로·운영 설정·grant 파일을 만들지 않는다.
- X-4는 정책상 파일 집합/확장자/금지파일/크기·실제 파일 해시와 F-4 선언 hash/참조·동일 head의 workflow 테스트 결과를 대조한다. 테스트 코드를 실행하지 않으며 호출 workflow 결과는 독립 attestation이 아니다. 보고서는 source(snapshot/api)·최신성 미검증·마감 플래그의 선언 근거·사람 검토 필요를 남긴다. 결과 `needs_review`/`failed`만 있으며 규정 준수·선언 진실·제출 권한은 항상 false다. 확장자 외 파일 내부 규격과 실제 제출은 검증하지 않는다.
- X-4의 CI activity는 점검기의 AI0과 실행 URL만 기록하며 제출 산출물 AI 미사용을 대신 선언하지 않는다. immutable 보고서를 POST 전에 저장하고 같은 보고서 timestamp/body/키를 재사용한다. 불명 응답을 자동 재전송하지 않는다. GitHub 코멘트·라벨·머지 실행자는 없고 기본 권한은 contents:read 예시뿐이다. 실제 workflow 설치/운영 API 기록은 별도 승인·미실행이다.

**[구현 확인] F-3 전날 활동 스크럼 초안**

- GET `/v1/projects/{projectId}/scrum-draft?actorRef=&date=YYYY-MM-DD`는 activity:read, 현재 프로젝트 grant 및 추가 actor grant를 모두 확인한다. `CAREERON_V1_ACTIVITY_SCRUM_ACTOR_GRANTS`는 `[{principalId,workspace,projectId,actorRef}]` 배열이며 기존 프로젝트 grant와 같은 작업공간이어야 한다. 중복·잘못된 설정은 이 경로를 503으로 닫고 기존 활동 API는 유지한다.
- date는 서버의 현재 KST 날짜다. 전날 00시 이상·현재 날짜 00시 미만의 해당 actor commit·pr·design_version 기록만 실제 시각·activityId 순서로 읽는다. 응답은 `{schemaVersion,projectId,actorRef,date,sourceDate,did:[{text,citations:[{activityId,url}]}],generatedWithAi:false,truncated}`다. 최대 20건이며 다음 기록이 있으면 truncated=true다. 현재 업무 소속과 저장된 digest도 재검사한다.
- Discord는 별도 `SCRUM_ACTIVITY_API_URL`(loopback HTTP), `SCRUM_ACTIVITY_API_TOKEN`, `SCRUM_ACTIVITY_BINDINGS`를 명시적으로 설정해야 한다. 마지막 값은 `[{guildId,localProjectId,userId,backendProjectId,actorRef}]`다. Discord 사용자 ID는 백엔드에 보내지 않는다. 매핑 부재·중복·잘못된 값이면 네트워크 조회 없이 수동 입력을 유지한다.
- 조회·응답 읽기 제한은 400ms, 응답은 64KiB다. 엄격한 Zod 검증 뒤 완전한 근거 URL 줄만 900자 이내로 채운다. 다른 actor·프로젝트·날짜 응답과 개인 식별값·임의 생성 문장은 거부한다. 조회 실패는 기존 수동 모달로 돌아간다. 채널 권한 재조회 시간까지 포함한 전체 Discord 모달 3초 응답은 측정하지 않았다.
- 비어 있는 DID만 채우고 기존 DID·선택 TODO·직접 입력을 보존한다. 초안 조회 뒤 채널 권한을 다시 검사한다. 모달을 여는 단계에서는 저장하거나 발송하지 않으며 기존 제출 처리에서만 반영한다. URL 안의 쉼표는 근거 URL의 일부로 보존한다.
- 제브리스는 기존 로그인 사용자 연결과 서버 actor 매핑으로 고정 GET을 호출하며, 백엔드가 프로젝트·actor grant를 재확인한다. 브라우저의 actorRef는 받지 않는다. 작성일·전날 KST 출처일·근거 activityId/URL·부분 결과·빈 기록을 읽기 전용 카드에 표시한다. 음성 요약에는 날짜와 건수/부분 여부만 담아 URL을 자르지 않는다. 응답 날짜·AI=false·20건 상한·고정 활동 문구·단일 인용·활동ID 중복·HTTP(S) URL을 검사하고 URI의 경로/query/fragment를 디코딩한 개인정보·제어문자도 차단한다. 실패 시 로컬 수동 재요청 안내이며 모델로 넘기지 않는다. 카드는 문자 노드만 사용하고 저장·발송하지 않는다.
- 공유 `fixtures/valid/command-io/scrum-result.json`은 실제 합성 HTTP 응답과 대조하며 제브리스 단독 검사에도 고정한다. 합성 AssistantService 직렬화·Chrome 데스크톱/390px 카드 검수 범위다. 실제 Tomcat/Oracle/계정 연결과 Discord 전체 응답 시간은 GO-LIVE 검수로 남는다. 운영 설정·실제 grant 파일을 생성하지 않는다.

**[구현 확인] F-2 기록 기반 actor 집계**

- GET `/v1/projects/{projectId}/activity-contributions`는 activity:read와 기존 프로젝트 grant를 확인한다. 전용 활동 원장의 해당 작업공간·프로젝트 전체 기록을 스트리밍하며 계약·digest·현재 업무 소속을 검증한다. 기록의 충돌이나 업무 소속 오류가 있으면 전체 응답을 오류로 닫는다.
- 응답은 `{schemaVersion,projectId,countBasis:"recorded_events",actors:[{actorRef,commitCount,designVersionCount}],totals:{commitCount,designVersionCount},generatedWithAi:false}`다. GitHub commit과 Figma design_version 기록 수를 actorRef 순으로 반환한다. 동일 자연 키의 중복·충돌은 기존 원장 수집 규칙을 따른다.
- 인정된 해당 종류의 기록이 있는 actor를 표시한다. 팀 명단·이름 결합은 제브리스의 사용자·프로젝트 권한 경계에서 다룬다. actorRef는 개인과 연결될 수 있는 식별 정보다.
- 처리 시간은 전체 기록 수, 메모리·응답 크기는 집계 actor 수에 비례한다. 동기 전체 이력 조회이며 행 수·응답 상한과 처리 시간은 별도 제한하지 않았다. 대규모 성능은 미측정이다.
- 2026-12-04 창업자가 개인정보 risk 후보의 develop push를 승인했다. 행 수·응답 크기 상한과 초과 시 응답 계약은 후속 작업으로 남겼다. 운영 데이터·설정·배포는 별도 승인 대상이다.


#### F-4 AI 사용 증빙표와 제출본 연결 [로컬 후보, 이번 변경 push 확인 대기]

`GET /v1/projects/{projectId}/ai-usage-evidence[?submissionId=SUB-…]`는 `activity:read`와 F-1의 명시적 principal→workspace/project grant가 필요하다. AI Hub 사용량/비용 원장과 별개이며 AI·공급자 호출은 없다. 응답은 `Cache-Control: no-store`다.

- 기존 `items`·`totals`·`unknownRatio`는 commit/design_version 선언만 집계한다. `aiAssisted`는 true/false/unknown이며 ingest 주체의 선언이다. 누락을 false로 추정하지 않으며 actorRef·원래 활동 body는 반환하지 않는다.
- `nativeArtifacts`는 같은 프로젝트의 실제 draft_artifact를 ID·taskId·정확한 `sha256:` digest·바인딩된 projectVersion·currentContext·AI 선언으로 투영한다. 네이티브 원문은 반환하지 않는다. `nativeTotals`와 제브리스 카드는 네이티브 미확인 비율을 활동과 구분한다. 선언이 없으면 unknown, `declarationVerifiedBySystem=false`다. 과거/완료 프로젝트는 currentContext=false로 이력을 조회할 수 있다.
- `POST /v1/projects/{projectId}/ai-usage-evidence/artifacts`는 `activity:ingest`와 같은 명시적 grant, Idempotency-Key를 요구한다. 본문은 `{schemaVersion:1,artifactId:"ART-…",digest:"sha256:…",aiAssisted:true|false|"unknown"}`이다. 실제 ART의 현재 task/project/context와 원문 SHA를 확인하고 메타데이터만 기록한다. 같은 ART에 대한 최초 선언은 불변이며 다른 선언은 409다. 선언 정정/버전 UI는 제공하지 않는다. draft_artifact 원문·기존 승인 digest는 수정하지 않는다.
- `POST /v1/projects/{projectId}/ai-usage-evidence/submissions`도 `activity:ingest`와 같은 grant, Idempotency-Key를 요구한다. 본문은 `{schemaVersion:1,submissionId:"SUB-…",projectVersion:1,files:[{fileId:"FILE-…",digest:"sha256:…",artifacts:[{artifactId:"ART-…",digest:"sha256:…"}],activityIds:["…"]}]}`이다. fileId는 실제 파일명/경로 대신 쓰는 식별자다. 1~20파일, 파일당 ART최대20·활동최대100, 증빙 참조 최소1개를 허용한다.
- 제출본은 활성 프로젝트의 정확한 현재 버전과 연결한다. ART는 기존 독립 검수·최종 승인·완료 업무·원문 hash·프로젝트 문맥·격리 상태 및 승인/작성 주체 활성 여부를 재검증한다. 활동만 연결하는 파일도 프로젝트 활성 조건을 적용한다. activityId와 digest는 필드명 대신 값 배열로 저장한다. 별도 submissionId로 새 초안을 만들 수 있으나 기존 초안은 덮어쓰지 않는다.
- 선택 GET의 `submission`에는 파일별 선언 hash·정확한 참조·선언 집계/미확인 비율과 전체 고유 참조 집계를 반환한다. 승인 회수·작업/프로젝트 교체·증빙 변조·원장 참조 변경은 다시 검증하며 선택 조회가 실패한다. 파일 바이트는 읽거나 업로드하지 않으므로 `fileDigestVerifiedBySystem=false`, `submissionAuthorized=false`다. 기록 비율은 AI가 작성한 문장/코드의 기여 비율이 아니다.
- 선언과 제출본 및 재전송 영수증은 기존 격리 `activity.sqlite`의 `ai_artifact_declaration`·`ai_submission_manifest`·`v1_idempotency`에 같은 트랜잭션으로 저장한다. Enterprise V16 테이블이나 산출물 원장은 바꾸지 않는다. 설정된 활동 원장을 여는 코드의 additive 초기화이며 실제 운영 경로 접근·배포/운영 적용은 별도 승인이다. 영수증 저장 실패 시 도메인 쓰기도 롤백한다. 권한/현재 참조 검증은 replay보다 먼저 수행한다.
- `rules`는 기존 현재 독립 승인 브리프와 공식 근거 검증을 재사용한다. application 허용은 산출물별 포괄 허용이 아니다. `comparison.status=needs_review`, `complianceVerified=false`, `outputPermissionVerified=false`, `generatedWithAi=false`를 유지한다. 규정 미확인·마감 경과·unknown 선언을 사람 검토 대상으로 표시하며 실행/제출 권한을 부여하지 않는다.
- 기존 활동은 1,000행·입력128KiB, 네이티브는 1,000행·원문 합계128KiB, 전체 JSON응답64KiB 상한이다. 초과 시503으로 실패하며 부분 표를 반환하지 않는다. 잘못된 입력400/개인정보422, scope403, grant/소속 없음404, 현재 버전/승인 불일치409, 저장 무결성 위반500이다.
- 카탈로그에는 `evidence.ai_usage`·`evidence.declare_artifact`·`evidence.bind_submission`을 등록했다. 제브리스는 읽기만 `AI 사용 증빙 PRJ-… [SUB-…]`로 선택한다. 원문 대화·프로필·개인 일정은 보내지 않고, backend 응답을 중첩 타입/길이 검증한 카드로 투영한다. 문자 노드만 렌더링하며 수동 검토/제출 미승인 문구를 유지한다. 기본 비활성·기존 서비스 제브리스는 기존 회원 연결에 더해 JEBRIS_WORKSPACE_EVIDENCE_PROJECT_GRANTS_FILE의 정확한 memberId/projectId 쌍을 요구한다. 미설정·잘못된 파일·중복은 전체 차단한다. 토큰/프로젝트 연결 설정은 GO-LIVE 승인을 따른다. 쓰기 명령의 카탈로그 확인 요건은 required이며 이번 제브리스/CLI/MCP에 새 쓰기 어댑터는 추가하지 않았다.

### 2.2.9 팀 (Discord 봇 기능 이관)

프로젝트 업무 조회는 `CAREERON_V1_PROJECT_TASK_GRANTS`의 JSON 배열 `[{principalId, workspace, projectId}]`로 토큰 주체를 정확한 작업 공간과 프로젝트에 연결한다. 이 설정이 없거나 잘못되면 이 경로는 503이다. `team:read`가 없으면 403, 조회 허용이 없으면 404다. 한 페이지는 기본 50건, 최대 100건이다. `status`에는 `open`, `in_progress`, `blocked`, `in_review`, `rework`, `completed`, `cancelled`를 사용할 수 있다. `end`는 KST 마감 날짜이며 마감이 없으면 null이다. 응답에는 업무 본문과 검수 증거를 포함하지 않는다.

| 메서드 · 경로 | scope | 요청 · 응답 요약 |
|---|---|---|
| GET `/v1/projects/{projectId}/tasks?status=&cursor=&limit=` | `team:read` + 프로젝트 권한 | 업무 요약 `{schemaVersion, projectId, tasks:[{taskId,title,status,end,version}], nextCursor}` |
| POST `/v1/projects/{projectId}/tasks` | `team:write` + `Idempotency-Key` | `{title, body, start, end, repositorySide, assigneeRef}` → 201. GitHub 이슈·캘린더 생성은 outbox로 비동기 |
| PATCH `/v1/tasks/{taskId}` | `team:write` | `{expectedVersion, status?, title?, start?, end?}`. 불일치 409 `version_conflict` |
| PUT `/v1/projects/{projectId}/scrum/{date}/{memberRef}` | `team:write` | `{todo, did}`. 같은 (프로젝트, 날짜, 사람)은 덮어쓰기 = 자연 멱등. `date`는 KST 날짜 |
| GET `/v1/projects/{projectId}/scrum?date=` | `team:read` | 그날 기록 목록 |
| POST `/v1/votes` | `team:write` + `Idempotency-Key` | `{subjectRef:{kind:"opportunity",id,revision}, eligibleVoterRefs, majority}` → 201 `{voteId}` |
| PUT `/v1/votes/{voteId}/ballots/{voterRef}` | `team:write` | `{choice:"join"}` — 같은 투표자 재투표는 덮어쓰기. 확정 후 409 `vote_finalized` |
| GET `/v1/votes/{voteId}` | `team:read` | `{voteId, voterRefs, majority, finalized, prepProjectId}` |

### 2.2.10 확장 (제브리스 extension)

다음 공통 목록·범용 예시는 제안이다. 현재 F-14 구현 범위는 아래 별도 단락을 따른다.

**GET `/v1/extensions`** — scope 없이 확장 manifest 목록(공개 메타데이터만). 응답은 ARCHITECTURE §6 manifest 배열 + `manifestDigest`.
**GET `/v1/extensions/{id}/manifest`** — 단일 manifest. `ETag`=`manifestDigest`.

**POST `/v1/ext/{id}`** — `Authorization: Bearer <extension token>`, scope = manifest `permissions`.
```json
{
  "schemaVersion": 1,
  "intent": "devlog.pr_summary",
  "userRef": "usr_9c1f…",
  "slots": { "projectId": "PRJ-…", "pr": 12 },
  "locale": "ko-KR",
  "outputs": ["voice", "card"]
}
```
응답
```json
{
  "schemaVersion": 1,
  "intent": "devlog.pr_summary",
  "speech": "프론트엔드 PR 12번은 CI 통과, 리뷰 대기 중이에요.",
  "card": { "title": "PR #12", "fields": [{ "name": "CI", "value": "통과" }], "url": "https://…" },
  "data": { "headSha": "…", "ciState": "success" },
  "ai": { "used": false, "cacheHit": null },
  "asOf": "2026-12-01T21:12:00+09:00"
}
```
- 서버는 manifest `timeoutMs`(기본 3000) 안에 응답. 못 하면 503 + `Retry-After` — 제브리스는 해당 확장만 "지금 불러오지 못함"으로 답한다.
- 모르는 `intent` 400, manifest 밖 권한 403, 슬롯 대상이 사용자 소관이 아니면 404.
- AI 사용 확장은 manifest `ai.cacheKey`로 캐시. 응답 `ai.used/cacheHit`로 호출 여부를 정직하게 표시.
- 초기 확장 id: `opportunity`, `devlog`, `team`, `portfolio`, `calendar`.

**F-14 개발 기록 질의 [합성 검증 구현]**

- `POST /v1/ext/devlog`, scope `activity:read`. `devlog.progress`·`devlog.remaining`은 `team:read`도 필요하다. 요청은 `schemaVersion:1`, `intent`, `userRef`, `slots`, `locale:"ko-KR"`, `outputs:["voice","card"]`만 허용한다. slots는 빈 객체 또는 `{projectId:"PRJ-1"}`다. PR 번호·원 발화·개인 일정·이름은 받지 않는다. JSON 읽기 전용 POST이며 Idempotency-Key나 영속 쓰기 영수증 없이 매번 권한·최신 사실을 확인한다. 기존 write API의 멱등 규칙은 유지한다.
- `CAREERON_V1_DEVLOG_BINDINGS`는 `[{"principalId":"ext:devlog","userRef":"usr_fixture-user","workspace":"A","projectIds":["PRJ-1"]}]` 형식이다. 사용자 연결과 F-1 `CAREERON_V1_ACTIVITY_PROJECT_GRANTS`의 workspace가 일치해야 한다. 업무 질의는 `CAREERON_V1_PROJECT_TASK_GRANTS`까지 같은 workspace인지 확인한다. 운영 principal·사용자 연결 설정은 별도 승인 대상이다.
- 프로젝트가 여러 개면 권한을 재확인한 ID 최대 3개와 `needsProject:true`, `moreProjects`를 반환한다. 제브리스에서 `PRJ-1 공모전 어디까지 됐어?`처럼 명시하면 ID만 slots로 보낸다. 이름에서 프로젝트를 추측하지 않는다.
- `devlog.pr_summary`: 최근 7일 기록된 PR URL을 중복 제거한다. 기본 모드에서 PR 작성자·상태·head SHA는 F-1에 없어 unknown/null이다. 활동 actorRef를 PR 작성자로 추정하지 않는다. 아래 공개 GitHub 조회를 명시적으로 켜면 실제 최소 필드를 조회한다.
- `devlog.team_activity`: KST 월요일 00시부터 현재까지의 활동 수다. `devlog.progress`: 완료 수와 현재 프로젝트 버전의 단계별 완료 수다. 단계 바인딩이 없으면 unknown이다.
- `devlog.remaining`: 오늘 이후 가장 가까운 업무 마감일까지의 미완료 목록과 기한 초과·마감 미확인·전체 미완료 수를 구분한다. 가장 가까운 마감이 없으면 전체 미완료를 보여준다. completed/cancelled는 제외한다.
- `devlog.design_changes`: 마지막 성공 조회 뒤 보지 않은 디자인 버전 digest를 반환한다. 늦게 접수된 과거 버전도 포함한다. 사용자·workspace·프로젝트별 최대 128개 연결 범위의 메모리 상태이며 재시작·퇴거 후 첫 확인임을 밝힌다. 영구 읽음 이력이 아니다.
- `devlog.ci_status`: 최근 7일 CI 기록과 근거 링크다. 기본 모드에서는 상태 미확인이다. 공개 GitHub 모드는 실행 상태를 조회하지만 실패 단계·로그는 읽지 않으며 원인을 만들지 않는다.
- 응답은 `{schemaVersion:1,intent,speech,data,generatedWithAi:false}`다. data에 사실 수치와 activityId/url/digest·stage·aiAssisted가 있다. 연결 설정·workspace 불일치·원장 장애는 실패하고 정상 확인한 0건과 구별한다. 범위 밖 사용자·프로젝트는 404, scope 부족은 403, 설정 오류는 503이다.
- 같은 읽기 트랜잭션에서 페이지를 모으며 질의 관련 기록/업무 최대 1,000건, 응답 60 KiB, 음성 1,300자다. 넘으면 불완전한 전체 수치를 답하지 않고 실패한다. 활동은 kind/since를 먼저 필터하며 업무 조회는 무관한 활동 전체를 읽지 않는다.
- 기본 실행은 규칙 템플릿·AI 0회다. 동기 주입 포트로 가짜 PR 사실·요약기를 검증했고 모델 포트는 실서비스에 연결하지 않는다. 가짜 요약은 검증 문장의 순서 변경만 허용하며 숫자·작성자·상태 변조·누락·예외는 템플릿으로 돌아간다. head SHA·상태·원장 digest·intent·principal/userRef/workspace/project·규칙 버전으로 128개 한도 메모리 캐시를 구성한다. 실제 공개 PR/CI 읽기는 아래 후속에서 검증했다. AI Hub·Tomcat 검증은 미완으로 F-14는 in_progress다.
- 제브리스의 활성 devlog manifest는 여섯 의도와 어순이 바뀐 팀 활동 질의를 로컬 규칙으로 선택한다. 성공·장애 모두 개인 대화·일정 조회·LLM·TTS로 넘기지 않는다. 운영 활성화·사용자 연결 파일·토큰·배포는 별도 승인이다. 복구는 manifest/연결 비활성화와 이전 호환 앱 배포이며 F-1 원장·업무 DB는 보존한다.

**F-14 공개 GitHub 읽기 후속 (2026-12-04 창업자 허용)**

- `CAREERON_V1_DEVLOG_GITHUB_PUBLIC=true`일 때만 공개 읽기 어댑터를 연결한다. 기본 비활성이다. 운영 설정 변경·배포는 수행하지 않았다. GET만 생성하고 Authorization/Cookie·토큰 env·GitHub 인증 CLI를 사용하지 않는다. `api.github.com` 고정, 리다이렉트 거부, 1 MiB 응답 상한으로 검사한다. [GitHub 공개 PR API](https://docs.github.com/en/rest/pulls/pulls), [commit status](https://docs.github.com/en/rest/commits/statuses), [checks](https://docs.github.com/en/rest/checks/runs), [workflow run](https://docs.github.com/en/rest/actions/workflow-runs)만 사용한다.
- F-1 권한을 확인하고 GitHub source/repo와 근거 URL을 대조한 뒤 `/repos/{owner}/{repo}`에서 `private:false`, `visibility:public`, full_name 일치를 확인한다. canonical HTTPS `github.com/{owner}/{repo}/pull/{number}` 또는 `/actions/runs/{number}`만 받는다. 네트워크가 끝난 뒤 사용자·프로젝트 권한과 현재 activity digest를 다시 확인해 맞는 기록에만 결과를 붙인다. DB 읽기 트랜잭션 안에서 await하지 않는다.
- PR 작성자 로그인 참조·open/closed/merged·head SHA만 추출한다. 이 head SHA의 combined commit status와 check-runs를 읽으며 SHA 불일치·일부 페이지·검사 없음은 성공으로 추정하지 않는다. CI 조회만 실패하면 이미 확인한 PR 사실은 보존하고 CI를 미확인으로 표시한다. Actions 실행은 status/conclusion/head SHA만 추출한다. PR 본문·프로필·코드·로그·코멘트·머지 API는 사용하지 않는다.
- 프로세스 공유 예산은 모든 GET 합계 시간당 60회다. 같은 자원의 동시 요청을 합치고 조회당 12 GET·2.3초, 요청당 최대 1.5초로 제한한다. 공유 요청을 기다리는 호출자도 자기 마감 시각을 지킨다. [공식 rate-limit 규칙](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)에 따라 403/429·remaining=0에서 Retry-After/reset 이후까지 요청을 중지하고 반복 제한에는 지수 대기를 적용한다. 자동 재시도·상한을 넘는 토큰 전환은 없다. 여러 프로세스/IP 공유 한도는 GitHub 응답 헤더로도 제한하며 재시작 후 로컬 계수는 초기화된다.
- 최소 필드 메모리 캐시는 256 자원, 신선도 30초다. 한도·조회 예산 대기 때만 최대 10분의 과거 공개 확인 캐시를 표시할 수 있다. 그보다 오래되거나 캐시가 없으면 대기로 답한다. 현재 공개 여부를 재검증한 것처럼 말하지 않는다. repo 확인의 404/비공개는 해당 repo 캐시를 폐기하며 개별 CI 자원 404는 그 자원만 폐기한다. 일반 네트워크 장애는 과거 성공으로 감추지 않는다.
- data.records[].github에 lookup·headSha·state/authorRef 또는 status/conclusion·asOf·cacheStatus·retryAt를 반환한다. CI에는 자체 asOf가 있어 PR의 새 확인 시각을 CI 캐시에 붙이지 않는다. data.github는 대기·확인 실패·과거 캐시 수와 retryAt를 제공한다. 음성은 세부 내용 최대 3건을 안내하고 추가 조회 건수·대기·캐시 사용을 명시한다. AI는 계속 0회다.
- 실제 토큰 없는 읽기 검증: octocat/Hello-World PR 11849의 open/head SHA와 CI 검사 없음(unknown), 반복 조회 추가 GET 0회. 공개 guinyoon/career-on 실행 47224449386의 completed/success·SHA 691c46c를 확인했다. 합계 GET 7회, 쓰기·AI 호출 0회였다. 실제 한도 소진은 유발하지 않고 429·한도·캐시·재확인·부분 실패를 합성 검증했다.
- 복구는 공개 조회 플래그를 끄고 호환 앱으로 돌아가는 방식이다. 기존 활동 원장·업무 데이터는 바꾸지 않는다. AI Hub·NEIS·실제 발송·운영 배포 승인은 여전히 별개다.

### 2.2.11 ICS 피드

**GET `/v1/calendar/feeds/{feedToken}.ics`** — URL 안의 무작위 토큰(scope `calendar:feed`로 발급, 사용자·프로젝트 단위, 언제든 폐기 가능). 캘린더 앱이 헤더를 못 붙이기 때문에 경로 토큰을 쓴다.
- `Content-Type: text/calendar; charset=utf-8`. `VEVENT`의 `UID` = `<deadlineId>@career-on`, `SEQUENCE` = opportunity revision, 날짜 정밀도는 `DTSTART;VALUE=DATE:20261220`, 시각은 `DTSTART;TZID=Asia/Seoul:20261220T180000`. 취소는 `STATUS:CANCELLED`로 유지 후 30일 뒤 제거.
- `ETag`/`If-None-Match` 304. 요청 제한 60/시간/토큰.
- 피드 토큰 관리: **POST `/v1/calendar/feeds`** `{scope:"user"|"project", projectId?}` → 201 `{feedId, url}`, **DELETE `/v1/calendar/feeds/{feedId}`**.

**[구현 확인] (X-2, `src/notify/ics.mjs`, `src/notify/ics-feeds.mjs`)**
- 직렬화: CRLF, 75옥텟 접기(UTF-8 문자 중간에서 자르지 않음), TEXT 이스케이프(`\\` `\;` `\,` `\n`, 그 밖의 제어 문자는 제거). `VCALENDAR`에 `VERSION:2.0`, `PRODID`, `CALSCALE:GREGORIAN`, `METHOD:PUBLISH`, `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` 1시간. `DTSTAMP` = opportunity `updatedAt`(UTC)이라 같은 입력은 같은 바이트가 나오고, `ETag`는 본문 SHA-256 앞 32자다.
- 시간대: 스펙대로 `TZID=Asia/Seoul`을 쓰고, 시각 마감이 하나라도 있으면 `VTIMEZONE`(고정 +09:00, KST)을 넣는다. 시각 마감은 시점이라 `DTEND`가 없다. 날짜 마감은 `DTSTART;VALUE=DATE` + 다음 날 `DTEND;VALUE=DATE`(종일).
- 날짜가 없는 마감(`unknown`/`conflict`)과 tombstone은 넣지 않는다. opportunity `state`가 `cancelled`·`merged`면 `updatedAt`부터 30일 동안 `STATUS:CANCELLED`, 그 뒤 제거. `needs_review`는 `TENTATIVE`, `open`·`closed`는 `CONFIRMED`.
- 내용은 제목, 마감, 공식 링크(`sourceRefs`의 `official`, 없으면 첫 링크)뿐이다. 자격 조건·증거·개인정보는 쓰지 않는다. v1 계약을 통과하지 못한 스냅숏은 빼고 보낸다.
- 토큰: 32바이트 무작위(base64url 43자). SHA-256 다이제스트만 저장하고, 조회는 저장된 모든 다이제스트를 `timingSafeEqual`로 비교한다. 형식이 틀리거나 없는 토큰은 모두 같은 404 `not_found`이고 오류에 경로·토큰을 싣지 않는다. 토큰을 로그에 남기지 않는다. 응답에 `Cache-Control: private, no-cache`, `Referrer-Policy: no-referrer`.
- 요청 제한: 피드마다 60회/시간(메모리, 슬라이딩 창), 넘으면 429 `rate_limited` + `Retry-After`. 304 응답도 센다.
- 저장소: 스키마 V15를 바꾸지 않으려고 Enterprise DB 대신 `.enterprise-data/calendar-feeds/feeds.json`(0600, 원자적 교체)을 쓴다. 파일을 읽을 수 없으면 덮어쓰지 않고 세 경로 모두 503 `unavailable`. 저장소 없이 조립하면 503.
- 원장 연결 [구현 확인] (P1-G2, `src/opportunity-revision.mjs`, `src/notify/ics-feeds.mjs` `opportunityCalendarSource`):
  - 피드는 공고마다 최신 revision 하나를 쓴다. 원장 `list({after, limit})`는 opportunityId 이진 순서, 기본 50·최대 100개, `nextCursor`(마지막 opportunityId)로 다음 쪽을 읽는다. 피드는 모든 쪽을 차례로 읽는다. 기본 키 (workspace, opportunity_id, revision) 인덱스로 처리되어 스키마·인덱스 변경이 없다.
  - 이전 revision에 날짜가 있던 마감이 최신 revision에서 빠졌거나 `unknown`·`conflict`가 되면, 마지막으로 날짜가 있던 값으로 `STATUS:CANCELLED`를 내보낸다(`SEQUENCE` = 최신 revision, 제목·링크도 최신 revision). 날짜를 없앤 revision의 `updatedAt`부터 30일 유지 후 제거. 이력은 최신부터 거꾸로 읽고 30일 창 밖에서 멈추며, 최신 revision이 30일보다 오래된 공고는 이력을 읽지 않는다.
- 차이 [결정 필요]:
  - 201 본문은 `{schemaVersion, feedId, url, scope, projectId?, createdAt}`. `url`은 `/v1/calendar/feeds/<token>.ics` 경로(호출자가 아는 /v1 기준 주소에 붙인다). 공개 호스트 설정이 생기면 절대 URL로 바꿀 수 있다.
  - POST는 다른 쓰기처럼 `Idempotency-Key`가 필요하다. 같은 키로 다시 보내면 같은 `feedId`에 `url: null`을 돌려준다(재전송 저장본에 토큰을 남기지 않으려고, 라우터에 `replayBody` 추가). URL을 잃으면 폐기 후 새로 만든다.
  - DELETE는 만든 주체만 할 수 있고(다른 주체는 404), 본문·`Idempotency-Key` 없이 204.
  - 주체당 피드 20개, 전체 500개(넘으면 422 `rule_violation`).
  - `scope`/`projectId`는 저장만 하고 아직 내용 필터는 없다. 사용자 관심 기회·프로젝트 연결 데이터가 생기면 거른다. 지금은 모든 피드가 같은 공개 기회 마감을 보낸다.
  - 기회 원본은 `{list(), withdrawn?({now})}` 인터페이스다. 서버는 `CAREERON_V1_OPPORTUNITY_WORKSPACE`가 원장 workspace를 가리키면 P1-G 원장(`OpportunityRevisionStore`)을 읽고, 비어 있으면 빈 목록(이벤트 없는 유효한 캘린더)이다. workspace를 요청에서 정하지 않고 서버 설정으로만 정하는 것은 후보 원장(`CAREERON_V1_CANDIDATE_WORKSPACE`)과 같다. 운영 값 설정은 창업자 승인 사항이다.
  - 틀린 토큰은 경로 토큰이 256비트라 추측이 불가능하다는 전제로 주소별 제한(P0-12 limiter)에 넣지 않았다.

### 2.2.13 AI 사용량 보고 [구현 확인] (P4-C, `src/ai-usage-routes.mjs`)

두 경로 모두 scope `ai-usage:report`가 필요하고, 호출자는 인증된 `jebris` 주체여야 한다(본문으로 호출자를 정하지 않는다; 다른 주체는 403 `forbidden`). 운영에서는 `CAREERON_V1_PRINCIPALS`의 `jebris` 항목에 범위를 추가해야 동작한다(창업자 승인). 서버에 사용량 원장이 없으면 인증·범위 검사 뒤 503 `unavailable`(`Retry-After: 60`).

**POST `/v1/ai-usage`** — 제브리스가 모아 둔 AI Hub 호출 기록을 보고한다. `Idempotency-Key` 필수, 본문 최대 64KB.
```json
{"schemaVersion":1,"records":[
 {"occurredAt":"2026-12-02T09:30:00+09:00","kind":"chat","model":"flash-next","promptTokens":1200,"completionTokens":300,"credits":7,"cached":false},
 {"occurredAt":"2026-12-02T09:31:00+09:00","kind":"tts","model":"supertonic","promptTokens":0,"completionTokens":0,"audioSeconds":4,"cached":false}]}
```
- `records` 1~100건. 기록 키는 위 8개만 허용(그 외는 `unknown_field`). `occurredAt`은 시간대가 붙은 ISO 시각. `credits`는 AI Hub가 알려준 경우만 보내고, 없으면 백엔드가 산식으로 추정한다(기본 토큰 1개=1크레딧, [가정]).
- 묶음 전체를 먼저 검증하고 하나라도 틀리면 아무것도 저장하지 않는다(`invalid_field`, `details.field`에 `records[i].필드`).
- 202 `{schemaVersion, accepted, day, mode, resumesAt, credits, ttsSeconds, alerts, newAlerts}`. 질문·답변 원문과 회원 정보는 받지도 저장하지도 않는다.

**GET `/v1/ai-usage`** — 오늘(서울 날짜) 예산 요약. 200 `{schemaVersion, day, mode, resumesAt, credits, ttsSeconds, alerts}`. 제브리스가 자기 대기 모드를 백엔드와 맞출 때 쓴다.

- 예산: 하루 크레딧 한도의 70%·90%·100%에서 경보, 100%면 서울 자정까지 AI 호출 차단(`mode`). 설정 `CAREERON_AI_CREDIT_DAILY_LIMIT`, `CAREERON_AI_CREDIT_FORMULA`, `CAREERON_AI_TTS_DAILY_SECONDS`. 값이 잘못되면 서버가 시작하지 않는다. 원장 파일 `.enterprise-data/ai-usage/ledger.jsonl`(35일 보관).
- 같은 원장을 백엔드 AI 어댑터(P4-A의 `aiUsageGate`: 호출 전 `canSpend`, 호출 뒤 `onUsage`)와 재무 보고 `aiUsage` 요약이 함께 쓴다.

### 2.2.12 상태

**GET `/v1/health`** — 구현된 공개 응답은 `{schemaVersion:1,status,components:{auth}}`이다. DB·수집·outbox 상태는 목표이며 현재 응답에 포함되지 않는다.

**GET `/v1/principal`** — 인증된 서비스 주체 자신의 `id`, `kind`, `scopes`를 반환한다 (`src/api-v1/routes.mjs`).

### 2.2.14 D26 기획·프로젝트 생성 계약

- 선택적인 proposal.planningKit은 `planning-kit` 계약이며 D26 정책·프로젝트명·기능 목록·부품·커리큘럼·규정 대조·경고·검색 상태를 담는다. 기존 기획안에 필드를 소급 추가하거나 기존 digest를 다시 쓰지 않는다. F-19·F-20 구현이 이 계약을 사용한다.
- F-18(B)의 `project.provision_requested`는 `project-provision-request` 계약이다. schemaVersion/eventId/sequence/type/subjectRef(task)/occurredAt/payload를 사용한다. payload 필드는 taskId, decisionId, proposalId, proposalVersion, proposalDigest, projectName, components, curriculum, consent(D26·grantedByApproval·approvedAt), activationPolicy=go-live-required다.
- `buildProjectProvisionRequest({workspace,task,sequence})`는 순수 빌더다. 새 D26 업무의 planningApproval과 developmentCurriculum에서만 만들며 기존 업무·옛 승인에는 자동 동의를 소급하지 않는다. task ID·승인 digest·작업공간에서 안정된 eventId를 만들고 단계/체크 ID 중복과 개인정보를 거부한다. payload는 원본 배열과 공유하지 않는 사본이다.
- 소비자는 같은 모듈의 `validateProjectProvisionRequest(event)`도 실행한다. JSON Schema와 함께 subjectRef.id=payload.taskId, occurredAt=consent.approvedAt, components의 sourceUrl=`https://github.com/`+repository, 단계/체크 ID 유일성을 검사한다. URL 자격정보·쿼리·프래그먼트·사설 주소는 받지 않는다. schema 단독 검증만으로 이 교차 조건이 충족되었다고 판단하지 않는다.
- 이 payload만으로 승인·권한을 증명했다고 판단하지 않는다. B의 worker는 동일 workspace의 실제 업무·승인 decision·기획안 버전/digest를 대조하고 영속 외부 자원 생성 영수증을 관리해야 한다. 승인 업무당 채널·저장소 각 한 번이며 결과 불명 때는 외부 존재 여부를 확인하기 전 재생성하지 않는다. 구현과 테스트는 기본 비활성·합성 실행기만 허용한다.
- 프로젝트명과 기획 상세가 있으므로 공용 EventLog는 이 type의 append를 거부한다. B의 범위 인증된 작업공간별 큐에서 sequence를 부여한다. 이 작업에서 발행 worker나 외부 자원 생성은 연결하지 않았다. GO-LIVE 운영 활성화 전에는 실제 생성하지 않는다.

## 2.3 현재 → 목표 매핑 요약 [제안]

| 현재 | 목표 |
|---|---|
| 이설 `contest-feed` 수집 → Discord 직접 게시 (`contest-feed.ts:805`) | 수집기 → `candidates` 원장 → 검증 → `opportunities` revision → 이벤트 → 봇이 피드를 읽어 게시 |
| 이설 `POST /github/events` 직접 처리 | 봇(또는 백엔드) 수신 → 서명 확인 → `POST /v1/activity` 정규화 + PR 리뷰는 백엔드 업무로 |
| 이설 Figma/Notion 5분 폴링 | 백엔드 수집 job → `activity` (`design_version`, `comment`) |
| 이설 `project-tasks.json`, `daily-scrum.json`, `contest-votes.json` | `/v1/projects/*/tasks`, `/scrum`, `/v1/votes` |
| 제브리스 `/api/chat` 일정·대화 | 그대로 제브리스 소유. 확장 라우터가 `/v1/ext/{id}` 호출 |
| 제브리스 `/api/today`(개인 일정) | 개인 일정 + 관심 기회 마감(이벤트·revision 기준)을 합쳐 표시 |
| career-on `/api/calendar` (팀·프로젝트) | 유지. 외부 공개는 `/v1/calendar/feeds/*.ics` |

### W-3 명령 계약과 인증 경계 (2026-12-04)

명령별 입력·결과·scope·확인은 `contracts/v1/commands/catalog.json` 및 `contracts/v1/command-io.schema.json`이 정의한다. 전체 목록과 기존 MCP/CLI/devlog 설명은 `surfaces.json`에서 생성한다. 이 등록은 API/토큰을 활성화하지 않는다.

- `proposal.list`는 새 목록 경로가 아니라 본인 준비 요청 GET `/v1/prep-requests/{requestId}?userRef=`의 proposalIds를 이용한다. 현행 scope는 **prep:write**, 주체는 jebris다. 기획안 문서 본문은 기존 proposal:read 조회로 받는다.
- `team.scrum_draft`는 기존 activity:read GET 조회이며 저장·제출하지 않는다. 현재 KST date와 workspace/project/actor grant를 확인한다.
- `company.status`는 기존 `/api/company/readiness`의 Enterprise 인증·work:read를 유지한다. `/v1` 서비스 토큰이나 Studio 토큰을 공유하지 않는다. J-1용 서비스 입구는 이 계약만으로 생기지 않는다.
- `portfolio.build`는 PS-I1용 **제안 계약**으로, Studio의 비공개 draft.create에 대응한다. draft:write, 확인 필수, planned/adapterReady=false다. ownerRef·원문 경험·게시 플래그를 입력으로 받지 않는다. 실제 Studio 경로·토큰·운영 연결은 미구현/비활성이며 PS-I1/M1/I5의 구현과 승인을 별도로 검증한다.
- 준비 응답은 proposal_ready·requestId·taskId·proposalIds·updatedAt, 결정 응답은 decisionId·createdTaskIds 및 선택적 pendingWorkIntentId로 검증한다. 미배달 intent와 배달 task가 동시에 있다고 주장하는 응답은 계약 위반이다.

W-3 계약의 로컬 합성 검증과 운영 승인/실환경 검증은 구분한다. 실제 AI 호출 금지는 유지한다.


### W-1 창립자 포털 워크스페이스 게이트웨이 (2026-12-04)

`POST /api/portal/workspace/{action}`는 기존 포털 admin bearer·정확한 same Origin·`Content-Type: application/json`을 요구한다. body 16KiB, 응답 no-store, 허용 action 외 범용 proxy 없음. 서버 내부의 기존 `/v1` 호출은 timeout 3초·redirect 거부·JSON 1MiB 상한을 적용한다. v1 오류는 code/status만 반환하며 예외와 서비스 토큰을 응답에 싣지 않는다.

| action | 입력 (공통 userRef/token 입력 금지) | 기존 명령/경로 |
|---|---|---|
| opportunities | cursor?, limit?, state? | opportunity.search / GET /v1/opportunities |
| opportunity / checklist | opportunityId | opportunity.get / prep.checklist |
| plan | opportunityId, revision, deadlineId, durationMinutes, bufferMinutes? | prep.plan (단일 준비 작업, 사용자 예상 시간) |
| prepare | requestId, opportunityId, revision, minimalConditions?, confirmed:true | prep.request |
| request | requestId | proposal.list (소유자 준비 요청의 proposalIds) |
| proposal | proposalId, version? | proposal.get |
| decide | proposalId, version, digest, decision, idempotencyKey, confirmed:true | proposal.decide (development scope) |

코드 설정 인터페이스: `CAREERON_PORTAL_WORKSPACE_API`는 명시적인 `http://127.0.0.1:<port>` origin만 받는다. `CAREERON_PORTAL_WORKSPACE_TOKEN`은 사전 승인된 v1 서비스 토큰이며 `CAREERON_PORTAL_WORKSPACE_USER_REF`로 창립자 1인을 서버에서 고정한다. 브라우저는 이 값들을 받거나 바꾸지 못한다. 모두 미설정인 기본값은 503이다. 토큰 발급·principal/scope/userRef 매핑·운영 설정은 GO-LIVE의 별도 승인 사항이다.

준비와 결정은 확인 대화상자를 거친다. 같은 화면 세션 내 재시도는 같은 request/idempotency 키를 사용하며 자동 재전송하지 않는다. 응답 유실·timeout은 `outcome_unknown`이다. 키는 메모리에만 있으므로 새로고침/로그아웃 뒤 미확인 쓰기는 원장 대사 전 새 요청으로 다시 만들지 않는다. 저장된 요청 번호로 재조회할 수 있으나 결과가 불명인 요청의 자동 복구는 구현하지 않았다. 게이트웨이는 새로운 승인 원장이나 업무 실행자를 만들지 않는다. 업무 연결 미설정 시 기존 pendingWorkIntent 결과를 표시한다.


### F-19/F-20 planningKit (2026-12-04)

SW 대회 준비 요청의 선택 필드 `features`는 1–5개 `{id,title,capability}`다. capability는 ui/forms/authentication/calendar/charts/storage/testing 고정 목록이며, 미지정은 화면·입력·저장 템플릿임을 경고한다. 생성된 proposal의 `planningKit`은 기능별 공개 저장소/라이선스/선정 이유/출처 표시/관측 시각/별/활동일·공고 조건 대조·단계별 체크리스트를 담고 proposal digest에 함께 고정된다. 장학금에는 추가하지 않는다. 기존 proposal은 planningKit 없이도 조회된다.

`CAREERON_V1_PLANNING_GITHUB_SEARCH=true`만 공개 검색을 연결하며 기본 비활성이다. 고정 api.github.com/search/repositories GET, 기술 capability query만 전송하고 프로젝트 제목·개인 조건·토큰은 보내지 않는다. 프로세스당 10GET/분·60GET/시간, 전체 검색 2.3초·요청 1.2초·본문1MiB, 캐시15분, 403/429의 reset/Retry-After 대기, 자동 재시도 없음. 검색은 SQLite transaction 밖에서 끝내고 쓰기 직전 공고 revision과 중복 요청을 다시 검사한다. 실제 운영 활성화는 별도 승인 대상이다.

공고 선택 필드 `submissionRules`(최대20)는 open_source/existing_code/attribution별 disposition(allowed/prohibited/required/unknown), verification(verified/unverified), 공식 sourceUrl·quote·evidenceRefs다. 공식 URL 일치·verified·근거가 없으면 허용으로 추측하지 않는다. 금지 조건이 하나라도 있으면 부품을 선정하지 않는다. MIT/Apache-2.0/BSD-2/3/4만 후보로 통과하고 GPL 계열/복합/미확인 라이선스는 제외·경고한다. 최소 별10·최근365일 활동·24시간 이내 확인을 적용한다. SPDX 메타데이터 선별은 실제 LICENSE/NOTICE·하위 의존성 검토를 대신하지 않는다. 규정 내용만 바뀌어도 공고 revision이 증가한다.

개발 범위 승인 시 기존 신뢰된 preparationWork 바인딩이 있으면 업무 JSON의 developmentCurriculum·curriculumProgress와 planningApproval에 순서/문구/ID·승인 digest·decision·시각을 그대로 한 번 저장한다. root 업무 생성 실패는 롤백, 업무 성공 뒤 영수증 실패는 같은 request key로 기존 업무를 찾아 회복한다. 보통 task 입력/수정 경로에서 이 필드를 덮어쓸 수 없다. 별도 DB schema migration은 없다. F-18용 순수 event builder는 외부 큐·채널·저장소를 실행하지 않는다. 실제 생성은 GO-LIVE 승인까지 비활성이다.


### F-18 합성 전용 프로젝트 생성 큐 (2026-12-04)

새 공개 HTTP 경로·봇 명령·운영 env는 없다. `ProjectProvisionWorker`는 이미 열린 **전용 큐 DB**와 고정 workspace·`loadApprovedTask`·합성 executor를 받는다. `simulationEnabled` 기본 false, executor.mode는 synthetic만 허용한다. 운영 Discord/GitHub SDK·토큰·runner·스케줄러는 연결하지 않는다.

- `enqueue(taskId)`: 신뢰된 loader로 현재 승인 업무를 읽고 기존 D26 provision 계약을 재구성한다. workspace/task ID가 중복키, 전체 event digest가 다르면 기존 요청을 덮어쓰지 않는다.
- `tick()`: 승인·현재 원장 snapshot·generation/lease를 재검사하며 한 번에 channel 또는 repository 한 단계만 처리한다. 영속 last_attempt 순서로 미확인/거절/조회 실패 업무가 다른 업무를 독점하지 않는다.
- `status(taskId)`: 해당 workspace의 pending/unknown/completed/blocked와 단계별 receipt를 읽는다. 다른 workspace 원장을 공개하지 않는다.
- `createApprovedProvisionTaskLoader`: 기존 Store.require(work:read)를 매번 적용하고 고정 project/task·허용 상태·실제 approve 결정·WorkStore 배달 영수증·기획안 version/digest·원래 커리큘럼/승인 snapshot·현재 공고 revision을 대조한다. 공고 원문 본문/기한의 독립 재검토나 운영 실행 승인을 대신하지 않는다.

큐는 별도 SQLite application_id를 가지며 Enterprise/Personal 또는 다른 테이블이 있는 DB는 초기화하지 않는다. `provision_job`의 `(workspace,task_id)` PK에 event/digest/state/steps/generation/last_attempt/owner/lease_until을 보존한다. 운영 DB migration은 없으며 별도 실행시 DB 경로/보관 정책도 아직 승인되지 않았다.

단계별 lookup/create의 입력은 고정 workspace/taskId/kind/key뿐이다. 생성 직전에 unknown을 먼저 저장한다. 응답 유실·잘못된 receipt·외부 성공 뒤 로컬 기록 실패는 다음 tick의 정확한 marker 조회로만 대사한다. unknown+absent는 생성 재시도하지 않는다. 명백한 rejected(효과 없음)만 pending으로 재개한다. receipt의 id/key/kind/workspace/taskId가 모두 일치해야 done이다. lease가 만료된 워커의 늦은 결과는 버리고 기존 자원 marker로 대사한다. 예외/토큰/provider 본문을 원장에 복사하지 않는다.

`SyntheticProjectProvisionExecutor`는 zod로 정확한 입력과 task별 hash identity를 검사하며 Map에서만 자원을 표현한다. 네트워크·실제 채널·저장소·삭제는 없다. 실제 공급자의 exactly-once를 보증하는 구현이 아니며 F-18은 운영 어댑터·할당/권한·실제 대사·GO-LIVE 승인이 남아 in_progress다.


### F-12 실패 수집 연동 검증 범위 (2026-12-04)

실제 수집기 함수에서 합성 첫 목록 HTTP503을 반환시키면 failedSources와 후보 계약의 sourceHealth=failed가 생성된다. 기존 POST /v1/candidates/batches → CandidateLedger.record는 같은 트랜잭션에서 receipt와 collection.failed를 보존한다. 같은 producer/관측 시각의 중복은 이벤트1개이며 publication 실패는 후보 receipt까지 롤백한다. 관리자 수집 상태판은 기존 lastSuccessAt를 보존하고 failed를 표시한다. 분리된 workspace event feed와 outbox로만 읽고 공용 이벤트에는 출처·후보 본문을 싣지 않는다.

F-12 연동 테스트는 실제 collector 함수·계약 변환·loopback API/포털·SQLite 재시작과 가짜 웹훅 전송1회를 이어 검증한다. 일반 라우터의 재전송은 최초201 응답과 Idempotent-Replayed 헤더를 보존한다. 운영 수집기 스케줄 설치, 전체 수집 프로세스 crash의 별도 감시, 실제 외부 출처 장애·웹훅 전송 검증은 포함하지 않는다. 운영 token/workspace binding·V16 migration·worker 시작·includeCollectionFailures 활성화는 GO-LIVE의 별도 승인 사항이며 기본 발송은 계속 차단된다.

## PS-I2~I4 로컬 경계 (2026-12-05, 코드·합성 수용 범위)

- `studio` /v1 principal은 portfolio:read·opportunity:read·event:read만 허용한다. 다른 principal에 portfolio:read를 주면 fail-closed config 오류다. 기존 activity project grant와 새 CAREERON_V1_PORTFOLIO_ACTOR_GRANTS의 principal/workspace/project/actor 바인딩을 함께 검사한다. 실제 config/grant/token 생성·연결은 별도 승인 전 미실행이다.
- GET `/v1/portfolio/evidence?projectId=&actorRef=&cursor=&limit=`: portfolio:read·Studio 전용. activity 원장의 검증된 행을 private/unreviewed portfolio-evidence 계약으로 projection한다. sourceKind/URL/activityId/digest/AI 선언(null unknown)/현재 task단계만 전달한다. counts는 해당 page 기록 수이고 개인공로·성능·AI작성비율이 아니다. native artifact는 actor 귀속 근거가 없어 합산하지 않으며 응답에 not_actor_attributed로 명시한다. scope/query-bound cursor·128KiB input/64KiB output, 최대100행. nextCursor는 다음페이지, resumeCursor는 마지막위치/hasMore와 함께 polling 재개에 쓴다. 무권한프로젝트/actor404, 미설정503, 손상원장500. 실제 AI0.
- GET `/v1/projects/{id}/completed-events?cursor=&limit=`: Studio·event:read+portfolio:read·같은 project grant 필요. 기존 WorkStore의 공모전 completed 전환 transaction에 durable work_outbox project.completed를1개 추가한다. terminal 재전환은 거부하고 event기록실패는 상태전환도롤백한다. scoped feed는 event.schema의 project.completed·project revision·빈payload만 반환한다. 제목/개인경험은 싣지 않는다. global EventLog.append는 해당type을거부하고 공용event feed로내보내지않는다. 새 polling feed는 보존된 work_outbox를 source로 쓰며 cursor는workspace/project/마지막version에묶인다.
- Studio 소비자는 공유계약 검증 뒤 source/owner/actor/로컬project를 고정하고 증빙을unreviewed/private, 공고를immutable revision/digest·지원자격unknown, 완료를draft/사실·역할unknown·publish:false로만보관한다. 페이지·아이템·header멱등receipt·cursor를 같은SQLite transaction에저장한다. 같은키다른본문409, 같은remote ID다른내용409·전체rollback, JSON키순서는동일내용이다. 기존 로컬claim/application/document를 덮어쓰지 않는다.
- 연결은 기본disabled·서버전용주입형 loopback GET만 허용·redirect금지·10초/1MiB상한이다. 토큰env읽기/운영연결/자동poller는없다. UI수동응답JSON은preview+명시확인후같은도메인가져오기를쓴다. 이는실사용자증빙/운영연결검증이아니며 개인데이터는Studio에만둔다.

## F-5 회고 → 지식·아카데미 교재 후보 (2026-12-05, 코드·합성 수용 범위)

내부 `/api`(Enterprise Store principal, `src/server.mjs`)에 기존 `knowledge:read`/`knowledge:curate` scope로 4개 경로를 추가했다. 새 scope는 없다. workspace와 입력자(enteredBy)는 인증된 principal에서만 정하고 본문에서 받지 않는다. `makeServer({retrospective:{results,knowledge,ledger?}})`가 없으면 scope 검사 뒤 503(fail closed)이다. 기본 실행은 데이터 루트의 `result-tracking/records.json`(F-11)과 `knowledge/retrospectives.json`을 연결한다.

| 메서드 · 경로 | Scope | 요청 | 응답 · 특이 오류 · 멱등 |
|---|---|---|---|
| GET `/api/knowledge/retrospectives` | `knowledge:read` | — | 200 `{records:[...]}` 결과별 최신 revision. 각 record에 `outcomeChangedSinceCapture`(F-11에 더 새 결과 입력이 있으면 true) |
| GET `/api/knowledge/retrospective?opportunityId=` | `knowledge:read` | — | 200 `{record,revisions:[{revision,contentSha256,previousSha256,capturedAt,capturedBy}]}`. 없음 404, id 형식 400 |
| POST `/api/knowledge/retrospectives` | `knowledge:curate` | `{opportunityId, feedback?:[{text,sourceKind(official_notice/judge_sheet/email/oral/other),sourceRef?,issuedOn?(YYYY-MM-DD)}] (0~20), submission?:{description?,ref?}}` | 201 `{record,replayed}`. 같은 내용 재요청은 `replayed:true`(같은 revision). 결과·지원 revision·최신 공고 revision·제출 설명·심사평이 바뀌면 revision+1, 이전 revision 보존. 지원 기록 없음 404, 결과 미입력/`unknown` 409, 알 수 없는 필드 400 |
| GET `/api/academy/material-candidates` | `knowledge:read` | — | 200 `{candidates:[{candidateId,resultId,opportunityId,knowledgeRevision,outcome,feedbackCount,feedbackIds,lessonTags,label:'교재 후보',status:'needs_person_review',published:false,assignedRoles:[]}]}`. 심사평이 1개 이상인 결과만. 원문은 knowledge record에만 둔다 |

- record: `kind:'knowledge_record'`, `recordType:'result_retrospective'`, `resultId:'result:<opportunityId>'`(F-11 후속 후보와 같은 키). `source`에 opportunityId·지원 revision·최신 공고 revision(ledger가 있을 때)·결과 입력자/시각/증빙 참조를 둔다. 심사평 `text`는 입력 그대로(공백·줄바꿈 포함) 저장하고 SHA-256을 함께 둔다. 이미 있던 심사평 항목은 처음 입력자·시각을 유지한다.
- `lessonTags`는 고정 키워드 표(`LESSON_RULES`)의 주제 언급 표시다(`method:'keyword_rule'`, `meaning:'topic_mentioned'`, `verified:false`). 긍정/부정 판단이 아니다. `summary`는 항상 null·`summaryStatus:'left_for_person'`, `aiUsed:false`. 심사평을 만들어 내지 않는다(없으면 `feedbackStatus:'none_entered'`).
- 저장은 JSON(0600, 원자적 rename)이며 SQLite `knowledge_record`(draft artifact 기반) 스키마는 바꾸지 않았다. 파일이 손상되거나 심사평 원문/해시·revision 사슬이 맞지 않으면 읽기·쓰기 모두 503으로 멈추고 파일을 덮어쓰지 않는다.
- 범위 밖: F-11 지원·결과 입력용 HTTP 경로(아직 라이브러리만), 아카데미 교재 게시/직무 배정(163개 직무 구조 변경 없음), 명령 카탈로그 등록(카탈로그 검사가 요구하지 않음), 실제 사용자 데이터 검증.

## F-13 팀원 모집 (2026-12-06, 코드·합성 수용 범위)

- Discord `/recruit open|mine|forget`과 모집 글 버튼으로 모집·지원·리드 결정을 한다. 상태는 봇의 `data/team-recruit.json`에만 있다.
- 백엔드 프로젝트 확인은 기존 `GET /v1/projects/{projectId}/tasks?limit=1`(`team:read` + `CAREERON_V1_PROJECT_TASK_GRANTS`)만 쓴다. 새 /v1 경로는 추가하지 않았다.
- 팀원 등록 쓰기 경로는 없다(Needs backend). [제안] `PUT /v1/projects/{projectId}/members/{actorRef}`, scope `team:write` + 프로젝트 grant, 본문 `{schemaVersion:1, role, source:"discord_recruit"}`. 같은 (프로젝트, actorRef)는 덮어쓰기 = 자연 멱등. actorRef는 봇 설정 `TEAM_RECRUIT_ACTOR_BINDINGS`의 불투명 값이고 Discord id·소개·이름은 보내지 않는다. 봇은 이 요청을 만들 수 있지만(`membershipLinkRequest`, `sent:false`) 보내지 않는다. 구현하려면 프로젝트 팀원 테이블(스키마 변경, data-migration)과 승인이 필요하다.
