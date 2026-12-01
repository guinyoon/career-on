# 12. 대회 규정 · AI 사용 규정 체크

| 항목 | 내용 |
|---|---|
| 목적 | 참가 자격, 필수 요건, 마감, 제출 형식, AI 사용 규정을 공고 원문과 한 줄씩 대조해 공모전 브리프 승인 근거를 만든다. 불명확하면 제작을 멈춘다 |
| 작성 (R) | D-R004 참가 적격성 담당 (D-R011 출품행정 책임 공동). D-R004는 현재 공석 — 공석이면 실제 승인된 대행자를 적는다 |
| 검토 | D-R001(A), N-R008 AI 보안·D-R002 협의 → J-R006 준법·지식재산 검토관, J-R007 정보보호·AI 통제 감사관 (출처 작성자·검토자와 다른 사람) |
| 단계 | **G-브리프** — 공모전 브리프 `approve`의 checks `officialRequirements`, `eligibility`, `aiRules`, `deadline`, `submissionFormat`을 PASS로 하려면 이 문서가 완성되어야 한다. `audit`에서 재대조 |
| 입력 | 독립 검토(PASS)된 공식 출처(`evidence_source`, checks `provenance`·`usageRights`·`privacy`), 공고 revision, FAQ·첨부 양식 |
| 출력 | 규정 대조표, AI 사용 판정(`productionPolicy.aiUse`), 문의 초안, 브리프 필드 초안 |

> **할루시네이션 가드:** 이 문서의 모든 행은 공고 revision·조항 인용이 있거나 `unknown/확인 필요`다. 작년 공고, 다른 포털 요약, 기억, 관례로 채우지 않는다. AI 규정이 확인되지 않으면 `aiUse`는 `unknown`이고, 코드상 이 경우 제작 단계가 생성되지 않는다(`productionBlocked:true`). 공고가 개정되면 새 revision으로 이 문서 전체를 다시 작성하고 이전 판은 보존한다. ([README §2](README.md))

## 문서 정보

| 프로젝트 ID | 공고 revision | 공식 출처 ID (`officialSourceIds`, 1~5개) | 출처 독립 검토자 | 문서 버전 |
|---|---|---|---|---|
| | | | | v0.1 |

## 1. 규정 대조표 (브리프 checks 대응)

| 항목 | 브리프 check | 공고 원문 인용 (짧게) | 조항/페이지 | 해석 | 상태 (확인 / `unknown/확인 필요` / 충돌) | 확인 담당 |
|---|---|---|---|---|---|---|
| 주제·필수 요건 | `officialRequirements` | | | | | |
| 참가 자격 (학년·나이·지역·팀 구성·중복 응모) | `eligibility` | | | | | |
| AI 사용 규정 | `aiRules` | | | | | |
| 마감 (정확한 KST 시각) | `deadline` | | | | | |
| 제출 형식 (파일·분량·양식·방법) | `submissionFormat` | | | | | |
| 본선·발표·이동 | (`participationNotes`) | | | | | |
| 저작권·결과물 귀속 | — | | | | | |
| 기존 작품·수상작 제한 | — | | | | | |
| 개인정보 제출 범위 | — | | | | | |

## 2. AI 사용 판정

`productionPolicy.aiUse` 값 (코드 enum 그대로 하나 선택):

| 값 | 의미 | 결과 |
|---|---|---|
| `application_allowed` | 공고가 AI 사용을 허용 | 제작 단계 생성 |
| `application_allowed_with_limits` | 조건부 허용 (표기·범위 제한) | 제작 단계 생성, 제한을 `notes`에 기록 |
| `unknown` | 공고에 없음 또는 모호 | **제작 차단** — 문의 후 새 revision 필요 |
| `application_prohibited` | 금지 | **제작 차단** |

AI 사용 세부 (허용·조건부일 때):

