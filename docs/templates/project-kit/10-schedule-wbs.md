# 10. 일정 (마감 역산 WBS)

| 항목 | 내용 |
|---|---|
| 목적 | 확정된 공식 마감에서 거꾸로 계산해 작업·선행 관계·임계 경로·버퍼를 정하고, 늦어질 때 무엇을 뺄지 미리 정한다 |
| 작성 (R) | B-R006 PMO·운영조정 책임자 |
| 검토 | B-R001(A), D-R011 출품행정 책임·각 단계 담당 협의 → J-R002 운영·행정 감사관 |
| 단계 | G-브리프에서 마감 확정 → `plan` 게이트 전 WBS 완성 → 매주 갱신 |
| 입력 | 공모전 브리프 `deadlineKst` (정확한 KST 시각, 예 `2027-03-31T23:59+09:00`), 공고 revision의 중간 일정(예선·서류 발표·본선), [01 요구사항](01-requirements.md), 팀원 가용 시간 |
| 출력 | 마일스톤 표, WBS 표, 임계 경로, `schedule-analysis` 입력 JSON |
| 도구 | `src/schedule-analysis.mjs` `analyzeSchedule()` — 입력 `{"tasks":[{"id","durationMinutes","predecessors"}]}`, 작업 1~24개, 분 단위. 결과는 `calendarModeled:false`, `resourceCapacityModeled:false`, `actualDurationVerified:false` → 달력·인원 보정은 이 문서에서 수동으로 한다 |

> **할루시네이션 가드:** 마감과 중간 일정은 공고 revision·조항의 값만 쓴다. 코드도 "exact confirmed KST deadline"이 없으면 브리프를 거부한다. 시각·시간대가 공고에 없으면(예: 날짜만 있고 시각 없음) `unknown/확인 필요` — 가장 이른 시각(당일 00:00)을 내부 마감으로 가정하고 표시한다. 작업 시간은 "추정"이며 실측과 구분한다. ([README §2](README.md))

## 문서 정보

| 프로젝트 ID | 공고 revision | 공식 마감 (KST) | 내부 마감 (KST) | 버퍼 | 문서 버전 |
|---|---|---|---|---|---|
| | | | | | v0.1 |

## 1. 마일스톤 (역산)

| 마일스톤 | 날짜 (KST) | 근거 (공고 revision·조항 / 내부) | 연결 게이트 |
|---|---|---|---|
| 공식 제출 마감 | | 공고 | — |
| 내부 제출 마감 (창립자 승인 포함) | | 내부 = 공식 − 버퍼 | `package` |
| 독립 검수 완료 | | 내부 | `audit` |
| 산출물 완성 | | 내부 | `output-*` / 개발 `integration` |
| 기획 승인·release | | 내부 | `plan` |
| 조사 완료 | | 내부 | `research` |

## 2. WBS

| WBS ID | 작업 | 담당 role | 추정 (분) | 선행 | 시작 | 끝 | 달력 보정 (휴일·시험·수업) | 관련 REQ | 상태 |
|---|---|---|---|---|---|---|---|---|---|
| W01 | | | | | | | | | |

## 3. schedule-analysis 입력

```json
{"tasks":[
  {"id":"W01","durationMinutes":0,"predecessors":[]}
]}
```

결과 기록: 임계 경로 `oneCriticalPath`, 총 추정 `estimatedDurationMinutes`, 직렬 합계 `serialWorkMinutes`. (분석 실행 여부·날짜를 적는다. 실행 안 했으면 "미실행".)

## 4. 늦어질 때의 범위 조정 순서

1. Could 요구사항 제외
2. Should 요구사항 축소 (01 대체 방안 사용)
3. Must는 제외하지 않는다 — Must가 위험하면 즉시 B-R001·창립자 보고

---

## 예시 (가상 — 실제 대회 아님)

