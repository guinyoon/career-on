# 03. 공모전 및 두 봇 협업 상세 설계

## 목표와 기존 구현
기존 apps/discord의 contest-feed, contest-research-outbox, project-workflow, project-workflow-planning, role-task ledger, Gmail intake/outbox를 재사용한다. 2026-12-15 기록에서 두 봇 프로세스 가동, 구조화된 검토 코드, Playwright 합성 폼 PoC는 확인됐으나 최신 공고→독립 기획→동일 최종본→실제 접수 E2E는 미검증이다. 링커리어 HTTP 500, 위비티 네트워크 실패 등 출처 장애는 수집 품질과 별개로 격리한다. 신규 공고가 없다는 것과 조회 실패를 구분한다.

## 단계 및 산출물 계약
| 단계 | 작업 | 저장되는 결과 | 통과 기준 |
|---|---|---|---|
| C0 발견 | 설정된 공식/허용 수집처 및 Gmail, 수동 URL | source observation, candidate id | 중복/개정 구분, 출처 상태 |
| C1 공식 검증 | 원문/정정/Q&A/신청 화면/자격/마감/AI 허용 조건 | opportunity revision, requirement dossier | 공식 출처와 적용 시점, 미확인 표시, 자격·마감 검증 |
| C2 독립 조사 | 각 봇 별도 세션에서 기관·사용자·데이터·대안·반증 조사 | research-A/B.md + claim/evidence JSON | 독립 근거·한계·미확인, 상대 안 미열람 |
| C3 독립 기획 | 각각 3개 이상 상이한 해결 원리(기존/비AI 포함), 비교·선택 | candidate matrix, plan-A/B.md | 후보 탈락 이유, 실제 수요/운영/실현성 |
| C4 상호 검토 | 강점, 구체적 결함, 반박, 대안, 수정·재검수 | finding ledger, revision history | 근거·실질 개선, 미해결 blocker 0 |
| C5 통합 | 장점 및 검증 근거로 최종 기획 통합, 두 역할 별도 최종 평가 | final-plan.md, decision-log, manifest | 동일 revision/digest 양측 승인, 공식 기준·형식 준수 |
| C6 산출물 | 실제 요구 형식에 맞춰 제작(문서/디자인/코드 등) | package manifest, files, QA report | 요구사항별 실제 파일 검사, 구현/가정 구분 |
| C7 제출 준비 | 웹폼·첨부 매핑·되읽기·사람 최종 검토 | form mapping, preview digest | 공식 양식 조건, 안전/개인정보·필수 항목 검증 |
| C8 접수/회고 | 별도 승인된 제출 또는 사람 직접 제출, 접수증/결과 | receipt, result, retrospective | 공식 증빙 또는 명시적인 사용자 신고, UNKNOWN 구분 |

계획 승인과 최종 산출물 승인, 실제 제출 승인은 서로 다른 행동이다. 기획 시작이 곧 개발/제출 승인이 아니다. 필요시 단계 C6에서 디자인/개발 엔진을 사용하고 동일 프로젝트 ID를 유지한다.

## Dossier/Plan 저장 예제 (합성)
```json
{"schemaVersion":1,"opportunityId":"opp-example","revision":1,"officialUrl":"https://example.invalid/contest","deadline":{"value":null,"timezone":"Asia/Seoul","precision":"unknown","status":"unknown","evidenceRefs":[]},"eligibility":{"status":"unknown","evidenceRefs":[]},"criteria":[],"submissionFields":[],"aiUsagePolicy":{"status":"unknown","evidenceRefs":[]},"sources":[],"verificationStatus":"needs_review"}
```
실제 schema는 기존 candidate/opportunity/contest 계약과 비교 후 추가. 기존 필드가 없을 때만 호환 확장.
기획서는 Markdown, 구조화 평가/후보/근거는 JSON, 원본 양식은 sha256 blob. Plan manifest: planId, revision, opportunityRevision, role, candidateRefs, findings, evidenceRefs, markdownArtifactRef, deliverableRequirements, assumptions, digest. 보이지 않는 출처를 URL만 추정해 채우지 않는다. 
최종 파일 목차: 1줄 가치, 공식 적합성, 문제와 근거, 이해관계자/욕구, 대안과 차별성, 이용 시나리오, 기술/데이터, 운영/비용/사업성, 위험 및 반증, MVP·실증·KPI, 제출물·참고 근거. 공모전 공식 양식은 이 목차보다 우선하며 누락/분량을 검사한다.

