# 개발 및 운영 실행 교본
검토안. 실제 token, tenant, guild, path, runtime configuration은 승인된 환경에서만 확인한다. 아래 신규 스크립트/명령은 구현 과제이며 존재한다고 가정하지 않는다. 기존 package scripts를 현재 기준선에서 읽었다. 테스트는 격리된 합성 데이터, 외부 네트워크 deny, 운영 env 미사용이 기본.

## RB-01. 개발 시작/기준선
1. 기존 작업 폴더를 읽기 전용으로 확인: git status --short, git branch --show-current, git rev-parse HEAD, git worktree list. 미커밋 변경을 임의로 정리하지 않는다.
2. 조율자가 승인한 base SHA에서 task worktree 생성. 제안 명령: git worktree add -b feat/<approved-task-id> <new-worktree-path> <approved-base-sha>. 실제 경로/브랜치 존재 여부 확인 후 사용. 기존 업무와 owns 충돌 금지.
3. Node >=22.13.0 및 lockfile/package scripts, OS, npm 버전 확인. 임시 테스트 runtime/env/DB, 합성 token/adapter 사용. 실제 .env를 복사하거나 운영 DB symlink 사용 금지. 네트워크 다운로드 필요시 허용된 dependency만.
4. 아래 existing commands:
```sh
npm ci
npm run program:check
npm run verify
npm run typecheck:discord
npm run test:discord
npm run build --workspace apps/discord
npm run test:browser-extension
npm run test:contest-browser-agent
git diff --check
```
5. fail-first 테스트 작성, 구현, 집중 테스트, 전체 영향 회귀. baseline fail과 신규 fail을 구분하고 실제 exit/skip/로그 기록. 같은 오류를 무작정 재실행하지 않는다. 테스트 실패를 삭제/skip으로 감추지 않는다.
6. 제출물: task id/REQ, base/head SHA, 변경 파일, 실행 명령·결과, 실제 산출물 hash, 독립 reviewer findings/해결, 남은 blocker, rollback, 외부 효과. 조율자만 기존 feature-list/PROGRESS 변경; PR/merge/deploy 별도 승인.

## RB-02. Discord staging (CU-03-01~04)
### 환경 구성
- 운영 앱과 다른 테스트 application 2개, 하나의 별도 staging guild, 테스트 채널. bot/application IDs는 서로 달라야 한다. Discord Developer Portal에서 각 앱의 bot과 필요한 OAuth scopes/권한을 운영자가 설정. test app token은 secret store에서 role process에만 주입. 개인 사용자 token/self-bot 금지.
- staging manifest: environment=staging, allowedGuildIds=[approved-test-guild], iseolApplicationId, guinyoonApplicationId, dataRoot, queueEndpoint, fixtureMode, externalEffects=false, providerMode=fake 또는 separately-approved-real, releaseSha, approvalRef. 실제 값은 Git에 넣지 않는다.
- 기존 register-commands.ts에는 global 등록 및 guild 기존 명령 정리 동작이 있어 그대로 실행하면 운영에 영향 가능. 신규 staging register 스크립트는 먼저 REST로 application identity와 지정 guild 확인, allowlist 불일치 차단, dry-run 명령 diff, 해당 test guild endpoint만 사용. global command route 호출/삭제 금지. 신규 script가 구현되기 전에는 등록을 실행하지 않는다.
- 역할별 token/worker/DB/queue config를 분리. 기존 apps/discord/package.json의 실제 start scripts 확인 후 격리 환경에서 실행. 운영 PM2/systemd 설정과 동일 이름 사용 금지. provider 실호출은 별도 승인.
### 단계
1. 두 앱의 /status 계열 실제 command 이름 확인. 역할/버전/heartbeat를 각각 관찰하고 test guild의 message author가 서로 다른지 확인.
2. synthetic source adapter로 공식 합성 HTML, 정정, 마감, 동일 candidate 2개, HTTP429/500 공급. 실제 운영 수집 사이트에 부하를 만들지 않음.
3. 카드→기획 시작을 두 번 클릭, workflow/channel 1개. 독립 role task 각각 claim, output artifact, messages, finding IDs, revision. 동일 digest approval 전 owner 버튼 비활성 확인.
4. stale button, 권한 없는 테스트 계정, 다른 guild, 한 worker 종료/재시작, network timeout, repeated finding, malformed JSON을 재현. 운영 프로세스 중지 금지.
5. final package 생성→모의 browser readback→합성 receipt/결과→Notion fake projection. 실제 공식 접수·메일·고객 게시 0.
6. 승인된 실제 provider/새 공고 read-only integration은 별도 단계. mock 결과를 실환경 성공으로 표시하지 않는다.
증거: DC-01~13, run ID, 두 worker release SHA, sanitized guild/message/author refs, input/output digests, timing, expected/observed, external effects, status. 토큰/개인 정보 미노출. 실패시 해당 checkpoint부터만 재개.

