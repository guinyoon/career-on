# 제브리스(jebris) ERD

1장은 `jebris/sql/02_schema.sql`, `03_notification_inbox.sql`, `04_interest_briefing.sql`에 정의된 스키마다. 2장은 초기 통합 설계이며, 제안과 현재 DDL이 다른 경우 1장을 따른다.

DB: Oracle 11g XE 호환(`sql/02_schema.sql:2`). 키는 시퀀스로 채번하고(identity 열 없음), 스크립트는 다시 실행하면 기존 테이블을 지우고 새로 만든다(`sql/02_schema.sql:6-12`). 계정 생성은 `sql/01_create_user.sql`.

## 1. 현재 스키마 [관찰]

```mermaid
erDiagram
  MEMBER ||--o{ SCHEDULE : "member_id (ON DELETE CASCADE)"
  MEMBER ||--o{ CHAT_LOG : "member_id (ON DELETE CASCADE)"

  MEMBER {
    NUMBER member_id PK "seq_member"
    VARCHAR2_20_CHAR login_id UK "uq_member_login"
    VARCHAR2_200 password "해시"
    VARCHAR2_20_CHAR member_name
    VARCHAR2_2 voice "기본 M1"
    TIMESTAMP created_at "기본 SYSTIMESTAMP"
  }
  SCHEDULE {
    NUMBER schedule_id PK "seq_schedule"
    NUMBER member_id FK
    VARCHAR2_100_CHAR title
    TIMESTAMP start_at
    VARCHAR2_500_CHAR memo "NULL 허용"
    VARCHAR2_10 status "PLANNED|DONE|CANCELED"
    TIMESTAMP created_at
  }
  CHAT_LOG {
    NUMBER chat_id PK "seq_chat_log"
    NUMBER member_id FK
    VARCHAR2_1000_CHAR question
    VARCHAR2_1300_CHAR answer
    VARCHAR2_20 intent "기본 chat"
    TIMESTAMP created_at
  }
```

### 알림함·관심·브리핑 스키마

아래 회원 FK는 모두 `MEMBER(member_id)` 삭제 시 함께 삭제된다. 공고 ID는 백엔드 문서 참조다.

| 테이블 | 기본 키·참조 | 역할·제약 | DDL |
|---|---|---|---|
| `NOTIFICATION` | `notification_id`, 회원 FK | `(member_id, notice_key)` 유일, 공고 리비전·알림 종류·생성/읽음 시각 | `sql/03_notification_inbox.sql:17` |
| `NOTIFICATION_OPPORTUNITY` | `(member_id, opportunity_id)`, 회원 FK | 마지막 리비전·상태·마감 JSON, 마지막 공개 리비전을 함께 보관 | `sql/03_notification_inbox.sql:40` |
| `INTEREST_OPPORTUNITY` | `(member_id, opportunity_id)`, 회원 FK | 추적·저장·지원·숨김 플래그 | `sql/04_interest_briefing.sql:15` |
| `INTEREST_SETTING` | `member_id`, 회원 FK | 추천·브리핑·방해 금지·음성 설정, 시각은 서울 기준 자정부터의 분 | `sql/04_interest_briefing.sql:31` |
| `BRIEFING_RUN` | `(member_id, briefing_date)`, 회원 FK | 회원별 서울 날짜당 브리핑 한 번 | `sql/04_interest_briefing.sql:52` |
| `NOTIFICATION_DELIVERY` | `(member_id, notification_id)`, 회원 FK와 `NOTIFICATION` FK | 즉시·브리핑·알림함 중 하나, 브리핑 모드에만 날짜 필요 | `sql/04_interest_briefing.sql:64` |

### 1.1 시퀀스

| 이름 | 정의 | 근거 |
|---|---|---|
| `seq_member` | START WITH 1 INCREMENT BY 1 NOCACHE | `sql/02_schema.sql:15` |
| `seq_schedule` | 동일 | `sql/02_schema.sql:16` |
| `seq_chat_log` | 동일 | `sql/02_schema.sql:17` |

