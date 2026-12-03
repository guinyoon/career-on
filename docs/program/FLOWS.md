# 서비스 워크플로우 (FLOWS)

이 문서는 서비스 판단·기록 순서를 정리한다. 아래 현재 경로와 2026-12-01 기준 관찰, 목표를 구분한다.
화면 배치는 [SCREENS.md](SCREENS.md), 실행 단위와 계약 필드는 [ARCHITECTURE.md](ARCHITECTURE.md) §2~§3, 수락 기준은 `GUINYOON/ROADMAP.md`가 원본이다.

표기:
- **[2026-12-01 관찰]** 코드에서 실제로 확인한 동작. 파일 경로와 줄 번호를 붙인다 (2026-12-01 로컬 스냅샷 기준).
- **[목표]** 아직 구현되지 않은 설계. ARCHITECTURE·ROADMAP·HANDOVER에 근거한다.
- **[제안]** 이 문서에서 처음 제시하며 창업자 승인 전인 세부안.

경로 약어: `jebris/` = `GUINYOON/jebris`, `career-on/` = `GUINYOON/career-on-codex`, `iseol/` = `GUINYOON/iseol-bot`.

---

## 현재 구현 (2026-12-03 코드 기준)

- 공고 revision과 후보 수집 상태는 `src/opportunity-revision.mjs`, `src/api-v1/candidates.mjs`가 다룬다. 제브리스는 여러 단계의 마감과 당일 경과를 구분한다.
- 준비 → 비교 → 승인 → WorkStore → X-1은 P5-A에서 합성·공식 공고 재현으로 검수했다. 재시작과 재전송에도 업무·알림이 중복되지 않는다. Discord 실제 전송은 운영 설정과 별도 승인이 필요하다.
- 규칙 처리와 AI 경로는 `src/model-routing.mjs`로 분리한다. AI Hub 어댑터의 재시도·캐시·차단은 `src/ai-hub.mjs`에서 확인했다. 공급자 활성화·운영 호출은 별도다.

## 0. 흐름 목록

| # | 흐름 | 상태 | 관련 단계 |
|---|---|---|---|
| 1 | 공고 발견부터 결과 안내까지 (end-to-end) | [목표] (부분 구현 지점 표시) | P1~P5 |
| 2 | 수집 실패·부분 성공 처리 | 이설 부분 [2026-12-01 관찰] / 원장 연결 [목표] | P1 |
| 3 | 마감 변경 알림 (A→B→A, NEEDS_REVIEW→OPEN, 취소) | 판단 로직 [2026-12-01 관찰] / 결함 수정 [목표] | P2 |
| 4 | 멱등 재전송과 충돌(409) | 수정 완료 [2026-12-01 관찰] (P1-A `546983a`) | P1-A |
| 5 | 제브리스 대화 처리 | 현재 [2026-12-01 관찰] / 확장 라우터 [목표] | P2, ADR-013 |
| 6 | "최근 PR 요약해줘" 통합 질의 + 캐시 | [목표] | F(통합 질의), X |
| 7 | Discord 명령·버튼 → 백엔드 → 웹훅 + outbox | 봇 단독 [2026-12-01 관찰] / 백엔드 연결 [목표] | X, P0 |
| 8 | 승인·중복 클릭·버전 불일치 | 버전 충돌 기반 [2026-12-01 관찰] / 승인 원장 [목표] | P3 |
| 9 | AI 호출 정책 결정 | 수동 라우팅 표 [2026-12-01 관찰] / 런타임 게이트 [목표] | P4, ADR-014 |
| 10 | 장애 복구 | [목표] | P5 |

---

## 1. 공고 발견 → 결과 안내 (end-to-end) [목표]

한 공고가 발견되어 사용자에게 결과가 전달될 때까지의 주 경로다. 각 단계의 원본 데이터는 한 곳에만 있다 (ARCHITECTURE §2 "데이터 원본은 하나다").

```mermaid
sequenceDiagram
    autonumber
    participant SRC as 공고 출처<br/>(포털·공식기관·GPT 리드)
    participant COL as 수집 모듈<br/>(이설 → 백엔드)
    participant LED as 통합 백엔드 원장<br/>(구인윤 WorkStore)
    participant VER as 공식 원문 검증
    participant JEB as 제브리스
    participant U as 사용자(학생)
    participant CO as 구인윤 AI 팀<br/>(기획·개발·검수)
    participant GH as GitHub · Figma

    SRC->>COL: 목록·상세 수집 (HTTP/RSS, AI 0회)
    COL->>COL: listingId(SHA-256), 출처 상태, 가능한 중복 그룹
    COL->>LED: 후보 batch (batchId + payload digest)
    LED->>VER: 공식 원문 캡처 요청 (sourceId + 문서 식별자)
    VER-->>LED: 원문 해시, 필드별 근거, verified/conflict/unknown
    LED->>LED: opportunity revision 생성 (D-day 변화는 revision 아님)
    LED-->>JEB: 이벤트 feed (cursor, eventId)
    JEB->>JEB: OpportunityBrief: 매칭·변경 판단 (개인 프로필은 제브리스 안에서만)
    JEB-->>U: 아침 브리핑 / 중요 알림 (알림함에 영속 저장)
    U->>JEB: 저장 · 관심 없음 · 준비 요청 선택
    JEB->>LED: 준비 요청 (requestId, opportunityId, revision, 익명 userRef, 최소 조건)
    LED->>CO: 조사·기획 업무 배정
    CO-->>LED: 기획안 v1 (2~3개 대안, 근거/가정 구분, AI 규정)
    LED-->>JEB: proposal (proposalId, version, opportunityRevision)
    U->>JEB: 현재 방식 · A안 · B안 체험 후 결정
    JEB->>LED: decision (approve/rework/reject/defer, digest, idempotencyKey)
    LED->>LED: 승인 버전 검증 → 개발 업무 정확히 1개 생성
    CO->>GH: 격리 환경 개발, 커밋·PR·디자인 버전
    GH-->>LED: activity 기록 (commit/pr/ci/design_version)
    CO->>LED: 독립 검수 결과 (diff, 테스트 로그, 해시)
    LED-->>JEB: 이벤트: 검수 대기 / 완료 / 실패
    JEB-->>U: 결과 안내와 다음 행동
```

