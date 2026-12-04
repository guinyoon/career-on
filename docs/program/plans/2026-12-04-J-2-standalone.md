# J-2 standalone verification plan

> Execution: inline with executing-plans; verification-before-completion applies. Native worktrees and existing fixtures are reused.

**Goal:** Prove personal schedule, conversation, briefing and stored inbox work when workspace commands and inbox refresh are disabled, disconnected, erroneous or delayed.
**Architecture:** Exercise real AssistantService, WorkspaceCommands, ExtensionRouter, OpportunityInbox, InboxSyncScheduler and BriefingService. Fake only external completion boundaries, AI/TTS and local DAOs. Use synthetic member data, fixed time and latches; zero actual AI, Oracle, Tomcat or external requests.
**Spec:** feature-list.json J-2, PLAN.md principles 3/4/7, lanes/CODEX.md §3 row3-2. J-1 remains in_progress for live verification and scrum source display; founder explicitly authorized proceeding to J-2 on 2026-12-04.

## Constraints and review focus
- Work only in GUINYOON/.worktrees; no production/env/credentials changes. Meaningful checkpoints at least every30minutes.
- No raw chat/profile/schedule/history to workspace; no matched workspace fallback to model/TTS/history.
- Slow workspace and background sync must leave personal requests responsive, retain existing inbox rows, preserve member isolation and deduplication.
- Timeouts must complete locally, cancel pending work, and offer an explicit manual retry without automatic duplicate calls.
- Tests use existing service injection seams and test-only fixture helpers; do not open production constructors for tests.

## Task1: failure matrix and retry contract
Files: create src/test/java/jebris/standalone/StandaloneIsolationTest.java; create src/test/java/jebris/service/StandaloneCoreFixture.java; modify WorkspaceCommands.java and ExtensionRouter.java only if failure guidance tests expose a gap; update exact expectations in existing tests only for intentional wording changes.
- [x] Baseline: full Java compile, 40/40 classes and deploy guard30/30. Existing J-1 approved validation is green; run J-2 fresh baseline.
- [x] Write matrix tests: disabled/offline/error/slow; stored inbox reads/read marking/member isolation and once-only briefing; schedule read/add and conversation via fake model; core still usable while workspace future and background refresh are pending.
- [x] Run focused tests. If current failure guidance lacks manual retry, observe RED, then change static failure guidance only and rerun GREEN. Existing uncertain writes must retain same-key retry semantics.
- [x] Run full Java/Node/shared fixtures and catalog/feature-list/diff/credential checks. Independent read-only review, fix material findings with regression evidence. Commit checkpoint.
- [x] Save exact counts, limits and J-1 integration references; J-2 done only for synthetic service verification. Real browser/Tomcat/Oracle is GO-LIVE. Integrate no-risk J-2 using standing develop approval, archive checkpoints and sync baseline.

## Ledger
- J-1 integrated: Jebris3ef847b / career-on dc68d87. founderConfirmed2026-12-04, in_progress, operations prohibited.
- Pre-flight: one task uses existing injection seams, no new inter-task interfaces.

## Completed verification and rulings

### 2026-12-04 · J-2 독립동작 합성 검증 · 제브리스066f53f

