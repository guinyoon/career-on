# 07. 테스트·실환경 검증·출시 운영 매뉴얼

## 검증 층위
| 층위 | 무엇을 증명하나 | 증거 |
|---|---|---|
| L0 정적/계약 | 타입, JSON schema, import/권한 경계, 문서 링크 | command, exit, SHA, schema fixture |
| L1 단위 | 상태전이, validation, budget, idempotency, formatter | 테스트 결과 |
| L2 통합 | 임시 SQLite, 실제 handlers/queue, fake provider, 실패 주입 | run id, event/DB 검증 |
| L3 브라우저/Discord mock | Playwright 실제 Chromium, fake Discord events, screenshot/interaction | synthetic log/screen |
| L4 staging 실환경 | 독립 Discord 앱/길드, 두 worker, 실제 역할 결과/메시지, 승인된 provider | release SHA, guild run evidence, safe digest |
| L5 승인된 실사용 | 공식 자료 기반 실제 업무/외부 결과 | owner-approved artifact, 공식 접수/납품, 회고 |
단위 테스트 통과는 L4/L5 대체 불가. mock provider 결과와 실제 모델 실행 구분. 기존 12월 테스트 숫자는 과거 기록이며 현재 SHA에서 재실행.

## 현재 저장소 확인된 검증 명령
Node >=22.13, npm workspace. 먼저 승인된 clean worktree, HEAD, lockfile과 package scripts 확인. 합성 fixture 및 외부 호출 차단.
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
루트 verify와 Discord 전체 test는 별도 확인(루트 verify가 Discord 전체 테스트를 포함한다고 단정하지 않음). 앱 패키지 단독 release는 루트 의존 통합 테스트 누락 가능; 전체 CI는 repo 전체 checkout에서. 설치/네트워크 및 운영 모델 호출은 해당 승인/환경이 있을 때만.
Discord 집중 회귀(앱 디렉터리에서):
```sh
node --import tsx --test tests/contest-workflow-e2e.test.ts tests/project-workflow-planning.test.ts tests/planning-findings.test.ts tests/planning-progress.test.ts tests/project-workflow-discord-controls.test.ts tests/dual-bot-discord-bridge.test.ts tests/role-task-ledger-persona.test.ts tests/contest-research-outbox.test.ts tests/contest-manual-sync.test.ts tests/contest-source-health.test.ts tests/gmail-contest-final-delivery.test.ts
```
실제 파일/스크립트 존재 확인 후 실행, 결과 수치/skip 이유 기록. synthetic contest-workflow-e2e.test.ts는 실제 제출 또는 live worker 증거가 아님.