단계별 판단 규칙과 현재 구현 위치:

| 단계 | 규칙 | 현재 구현 |
|---|---|---|
| 수집 | 실패를 "새 공고 없음"으로 바꾸지 않는다 | [2026-12-01 관찰] `iseol/src/services/contests.ts:539-553` `failedSources`·`partialSources` 구분 |
| 후보·중복 | 제목·도메인만 같으면 병합하지 않는다. 그룹은 후보일 뿐 | [2026-12-01 관찰] `iseol/src/services/opportunity-candidates.ts` (listingId, possibleDuplicates) |
| 원장 접수 | 같은 batchId + 같은 digest = 멱등, 다른 digest = 409 | [2026-12-01 관찰] 수정 완료 P1-A (§4) |
| 공식 원문 | 같은 기관의 다른 공고끼리 비교하지 않는다 | [2026-12-01 관찰] 수정 완료: P1-B(sourceId+문서 URL로 비교), P1-B2(URL별 스냅샷 파일 분리) |
| 원문 검증 결과 | `officialFactsVerified:false`, `reviewRequired:true`로 시작 | [2026-12-01 관찰] 같은 파일 함수 반환부 (289행 이후) |
| 추천·변경 판단 | 신규 매칭, 마감 변경, 확인 필요, 취소, 임박 | [2026-12-01 관찰] `jebris/src/main/java/jebris/service/OpportunityBrief.java:25-58` (§3) |
| 준비 요청 이후 | 기획 → 체험 → 승인 → 개발 1회 → 검수 | [목표] (P3, P4) |
| 장학금 | 서류·추천·일정 준비가 중심. SW 개발 업무를 만들지 않는다 | [목표] (ROADMAP P3-4) |

분기:

```mermaid
flowchart TD
    A[준비 요청 접수] --> B{기회 종류}
    B -- 장학금·서류형 --> C[서류 체크리스트 + 마감 역산 일정<br/>개발 업무 0개]
    B -- SW 대회 --> D{대회 AI 규정}
    D -- AI 금지·실기 --> E[연습·수동 준비 모드<br/>자동 개발 없음]
    D -- 허용·조건부 --> F[기획안 2~3개 작성]
    D -- unknown --> G[확인 필요 표시 후 사용자에게 질문<br/>추측 금지]
    F --> H[체험·승인 흐름 §8]
```

---

## 2. 수집 실패·부분 성공 처리

### 2.1 현재 [2026-12-01 관찰]

`iseol/src/services/contests.ts`:
- 상세 조회 실패 시 목록 정보만으로 최소 후보를 만들고 `detailStatus: "unavailable"`로 표시한다 (500행 부근).
- 출처 전체 실패는 `failedSources`, 목록 미완료 또는 상세 실패가 있으면 `partialSources {source, listComplete, detailFailures}`로 나눈다 (539-553행).
- `collectOpportunityCandidates` 결과에 두 목록을 그대로 붙인다 (557-558행).

이 상태 정보는 아직 Discord 게시와 export 파일에만 쓰인다. 백엔드 원장에 출처 상태(lastSuccessAt 포함)를 남기는 경로는 없다.

### 2.2 목표 [목표]

```mermaid
flowchart TD
    S[출처별 수집 실행] --> L{목록 응답}
    L -- 실패/타임아웃 --> F1[sourceHealth = failed<br/>lastSuccessAt 유지]
    L -- 성공 --> D{상세 조회}
    D -- 전부 성공 --> OK[sourceHealth = complete]
    D -- 일부 실패 --> P[sourceHealth = partial<br/>detailStatus = unavailable 후보 보존]
    L -- 미실행(일정·한도) --> N[sourceHealth = not_run]
    F1 --> R[출처 상태 원장 기록]
    OK --> R
    P --> R
    N --> R
    R --> Q{이번 회차 신규 후보 0건?}
    Q -- 예, 모든 출처 complete --> Z[새 공고 없음 표시 가능]
    Q -- 예, 일부 failed/partial/not_run --> W[새 공고 없음 금지<br/>'일부 출처 확인 못함' 표시]
    Q -- 아니오 --> C[후보 batch 전송]
    W --> AL{연속 실패 기준 초과?}
    AL -- 예 --> WH[웹훅: 수집 실패 알림<br/>관리자 포털 수집 상태판 빨간 표시]
    AL -- 아니오 --> BK[backoff 후 다음 회차 재시도]
```

규칙:
- 부분 실패는 신규 0건과 별개의 사실이다 (HANDOVER §3 기회 계약).
- 부분 실패 출처의 기존 공고는 "닫힘"으로 바꾸지 않는다. 마지막 확인일만 갱신하지 않는다.
- 사용자 화면(제브리스 브리핑)에는 "일부 출처를 확인하지 못했어요"를 한 줄로 표시한다 (ROADMAP P2 수락 기준 "출처 부분 실패 표시").
- 연속 실패 기준 수치(예: 3회)는 [제안]이며 운영 데이터로 정한다.