| 항목 | 공고 근거 | 우리 계획 | 표기·증빙 방법 |
|---|---|---|---|
| 코드 생성 | | | 커밋 `AI-Assisted` ([08](08-git-conventions.md)) |
| 글·기획 작성 | | | |
| 이미지·영상·음성 생성 | | | |
| 데이터 분석 | | | |
| 출품물 내 AI 기능 탑재 | | | |
| 표기 의무 (출처·사용 내역서) | | | |

`deferredOutputs`: 규정상 지금 만들 수 없는 산출물 종류 (`document`, `prototype`, `presentation`, `video`, `design`, `data` 중, `outputs`와 겹치지 않게).

## 3. 문의 초안 (`unknown/확인 필요` 항목)

| 문의 ID | 항목 | 질문 (예/아니오로 답할 수 있게) | 보낼 곳 (공고 기재 연락처) | 상태 |
|---|---|---|---|---|
| Q-01 | | | | 초안 (발송은 창립자 승인 후) |

주최기관 연락은 외부 행위이므로 창립자 승인 전 발송하지 않는다.

## 4. 브리프 필드 초안

```json
{
  "projectVersion": 1,
  "officialSourceIds": [],
  "deadlineKst": "YYYY-MM-DDTHH:MM+09:00",
  "eligibility": "",
  "aiRules": "",
  "submissionFormat": "",
  "requirements": "",
  "outputs": [],
  "participationNotes": "",
  "productionPolicy": {"aiUse": "unknown", "deferredOutputs": [], "notes": ""}
}
```

---

## 예시 (가상 — 실제 대회 아님)

> 「2027 가상 청소년 환경 해커톤」, 공고 revision `OPP-EX-0001@r3`, 출처 `SRC-EX-01`.

| 항목 | check | 공고 원문 인용 | 조항 | 해석 | 상태 | 담당 |
|---|---|---|---|---|---|---|
| 참가 자격 | `eligibility` | "전국 고등학생 2~4인 팀" | r3 §1 | 고교생만, 팀 2~4인 | 확인 | D-R004(대행 D-R011) |
| AI 사용 | `aiRules` | "생성형 AI 활용 가능. 활용 내역을 별지 3에 기재" | r3 §9 | 조건부 허용, 내역 제출 의무 | 확인 → `application_allowed_with_limits` | J-R007 |
| 마감 | `deadline` | "2027. 3. 31.(수) 18:00까지" | r3 §3 | `2027-03-31T18:00+09:00` | 확인 | D-R011 |
| 제출 형식 | `submissionFormat` | "결과보고서(PDF, 10쪽 이내) 및 시연 가능한 결과물" | r3 §5 | 보고서 확인, 결과물 형태 모호 | `unknown/확인 필요` (배포 링크 필수 여부) | D-R004 |
| 저작권 | — | (기재 없음) | — | — | `unknown/확인 필요` | J-R006 |

문의 Q-01: "시연 가능한 결과물로 녹화 영상만 제출해도 됩니까? (예/아니오)" — 초안, 미발송.

## 좋은 작성 기준

- [ ] 모든 행에 공고 원문 인용과 조항이 있거나 `unknown/확인 필요`다. 빈칸 없음.
- [ ] 인용과 해석을 분리한다. 해석이 갈리면 "충돌"로 표시하고 문의한다.
- [ ] `aiUse`는 코드 enum 값 4개 중 하나이며, 근거 없는 `application_allowed`는 없다.
- [ ] 마감은 `YYYY-MM-DDTHH:MM+09:00` 형식의 정확한 시각이다. 시각이 없으면 `unknown/확인 필요`.
- [ ] 출처 작성자·출처 검토자·브리프 승인자가 서로 다르다 (코드가 강제).
- [ ] 공고 revision이 바뀌면 전체 재작성, 이전 판 보존, 영향받는 01·10·11·14 갱신.

## 증거 링크

| 종류 | 기록 |
|---|---|
| 공고 revision | `opportunityId@revision`, 원문 캡처 digest, 접근 시각 |
| 출처 검토 | `evidence_source` ID, 검토자, checks(provenance·usageRights·privacy) |
| 브리프 | 브리프 digest, 승인 기록 |
| 문의 | 문의 초안 ID, 창립자 승인, 회신 기록 |