## Discord 실환경: 별도 staging guild에서 필수
### 준비
- production guild/token/data와 분리된 테스트 앱 2개(Iseol, Guinyoon), 서로 다른 application/bot ID, 별도 token/worker identity, 테스트 guild 및 test channel. 운영 서버와 같은 코드 SHA 또는 명시 호환 버전; staging DB/queue/outbox/fixture only. token/role ids 등은 로컬 protected env, 공개 로그에는 pseudonym. 기존 config.ts의 DISCORD_TOKEN, DISCORD_CLIENT_ID, GITHUB_TOKEN 요구 및 GUINYOON_DISCORD_TOKEN/CLIENT_ID 확인. 실제 token 발급·사용은 별도 승인.
- OAuth invite scope bot/applications.commands, 필요한 channel/message/thread/attachment 권한만. 관리자 권한 일괄 부여 금지. privileged intent는 실제 필요/승인 시만. 고객·운영 길드 초대 금지.
- 명령 등록 주의: 기존 register-commands.ts는 global 등록 및 기존 guild command 정리 동작이 있다. production에서 그대로 실행하지 않는다. staging 전용 guild 등록 스크립트/설정(새로 구현할 경우)으로 guild allowlist 및 app ID 확인, 삭제/전역 변경 금지, dry-run과 현재 목록 비교. 실제 register:prod 사용은 별도 release 승인. 공식 Discord API 규격 준수; 초기 interaction 응답/deferral 3초 이내, followup token 15분 이내 ([공식 문서](https://discord.com/developers/docs/interactions/receiving-and-responding)). 긴 기획은 durable status message + bot API로 업데이트하며 만료 interaction 재사용 금지. 실제 요청에 rate limit Retry-After 존중.
- staging source adapter: 합성 공식 공고/정정/신청 HTML을 로컬 테스트 서버에 제공하거나 허용된 read-only 실제 공고 한 건을 수동 URL intake. 공식 원문임을 속이지 않고 fixture 플래그. 새 공고가 나올 때까지 기다리지 않음. Gmail은 테스트 inbox/adapter; 최종 실제 메일 비활성. 모든 외부 제출/merge/deploy 기본 비활성.
- run manifest: code SHA, 두 worker release SHA, fixture digest, test guild ref, config flags(값 비밀 제외), 시작/종료, 대상·행위 승인, 예정 timeout/budget. 두 bot /status, 권한 및 queue/DB 읽기 확인. operator는 Discord UI를 직접 조작하거나 공식 API로 검증하며 사용자 계정 self-bot 자동화 금지.

### 실환경 시나리오 (테스트 케이스 번호 고정)
| ID | 실행 | 기대 결과/증거 |
|---|---|---|
| DC-01 | 두 봇 online, /contest status, /guinyoon status | 실제 bot author ID 2개, release/worker/queue status, 오래된 heartbeat 구분 |
| DC-02 | /contest sync 두 번 + 중복/마감/429/500 fixture | 응답 지연 제한, 후보 1회, 부분 출처 실패 별도, circuit, 오래된 공고 차단 |
| DC-03 | 테스트 카드의 기획 시작 연속 클릭 | workflow 1개, 프로젝트 category/채널 1세트, 올바른 권한, ID linkage |
| DC-04 | 두 실제 worker가 각 research/plan 작업 claim·settle | 서로 다른 identity/task/result digest, 두 독립 자료/초안, mock/live 표시 |
| DC-05 | 약점 있는 초기 기획 → 상대 지적/수정 | PF ID·위치·근거·수용 조건·실제 revision, 메시지가 각 봇 명의로 게시, 긴 의견 누락/중복 없음 |
| DC-06 | 동일 최종본에 양측 별도 승인 | 동일 digest 및 revision, blocker 0, stale 승인 거부, owner 승인 버튼만 활성 |
| DC-07 | 오너 외 사용자/다른 길드/오래된 버튼 | 거부, DB/채널/외부 부작용 0, 권한 오류 코드 |
| DC-08 | 진행 중 한 worker stop/restart, 네트워크 장애/timeout | lease fencing, 실패 상태, 완료 위장 금지, checkpoint에서 승인된 재개, 중복 작업/메시지 0 |
| DC-09 | malformed JSON, 반복 피드백, budget 소진 | 제한 보정, 중복 기획 재생성 방지, blocked/paused 및 이유 |
| DC-10 | 기획 승인 후 파일 package/브라우저 모의 preview | 정확한 승인본 전달, 제출 전에 owner 승인 대기, 실제 외부 제출 0 |
| DC-11 | 모의 receipt/결과 저장, 사용자 신고 receipt | verified mock vs owner_reported 명확히 구분, 메일과 제출 구분 |
| DC-12 | 동시 프로젝트 2개, 고객/개인 데이터 및 token 접근 시도 | 권한·파일·로그/채널 분리, 자원 제한, cross-project 0 |
| DC-13 | 새로운 실제 공고 read-only, 양 역할 모델 실호출 승인 시 | 공식 원문/요강·결과물 품질, 두 실제 작업자, 합의/최종 검수까지 확인. source failure면 blocked 기록; mock 성공으로 대체하지 않음 |
각 케이스에서 UI 스크린샷(민감값 가림), Discord message IDs/author refs, workflow event sequence, task IDs/lease generation/role, artifact digest, DB projection, 명령/exit, latency, 실제 외부 효과 여부를 남긴다. 테스트 용도의 모든 메시지는 test guild 한정. 자동화 test runner는 실제 사람 계정을 제어하지 않고 가능한 handler/API/fixture를 사용, UI 확인은 승인된 운영자가 수행. 
새 공고 없이도 DC-03~12를 실행하는 staging synthetic intake 경로를 구현하되 production 설정에서 사용 불가하게 한다. DC-13이 실패해도 진단 가능한 L4의 다른 검증은 계속한다. 라이브 모델 실호출과 실제 제출은 각 승인 필요.

## 영역별 통합 기준
| 파트 | 필수 경로 |
|---|---|
| 수집/기획 | 03 golden+blind holdout, 공식 마감/양식·수치·반증, 두 역할 실제 합의, 마감·쿼터·정정·부분 실패 |
| 디자인 | 기존 페이지→native Figma 편집 가능한 컴포넌트/토큰→code mapping; responsive/keyboard/contrast/visual diff, 충돌 및 revoked access |
| 개발 | 승인된 task→isolated worktree/OS sandbox→PR/CI→독립 review→preview/UAT/rollback; 변경 승인 무효, 악성 PR prompt, secret/egress 차단 |
| 외주 | synthetic customer 문의→scope/견적→Notion/Figma/GitHub→고객 수락→납품, 다른 고객 접근 0, 정산/계약은 합성 |
| 커리어 | 근거 수집·중복 제거→본인 기여 확인→기업별 문서 2종 이상→PDF/공식 폼→모의 제출, 허위/블라인드 위반 0 |
| 브라우저 | mock→자체 HTTPS staging→사용자 브라우저→승인된 실제 업무; 변경 폼/iframe/redirect/file/consent/timeout/receipt, 중복 제출 0 |
| 운영 | Stop 신규 claim 차단, in-flight 취소/unknown, backup/restore 격리, grant 회수, 두 worker 버전 차이, rate limit, 비용/로그 |
보안/사실성·권한 위반은 다른 테스트 성공으로 상쇄 금지.

## 품질 평가와 증거 포맷
AcceptanceResult JSON: caseId, reqRefs, layer, runId, sourceCommit, environment, fixtureDigest, actorRefs, command, exitCode, expected, observed, verdict(PASS/FAIL/BLOCKED/NOT_RUN), evidenceRefs, limitations, reviewedBy, reviewedAt. 실제 테스트 로그 원본은 protected storage. 공개 Git에는 개인 정보 없는 집계와 safe digest만.
기획/디자인/개발/문서 품질은 자동 검증+독립 평가자가 함께 확인. 최초 기준선 및 신규 holdout 결과 비교, 평균/최저점, critical defects, 개입 횟수, 재작업, 시간/비용. 형식·스키마 테스트만으로 내용 품질 인증 금지.
## 배포/복구
승인 SHA, CI/리뷰, staging 결과, backup/restore, release manifest와 rollback, migration compatibility, operator approval. 기존 GO-LIVE 정책 우선. 두 서버에 각 SHA 확인, 상태 명령, health/queue/drain, 장애 시 stop/circuit 및 이전 호환 release 복구. 실제 배포/운영 데이터 접근/명령 등록은 별도 승인. PR merge, prod deploy, 계약/결제/대외 발송·제출은 별도 action approval.