---

## 3. 마감 변경 알림

### 3.1 현재 판단 로직 [2026-12-01 관찰]

`jebris/src/main/java/jebris/service/OpportunityBrief.java`:

| 줄 | 동작 |
|---|---|
| 11-14 | 상태 `OPEN / NEEDS_REVIEW / CANCELLED`, 공고당 `LocalDate deadline` **1개** |
| 30 | `prior.revision >= current.revision`이면 무시 (오래된 revision 차단) |
| 32-34 | 매칭 + OPEN + (처음 보거나 추적 안 하던 NEEDS_REVIEW에서 온 경우) → `NEW_MATCH` |
| 37-40 | 상태가 바뀌어 CANCELLED/NEEDS_REVIEW가 되면 revision 기반 알림 |
| 41-43 | OPEN이고 (이전 상태가 OPEN이 아니거나 마감이 다르면) → `DEADLINE_CHANGED`, key에 revision 포함 |
| 48-58 | 임박 알림 key = `id:DEADLINE_APPROACHING:deadline:leadDays` (revision 없음) |
| 68-71 | 알림 key = `opportunityId:kind:occurrence` |

현재 로직으로 확인되는 결함 (HANDOVER.md §2 제브리스 항목과 일치):
1. **NEEDS_REVIEW→OPEN, 마감 동일**: 41행 조건 `prior.state() != OPEN`이 참이 되어 `DEADLINE_CHANGED`가 나간다. 재확인을 마감 변경으로 오인한다.
2. **만료된 신규 OPEN**: `change()`에 오늘 날짜가 없어 이미 지난 마감도 `NEW_MATCH`가 된다.
3. **A→B→A 후 임박 알림**: 임박 알림 key에 revision이 없어 A로 돌아온 뒤 예전 임박 알림 key와 겹친다 (재발송 누락 가능).
4. **복수 마감 없음**: 학교 추천일·학생 접수일·본선을 구분할 수 없다.

참고: `DEADLINE_CHANGED`는 key에 revision을 쓰므로 A→B→A의 두 번째 변경(B→A)은 별도 key로 나간다. 이 부분은 이미 맞다.

### 3.2 목표 상태 전이와 알림 [목표]

```mermaid
stateDiagram-v2
    [*] --> NEEDS_REVIEW: 후보 접수 (원문 미검증)
    NEEDS_REVIEW --> OPEN: 공식 원문 확인 (재확인 알림, 마감 변경 아님)
    OPEN --> OPEN: deadlines[] 값 변경 → DEADLINE_CHANGED (이전/새 날짜)
    OPEN --> NEEDS_REVIEW: 원문 충돌·철회 의심 → 확인 필요 알림
    OPEN --> CANCELLED: 공식 취소 → 취소 알림 + 연결 업무 재평가
    NEEDS_REVIEW --> CANCELLED
    OPEN --> CLOSED: 마감 지남 (알림 없음, 상태만)
```

```mermaid
flowchart TD
    E[새 revision 이벤트 수신] --> S{revision <= 마지막 처리 revision?}
    S -- 예 --> X[무시 · 중복 0]
    S -- 아니오 --> T{상태 변화}
    T -- "→ CANCELLED" --> C[취소 알림 · 즉시 · 알림함<br/>준비 중 업무 일시정지 요청]
    T -- "NEEDS_REVIEW → OPEN" --> R{deadlines[] 값이 이전 OPEN 때와 같은가}
    R -- 같음 --> RC[재확인 안내 · 브리핑에 묶음<br/>DEADLINE_CHANGED 아님]
    R -- 다름 --> DC
    T -- "OPEN 유지" --> V{deadlineId별 date/precision 비교}
    V -- 변화 없음 --> X2[알림 없음<br/>D-day 감소는 변경 아님]
    V -- 변화 있음 --> DC[DEADLINE_CHANGED<br/>key = opportunityId:deadlineId:revision<br/>이전 → 새 날짜 표시]
    T -- "신규 OPEN" --> NM{마감이 오늘 이전?}
    NM -- 예 --> X3[신규 추천 안 함]
    NM -- 아니오 --> NEW[NEW_MATCH · 아침 브리핑에 묶음]
    DC --> Q{quiet hours?}
    C --> Q
    Q -- 예 --> H[알림함 저장 · 푸시 보류 · 해제 시 1회 요약]
    Q -- 아니오 --> P[알림함 저장 + 푸시(opt-in 시)]
```

A→B→A 시나리오의 기대 결과 (ROADMAP P2 수락 기준 "알림 2회/각 이벤트 중복 0"):

| revision | 마감 | 알림 | key |
|---|---|---|---|
| r1 | A | NEW_MATCH (브리핑) | `opp:NEW_MATCH:first` |
| r2 | B | DEADLINE_CHANGED A→B | `opp:dl-main:r2` |
| r2 재전송 | B | 없음 (revision 동일) | — |
| r3 | A | DEADLINE_CHANGED B→A | `opp:dl-main:r3` |
| r3 이후 임박 | A | DEADLINE_APPROACHING | `opp:dl-main:A:7:r3` [제안: revision 포함] |

---

## 4. 멱등 재전송과 충돌 (409)

### 4.1 현재 [2026-12-01 관찰] — P1-A(`546983a`, 2026-12-01) 이후

- `importIntake`는 batch payload의 정규 JSON SHA-256을 `intake_receipt_digest`(스키마 v13)에 저장한다. 같은 batchId + 같은 digest는 `alreadyImported`, 다른 digest는 `DomainError(409)`이고 데이터는 바뀌지 않는다. digest가 없는 구 receipt도 409로 거절한다. 운영 데이터 v12→v13 이전은 P1-A2다.

