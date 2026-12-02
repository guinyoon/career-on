# 제안: candidate v1 선택 필드 (모집 기간, 참가 대상, 주최, 분야)

Status: **proposal — 미승인, 스키마 변경 없음**
Date: 2026-12-02
Task: P1-D2 (작성), 구현은 별도 계약 태스크
Related: ADR-015, `contracts/v1/candidate.schema.json`, `apps/discord/src/services/opportunity-candidates.ts`

## 문제

ledger 모드(P1-D2)의 Discord 카드에는 기간, 참가 대상, 주최, 분야가 "정보없음"으로 나온다. 수집기는 이 값을 알고 있다(`Contest.period`, `target`, `host`, `field`). 하지만 v1 candidate 계약에 해당 필드가 없어서 원장에 기록되지 않는다. 그 결과 두 가지가 생긴다.

- 참가대상별 피드(`matchesStrictContestAudience`)는 대상 문자열이 없어서 ledger 모드에서 고등학생·대학생 채널로 거의 아무것도 보내지 못한다.
- 마감 알림(D-10)은 기간 문자열이 없어서 동작하지 않는다.

## 제안

ADR-015 규칙에 따라 **같은 v1 안에 선택 필드로 추가**한다. 필수화, 의미 변경, 삭제는 하지 않으므로 v2는 필요 없다. 모든 필드는 생략할 수 있고, `null`은 "수집기가 확인하지 못함"을 뜻한다. 빈 문자열과 추측값은 금지한다.

`candidates[]` 항목에 추가할 필드:

| 필드 | 타입 | 의미 | 근거·원문 보존 |
|---|---|---|---|
| `periodText` | `text` \| `null` | 출처에 적힌 모집 기간 원문(예: `"2026.12.01 ~ 2026.12.20"`) | 원문 그대로. 해석하지 않는다 |
| `applicationDeadline` | `{date, datetime, timezone, precision}` \| `null` | 원문에서 기계적으로 읽은 마감 | API.md §2.1.2 날짜 정밀도 규칙. 날짜만 있으면 `precision:"date"`, `datetime:null`, `timezone:"Asia/Seoul"`. 읽지 못하면 `null` |
| `eligibilityText` | `text` \| `null` | 참가 대상 원문(예: `"고등학생, 대학생"`) | 원문. 대상 분류는 소비자(봇)나 검증 단계가 한다 |
| `organizerName` | `text` \| `null` | 주최 기관명 원문 | 개인 이름이 아니라 기관명만. 개인정보 검사기에서 `organizername`은 금지 키가 아니다 |
| `topics` | `text[]` (최대 10) \| `null` | 출처의 분야·카테고리 태그(예: `["IT", "소프트웨어"]`) | 원문 태그. 정규화된 category는 opportunity 단계 몫이다 |

설계 메모:

- **원문과 해석을 분리한다.** 후보는 "관찰"이다. `periodText`와 `eligibilityText`는 원문이고, 해석한 값은 `applicationDeadline` 하나만 둔다. 이 값도 정밀도를 함께 적는다. 확정 판정은 opportunity 검증(별도 revision)에서 한다.
- **이름 충돌을 피한다.** `name`, `school`, `profile` 같은 키는 `/v1` 개인정보 검사기가 거부한다(`src/api-v1/personal-data.mjs`). 그래서 `organizerName`, `eligibilityText`처럼 금지 목록에 없는 이름을 쓴다. 구현 태스크는 이 이름들이 검사기를 통과하는지 테스트로 확인해야 한다.
- **멱등성.** 선택 필드도 canonical JSON digest에 들어간다. 같은 `batchId`로 새 필드를 덧붙여 다시 보내면 409다. 생산자는 새 필드를 보내기 시작할 때 새 수집 실행(새 `batchId`)으로 보내면 된다. 기존 원장 행은 바뀌지 않는다.
- **저장.** 원장은 후보 JSON을 그대로 저장한다(`candidate_observation.candidate`). 따라서 스키마 V15는 필요 없다. `exportView()`와 `GET /v1/candidates/ledger`는 저장된 필드를 그대로 내보낸다.

## 변경 순서 (ADR-015)

1. 계약 PR: `candidate.schema.json`에 선택 필드를 추가한다. fixture도 추가한다. 정상 fixture는 모든 선택 필드를 채운 것과 전부 `null`인 것 두 가지다. 비정상 fixture는 빈 문자열, `topics` 11개, `precision:"date"`인데 `datetime`이 있는 경우다.
2. 소비자 테스트: 백엔드 `validateContract`, 봇의 `parseCandidateLedgerExport`/`ledgerFeedListings`. 봇은 모르는 필드를 무시하고, 아는 필드만 카드에 쓴다(`period ← periodText`, `target ← eligibilityText`, `host ← organizerName`, `field ← topics.join`).
3. 생산자: `toCandidateContractBatches`가 수집기 값을 채운다. 값이 없으면 `null`로 둔다.
4. 이전 생산자(필드 없음)는 계속 유효하다. 종료 공지는 필요 없다.

## 열린 질문 (창업자 판단 필요)

- `applicationDeadline`을 후보 단계에서 기계적으로 읽어도 되는가, 아니면 원문만 두고 opportunity 검증에서만 해석하는가. 제안은 "정밀도와 함께 읽되, 카드에는 원문을 우선 표시"이다.
- 참가대상 채널 분류를 후보 단계(봇)에서 원문으로 할지, opportunity의 정규화된 대상으로 바꿀지. P1-F 이후에는 후자가 맞다.

## 검증 계획

- 계약 fixture 테스트(백엔드·봇 공통). 개인정보 검사기 통과 테스트. 원장 왕복 테스트: POST → GET `/v1/candidates/ledger` → 카드 필드.
- ledger 모드 참가대상 피드: 대상이 있는 후보가 해당 채널로 가고, `null`인 후보는 strict 매칭에서 제외되는지 확인한다.

## 롤백

선택 필드이므로 생산자가 보내지 않으면 이전과 같다. 스키마에서 필드를 제거하는 것은 v1 안에서 할 수 없으므로(삭제는 v2), 추가 전에 위 열린 질문을 먼저 정한다.