## 두 봇 협업
이설: 수집·workflow coordinator 및 독립 역할 worker. 구인윤: 별도 Discord 앱/계정·별도 역할 worker. 둘 모두 조사·기획·실행·검수 능력을 갖는다. 한쪽이 다른 쪽의 답을 그대로 받아 쓰거나 대신 발언하지 않는다. 
1. 최초 baseline 평가는 각각 독립 기준표/근거. 상대 안을 보기 전 자기 계획 고정.
2. 상호 리뷰는 점수 경쟁이 아니라 실질적인 문제 발견. 사용자/심사위원/운영자/행정/기술/사업 관점. 강점 흡수, 반증, 대안 탐색.
3. Finding은 ID, reviewer, target artifact/revision/section, severity(blocking|required|optional), criterion, perspective, issue, cause, impact, evidenceRefs, requestedChange, acceptanceCriteria, state를 가진다.
4. 작성자는 ACCEPT/PARTIAL/DISPUTE/NEEDS_EVIDENCE, 근거, 변경 위치, 수정 artifact digest로 응답. Reviewer가 원문/수용 조건 전체를 대조하고 해결/유지/반증 수용을 기록. 해결된 지적은 새로운 증거가 없으면 재발행 금지.
5. 미해결 critical/required가 없고 최종 양측이 동일 파일 manifest digest를 검토해야 한다. 선택 사항은 개선 backlog로 넘길 수 있다. 마지막 기준표는 진단용이며 점수는 hard gate를 대체하지 않는다.
6. 무한 루프 방지: 형식 오류는 JSON schema 보정만 재시도(전체 조사/기획 재생성 금지), 실질 결함은 해당 부분 수정. 같은 원인/수용 조건이 연속 반복하면 재조사·대안 교체·범위 축소. 개선 없는 라운드, 시간/비용/마감 제한을 workflow 정책으로 설정하고 exhausted 상태로 중단. 숫자 초기값은 실측과 기존 기획-v4.1/acceptance 검토 후 승인. 기존 acceptance의 횟수 정책을 몰래 약화하지 않는다. 재개는 해결 가능한 checkpoint부터.
7. 두 역할 실패/불일치 시 공동 성공 표시 금지. final review 결과도 상대 승인 유도 없이 별도 실행. 승인 이후 변경되면 다시 검수한다.

## 품질 체계
공식 심사표와 내부 기준 별개. 공개 파생 지식(기존 CONTEST-PLANNING-KNOWLEDGE.md, 제공된 playbook)을 입력으로 사용. 내부 9축 가중치 기존 유지하되 점수 임계치만으로 승인 불가. 하드 게이트: 자격/법/안전/출처/실제 데이터 접근/제출물 규격/필수 운영 주체/동일 digest 승인. 실증 목표와 실제 실측 분리.
Golden set과 blind holdout을 분리한다. 개인/기존 공모전 원본은 비공개 저장; 공개 fixture는 합성. 최소 3개 상이한 신규 유형을 독립 기획하고 사람 또는 독립 평가자가 동일 루브릭으로 비교하는 것이 제안된 품질 인증 기준(표본과 기준은 승인 필요). 결과 품질 평균뿐 아니라 최저점·중대 결함·개입 수·원문 정확성을 기록. 상금/수상 여부는 결과 기록이지 품질의 유일한 척도 아님.
## Discord UX
공고 채널: 제목, 공식 링크, 상태/마감, 적합성, 검증 여부, 자료 요약, 기획 시작. 프로젝트별 자료/토론/기획안/진행 및 승인 UI를 기존 channel convention으로 유지. 두 봇 실제 author identity와 message ID, run/task ID, revision 및 output digest를 원장에 연결한다. 긴 텍스트는 길이 제한에 맞춘 안전한 chunk+전체 첨부; 중복 게시 방지. 진행률은 실제 단계 기반; AI typing 상태로 판단하지 않는다. 서로 다른 guild/사용자, 오래된 버튼, 다른 project ID 거부.
슬래시/버튼은 얇은 어댑터이며 DB 상태 전이는 command catalog/서버가 담당. /contest status, /contest sync, /guinyoon status 등 기존 명령부터 유지하고 신규 명령명은 등록 코드를 대조한다. 별도 테스트 길드, synthetic candidate, 역할 worker integration과 실제 승인·메시지 증빙은 07을 따른다.