이전 결함 기록 (수정 전 `career-on/src/work.mjs:168-189`):

`career-on/src/work.mjs:168-189` `importIntake`:
- 172행: `intake_receipt`에 같은 `workspace + batch_id`가 있으면 **payload를 보지 않고** `{alreadyImported:true}`를 돌려준다.
- 결과: 같은 batchId로 내용이 바뀐 batch를 보내면 조용히 버려진다 (결함 `P1-A`).
- 접수 자체는 `this.transaction(...)` 안에서 처리되고, 끝에 receipt를 넣는다 (186행).

### 4.2 목표 [목표]

```mermaid
sequenceDiagram
    autonumber
    participant P as 생산자<br/>(수집 모듈·브라우저 확장·플러그인)
    participant API as 백엔드 접수 API
    participant DB as 원장 (transaction)

    P->>API: POST candidate batch (batchId, schemaVersion, payload)
    API->>API: 스키마 검증 · payload digest(SHA-256, 정규화 JSON)
    API->>DB: BEGIN · receipt 조회 (workspace, batchId)
    alt receipt 없음
        DB->>DB: 후보 저장 + receipt(batchId, digest) 저장
        DB-->>API: COMMIT
        API-->>P: 201 {batchId, accepted:n}
    else receipt 있음, digest 같음
        DB-->>API: ROLLBACK (변경 없음)
        API-->>P: 200 {batchId, alreadyImported:true} (멱등 성공)
    else receipt 있음, digest 다름
        DB-->>API: ROLLBACK
        API-->>P: 409 {error:"batch_conflict", existingDigest, receivedDigest}
        Note over P: 자동 재시도 금지.<br/>수정이면 새 batchId로 다시 제출
    end
```

규칙:
- 409는 재시도로 해결되지 않는 오류다. 생산자 outbox는 해당 항목을 `conflict` 상태로 멈추고 관리자 포털 수집 상태판에 표시한다.
- 네트워크 오류·5xx·타임아웃은 같은 batchId·같은 payload로 제한된 횟수만 재시도한다 (지수 backoff + jitter, [제안] 최대 5회).
- 수정된 공고는 새 batch로 들어오고, 원장에는 새 revision으로 추가된다. 이전 revision은 지우지 않는다.
- 같은 규칙을 준비 요청(`requestId`), 승인(`idempotencyKey`), 이벤트 수신(`eventId`)에도 적용한다.

---

## 5. 제브리스 대화 처리

### 5.1 현재 흐름 [2026-12-01 관찰]

요청 경로: `jebris/src/main/webapp/js/jarvis.js:222-277` `send()` → `POST /api/chat` (`ChatApiServlet.java:20`) → `AssistantService.handle` (`AssistantService.java:43-130`).

```mermaid
sequenceDiagram
    autonumber
    participant UI as jarvis.js send()<br/>(222-277행)
    participant S as ChatApiServlet<br/>(/api/chat)
    participant A as AssistantService.handle<br/>(43-130행)
    participant DB as Oracle<br/>(SCHEDULE, CHAT_LOG)
    participant LLM as AI Hub flash-next
    participant TTS as AI Hub supertonic

    UI->>S: POST text, voice=true|false
    S->>S: 빈 문자열 → 400 (32-35행), 500자 초과 → 400 (36-39행)
    S->>A: handle(member, text, wantVoice)
    A->>DB: 일정 14일치 + 최근 대화 6건 (48-50행)
    alt DB 오류
        A-->>S: fail("데이터베이스에 연결하지 못했어요") (51-54행)
    end
    A->>A: systemPrompt: 이름·현재 시각·일정 목록·JSON 형식 규칙 (132-164행)
    A->>LLM: chat(messages, 600) — 모든 메시지마다 1회 (67행)
    Note right of LLM: JebService.chat: 타임아웃 120초<br/>(JebService.java:36-46행)
    alt LLM 오류
        A-->>S: fail(e.message) (68-70행)
    end
    A->>A: 첫 { ~ 마지막 } JSON 추출 (167-178행)
    alt JSON 아님
        A->>A: intent=chat, 원문을 답으로 (75-77행)
    else intent = add_schedule
        A->>A: toSchedule 검증: 제목 1~100자, 날짜 파싱 (181-202행)
        A->>DB: SCHEDULE insert (92행) → scheduleChanged=true
    else intent = query_schedule
        A->>A: 그대로 (100행)
    else 그 밖의 intent
        A->>A: chat으로 강등 (101행)
    end
    A->>DB: CHAT_LOG insert (109-118행, 실패해도 답변은 반환)
    opt wantVoice
        A->>TTS: speak(answer, member.voice) (123행, 타임아웃 90초)
        alt TTS 실패
            A->>A: ttsError만 설정, 답변은 유지 (125-127행)
        end
    end
    A-->>S: AssistantReply
    S-->>UI: 200 (ok) 또는 502 (실패) (ChatApiServlet.java:41)
    UI->>UI: 말풍선 갱신, scheduleChanged면 /api/today 다시 읽기, 음성 재생
```