> 「2027 가상 청소년 환경 해커톤」, 공고 revision `OPP-EX-0001@r3`. 공식 마감 `2027-03-31T18:00+09:00` (공고 r3 §3, 가상).

| 마일스톤 | 날짜 | 근거 | 게이트 |
|---|---|---|---|
| 공식 제출 마감 | 03-31 18:00 | 공고 r3 §3 | — |
| 내부 제출 마감 | 03-29 18:00 | 버퍼 48시간 | `package` |
| 독립 검수 완료 | 03-27 | 내부 | `audit` |
| 본선 발표일 | `unknown/확인 필요` | 공고 r3 §8 "추후 안내" | — |

| WBS ID | 작업 | 담당 | 추정 | 선행 | 달력 보정 | REQ |
|---|---|---|---|---|---|---|
| W01 | 조사 | C-R004 | 600 | — | 03-02 개학 | — |
| W02 | 기획·요구사항 | D-R008 | 480 | W01 | | 전체 |
| W03 | 화면 설계 | G-R004 | 360 | W02 | | REQ-001~004 |
| W04 | API·ERD | H-R003 | 300 | W02 | | REQ-001~004 |
| W05 | 프론트 구현 | H-R005 | 1200 | W03, W04 | 중간고사 주 −50% | |
| W06 | 백엔드 구현 | H-R008 | 1200 | W04 | | |
| W07 | 통합 테스트 | H-R018 | 360 | W05, W06 | | |
| W08 | 독립 검수 | J-R005 | 240 | W07 | | |
| W09 | 제출 패키지 | D-R012 | 180 | W08 | | |

```json
{"tasks":[
 {"id":"W01","durationMinutes":600,"predecessors":[]},
 {"id":"W02","durationMinutes":480,"predecessors":["W01"]},
 {"id":"W03","durationMinutes":360,"predecessors":["W02"]},
 {"id":"W04","durationMinutes":300,"predecessors":["W02"]},
 {"id":"W05","durationMinutes":1200,"predecessors":["W03","W04"]},
 {"id":"W06","durationMinutes":1200,"predecessors":["W04"]},
 {"id":"W07","durationMinutes":360,"predecessors":["W05","W06"]},
 {"id":"W08","durationMinutes":240,"predecessors":["W07"]},
 {"id":"W09","durationMinutes":180,"predecessors":["W08"]}
]}
```

결과 (킷 작성 시 2026-12-01 로컬에서 `analyzeSchedule()`로 실제 실행): `estimatedDurationMinutes` 3420, `serialWorkMinutes` 4920, `oneCriticalPath` W01 → W02 → W03 → W05 → W07 → W08 → W09. W04·W06은 여유(slack)가 있다. 이 값은 추정 입력에 대한 계산일 뿐 실측이 아니다.

## 좋은 작성 기준

- [ ] 공식 마감은 정확한 KST 시각과 공고 revision 근거가 있다. 시각이 없으면 `unknown/확인 필요` + 보수적 가정.
- [ ] 내부 마감 = 공식 마감 − 버퍼이며, 창립자 제출 승인 시간이 포함된다.
- [ ] 모든 작업에 담당 role과 선행 관계가 있고 순환이 없다 (analyzeSchedule는 순환이면 실패).
- [ ] 추정과 실측을 구분한다. 지난 작업은 실제 소요를 따로 적는다.
- [ ] 달력(시험·수업·휴일)과 인원 제약을 수동 보정 열에 반영한다.
- [ ] 범위 조정 순서가 미리 합의되어 있다.

## 증거 링크

| 종류 | 기록 |
|---|---|
| 공고 revision | 마감·중간 일정 조항 |
| 작업 원장 | 공모전 단계 작업 ID (`CST-…`), 개발 단계 작업 ID (`DEV-…`) |
| 분석 결과 | analyzeSchedule 출력 저장 경로·digest |
| GitHub | 마일스톤/프로젝트 보드 URL |