## RB-03. Notion staging (CU-09)
1. 사용자 승인된 합성 private root를 개인/회사 각각 준비. 공식 integration capability read/insert/update와 공유 범위 확인. root가 공개되어 있거나 owner boundary 미확인시 중단.
2. existing NotionService version 2026-03-11 호환 확인. provider API로 root read, provision plan dry-run, stable ID/property mapping. 실제 create DB/data source/page/view는 별도 승인. views 미지원 시 수동 view 지침, 페이지/속성 저장은 계속 가능.
3. synthetic company/job/attempt/contest/receipt event 1개씩 publish. actual Notion page ID readback, 관계·내용·사용자 notes 확인. 동일 이벤트 3회 재생.
4. test double에서 429 Retry-After, 529, 403, create 성공 뒤 response lost, stale event, user note conflict, root swap 재현. 실제 서비스에 오류를 강제하지 않음. NA-01~13.
5. 승인된 합성 PDF 업로드, readback metadata 및 hash를 검증; 만료 URL을 장기 저장하지 않음. 기본 private file은 vault link. 실제 사용자 이력서/공모전 원본은 전달하지 않음.
6. 실패시 outbox paused/blocked, 원장 정상 작동 유지. retryable과 uncertain 구분. root/connection revoke 후 작업 중지. 사용자 메모 자동 삭제 금지.

## RB-04. Figma와 웹 디자인 PoC
1. 공식 MCP 지원 클라이언트/계정 seat/write scope 확인. 승인 sandbox file만. 기존 고객 파일 수정 금지. code-to-canvas와 native write capability 별도.
2. 자체 합성 route 390/768/1440 실제 화면 캡처. 사용자 흐름/컴포넌트/CSS, 개인정보 제외. DesignSpec/tokens 검증 후 파일 생성.
3. Variables, text styles, button/input/card/table component variants, auto layout, instances, screen states, prototype 지원 범위 생성. 실제 파일 재열기, 원본 component 수정→instance 변화, 변수 변경→반영 확인.
4. node/file/version mapping 및 export/readback. Figma 쓰기가 불가하면 공식 지원 환경/권한 검토, bounded Plugin API PoC. 플러그인은 사용자 실행이 필요할 수 있음. 권한/지원 부족을 우회하지 않는다.
5. 승인된 spec→웹 코드, 실제 버튼/검색/폼/empty/error/loading, keyboard/responsive. 같은 fixture/font/viewport export vs browser 비교, 독립 visual review. DS-01~13. 스크린샷만 PASS 금지.
6. 저장: fileKey/nodeId/version (private or synthetic), token mapping, before/after screenshots, test results, cost/time, findings. Code/Figma 변경 충돌은 preview와 재승인.

## RB-05. 브라우저/문서/지원
- 기존 npm browser test scripts 및 apps/contest-browser-agent의 mock PoC 명령은 package.json 확인. mock 환경에서만 실행. browser install은 승인된 version/환경. test profile 또는 activeTab 최소 권한, 실제 쿠키 전송 금지.
- 합성 양식: 다단계, conditional field, UTF16 vs byte limit, required attachment, duplicate reference, iframe, autosave, changed form signature, submit timeout. exact field/file hash와 readback. 승인 없이 사이트 autosave도 실행 금지.
- 실제 공식 사이트는 read-only probe→자격·약관·도메인/동의 확인→미리보기→정확한 승인→필요한 사람 인증→submit once→official receipt. unknown은 재클릭 금지. 테스트를 위해 실제 공모전/입사지원을 반복하지 않음.
- 문서 renderer: 동일 synthetic original HWPX/DOCX/PPTX, 고정 문구/표/스타일/한글 font/페이지 유지, 지정 부분만 edit. actual renderer에서 열어 검수. master와 submitted bytes 별도.
- 개인 지원: 회사별 공식 공고 revision, 승인된 claim, 문항/블라인드 검사, 정확한 제출 package. 원본 개인 vault. Notion 동기화는 명시 승인된 projection. 결과 미응답과 불합격 구분.

## RB-06. 사고 대응
| 증상 | 즉시 조치 | 조사·재개 |
|---|---|---|
| 수집 0 + source error | 출처 circuit, 반복 요청 중지 | source health, 목록/상세 구분, 승인된 수동 공식 URL, 백오프 |
| worker offline/stale lease | 새 claim 중지, 해당 task 상태 표시 | 실제 release/heartbeat/queue, old result fence, checkpoint |
| 반복 기획/JSON 오류 | budget/pause, 자료 보존 | parser vs 실질 결함 분리, 한 번 보정 또는 대안 교체 |
| Notion 429/529 | connection/workspace queue 제한 | Retry-After, capped retry, readback |
| Notion create unknown | 동일 mutation 정지 | stable ID lookup, unique binding, 불명확 시 수동 조정 |
| Figma 일부 node 생성 | 새 write 중지 | file/node marker 재조회, partial manifest, 승인된 reconcile |
| 제출 timeout | 재제출 금지 | official receipt/history 또는 user confirmation, unknown 유지 |
| 개인정보/secret 노출 의심 | 작업/전송 중단, 접근 제한 | 영향 범위, 권한 회수/회전, 운영자 통지·증거 보호·승인된 복구 |
| DB/schema 오류 | writers 정지 요청, 운영 임의 변경 금지 | isolated restore/검증, approved migration/rollback |
- 사고 원장: start/end, severity, affected scope, safe error code, root cause, action/owner, evidence, user impact, recurrence test. 실제 운영자 연락/배포/복구는 승인 필요.
- SRE metrics: queue age, role latency, source failures, outbox lag, sync conflicts, resource saturation, spend, manual steps. 초기 SLO는 baseline 측정 후 승인. alerts는 실제 사용자 영향을 우선한다.

## RB-07. 출시 확인
실행 가능한 L0~L3, 승인된 staging L4, 실제 업무 L5를 구분. release manifest에 SHA, dependency lock, migration/backup restore evidence, test results, independent reviewer, known limitations, approvals, rollback owner. GitHub 환경 protection은 plan별 지원 확인. 기존 승인 gate 대체 금지. 실제 배포는 별도 승인.