현재 흐름의 특징 (설계 판단용 관찰):
- **규칙 경로가 없다.** "내일 일정 뭐 있어?"처럼 DB 조회만으로 답할 수 있는 질문도 매번 flash-next를 1회 호출한다 (67행). ADR-014(D8)와 맞지 않는다.
- 일정 조회 답변은 시스템 프롬프트에 넣은 14일치 목록만 근거로 한다 (161행 규칙). 근거 대조 검증은 코드에 없다.
- 일정 등록은 LLM이 만든 날짜를 코드가 형식만 검증한다 (204-217행). 상대 날짜("이번 주 금요일") 계산의 정확성은 LLM에 맡긴다.
- 캐시, 호출 한도, 재시도 상한, circuit breaker는 없다.
- 개인 일정 제목·메모와 사용자 이름이 프롬프트에 들어간다 (136, 144-147행). AI Hub로 보내는 데이터 범위는 학교 측 정책 확인 대상이다 (HANDOVER B4).

### 5.2 목표 흐름: 규칙 우선 확장 라우터 [목표]

ARCHITECTURE §6 구조를 따른다. 핵심은 **규칙으로 고를 수 있으면 AI 0회**, 고르지 못할 때만 flash-next로 의도를 판단하는 것이다.

```mermaid
flowchart TD
    IN[입력: 음성 인식 텍스트 · 입력창 · 제스처 · 박수] --> G{제스처/박수 이벤트?}
    G -- 예 --> GA[GESTURE_ACTIONS 직접 실행<br/>호출·취소·멈춤·A/B 넘기기<br/>AI 0회]
    G -- 아니오 --> N[정규화: 공백·조사·숫자 표기]
    N --> R1{내장 규칙 일치?<br/>일정 조회 · 오늘 브리핑 · 알림함 열기}
    R1 -- 예 --> B1[본체 처리: DB 조회 + 표준 문구 템플릿<br/>AI 0회]
    R1 -- 아니오 --> R2{확장 manifest keywords 일치?<br/>예: PR, 커밋, CI → devlog}
    R2 -- "1개 일치" --> EX[확장 호출 HTTP<br/>권한·최소 필드·timeoutMs]
    R2 -- "여러 개 일치" --> AMB[짧은 되묻기 템플릿<br/>'공고 이야기인가요, 개발 기록인가요?'<br/>AI 0회]
    R2 -- 없음 --> R3{일정 등록 패턴?<br/>'추가/잡아줘/기억해' + 날짜 표현}
    R3 -- "예, 날짜 규칙 파싱 성공" --> SC[코드로 날짜 계산 → 확인 질문 → 저장<br/>AI 0회]
    R3 -- "예, 파싱 실패" --> LLMI
    R3 -- 아니오 --> LLMI[flash-next 의도 판단·대화<br/>§9 정책 게이트 통과 시]
    EX --> EO{확장 응답}
    EO -- 성공 --> OUT
    EO -- "타임아웃/5xx" --> EF[해당 기능만 실패 안내<br/>'개발 기록을 지금 불러오지 못했어요'<br/>본체 정상]
    B1 --> OUT[출력: 음성(supertonic, opt-in) · 카드 · 알림함]
    SC --> OUT
    LLMI --> V{형식 검증 통과?}
    V -- 예 --> OUT
    V -- 아니오 --> FB[안전한 기본 답변 템플릿]
    FB --> OUT
    OUT --> LOG[CHAT_LOG 저장 + 라우팅 결과 기록<br/>route=rule/extension/llm]
```

규칙:
- 라우팅 결과(`rule`, `extension:<id>`, `llm`)를 대화 기록에 남겨 AI 호출 비율을 측정한다 [제안].
- 확장으로는 요청에 필요한 최소 필드만 보낸다. 개인 일정·프로필 원문은 보내지 않는다.
- 회귀 테스트: 규칙 경로 질문 목록에 대해 `JebService.chat` 호출 0회를 검증한다 (ROADMAP P4-2 "규칙 경로의 모델 호출 0회 회귀 테스트").
- 쓰기 동작(일정 등록, 승인)은 AI 출력만으로 실행하지 않고 사용자 확인 단계를 둔다 [제안].

---

## 6. "최근 PR 요약해줘" 통합 질의 [목표]

제브리스·Discord·MCP 어디서 물어도 **계산은 백엔드에서 한 번**, 결과는 캐시를 공유한다 (ARCHITECTURE §5 공통 원칙).

```mermaid
sequenceDiagram
    autonumber
    participant U as 사용자
    participant J as 제브리스 라우터
    participant X as devlog 확장 API<br/>(백엔드)
    participant ACT as 활동 기록 원장
    participant C as 요약 캐시
    participant AI as flash-next

    U->>J: "최근 PR 요약해줘"
    J->>J: keywords 일치 → devlog.pr_summary (AI 0회)
    J->>X: GET /ext/devlog?intent=pr_summary&projectRef=…&limit=5
    X->>ACT: 사용자 프로젝트의 최근 PR (권한: project:read, activity:read)
    alt PR 없음
        X-->>J: 템플릿 "최근 7일 동안 열린 PR이 없어요" (AI 0회)
    else PR 있음
        X->>X: 규칙 요약: 제목·상태·CI 결과·변경 파일 수·리뷰 대기 (AI 0회)
        X->>C: 조회 key = hash(pr.headSha 목록 + intent + rulesVersion + modelConfig)
        alt 캐시 적중
            C-->>X: 이전 검증된 문장 요약
        else 캐시 없음, 문장 요약이 필요한 경우만
            X->>AI: PR 제목·본문 관련 문단만, 출력 상한 (§9 게이트)
            AI-->>X: 요약 초안
            X->>X: 형식 검증 + PR 번호·제목 인용 대조
            X->>C: 검증 통과분만 저장
        end
        X-->>J: card(구조화 목록) + voice(짧은 문장) + 출처 URL
    end
    J-->>U: 음성 2~3문장 + 카드 (PR 번호·상태·링크)
```

