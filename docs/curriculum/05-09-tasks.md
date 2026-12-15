# 개발 교본 05~09

검토안. 위치 힌트는 기존 코드 및 신규 제안이며 작업 착수 시 최신 SHA/파일/계약을 재검증한다. 실제 승인 범위를 변경하지 않는다. 모든 신규 task는 PROPOSED. 기존 기능이 이미 충족하면 증거로 매핑하고 중복 구현하지 않는다. [실행 규칙](README.md), [기계 판독 원본](task-plan.json).

## 05. 상호 피드백·합의
상위 작업: BP-12. 상세 설계: [03-CONTEST-AND-BOTS.md](../blueprint/03-CONTEST-AND-BOTS.md).

### CU-05-01 — Finding 계약
- 선행: CU-04-03, CU-02-02
- 구현 위치/탐색: apps/discord/src/services/project-workflow-planning.ts; tests/planning-findings.test.ts
- 진행: 기존 stable ID/criterion/위치/근거/영향/수용조건/심각도 확인, 부족 필드 호환 추가
- 수용 테스트: 같은 결함 중복 방지; 추상 비판·근거 누락 validation
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 형식 수정만 재요청
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-05-02 — 반박·실제 수정
- 선행: CU-05-01
- 구현 위치/탐색: planning lifecycle; docs/curriculum/prompt-contracts.md
- 진행: ACCEPT/PARTIAL/DISPUTE/NEEDS_EVIDENCE; before/after revision, rationale, evidence, independent reviewer resolution
- 수용 테스트: 문장만 바꾼 동일 결함 open; 반증이 유효하면 close; 새 결함 reopen
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 다른 원리/재조사 전환
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-05-03 — 정체 및 종료
- 선행: CU-05-02, CU-02-03
- 구현 위치/탐색: planning progress tests; project-workflow-planning.ts
- 진행: 반복 원인 fingerprint/실질 진전, budget/deadline, 오류 복구 vs 기획 재작성 분리
- 수용 테스트: 반복 결함/parse 오류/timeout/budget에서 종료/중단; 이전 자료 보존
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: blocked/paused; 재개 조건
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-05-04 — 통합 및 동일 digest
- 선행: CU-05-03, CU-04-04, CU-01-04
- 구현 위치/탐색: project-workflow-planning.ts; tests/contest-workflow-e2e.test.ts
- 진행: 두 후보 장점 통합, 독립 final reviews 같은 manifest, 필수 결함 0; owner approval 별도
- 수용 테스트: 변경된 version/한 역할 실패/다른 digest 승인 거부
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 새 revision 재검수
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 06. 문서 제작
상위 작업: BP-13. 상세 설계: [09-TOOL-ADOPTION.md](../blueprint/09-TOOL-ADOPTION.md), [11-INTEGRATION-PROOFS.md](../blueprint/11-INTEGRATION-PROOFS.md).

### CU-06-01 — 제출 규격 및 manifest
- 선행: CU-04-02, CU-01-04
- 구현 위치/탐색: contracts/v1/; 제안 artifact renderer module
- 진행: 공식 양식/필드/파일 타입·글자 수·분량·첨부 규칙, doc revision, exact source artifact hash
- 수용 테스트: 한글 UTF16/문자/byte 구분, 미확인 규칙 표시, required missing 차단
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 미지원 양식 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-06-02 — DOCX/HWPX 템플릿 PoC
- 선행: CU-06-01
- 구현 위치/탐색: 09 후보 docx/kordoc/python-hwpx; 제안 fixtures
- 진행: 라이선스/버전 확인; 합성 표/머리말/폰트·고정 문구; 지정 field만 patch; 실제 한컴/Office 렌더
- 수용 테스트: IT-10/11, 구조 diff/실제 페이지·한글·편집 가능 확인
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: HWP 미지원 수동 인계; 원본 보존
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-06-03 — PDF/PPTX 렌더 PoC
- 선행: CU-06-01
- 구현 위치/탐색: 기존 Playwright; PptxGenJS 후보
- 진행: HTML print CSS/폰트/페이지 및 editable slides; 수치와 출처 정확성, overflow 검사
- 수용 테스트: IT-12, 실제 열기/텍스트 추출/페이지/slide clipping 0
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 렌더 오류 수정 또는 포맷 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-06-04 — 산출물 생성 및 독립 QA
- 선행: CU-06-02, CU-06-03, CU-05-04
- 구현 위치/탐색: 기존 artifact store; 제안 package builder
- 진행: 승인된 계획→요구 포맷만 렌더→manifest/sha→요구사항별 QA→최종 승인
- 수용 테스트: 파일 실존/필드/분량/근거/안전, 수정시 digest 무효
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 기존 승인본 유지, 실패 renderer만 재작업
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 07. 브라우저 자동화
상위 작업: BP-14. 상세 설계: [06-BROWSER.md](../blueprint/06-BROWSER.md), [11-INTEGRATION-PROOFS.md](../blueprint/11-INTEGRATION-PROOFS.md).