### 1.2 MEMBER — 회원 (`sql/02_schema.sql:19-28`)

| 열 | 타입 | NULL | 기본값 | 제약 · 비고 |
|---|---|---|---|---|
| `member_id` | NUMBER | NOT NULL | — | `pk_member` PRIMARY KEY |
| `login_id` | VARCHAR2(20 CHAR) | NOT NULL | — | `uq_member_login` UNIQUE. 앱 검증 `[A-Za-z0-9_]{4,20}` (`JoinServlet.java:67`) |
| `password` | VARCHAR2(200) | NOT NULL | — | `PasswordUtil.hash` 결과 저장 (`JoinServlet.java:53`). 알고리즘 세부 [미확인: `util/PasswordUtil.java`] |
| `member_name` | VARCHAR2(20 CHAR) | NOT NULL | — | 앱 검증 1~20자 |
| `voice` | VARCHAR2(2) | NOT NULL | `'M1'` | TTS 목소리 M1~M5, F1~F5 (`JoinServlet.java:20`). DB CHECK 없음 |
| `created_at` | TIMESTAMP | NOT NULL | `SYSTIMESTAMP` | 시간대 없는 TIMESTAMP |

### 1.3 SCHEDULE — 개인 일정 (`sql/02_schema.sql:30-41`)

| 열 | 타입 | NULL | 기본값 | 제약 · 비고 |
|---|---|---|---|---|
| `schedule_id` | NUMBER | NOT NULL | — | `pk_schedule` PRIMARY KEY |
| `member_id` | NUMBER | NOT NULL | — | `fk_schedule_member` → `MEMBER(member_id)` ON DELETE CASCADE |
| `title` | VARCHAR2(100 CHAR) | NOT NULL | — | |
| `start_at` | TIMESTAMP | NOT NULL | — | 시간대 없음. 앱은 `Asia/Seoul` 현지 시각으로 해석 (`AssistantService.java:32`, `TodayApiServlet.java:32`) |
| `memo` | VARCHAR2(500 CHAR) | NULL | — | |
| `status` | VARCHAR2(10) | NOT NULL | `'PLANNED'` | `ck_schedule_status` CHECK IN ('PLANNED','DONE','CANCELED') |
| `created_at` | TIMESTAMP | NOT NULL | `SYSTIMESTAMP` | |

### 1.4 CHAT_LOG — 대화 기록 (`sql/02_schema.sql:43-52`)

| 열 | 타입 | NULL | 기본값 | 제약 · 비고 |
|---|---|---|---|---|
| `chat_id` | NUMBER | NOT NULL | — | `pk_chat_log` PRIMARY KEY |
| `member_id` | NUMBER | NOT NULL | — | `fk_chat_member` → `MEMBER(member_id)` ON DELETE CASCADE |
| `question` | VARCHAR2(1000 CHAR) | NOT NULL | — | API 입력은 500자 제한 (`ChatApiServlet.java:36`) |
| `answer` | VARCHAR2(1300 CHAR) | NOT NULL | — | |
| `intent` | VARCHAR2(20) | NOT NULL | `'chat'` | 앱 값 `chat`/`add_schedule`/`query_schedule` (`AssistantService.java:153-162`). DB CHECK 없음 |
| `created_at` | TIMESTAMP | NOT NULL | `SYSTIMESTAMP` | |

### 1.5 인덱스

| 이름 | 대상 | 용도 | 근거 |
|---|---|---|---|
| `idx_schedule_member_start` | `SCHEDULE(member_id, start_at)` | 회원별 기간 조회(`/api/today`, 비서 문맥) | `sql/02_schema.sql:54` |
| `idx_chat_member_created` | `CHAT_LOG(member_id, created_at)` | 최근 대화(메인 10건, 비서 문맥 6건) | `sql/02_schema.sql:55` |

PK·UNIQUE 제약은 Oracle이 자동으로 인덱스를 만든다.

### 1.6 관찰된 한계