규칙:
- 구조화 목록(번호, 상태, CI)은 항상 규칙으로 만든다. AI는 "문장 다듬기"에만 쓴다 (manifest `ai.use = "summary_only"`).
- 새 커밋이 push되면 `headSha`가 바뀌어 캐시가 자연히 무효화된다.
- AI 실패·한도 소진 시 규칙 요약만 보여 주고 "자세한 요약은 나중에"라고 표시한다.
- Discord `/개발기록` 같은 명령 [제안]도 같은 API와 같은 캐시를 쓴다.

---

## 7. Discord 봇 명령·버튼 → 백엔드 → 웹훅 + outbox

### 7.1 현재 [2026-12-01 관찰]

- 명령 등록: `iseol/src/register-commands.ts:11-18` (`project`, `contest`(v2), `github`, `scrum`, `voice`, `music`).
- 분기: `iseol/src/index.ts:174-184` (슬래시 명령), `188-266` (버튼·모달 customId 접두사: `project_task:`, `project_hub:`, `project_connect:`, `project_admin:`, `project_settings:`, `project_scrum:`, `project_github:`, `project_join:`, `calendar:`, `contest_vote:`).
- 데이터는 봇이 자체 저장소에 직접 쓴다 (프로젝트·스크럼·투표·캘린더). 통합 백엔드 호출은 없다.
- GitHub·Figma·Notion 웹훅 수신: `iseol/src/services/webhook-server.ts:334-381` (`x-hub-signature-256` 서명 검증 366-368행) → Discord embed 게시.
- 구인윤 쪽에는 `work_outbox` 테이블이 이미 있다 (`career-on/src/work-schema.mjs:20`, 기록 `career-on/src/work.mjs:59`, `career-on/src/staff.mjs:44`). 이를 읽어 외부로 발송하는 worker는 아직 없다.

### 7.2 목표 [목표]

```mermaid
sequenceDiagram
    autonumber
    participant D as Discord 사용자
    participant BOT as apps/discord 봇
    participant API as 통합 백엔드 API
    participant DB as 원장 + work_outbox
    participant W as outbox 발송 worker
    participant HOOK as Discord 웹훅<br/>(알림 채널)

    D->>BOT: /업무 완료 task:123 (또는 버튼)
    BOT->>BOT: deferReply (3초 제한 대응)
    BOT->>API: POST /tasks/123/complete<br/>봇 토큰 + discordUserRef + idempotencyKey(interaction.id)
    API->>API: 연결된 사용자·권한·expectedVersion 확인
    API->>DB: BEGIN: 상태 변경 + 감사 로그 + outbox(event) INSERT · COMMIT
    API-->>BOT: 200 {taskId, version, state}
    BOT-->>D: ephemeral 확인 메시지
    loop 주기 실행
        W->>DB: 미발송 outbox 조회 (FOR UPDATE 대체: lease)
        W->>HOOK: POST embed (eventId 포함)
        alt 2xx
            W->>DB: sent 표시
        else 429
            W->>W: retry_after만큼 대기 후 재시도
        else 5xx/네트워크
            W->>DB: attempt+1, 다음 시각 (backoff), 상한 초과 시 dead
        else 응답 없음(타임아웃)
            W->>DB: unknown 표시 → §10.4 처리 (자동 재전송 안 함)
        end
    end
```

규칙:
- 봇은 원장을 갖지 않는다 (ARCHITECTURE §2). 길드·채널 설정과 Discord↔백엔드 사용자 연결만 둔다.
- 같은 interaction의 재전달은 `idempotencyKey = interaction.id`로 1회만 처리한다.
- 웹훅 URL은 비밀값이다. 실제 발송은 창업자 승인 전 비활성 (HANDOVER.md §6).
- 공개 채널 embed에는 개인 정보(학생 이름 외 프로필, 개인 일정, 자격 판정 근거 중 개인 조건)를 넣지 않는다. 개인 결과는 ephemeral 또는 DM [제안].

---

## 8. 승인·중복 클릭·버전 불일치

### 8.1 승인·결정 구현 [현재 확인]

- 구인윤 업무 원장은 낙관적 동시성 제어를 쓴다: `expectedVersion`이 현재 version과 다르면 `conflict('version conflict')` (`career-on/src/work.mjs:89, 123, 134`), 검수 결정도 `expectedVersion`을 받는다 (148행).
- 사람 검수 화면은 `career-on/web/reviewer.html` (독립 검수·최종 승인).
- 제브리스 알림함은 준비 요청에서 생성한 두 기획안을 같은 역할·과제로 비교한다. 결정은 준비 DB에 기록한다. 같은 작업 공간의 WorkStore를 명시적으로 연결한 격리 검수에서 SW 승인당 업무 하나를 생성하고, 재요청에서 같은 ID를 반환했다. 장학금 승인·보완·거절·보류는 개발 업무를 만들지 않는다 (`src/api-v1/preparation.mjs`, `src/decision-ledger.mjs`, `src/preparation-work.mjs`). 운영 연결과 실화면은 별도 확인이 남았다.
- 이설 공모전 투표는 버튼 `contest_vote:<voteId>` (`iseol/src/services/contest-feed.ts:469`, 처리 `iseol/src/commands/contest.ts:279`).

### 8.2 목표 [목표]