- [J-1 통합] 창업자가3ef847b/5278641 develop push를 승인했다. evidence.founderConfirmed=2026-12-04·J-1=in_progress·운영활성화 금지를 기록한 구인윤dc68d87와 제브리스3ef847b를 push·기준 ff-only 동기화했다. 원본/검증/승인/통합 tip을 refs/archive/codex/2026-12-04에 보존하고 clean/ignored 생성물만 확인한 J-1 worktree·브랜치를 정리했다. 구인윤CI47301182628 success. J-1 실환경 검수·스크럼 출처일/인용/부분결과 표시는 남아 있다.
- [구현/검증 범위] GUINYOON/.worktrees/career-on-J-2·jebris-J-2에서 disabled/offline/error/slow4상황을 검증했다. 실제 AssistantService/WorkspaceCommands/ExtensionRouter/OpportunityInbox/InboxSyncScheduler/BriefingService와 합성 응답·AI/TTS·메모리DAO를 조합했다. 일정조회/등록·대화/합성음성·저장알림조회/읽음/타회원차단·브리핑/전달1회성, 최소 전송 필드·자동재시도0을 검사했다. command5500ms와 inbox3000ms가 모두 미완료인 상태로 같은세션 본체 동작이2초 안에 끝남을 확인하고 timeout후 경계future 취소를 검사했다.
- [실패/수정] 명시적 재시도 안내 누락을 RED 확인 후 같은 명령 수동 재요청 안내로 수정했다. 독립 읽기리뷰 Important2건은 실제 확장비활성 구성/연결안됨 구분과 동기화 대기 증거 부족이었다. empty-manifest비활성에서 devlog가 모델로 빠지는 RED를 재현하고 알려진 명령 인식만 분리해 로컬 안내하도록 수정했다. 최초 PR라우팅 수정이 기존 최장키워드우선 회귀를 깨뜨린 것은 인식/활성라우팅 분리로 바로잡았다. inbox timeout을100→3000ms로 늘리고 본체 실행 전후 RUNNING/미완료를 함께 검사했다. 활성 manifest 우선순위·불명 쓰기 동일키 재확인 규칙은 유지한다.
- [CI 실패/시정] J-1 제브리스CI47300664260은 계약 경로 미설정으로 PlanningKitTest와 J-1신규3클래스가 실패했다. 로컬에서 동일4실패를 재현했다. 단독체크아웃용8명령 projection·공고/D26합성fixture를 원본dc68d87b33d19010aaff462b3401ab72e4783085에 고정하고 test-only TestContracts·동기화 스크립트/출처를 추가했다. 공유 경로를 명시하면 원본을 그대로 검사하고 snapshot 소비필드/fixture와 비교한다. 잘못된 명시경로는 실패하며 조용히 fallback하지 않음을 확인했다. 테스트 skip이나 assertion 완화 없이 보완했다.
- [검증] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-J-2/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0: 전체88소스컴파일·테스트42/42·공유fixture18·배포가드30/30·shared-source parity=true. 계약환경변수 미설정 전체검사도 종료0·42/42·가드30/30·snapshot검사 통과. 기존 선택적 전체공유fixture의 단독체크아웃 skip규칙은 유지한다. npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13·MCP24/24·CLI34/34. catalog27·feature-list·전체브랜치diff검사 종료0, 추가줄credential패턴0. 기존lock설치5moderate·의존성/lock변경0.
- [통합/복구] 체크포인트47a9bef·ca6e825와 구인윤계획cbec67e를 보존한다. 제브리스066f53f는 검증ca6e825와 동일트리인 단일커밋으로 develop push·기준 ff-only 동기화했다. 깨끗한 Ubuntu CI47308195732 success·42클래스실패0·가드30/30, 신규매트릭스/fixture검사 실제실행. 기존SharedContractTest 및 OpportunityDocumentTest의 전체공유fixture는 CI에서 선택skip이며 로컬 strict경로에서18개 통과했다. 로그 %TEMP%/codex-J2-baseline-jebris.log·codex-J2-final-jebris.log·codex-J2-standalone-ci.log·codex-J2-final-verify.log·codex-J2-invalid-contract-path.log. 코드복구는066f53f revert이며 알림/원장 데이터는 보존한다.
- [판정/한계] J-2=done은 합성 서비스 조합의 독립동작/실패 안내 범위다. 실제 socket의 취소 전파·Tomcat/Oracle/브라우저·실제AI/TTS·live연동과 J-1운영준비를 검증했다고 주장하지 않는다. 사용자 지시로 J-1이실환경대기in_progress인 상태에서 J-2를 진행했으며 J-1을done으로 바꾸지 않는다. 운영활성화·DB·배포·봇등록·외부발송·유료호출·main/upstream/PR/Studio원격 변경0. 다음 §3 표4-1 F-4의 남은 산출물/제출바인딩/화면을 재검토한다.