### CU-07-01 — FormSpec 추출
- 선행: CU-06-01, CU-01-04
- 구현 위치/탐색: apps/contest-browser-agent/; apps/browser-extension/
- 진행: 기존 Playwright 1.66.0 lock 확인, role/label/testid·conditional/iframe/length rule, formSignature
- 수용 테스트: 동적 필드/중복 label/변경 폼/hidden session 제외
- 기존 회귀 명령: `npm run test:browser-extension`, `npm run test:contest-browser-agent` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 불명확 field 수동 매핑
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-07-02 — 안전한 입력·첨부
- 선행: CU-07-01
- 구현 위치/탐색: apps/contest-browser-agent/; 제안 browser action policy
- 진행: schema validated actions/origin·tab·file scope, fill/select/attach/readback; autosave 외부 효과 확인
- 수용 테스트: IT-02, wrong origin/file, 한글, stale signature, readback mismatch 차단
- 기존 회귀 명령: `npm run test:browser-extension`, `npm run test:contest-browser-agent` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: stop, preview only
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-07-03 — 로컬 agent 및 MV3
- 선행: CU-07-02
- 구현 위치/탐색: apps/browser-extension/; 제안 local bridge
- 진행: activeTab/명시 연결/side panel; outbound auth; 최소 권한; Chrome/Edge/Brave 실제 확인
- 수용 테스트: IT-03, disconnect/revoke/stop, cookie/token 유출 0
- 기존 회귀 명령: `npm run test:browser-extension`, `npm run test:contest-browser-agent` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 지원 browser만 사용; manual handoff
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-07-04 — 제출·receipt 상태
- 선행: CU-07-02, CU-01-03, CU-01-04
- 구현 위치/탐색: 제안 submission adapter; 기존 schedule/receipt
- 진행: 정확한 package+destination+readback approval, submit once, provider receipt; timeout uncertain
- 수용 테스트: mock submit/duplicate/timeout/consent/redirect; 재제출 0
- 기존 회귀 명령: `npm run test:browser-extension`, `npm run test:contest-browser-agent` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 공식 조회 후 reconcile; 사용자가 직접 인증
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 08. 공모전 수직 완주
상위 작업: BP-15 BP-16. 상세 설계: [03-CONTEST-AND-BOTS.md](../blueprint/03-CONTEST-AND-BOTS.md), [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-08-01 — 합성 전과정
- 선행: CU-05-04, CU-06-04, CU-07-04, CU-03-03
- 구현 위치/탐색: apps/discord/tests/contest-workflow-e2e.test.ts; test fixture
- 진행: 공고→계획→실제 파일→browser preview→mock receipt→결과→회고
- 수용 테스트: DC-10/11, C0~C8 합성; 승인 별도, output bytes 해시
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 결함 단계만 수정
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-08-02 — 새 실제 공고 독립 계획
- 선행: CU-08-01, CU-03-04
- 구현 위치/탐색: contest-feed/workflow; 07 runbook
- 진행: 승인된 read-only 실제 공고, 두 worker 공식자료 검증·독립 기획·통합; blind quality review
- 수용 테스트: DC-13; 결과물/근거/제약·역할 증거
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 공고/권한/자격 문제 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-08-03 — 실제 접수 및 기록
- 선행: CU-08-02, CU-07-03
- 구현 위치/탐색: 기존 schedule/Gmail; 12 archive
- 진행: 사용자 승인·필요 인증→실제 제출 once→receipt/결과 기록; 이메일 검토와 접수 분리
- 수용 테스트: 공식 receipt + 정확한 package, 실환경만 L5 PASS
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 승인 불가 blocked; unknown 상태 유지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-08-04 — 기획 회고와 경험 후보
- 선행: CU-08-01, CU-01-05
- 구현 위치/탐색: project.completed; portfolio evidence; knowledge
- 진행: 원인/대안/실패/실제 결과·활동 event 저장; 공모전 기록 projection 준비
- 수용 테스트: 합성 자료 재생, 근거 없는 수상/역할 자동 확정 0
- 기존 회귀 명령: `npm run typecheck:discord`, `npm run test:discord` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: unreviewed draft 유지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

## 09. Notion 자동 정리
상위 작업: BP-20 BP-16. 상세 설계: [12-SUBMISSION-ARCHIVE-NOTION.md](../blueprint/12-SUBMISSION-ARCHIVE-NOTION.md).

### CU-09-01 — 제출 기록 원장 구현
- 선행: CU-01-02, CU-01-04, CU-07-04
- 구현 위치/탐색: 제안 submission_attempt/item/event tables; 12
- 진행: 실제 제출 manifest와 bytes 고정, 시도별 상태/회차/결과; owner_reported 구분
- 수용 테스트: NA-01/02/09/10/11; master 변경 후 제출본 불변
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 원본 미확인 unknown
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-09-02 — Notion adapter·root provision
- 선행: CU-00-04, CU-01-04
- 구현 위치/탐색: apps/discord/src/services/notion.ts; 12 NT-01/02
- 진행: 기존 GET page 확장; private sandbox root/data source/property IDs/relations/view capability; dry-run
- 수용 테스트: NA-12 일부, 개인/회사 root 분리, create timeout reconcile
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 권한/요금/API 미지원 blocked; view 수동
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-09-03 — projection/outbox writer
- 선행: CU-09-01, CU-09-02, CU-01-03
- 구현 위치/탐색: 제안 notion_binding/outbox; 12 NT-03/04/05
- 진행: 버전 event→DTO→rate limit/backoff→upsert→readback; 사용자 notes 보존
- 수용 테스트: NA-03~08, 429/529/403, stale event, timeout create
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: uncertain reconcile; 앱 원장 유지
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-09-04 — 공모전 자동 페이지·파일
- 선행: CU-09-03, CU-08-04
- 구현 위치/탐색: 12 contest template; private artifact store
- 진행: 공고/후보/피드백/확정안/접수/결과/회고 자동 정리; 허용 파일만 upload
- 수용 테스트: NA-09/10/12; mock contest Notion page, exact file digest; user notes 유지
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 파일 upload 실패 metadata only
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-09-05 — 지원/경력 Notion projection
- 선행: CU-09-03, CU-15-03
- 구현 위치/탐색: 12 job templates; Career vault
- 진행: 기업/공고/지원/제출/면접/경험 relation 및 views; 제출본 버전/receipt 링크
- 수용 테스트: NA-01/11/12/13; 실sandbox 지원 page와 contest page
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 비공개 root 미승인 blocked
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.

### CU-09-06 — backfill·동기화 복구
- 선행: CU-09-04, CU-09-05
- 구현 위치/탐색: 12 NT-07/08; ops screen
- 진행: 승인된 과거 자료 import preview, cursor reconciliation, export/delete/retention, 오류 UI
- 수용 테스트: NA-13, replay dedup, revoke/복구
- 기존 회귀 명령: `npm run verify` (합성 환경; 신규 집중 테스트와 실환경 절차는 별도 작성)
- 실패·복구: 원본 증거 없는 과거 제출 owner_reported
- 증거: 실행 SHA, 실제 명령/exit, 신규 테스트 ID, output digest, 독립 리뷰, 실환경 여부. 미실행은 NOT_RUN/BLOCKED.