```mermaid
flowchart TD
    U[사용자: 승인 버튼 클릭/음성 '승인'] --> C1[제브리스: 본인 확인 + 확인 대화상자<br/>proposalId · version · scope 요약 · digest]
    C1 --> K[idempotencyKey 생성<br/>userRef + proposalId + version + decision]
    K --> API[백엔드 decision API]
    API --> V1{같은 idempotencyKey 처리 기록?}
    V1 -- 예 --> R0[이전 결과 그대로 반환<br/>개발 업무 추가 생성 0]
    V1 -- 아니오 --> V2{요청 사용자 = 준비 요청 사용자?}
    V2 -- 아니오 --> E403[403 다른 사용자]
    V2 -- 예 --> V3{version == 최신 proposal version<br/>그리고 digest 일치?}
    V3 -- 아니오 --> E409[409 version_mismatch<br/>최신 버전 다시 보여 주기]
    V3 -- 예 --> V4{opportunity revision이 기획 당시와 같은가<br/>상태 OPEN·마감 전?}
    V4 -- "아니오 (마감 변경·취소)" --> E409b[409 opportunity_changed<br/>재확인 필요 안내]
    V4 -- 예 --> D{decision}
    D -- approve --> T[transaction: decision 기록 + 개발 업무 1개 생성<br/>UNIQUE(proposalId, version)]
    D -- rework --> RW[decision 기록 · 보완 업무 생성 · 개발 0]
    D -- reject/defer --> RJ[decision 기록 · 개발 0]
    T --> EV[outbox 이벤트 → 제브리스 알림함 · Discord]
```

중복 클릭·경합:
- 버튼은 클릭 즉시 비활성화하고 "처리 중"을 표시한다 (UI 1차 방어).
- 서버는 `idempotencyKey` 기록과 `UNIQUE(proposalId, version)` 제약으로 2차 방어한다. 두 요청이 동시에 와도 개발 업무는 1개다.
- 승인 뒤 원문이나 계획이 바뀌면 개발 업무를 일시정지하고 재확인을 요청한다 (HANDOVER.md §3 승인 계약).
- 외부 제출·결제·배포 승인은 개발 승인과 별개다.

ROADMAP P3 수락 시나리오:

| 순서 | 사용자 행동 | 기대 결과 |
|---|---|---|
| 1 | A v1 rework, B v1 reject | 개발 업무 0개 |
| 2 | A v2 approve | 개발 업무 정확히 1개 |
| 3 | A v2 approve 재전송 | 같은 결과 반환, 추가 0 |
| 4 | A v1 approve (구버전) | 409 version_mismatch |
| 5 | 다른 사용자가 A v2 approve | 403 |

---

## 9. AI 호출 정책 결정 흐름

### 9.1 현재 [2026-12-01 관찰]

- 구인윤 연구 도구 `career-on/research/ceo-desk/usage-routing.mjs:8-10`: 작업 종류별로 `local_engine`(모델 0회, 자동), `chatgpt_interactive`(수동), `codex`(실행 승인 필요)로 나눈다. 제품 런타임 게이트가 아니라 수동 운영 분류표다.
- `career-on/src/model-routing.mjs:2` `GPT_FIRST_POLICY`(`directApiEnabled:false`), `routeModel()` (10행). flash-next 제품 라우팅은 없다.
- 제브리스는 게이트 없이 매 메시지 호출 (§5.1).

### 9.2 목표 [목표]

ADR-014 / ARCHITECTURE §7. **최종 결정권은 코드에 있다.**

```mermaid
flowchart TD
    REQ[처리 요청: task intent + 입력] --> RULE{규칙·코드로 처리 가능?<br/>수집, 정규화, 중복, 날짜 비교, 자격 규칙,<br/>상태·권한, 집계, 알림 스케줄, 템플릿 문구}
    RULE -- 예 --> Z[코드 처리 · AI 0회]
    RULE -- 아니오 --> ALLOW{허용 목적인가?<br/>원문 조건 추출, 근거 비교, 기획·체험 초안,<br/>요약 문장, 승인된 코드 작성·리뷰}
    ALLOW -- 아니오 --> MAN[수동 확인 큐]
    ALLOW -- 예 --> KEY[캐시 key 계산<br/>source revision + task intent + rules version + model config]
    KEY --> HIT{검증된 캐시 있음?}
    HIT -- 예 --> USE[캐시 결과 사용 · AI 0회]
    HIT -- 아니오 --> CB{circuit breaker 열림?}
    CB -- 예 --> WAIT
    CB -- 아니오 --> QUOTA{오늘 남은 크레딧 ≥ 예상 비용<br/>+ 기능별 예산 여유?}
    QUOTA -- 아니오 --> WAIT[대기 큐(자정 KST 초기화 후)<br/>또는 수동 확인 · 로컬 모델 대체 검토]
    QUOTA -- 예 --> MIN[입력 최소화: 관련 문단만<br/>개인정보·비밀값 제거<br/>출력 토큰 상한, 짧은 추출은 thinking off]
    MIN --> CALL[flash-next 호출 · 타임아웃]
    CALL --> RES{응답}
    RES -- "오류/타임아웃" --> RT{재시도 상한 이내?}
    RT -- 예 --> CB
    RT -- 아니오 --> OPEN[breaker 실패 누적] --> WAIT
    RES -- 성공 --> FMT{형식 검증<br/>JSON schema · 길이 · 금지 패턴}
    FMT -- 실패 --> WAIT
    FMT -- 통과 --> CITE{인용 대조<br/>인용문이 원문에 그대로 있는가<br/>문장 수·날짜 정밀도 일치}
    CITE -- 실패 --> UNK[해당 필드 unknown 유지 + 수동 확인]
    CITE -- 통과 --> SAVE[결과 사용 + 캐시 저장 + 사용량 회계]
```

