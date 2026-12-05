# 서비스 간 계약 v1

[ADR-015](../../docs/architecture/ADR-015-contract-versioning.md)와 [API 명세](../../docs/program/API.md)를 적용한 JSON Schema Draft 2020-12 계약이다. 각 스키마에 `schemaVersion: 1`을 둔다. `common.schema.json`은 공유 정의이며, 소비자는 상대 참조(`./common.schema.json#/$defs/...`)를 로컬 파일에 연결한다. 날짜·시각·URI는 format 검사를 활성화한다.

`npm run verify`는 `test/contracts-fixtures.test.mjs`에서 계약 디렉터리 구조와 정상·비정상 fixture를 함께 검증한다. `src/contract-validate.mjs`는 현재 v1에서 쓰는 JSON Schema 기능과 로컬 참조, 날짜·시각·웹 URI를 Node 기본 모듈로 검사한다. 스키마에서 새 기능을 쓰면 검증기와 테스트도 함께 갱신한다. 응답 소비자의 필드 추출과 서비스 상태에 따른 규칙은 각 소비자와 서비스가 검사한다.

## 1. 계약과 생산자·소비자

방향은 [ARCHITECTURE §3](../../docs/program/ARCHITECTURE.md#3-인터페이스-계약)을 따른다. "백엔드"는 통합 백엔드(구인윤 + 이설 기능)다.

| 계약 | 검증 단위 | 생산자 | 소비자 | 엔드포인트 (API.md 2부) |
|---|---|---|---|---|
| `candidate` | 수집 배치 요청 한 건 | 수집기: 통합 후 내부 수집기(함수 호출), 외부 수집 plugins(HTTP) | backend(후보 원장) | POST `/v1/candidates/batches` |
| `opportunity` | 기회 스냅샷 한 건 또는 tombstone | backend | jebris, apps/discord, plugins | GET `/v1/opportunities[/{id}]` |
| `prep-request` | 준비 요청 한 건 | jebris | backend | POST `/v1/prep-requests` |
| `proposal` | 버전과 digest로 고정한 기획안 한 건 | backend | jebris | GET `/v1/proposals/{id}` |
| `decision` | 기획안 버전에 대한 결정 한 건 | jebris | backend | POST `/v1/decisions` |
| `event` | 이벤트 피드·웹훅 항목 한 건 | backend (outbox) | jebris, apps/discord, plugins | GET `/v1/events`, 웹훅 본문 |
| `activity` | GitHub·Figma 활동 수집 요청 한 건 | plugins(GitHub Action, Figma 플러그인), apps/discord(웹훅 중계) | backend | POST `/v1/activity` |
| `extension-manifest` | 제브리스 확장 선언 한 건 | 확장 제공자: backend(`/v1/ext/{id}`), plugins | jebris(확장 라우터) | GET `/v1/extensions[/{id}/manifest]` |

목록 응답의 봉투(`items`, `nextCursor`, `hasMore`)와 오류 봉투는 계약 파일에 넣지 않았다. 스키마는 항목 한 건을 검증한다.

## 2. 호환성 정책 (ADR-015)

- 모든 메시지 최상위에 정수 `schemaVersion`이 있다. 현재 값은 `1`이다. 모르는 major는 422 `unsupported_schema_version`으로 거부한다.
- 같은 버전에서 허용: **선택 필드 추가**. 새 enum 값은 소비자가 `unknown`으로 처리할 수 있을 때만 추가한다 (API.md §2.1.9).
- 새 메이저 버전(`contracts/v2/`)이 필요한 변경: 필드 삭제, 의미 변경, 선택 필드의 필수화.
- 쓰기 요청은 모르는 필드를 거부한다(`additionalProperties: false`, 400 `unknown_field`). 응답 소비자는 자신이 아는 필드만 추려 검사하고, 모르는 필드는 저장하거나 전달하지 않는다.
- 변경 순서: ① 스키마·fixture PR → ② 모든 소비자 계약 테스트 갱신 → ③ 생산자 변경 → ④ 구버전 지원 종료 공지(최소 1개 릴리스 유지; `/v1` 경로는 최소 90일 병행, API.md §2.1.9).
- `contracts/`는 직렬 파일이다(WORKFLOW §3). 한 번에 한 작업만 고친다.

## 3. 필드 규칙

| 규칙 | 내용 | 정의 위치 |
|---|---|---|
| 이름 | JSON 필드는 `camelCase`, enum 값은 `snake_case` 소문자 | API.md §2.1.1 |
| 시점 | ISO-8601 + 오프셋 필수. 오프셋 없는 값은 거부 | `common#/$defs/timestamp` |
| 날짜만 있는 값 | `YYYY-MM-DD` + `precision: "date"`, `datetime: null`. 자정 시각으로 바꾸지 않는다 | `common#/$defs/date`, opportunity 마감 |
| 시간대 | 기준 시간대는 `Asia/Seoul`. 마감의 `timezone`은 이 값만 허용한다 | opportunity 마감 |
| 미확인 값 | 값은 `null`, 판정은 `"unknown"`. 빈 문자열이나 추측값을 넣지 않는다 | opportunity 자격·마감, activity `aiAssisted` |
| 파생 값 | D-day, 남은 일수 같은 값은 데이터가 아니다. 소비자가 주입된 clock으로 계산한다 | 마감에 `dDay` 등은 `additionalProperties`로 거부 |
| 사용자 참조 | `userRef`는 불투명 식별자(`usr_` + 영숫자·`_`·`-`)다. 이름·이메일·학교명 같은 개인정보는 어떤 계약에도 넣지 않는다 | `common#/$defs/userRef` |
| 식별자 | 불변이다. 정정은 새 `revision`(기회) 또는 새 `version`(기획안)으로 한다 | `common#/$defs/id`, `revision` |
| 멱등 | 쓰기는 `idempotencyKey`, `batchId`, `requestId`, `activityId` 중 계약에 정해진 키를 가진다. 같은 키 + 다른 payload digest는 409 `idempotency_conflict` | API.md §2.1.6 |
| digest | `sha256:` + 소문자 hex 64자 | `common#/$defs/digest` |

교차 필드 규칙 중 JSON Schema로 표현하지 못하는 것은 서비스 경계에서 검사한다.
- 같은 `batchId`에 다른 정규화 본문 digest가 오면 409다. 두 입력은 각각 스키마를 통과한다.
- `precision: "minute"`이면 `datetime`을 서울 시간으로 바꾼 날짜가 `date`와 같아야 한다.
- 기회 revision 순서, 승인 `digest`와 해당 기획안 version의 일치, 자격과 증빙의 관계.

마감은 학교 추천(`school_nomination`), 학생 접수(`application`), 본선(`final_round`)을 별도 항목으로 보존한다. 월까지만 확인된 날짜는 `date: null`, `precision: "unknown"`으로 두고 원문 증빙을 참조한다. 상충하는 날짜는 `state: "conflict"`와 서로 다른 증빙 참조 2개 이상으로 전달한다.

선택 필드 `changedAtRevision`을 제공할 때는 날짜가 바뀐 revision을 기록하고, 다른 필드만 바뀐 revision에서는 같은 값을 유지한다. A→B→A에서 두 번째 A는 새 revision을 가진다. 필드가 없으면 소비자가 revision 이력에서 마감별 변경을 추적한다.

준비 요청의 `minimalConditions`에는 학교 단계와 팀 규모만 담는다. 확인되지 않은 조건 키는 생략한다. 이벤트 payload는 상세 리소스를 다시 조회할 최소 정보만 담는다. 자유 텍스트에 섞인 개인정보는 생산자가 전송 전에 제거한다.

## 4. fixture

- 위치: `fixtures/valid/<contract>/*.json`, `fixtures/invalid/<contract>/*.json`. 폴더 이름은 스키마 파일 이름(`<contract>.schema.json`)과 같다. 모두 합성 데이터다.
- invalid fixture는 파일 이름에 거부 이유를 적고, 가능하면 이유 하나만 담는다.
- `fixtures/scenarios.json`은 valid 입력을 순서대로 적용했을 때 서비스가 내야 하는 결과(`created`, `replayed`, `idempotency_conflict` 409, `deadline_changed`, `tombstone`)를 담는다.

| 시나리오 | fixture |
|---|---|
| revision 쌍 (같은 `opportunityId`, revision 1 → 2, 마감 변경) | `valid/opportunity/revision-1.json`, `valid/opportunity/revision-2-deadline-changed.json` |
| 배치 충돌 (같은 `batchId`, 다른 payload) | `valid/candidate/batch.json`, `valid/candidate/batch-collision-same-id-different-payload.json` |
| 날짜만 있는 마감과 시각이 있는 마감 | `valid/opportunity/date-only-and-datetime-deadlines.json` |
| 미확인 자격 (`value: null`, `verification: "unknown"`) | `valid/opportunity/revision-1.json` |
| 미확인 자격에 추측값 | `invalid/opportunity/unknown-eligibility-with-guessed-value.json` |
| 마감에 D-day 필드 | `invalid/opportunity/deadline-with-d-day.json` |
| 오프셋 없는 시각 | `invalid/opportunity/datetime-without-offset.json` |
| `displayName` 없는 manifest | `invalid/extension-manifest/missing-display-name.json` |
| 이름·이메일이 들어간 결정 | `invalid/decision/personal-fields.json` |
| 이메일을 `userRef`로 쓴 결정 | `invalid/decision/user-ref-is-email.json` |

## 5. 새 버전을 추가하는 방법

1. 같은 버전 안의 변경(선택 필드 추가)인지 먼저 판단한다. 삭제·의미 변경·필수화라면 새 메이저다.
2. `contracts/v1/`을 `contracts/v2/`로 복사하고, 바뀌는 스키마의 `$id` 경로와 `schemaVersion` 상수를 `2`로 바꾼다. `v1`은 지우지 않는다.
3. 바뀐 규칙마다 valid fixture와 invalid fixture를 추가한다. 구조 테스트가 `v2`도 검사하도록 갱신한다.
4. 위 §2의 순서대로 소비자 계약 테스트(jebris JUnit, apps/discord, backend node test) → 생산자 → 구버전 종료 공지를 진행한다. 필요하면 ADR을 추가한다.
5. API.md의 해당 엔드포인트와 버전 정책을 함께 고친다.

## 6. 미정 (문서에 근거가 없어 스키마에서 임시로 정한 값)

아래는 ADR·ARCHITECTURE·API.md가 정하지 않은 부분이다. 지금 스키마는 보수적으로(좁게) 정했고, 확정 전까지 바뀔 수 있다. 넓히는 변경은 같은 버전에서 할 수 있지만 좁히는 변경은 새 버전이 필요하므로 먼저 좁게 두었다.

- 미정: `$id`의 호스트. 지금은 해석되지 않는 자리표시자 `https://schemas.careeron.invalid/contracts/v1/...`다.
- 미정: `userRef`의 정확한 형식. API.md는 예 `usr_<hash>`만 준다. 지금 패턴은 `^usr_[A-Za-z0-9_-]{4,76}$`다. 발급 방식(해시 원천)은 제브리스 쪽 결정이다.
- 미정: 일반 식별자 패턴(`common#/$defs/id`, 최대 160자)과 `category`·`revisionReason`·마감 `type`의 값 목록. 지금은 자유 `snake_case` 문자열이다.
- 미정: 자격 `verification`의 세 번째 값 `conflicted`, 마감 `state`의 `unknown`·`conflict`. 문서에는 `verified`·`unknown`·`confirmed`만 예로 나온다.
- 미정: 월 단위 정밀도. 원래 API.md 초안의 `precision` 값(`unknown|month|day|minute`)은 ADR-015의 `"date"`와 맞지 않아 `unknown|date|minute`로 맞췄다. 월만 확인된 값을 별도 값으로 둘지 정하지 않았다.
- 미정: 결정의 `scope` 값. API.md 예시는 `development` 하나뿐이라 지금은 상수다.
- 미정: 준비 요청의 `requestedAction`(지금 `draft_proposal`만)과 `minimalConditions.schoolLevel` 값 목록.
- 미정: manifest `ai.use` 값(지금 `none|summary_only`), `outputs` 값(지금 `voice|card`; ARCHITECTURE §6 그림에는 "알림함" 출력도 있다), `timeoutMs` 상한(지금 3000), `endpoint` 형식(`https://` 또는 `${CAREERON_API}/...`), `permissions` 패턴.
- 미정: 이벤트 `type` 목록을 닫을지. 지금은 API.md §2.2.3의 예 10개만 허용하고, 타입별 payload는 최소 필드로 제한했다.
- 미정: 활동 기록의 `actorRef` 형식과 Figma 항목에서 허용할 `kind`(지금 `design_version|comment`).
- 미정: 웹훅 서명 secret 전달 방식 (API.md §2.2.4에 이미 [미정]).

## W-3 명령 카탈로그와 I/O 검증

[명령 카탈로그](commands/README.md)는 이름·입력·결과·scope·확인·서비스/인증 경계를 한 곳에 정의한다. `commands/surfaces.json`은 현재 MCP/CLI/devlog 설명과 후속 입구용 전체 registry를 생성하며, 실행 권한을 만들지 않는다.

`command-io.schema.json`은 `{schemaVersion:1, command, direction, value}` 봉투로 준비·기획안 목록/조회/결정·스크럼 초안·회사 현황·예정 Studio 초안의 입력과 결과를 검증한다. `commands/fixtures/io.json` 및 표준 valid/invalid command-io fixture는 합성 데이터다. 로컬 `$ref`는 존재하는 허용 계약 문서 전체 또는 `$defs`만 참조하며 원격 URL·상위 경로 참조를 허용하지 않는다. Studio의 구체 draft 계약은 PS-I1용 제안이며 planned/adapterReady=false다.

## Portfolio boundary (PS-I1)

`portfolio-evidence` and `portfolio-experience-candidate` are minimal private inbound metadata, never a claim of fact, authorship or publication permission. The receiver binds a locally authenticated owner and rechecks project/actor grants in its adapter. No owner mapping, source archive, personal identity, credentials or file paths travel through these contracts. Candidates remain draft/unknown and evidence private/unreviewed. `portfolio-tool` uses the /v1 `schemaVersion/correlationId/error{code,message,retryable}` error envelope and an explicit private result envelope. Writer schemas reject unknown fields. A service must separately project result data, enforce scope/owner/revision, and require Idempotency-Key for mutations (same key/different digest=409). Credentials are separate from Career-on service tokens. Catalog portfolio commands remain planned with no adapter enabled. Synthetic fixtures validate schema only, not live integration.

PS-I2/PS-I4 implement the private inbound contracts with synthetic tests. Evidence export retains actor-scoped activity provenance only; declarations are not verified AI ratios. Completion events contain only opaque IDs/revision and schemaVersion payload, are published from the existing completion transaction, and are read from a project-granted feed rather than the global EventLog. Studio stores local private mappings and candidates with role/result unknown. No runtime token or external writer is enabled.