- 모든 시각이 시간대 없는 `TIMESTAMP`다. 외부 기회(opportunity)의 날짜 정밀도(`day`/`minute`)를 담을 열이 없다.
- 공모전·기회, 알림, 확장, 사용자 결정을 담는 테이블이 없다. 저장소에 새로 추가된 `OpportunityBrief.java`는 알림 판단 로직만 있고 저장 계층이 없다(`src/main/java/jebris/service/OpportunityBrief.java:7-30`, git 상태 `A`).
- 탈퇴 시 CASCADE로 일정·대화가 함께 삭제된다(`MyPageServlet.java:70`). 외부로 보낸 익명 참조의 정리 규칙은 아직 없다.

## 2. 목표 추가 [제안]

근거: [ARCHITECTURE.md §2](../ARCHITECTURE.md#2-컨테이너-실행-단위) — 제브리스 소유 데이터는 "회원, 개인 프로필, 개인 일정, 대화 기록, 개인 알림함, 사용자 결정(관심·저장·승인 클릭)". 기회 본문·revision·마감 근거는 **백엔드가 원본**이며 제브리스는 ID·revision과 최소 스냅샷만 둔다(데이터 원본은 하나). 계약 필드는 [API.md 2부](../API.md#2부-목표-api-v1-제안)를 따른다.

설계 원칙 [제안]
- Oracle 11g XE 호환 유지: 시퀀스 채번, `VARCHAR2`/`CLOB`, JSON 전용 타입·`IS JSON` 제약(12c 이상) 미사용.
- 시점은 `TIMESTAMP WITH TIME ZONE`, 날짜 정밀도 값은 `DATE` + `precision` 열로 분리(자정으로 바꾸지 않음).
- 외부 시스템 키(`opportunity_id`, `proposal_id` 등)는 문자열 그대로 저장하고 FK를 걸지 않는다(원본은 백엔드).
- 멱등 키·외부 이벤트 ID에 UNIQUE를 건다.

```mermaid
erDiagram
  MEMBER ||--|| MEMBER_REF : "익명 참조 1:1"
  MEMBER ||--o| MEMBER_CONDITION : "최소 조건"
  MEMBER ||--o{ OPPORTUNITY_INTEREST : "관심·저장·숨김"
  MEMBER ||--o{ PREP_REQUEST : "준비 요청"
  MEMBER ||--o{ USER_DECISION : "기획안 결정"
  MEMBER ||--o{ DEADLINE_REMINDER : "마감 알림 예약"
  MEMBER ||--o{ NOTIFICATION : "알림함"
  MEMBER ||--o{ MEMBER_EXTENSION : "확장 사용 동의"
  EXTENSION ||--o{ MEMBER_EXTENSION : "확장"
  OPPORTUNITY_INTEREST ||--o{ DEADLINE_REMINDER : "추적 대상"
  DEADLINE_REMINDER ||--o| NOTIFICATION : "발송 결과"
  PREP_REQUEST ||--o{ USER_DECISION : "기획안 → 결정"

  MEMBER_REF {
    NUMBER member_id PK, FK
    VARCHAR2_64 user_ref UK "usr_ + 무작위, 백엔드 전달용"
    TIMESTAMP_TZ created_at
    TIMESTAMP_TZ revoked_at "탈퇴 시"
  }
  MEMBER_CONDITION {
    NUMBER member_id PK, FK
    VARCHAR2_20 school_level "high_school|university|unknown"
    VARCHAR2_40 region_code "NULL=unknown"
    NUMBER birth_year "NULL 허용, 자격 판정용 최소값"
    TIMESTAMP_TZ updated_at
  }
  OPPORTUNITY_INTEREST {
    NUMBER interest_id PK
    NUMBER member_id FK
    VARCHAR2_64 opportunity_id
    NUMBER seen_revision
    VARCHAR2_10 kind "interest|saved|hidden"
    VARCHAR2_300_CHAR title_snapshot
    TIMESTAMP_TZ created_at
    TIMESTAMP_TZ updated_at
  }
  PREP_REQUEST {
    VARCHAR2_64 request_id PK "PRQ-…, 백엔드 멱등 키"
    NUMBER member_id FK
    VARCHAR2_64 opportunity_id
    NUMBER opportunity_revision
    VARCHAR2_30 requested_action
    VARCHAR2_64 task_id "백엔드 응답"
    VARCHAR2_20 state
    VARCHAR2_64 proposal_id
    TIMESTAMP_TZ created_at
    TIMESTAMP_TZ updated_at
  }
  USER_DECISION {
    NUMBER decision_id PK
    NUMBER member_id FK
    VARCHAR2_64 proposal_id
    NUMBER proposal_version
    VARCHAR2_80 proposal_digest
    VARCHAR2_20 scope
    VARCHAR2_10 decision "approve|rework|reject|defer"
    VARCHAR2_120 idempotency_key UK
    VARCHAR2_20 sync_state "pending|sent|acked|failed"
    VARCHAR2_64 backend_decision_id
    TIMESTAMP_TZ decided_at
  }
  DEADLINE_REMINDER {
    NUMBER reminder_id PK
    NUMBER member_id FK
    VARCHAR2_64 opportunity_id
    NUMBER opportunity_revision
    VARCHAR2_64 deadline_id
    DATE deadline_date
    TIMESTAMP_TZ deadline_at "precision=minute일 때만"
    VARCHAR2_10 precision "unknown|month|day|minute"
    VARCHAR2_10 offset_code "D-10|D-3|D-1|D-0"
    TIMESTAMP_TZ remind_at
    VARCHAR2_12 state "scheduled|sent|superseded|cancelled"
    TIMESTAMP_TZ sent_at
  }
  NOTIFICATION {
    NUMBER notification_id PK
    NUMBER member_id FK
    VARCHAR2_200 dedupe_key UK "member+kind+subject+revision"
    VARCHAR2_30 kind "new_match|deadline_changed|needs_review|cancelled|deadline_approaching|proposal_ready"
    VARCHAR2_20 subject_kind
    VARCHAR2_64 subject_id
    NUMBER subject_revision
    VARCHAR2_64 source_event_id "백엔드 eventId"
    VARCHAR2_300_CHAR title
    VARCHAR2_1000_CHAR body
    VARCHAR2_10 channel "inbox|voice|card"
    TIMESTAMP_TZ created_at
    TIMESTAMP_TZ read_at
  }
  EXTENSION {
    VARCHAR2_40 extension_id PK "manifest id"
    VARCHAR2_20 version
    NUMBER schema_version
    VARCHAR2_80 manifest_digest
    CLOB manifest_json
    CHAR_1 enabled "Y|N"
    VARCHAR2_30 health "ok|degraded|failing"
    TIMESTAMP_TZ loaded_at
  }
  MEMBER_EXTENSION {
    NUMBER member_id PK, FK
    VARCHAR2_40 extension_id PK, FK
    CHAR_1 enabled
    VARCHAR2_80 consented_digest "동의한 manifest"
    TIMESTAMP_TZ consented_at
  }
  EVENT_CURSOR {
    VARCHAR2_40 consumer PK "예: backend-events"
    VARCHAR2_200 cursor
    NUMBER last_sequence
    TIMESTAMP_TZ updated_at
  }
  PROCESSED_EVENT {
    VARCHAR2_64 event_id PK "수신 중복 제거"
    TIMESTAMP_TZ processed_at
  }
```

### 2.1 테이블별 설명 [제안]

| 테이블 | 목적 | 핵심 제약·인덱스 | 계약 연결 |
|---|---|---|---|
| `MEMBER_REF` | 백엔드에 회원 번호·로그인 ID 대신 보낼 익명 `userRef` | PK `member_id`, UNIQUE `user_ref`. 탈퇴 시 `revoked_at` 기록 후 백엔드에 삭제 이벤트 전송 | prep request·decision의 `userRef` |
| `MEMBER_CONDITION` | 자격 판정에 필요한 **최소 조건**만(이름·학교명·연락처 없음) | 모든 값 NULL 허용 = `unknown` | prep request `minimalConditions` |
| `OPPORTUNITY_INTEREST` | 관심·저장·숨김 클릭 | UNIQUE `(member_id, opportunity_id)`, INDEX `(member_id, kind, updated_at)` | opportunity `opportunityId`, `revision` |
| `PREP_REQUEST` | 준비 요청 송신 기록과 상태 추적 | PK `request_id`(멱등 키 재사용), INDEX `(member_id, created_at)` | `POST /v1/prep-requests` |
| `USER_DECISION` | 기획안 승인·재작업·거절·보류 클릭 원장 | UNIQUE `idempotency_key`, UNIQUE `(member_id, proposal_id, proposal_version)` — 같은 version에 한 번만 | `POST /v1/decisions` |
| `DEADLINE_REMINDER` | revision 기준 마감 알림 예약. revision이 오르면 이전 예약은 `superseded`, 새 revision으로 다시 계산 | UNIQUE `(member_id, deadline_id, opportunity_revision, offset_code)`, INDEX `(state, remind_at)` (발송 스캔) | opportunity `deadlines[]`, `OpportunityBrief.Kind.DEADLINE_APPROACHING` |
| `NOTIFICATION` 초기안 | 개인 알림함 | 현재 구현의 유일 키는 `(member_id, notice_key)` | §1의 DDL 참조 |
| `EXTENSION` | `jebris/extensions/<id>.json` manifest 적재 결과 | PK `extension_id`, `manifest_digest`로 변경 감지 | ARCHITECTURE §6 manifest |
| `MEMBER_EXTENSION` | 회원별 확장 사용·동의(권한이 바뀐 manifest는 재동의) | PK `(member_id, extension_id)` | manifest `permissions` |
| `EVENT_CURSOR` | 백엔드 이벤트 피드 이어 읽기 위치 | PK `consumer` | `GET /v1/events?after=` |
| `PROCESSED_EVENT` | 웹훅·피드 중복 수신 방지 | PK `event_id`, 30일 후 정리 | 웹훅 `X-CareerOn-Event-Id` |

### 2.2 기존 테이블 변경 [제안]

| 대상 | 변경 | 이유 |
|---|---|---|
| `SCHEDULE` | `source_kind VARCHAR2(20) DEFAULT 'personal'`(`personal|opportunity`), `opportunity_id`, `deadline_id`, `opportunity_revision` 추가(모두 NULL 허용) | 비서가 "마감 일정에 추가"를 할 때 원본 기회와 연결. 개인 일정은 그대로 |
| `SCHEDULE.start_at` | 신규 열 `start_at_tz TIMESTAMP WITH TIME ZONE` 병행 후 이관 | 시간대 명시(현재 시간대 없음) |
| `CHAT_LOG` | `extension_id VARCHAR2(40)` NULL 허용 | 어떤 확장이 답했는지 기록(감사·품질) |
| `CHAT_LOG.intent` | 길이 20 → 40 | `devlog.pr_summary` 같은 확장 intent 수용 |
| `MEMBER` 탈퇴 | CASCADE 유지 + `MEMBER_REF.revoked_at` 기록 후 백엔드에 삭제 요청 이벤트 | 외부에 남은 익명 참조 정리 |

### 2.3 이관·운영 메모 [제안]

- 현재 `02_schema.sql`은 DROP 후 재생성 스크립트이므로, 운영 DB에는 별도 증분 스크립트(`03_opportunity.sql` 등)로 추가한다. 기존 데이터 삭제 금지.
- 새 시퀀스: `seq_interest`, `seq_decision`, `seq_reminder`, `seq_notification`.
- 백엔드 장애 시 `USER_DECISION.sync_state='pending'`으로 남기고 재전송(같은 `idempotency_key`). 결과가 불명확(timeout)하면 조회 후 재전송한다(ARCHITECTURE §8).