규칙:
- 숨은 공고 검색 리드는 실제 검색 도구가 있는 GPT만 쓴다. 검색 능력이 없는 모델에 검색을 시키지 않는다.
- 하루 크레딧(기록상 flash-next 10,000)은 기능별 예산으로 나눈다 [제안: 대화 40%, 원문 추출 40%, 요약 20%]. 수치는 P4 평가 후 확정.
- 모델 출력만으로 자격·마감을 확정하지 않는다. 인용 대조 실패 시 `unknown`.
- 실제 AI Hub 호출은 창업자 승인 전 금지 (HANDOVER.md §6).

---

## 10. 장애 복구 [목표]

원칙: 한 실행 단위가 죽어도 나머지는 계속 동작하고, 모르는 것은 모른다고 말한다 (ARCHITECTURE §2 "장애를 분리한다").

### 10.1 백엔드 다운

```mermaid
flowchart TD
    J[제브리스 → 백엔드 호출 실패] --> T{실패 유형}
    T -- "연결 거부/타임아웃" --> S1[확장 기능만 실패 표시<br/>'공고 정보를 지금 불러오지 못했어요'<br/>마지막 성공 시각 표시]
    S1 --> L[본체 기능 유지: 대화·개인 일정·알림함(로컬 저장분)]
    T -- 5xx --> S1
    D[Discord 봇 → 백엔드 실패] --> D1[명령에 ephemeral 오류 응답<br/>쓰기 명령은 재시도 안내만, 봇이 대신 저장하지 않음]
    C[수집 모듈] --> C1[백엔드와 같은 프로세스라 함께 중단<br/>재시작 후 not_run 회차 기록 → 다음 회차 수집]
    R[백엔드 재시작] --> R1[SQLite 무결성 확인 → outbox 미발송분 재개<br/>이벤트 cursor는 클라이언트가 보관 → 누락분 재조회]
```

- 클라이언트는 이벤트 `cursor`를 자체 저장하고, 복구 후 그 지점부터 다시 읽는다. `eventId`로 중복을 제거한다.
- 백업·복구 리허설은 기존 `career-on/src/recovery.mjs`, `career-on/src/backup.mjs`를 확장한다 (ARCHITECTURE §8).

### 10.2 봇 다운

- 백엔드의 수집·기록·outbox 적재는 계속된다. 웹훅 발송은 봇과 무관하게 worker가 처리하므로 알림은 계속 나간다.
- 봇이 꺼진 동안 누른 버튼은 Discord가 "상호작용 실패"를 보여 준다. 데이터 손실은 없다 (봇은 원장이 없다).
- 봇 재시작 시 프로젝트 허브 메시지를 다시 그린다 (기존 `project_hub:refresh` 동작, `iseol/src/services/project-experience/project-custom-id.ts:17`).

### 10.3 AI Hub 한도 소진·장애

```mermaid
flowchart LR
    A[호출 실패 429/한도/5xx 연속] --> B[circuit breaker open]
    B --> C1[제브리스 대화: 규칙 경로는 정상<br/>자유 대화만 '지금은 간단한 답만 가능해요']
    B --> C2[원문 추출: 대기 큐 + 필드 unknown 유지]
    B --> C3[PR 요약: 규칙 요약만]
    B --> C4[TTS 실패: 화면 텍스트 + 브라우저 speechSynthesis 대체 검토]
    B --> D[자정 KST 이후 half-open 1건 시험 → 성공 시 close]
    B --> E[로컬 모델 대체는 평가 통과 기능만]
```

- 현재 제브리스는 TTS 실패 시 텍스트 답변을 유지하고 `ttsError`만 알린다 [2026-12-01 관찰] (`AssistantService.java:121-128`, `jarvis.js:263-266`).
- 현재 제브리스는 LLM 실패 시 502와 오류 문구를 돌려주고 UI는 "오류" 상태 후 2.5초 뒤 대기로 돌아간다 [2026-12-01 관찰] (`ChatApiServlet.java:41`, `jarvis.js:248-254`).

### 10.4 unknown external outcome (결과를 모르는 외부 효과)

웹훅 발송, GitHub 이슈 생성, 외부 제출처럼 요청은 보냈지만 성공 여부를 모르는 경우.

```mermaid
flowchart TD
    S[외부 호출 · 타임아웃 또는 연결 끊김] --> U[상태 = unknown<br/>자동 재전송 금지]
    U --> Q{조회 가능한 외부 식별자?<br/>예: GitHub issue 검색, Discord 메시지 목록}
    Q -- 예 --> L[사후 조회 (읽기 전용)]
    L --> F{발견됨?}
    F -- 예 --> OK[succeeded로 확정 · 외부 ID 기록]
    F -- 아니오 --> RE[재전송 1회 허용 · 같은 idempotency 표식 포함]
    Q -- 아니오 --> M[관리자 포털 '결과 확인 필요' 목록<br/>사람이 확인 후 처리]
```

- ARCHITECTURE §8: "unknown 외부 결과는 조사하기 전까지 재전송하지 않는다."
- 사용자에게는 "전송 결과를 확인 중이에요"로 표시하고 "보냈어요"라고 말하지 않는다.

---

## 11. 이 문서의 한계

- 줄 번호는 2026-12-01 로컬 스냅샷 기준이다. 기준선 커밋(S0-01) 전이라 이후 바뀔 수 있다.
- `feature-list.json`은 아직 저장소에 없어 항목 ID 대신 ROADMAP 단계(P0~P5, X, F)로 연결했다.
- 제브리스 전체 웹앱은 실행해 보지 않았다 (HANDOVER B6). 현재 흐름은 코드 읽기로만 확인했다.
- [제안] 수치(연속 실패 3회, 재시도 5회, 크레딧 비율)는 근거 데이터가 없는 초기값이다.
