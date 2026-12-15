# 이설 · Iseol

Discord 안에서 프로젝트 생성부터 작업, Scrum, GitHub, Calendar, 코드리뷰까지 이어주는 프로젝트 자동화 봇입니다.

> 이 앱에는 이설 실행 진입점(`src/index.ts`)과 별도 구인윤 실행 진입점(`src/guinyoon.ts`)이 함께 있습니다. 전체 시스템 지도와 두 봇의 연결은 [GUINYOON 프로젝트 안내](../../docs/GUINYOON-MAP.md)를 참고하세요.

프로젝트를 만들고 나면 팀원은 대부분 Slash Command 대신 `📌・프로젝트` 허브의 버튼만 사용하면 됩니다.

```text
📌 프로젝트 허브
├─ ➕ 작업 만들기
├─ 📋 내 작업
├─ 📋 스크럼
├─ 🐙 GitHub
└─ ⋯ 더보기
   ├─ 📅 일정 관리
   ├─ 🔍 리뷰 상태
   ├─ 🔄 새로고침
   └─ ⚙️ 관리
```

## 주요 기능

- 프로젝트 생성 시 Discord 카테고리/채널 자동 구성
- Frontend/Backend GitHub 저장소 연결 및 로그 채널 자동화
- 작업 생성 → GitHub Issue + Discord 작업 카드 + Google Calendar 일정 연결
- 작업 완료/수정 시 GitHub Issue와 Calendar 상태 동기화
- 버튼 기반 Daily Scrum 작성/수정/전날 TODO carry
- `/recruit` 팀원 모집: 모집 글 → 버튼 지원 → 리드 수락/거절 → 프로젝트 팀원 기록(F-13)
- Discord 사용자 ↔ GitHub 사용자명 1회 연결 후 재사용
- Google Calendar 원클릭 OAuth 연결
- GitHub Actions 기반 무료 정적분석 Code Review
- 프로젝트 상태 진단/자동 복구/빠른 연동 도우미
- Docker Compose 배포 및 `npm run doctor` 설치 진단

## 공고 후보 JSON 내보내기

`npm run --silent opportunity:export`는 이설의 기존 등록 수집처에서 공고 후보를 읽어 JSON으로 출력한다. 분류가 애매한 공고와 상세 조회에 실패한 목록 항목은 검토용 후보로 남긴다. 첫 목록 조회에 실패한 출처는 `failedSources`에, 이후 목록 조회가 끝나지 않았거나 상세 조회가 실패한 출처는 `partialSources`에 기록한다.

GPT 등으로 공식 사이트에서 찾은 후보는 JSON 배열로 저장하고 표준 입력으로 합칠 수 있다. 각 항목에 `title`, 발견 링크인 `sourceUrl`, 알고 있다면 `organizerUrlHint`를 넣는다.

```powershell
Get-Content -Raw -Encoding UTF8 .\research-leads.json | npm run --silent opportunity:export -- --with-research
Get-Content -Raw -Encoding UTF8 .\research-leads.json | npm run --silent opportunity:export -- --research-only
```

`--research-only`는 입력만 읽고 등록 수집처를 조회하지 않는다. 같은 공식 공고 링크 후보와 같은 제목을 가진 항목은 `possibleDuplicates`로 함께 표시한다. 각 후보의 원래 링크와 출처는 유지하며, 자격과 마감은 공식 원문 확인 전까지 미검증이다.

## 두 봇 토론 로컬 시뮬레이터

이설과 구인윤의 제안·반박·수정·검토 흐름을 Discord 토큰이나 AI API 없이 직접 시험할 수 있다. `apps/discord`에서 실행한다.

```powershell
npm run debate:demo
```

주제를 입력하고 차례로 이설/구인윤 발언을 작성한다. 유형은 `제안`, `반박`, `수정`, `검토`다. 같은 논점 반복이나 최대 회차에 도달하면 공동 보고서를 만들고 오너 결정(승인·수정·거절)을 기다린다. 세션은 `data/dual-bot-debate-demo.sqlite`에 저장된다. 종료 후 세션 ID로 이어서 실행할 수 있다.

```powershell
npm run debate:demo -- --session <세션ID>
```

이 시뮬레이터는 토론 규칙과 저장 복구를 확인하는 도구다. `dual-bot-discord-bridge.ts`는 사람 또는 상대 bot의 명시 멘션만 받도록 transport adapter를 제공하고, 둘을 동시에 언급하거나 제3 봇/자기 멘션/중복 이벤트를 무시한다. 운영 시작점은 기본 비활성이다. `DUAL_BOT_DEBATE_ENABLED=true`일 때만 이설 계정 확인 뒤 별도 구인윤 Client를 로그인하고, 두 앱 ID를 검증한 후 토론 listener를 붙인다. 2차 로그인·identity·application 시작 실패는 구인윤 Client를 정리하고 이설을 계속 실행한다. 현재 GPT provider callback은 의도적으로 미연결이므로 실제 모델 발언은 아직 되지 않는다.

`dual-bot-debate-model-adapter.ts`는 토론 역할별로 분리된 GPT route를 기존 `ModelRequestRouter`에 전달하고 JSON turn 형식이 맞지 않으면 해당 발언을 거부한다. 역할별 profile이 연결된 요청에서는 `ChatGPTPlanClient`가 그 profile의 GPT 계정을 사용한다. 토론 자동 실행과 두 bot client listener는 별도 기본 비활성 gate를 유지한다.

토론 메시지의 역할별 버튼은 현재 차례에 해당하는 이설 또는 구인윤의 수동 GPT 프롬프트를 보여준다. 오너가 해당 GPT 계정을 직접 선택해 응답 JSON을 가져오면 모달로 제출하고, 서버는 오너·세션·현재 pending event·기대 turn kind를 다시 검증한 뒤 그 봇의 Discord client로 발언을 발행한다. 버튼의 `accountRef`는 라우팅 표식이며 ChatGPT 로그인 세션을 자동 선택하지 않는다. 이는 기존 Plus 수동 복사/붙여넣기 경로를 토론 UX에 적용한 것으로 AI 호출은 하지 않는다. Codex 작업은 이 GPT 토론 흐름과 분리된 `/codex` 명령이다.

모바일 원격 운영의 공통 원장(`mobile-command-ledger.ts`), 인증 콜백을 받는 HTTP handler(`mobile-command-api.ts`), PC 쪽 HTTPS outbound client(`mobile-outbound-relay.ts`)를 구현했다. API는 모바일 명령 제출·소유자 확인·상태 조회와 PC heartbeat/claim/result를 SQLite 원장에 연결한다. PC client는 로컬 listener를 열지 않고 heartbeat→claim→allowlist handler→result 순서로 동작하며 idle 대기·최대 30초 재시도·취소 신호를 지원한다. `MOBILE_OPS_OWNER_API_TOKEN` 또는 PC worker 자격 증명을 설정하면 기존 integration server에 handler가 주입되며 기본은 `/v1/mobile`·`/v1/remote`를 닫는다. 공통 entry `POST /v1/mobile/entry`는 token에서 유래한 source로 Jebris/portal/Discord/CLI/MCP 입력을 같은 catalog·scope·TTL·idempotency 검증에 통과시킨다. Jebris token(`MOBILE_OPS_JEBRIS_API_TOKEN`)은 정확히 하나의 Discord owner ID 또는 별도 owner API token이 있어야 허용되고 `command:approve` scope를 받지 않는다. 기본 설정은 비어 있으며 endpoint는 비활성이다. server 기본 bind는 127.0.0.1이고, 외부 연결에는 승인된 HTTPS reverse proxy가 별도로 필요하다. 실제 token·proxy·PC worker handler 설정은 하지 않았고 외부 배포도 하지 않았다. API 통합 테스트는 가짜 토큰과 `127.0.0.1` 임시 포트만 사용한다. 회귀 테스트는 다음 명령으로 실행한다.

Discord 모바일 입구 `/remote request|approvals|status|factory`도 구현했다. 대기 승인 목록은 owner 본인 명령만 반환하고, 확인 버튼에는 command ID와 catalog version을 묶는다. `/remote`는 `MOBILE_OPS_OWNER_DISCORD_IDS`가 비어 있으면 비활성이고, 이 환경 설정은 아직 지정하지 않았다. 실제 사용자 ID 입력, 봇 명령 등록, HTTPS endpoint 구성은 운영 활성화 단계로 남아 있다.

`/remote`와 `/v1/mobile/entry`는 공통 command entry adapter를 통해 기존 `mobileCommandCatalog`와 `MobileCommandLedger`를 이용한다. 서로 다른 입구의 같은 의도는 같은 owner subject와 intent key를 사용하면 하나의 원장 항목으로 합쳐진다. Discord는 interaction ID를 쓴다. Jebris token은 별도 owner 승인 identity가 있을 때만 설정할 수 있고 승인 자체는 owner Discord/portal 자격으로 해야 한다. Jebris 애플리케이션의 HTTP client/명령 호출 연결, CLI/MCP 및 포털 화면 연결, endpoint 운영 설정은 남아 있다.

## 모델 선택과 GPT/Codex 경로 (BOT-02)

### 구인윤 GPT 기획·조사 명령

새 GUINYOON 봇은 `/gpt connect`로 ChatGPT 계정을 브라우저에서 연결하고, `/gpt status`로 연결 상태를 확인합니다. 연결은 OpenAI의 Sign in with ChatGPT 로컬 앱 OAuth 절차를 사용합니다. Windows에서는 현재 사용자 계정에 묶인 DPAPI를 사용하고, Ubuntu 같은 비Windows 서버에서는 `CHATGPT_PLAN_STORAGE_KEY`의 별도 32바이트 비밀값으로 AES-256-GCM 암호화합니다. 저장 디렉터리는 0700, 자격 증명 파일은 0600 권한으로 씁니다. 토큰과 암호화 키는 Discord나 로그에 보내지 않습니다. Windows DPAPI 파일은 다른 장치로 옮겨 읽을 수 없으며, 서버는 해당 서버의 고정 host ID와 서버별 키로 별도 연결해야 합니다.

구현 기준: [OpenAI 로컬 앱 로그인 문서](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [계정 및 토큰 보관](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions), [모델 및 Responses 요청](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

`/gpt plan`은 기획, `/gpt research`는 웹 검색을 포함한 공모전 수집·조사를 실행합니다. 두 요청은 연결한 ChatGPT 계정을 사용하며 응답은 채널에 공개됩니다. 입력은 Discord 참여자가 볼 수 있으니 공개 가능한 내용만 입력하세요. `/gpt plan`은 요청 시작 전에 `GUINYOON_PLANNING_BRIEF_ZIP`의 v4.1 마스터와 lite를 읽어 적용하고, 공식 공고 양식에 맞춘 초안 작성 지침도 받습니다. ZIP은 두 OS 모두 표준 라이브러리로 읽으며 압축을 풀거나 수정하지 않습니다. 서버에서는 ZIP을 `data/planning-v4.1.zip`에 두고 `GUINYOON_PLANNING_BRIEF_ZIP=data/planning-v4.1.zip`으로 지정합니다. 읽지 못하면 GPT 요청을 보내지 않습니다. `/gpt models profile:구인윤`은 선택 가능한 모델 ID를 보여줍니다. ChatGPT Plus 사용량은 이 앱만의 별도 한도가 아니며 사용자의 다른 연결 앱과 공유됩니다. 사용자는 ChatGPT 설정에서 앱 접근과 사용량을 관리할 수 있습니다. 이 흐름은 ChatGPT 대화 기록을 읽지 않습니다.

standalone GUINYOON 런타임과 기존 이설 런타임 모두 이 GPT adapter를 사용할 수 있습니다. `CHATGPT_PLAN_PROFILE=guinyoon` 또는 `iseol`로 각 서버에서 `/gpt plan`·`/gpt research`가 사용할 계정 프로필을 정합니다. 각 서버는 고유한 `CHATGPT_PLAN_STORAGE_KEY`와 별도 브라우저 로그인을 사용해야 합니다. `/gpt research`는 `GUINYOON_COLLECTION_BRIEF_ZIP`의 `수집.md`·`수집-lite.md`를 읽고, 기본 경로는 `data/collection-v1.2.zip`입니다. 이 기준서는 실제 수집에 맞춰 조정할 수 있는 초기 기준입니다. Codex 개발은 GPT와 분리된 기존 `/codex` 작업 명령 및 Codex CLI 로그인 세션을 사용합니다.

로컬에서 명령을 등록하려면 GUINYOON 앱 자격 증명과 오너 권한을 `.env`에 구성한 뒤 아래를 `apps/discord` 폴더에서 실행합니다. 실제 bot token은 채팅이나 저장소에 붙여 넣지 마세요.

```powershell
npm run register:guinyoon
npm run start:guinyoon
```

Discord에서 `/gpt connect profile:구인윤`을 실행해 브라우저의 ChatGPT 로그인 및 권한 동의를 마치면 연결됩니다. 첫 연결은 계정 인증만 하며 모델 응답 요청을 보내지 않습니다. `/gpt plan` 또는 `/gpt research`를 호출하면 해당 요청에 대해 ChatGPT 응답이 실행됩니다.

로컬 로그인은 `/gpt connect`의 비공개 응답에 표시된 OAuth 주소를 봇 PC의 브라우저에서 엽니다. 서버 로그인은 `127.0.0.1:1455` 수신기를 외부에 공개하지 않고, 서버 `.env`의 `CHATGPT_PLAN_SSH_TUNNEL_COMMAND`에 적힌 SSH 로컬 포워딩을 PC에서 유지한 채 PC 브라우저로 인증합니다. 주소에는 ID/access/refresh token을 넣지 않습니다. 비Windows 서버에서 OAuth를 시작하기 전에 `CHATGPT_PLAN_STORAGE_KEY`가 비밀 설정에 있어야 하며, 서버 재생성·데이터 복원 때는 host ID와 키를 함께 보존해야 합니다.

Ubuntu 배포 시 각 서버에서 `.env`의 `CHATGPT_PLAN_PROFILE`을 구인윤은 `guinyoon`, 이설은 `iseol`로 지정하고, 기획 ZIP은 `data/planning-v4.1.zip`, 수집 ZIP은 `data/collection-v1.2.zip`에 읽기 전용으로 둡니다. 두 봇의 GPT 프로필은 서버별로 각각 연결해야 합니다. 공모전 카드의 **기획 시작**은 `PROJECT_WORKFLOW_ENABLED=true` 및 owner 설정이 유효할 때 프로젝트 workflow를 열어 자료조사·두 봇 토론·오너 승인으로 이어집니다. 통합 workflow가 꺼져 있으면 이전 단일 GPT 초안 경로를 실행하지 않고 fail-closed합니다. bot 토큰·저장 키는 서버별 `.env`에만 둡니다. 수집 요청은 `/gpt research`를 사용자가 호출할 때 실행되며 서버에서 자동 반복 수집을 시작하지 않습니다.

같은 GUINYOON 봇의 `/codex request`는 GPT가 승인한 계획을 바탕으로 허용 workspace에서 검토·구현·테스트를 Codex CLI로 보냅니다. `/codex status`는 작업 요약과 로그를, `/codex usage`는 오너의 최근 최대 500개 작업 중 Codex CLI가 실제 보고한 누적 토큰을 비공개로 보여줍니다. 계정 잔여 한도는 Codex CLI가 제공하지 않아 표시하지 않습니다. `/codex cancel`은 본인 작업만 취소합니다. 실행은 `CODEX_EXECUTION_ENABLED=true`와 `CODEX_WORKSPACES`의 신뢰하는 절대 경로를 host `.env`에 설정했을 때만 켜집니다. 구현/테스트는 해당 workspace만 편집할 수 있고 CLI sandbox에서 네트워크는 비활성화됩니다. Codex는 공모전 수집·기획을 하지 않으며 GPT로 자동 전환하지 않습니다.

기존 `/model`·토론 경로의 GPT route는 별도 host adapter 연결이 필요하며 이 standalone 명령과는 독립적이다. `/gpt plan`과 `/gpt research`만 위 ChatGPT 계정 저장소를 이용한다. 요청에서 지정한 모델이 해당 계정의 `/gpt models` 목록에 없으면 요청을 거부하고 다른 모델이나 Codex로 자동 전환하지 않는다.

GUINYOON 프로그램의 기존 GPT 기능은 OpenAI API 자동 호출이 아니라, 승인된 작업에 대해 ChatGPT Plus 프롬프트를 만드는 수동 handoff다. `/api/gpt-handoffs`는 employee/task/version과 `work:write` + `agent-account:manage` 권한이 필요하며 Discord 사용자↔창업자 principal 연결은 아직 없다. 그러므로 Discord의 자유 문장 요청을 기존 handoff에 바로 넘기지 않는다. Codex도 별도 작업 명령으로 나눈다.

`/codex request|status|cancel|usage`는 기본 비활성이다. 로컬 사용을 명시적으로 켜면 오너 ID, 호스트가 정한 workspace allowlist, SQLite 작업 원장, 순차 worker, 기존 Codex CLI 로그인 세션을 연결한다. `review`는 read-only, `implement`와 `test`는 지정 workspace에만 workspace-write sandbox로 실행하며 매 실행은 ephemeral이다. 구현 프롬프트는 커밋·push·배포·외부 연락을 금지하고, Discord 결과 조회는 job 소유자만 할 수 있다. 완료 요약과 제한된 진행 로그는 `/codex status`에서 확인한다. 재시작 때 이전 실행의 running job은 실패 처리하고 queued job은 실행하지 않고 취소해 오래된 명령이 뒤늦게 실행되지 않게 한다. 실제 Codex 모델 호출은 `/codex request` 또는 허용 workspace를 설정한 `/model provider:Codex request:...`에서만 발생한다.

로컬 사용 설정은 `apps/discord/.env`에 직접 입력한다. 실제 workspace 경로를 읽거나 편집할 수 있는 Codex 작업이므로 신뢰하는 작업 폴더만 allowlist에 넣고, 최소 owner ID만 설정한다. JSON 경로는 Windows에서도 `C:/...` 형태를 쓸 수 있다. `/model provider:Codex`를 함께 쓸 경우 `CODEX_MODEL_WORKSPACE`를 allowlist ID 하나로 지정한다. 이 요청 경로는 설명·검토 전용 read-only로 동작하며, 파일을 바꾸는 일은 `/codex request`의 implement 작업으로 보낸다.

```env
CODEX_EXECUTION_ENABLED=true
MODEL_OWNER_DISCORD_IDS=내_Discord_사용자_ID
CODEX_WORKSPACES={"career-on":"C:/Users/user/Documents/GUINYOON/.worktrees/career-on-BOT-01-model-adapter"}
CODEX_MODEL_WORKSPACE=career-on
# CODEX_CLI_JS는 기본 설치 경로 자동 감지가 실패할 때만 지정한다.
# CODEX_CLI_JS=C:/Users/user/AppData/Roaming/npm/node_modules/@openai/codex/bin/codex.js
```

먼저 같은 Windows 사용자 계정에서 `codex login status`로 Codex CLI 로그인 상태를 확인하고, 해당 작업 폴더에서 Discord bot을 실행한다. 그런 다음 오너가 `/codex request`에 workspace ID(`career-on`), action, 구체적인 task를 넣고 `/codex status`로 결과를 확인한다. 봇 코드 또는 환경설정이 바뀌면 재시작이 필요하다. 로그인/워크스페이스 설정이 없거나 잘못되면 통합은 실패 폐쇄하고 `/codex`를 비활성으로 둔다. 테스트와 typecheck는 fake runner로 수행하며 실제 계정 호출은 별도 수동 요청 전까지 실행하지 않는다.

## 공모전·기획서 프로젝트 workflow (BOT-03)

공모전 자동화 시스템의 상세 안내는 저장소 [공모전 자동화 문서](../../docs/CONTEST-AUTOMATION.md)를 기준으로 본다. 기획 품질의 재사용 원칙은 [공모전 기획 지식](../../docs/CONTEST-PLANNING-KNOWLEDGE.md), 로컬 신청 양식 자동화 PoC와 오픈소스 검토는 [브라우저 자동화 안내](../../docs/CONTEST-BROWSER-AUTOMATION.md)를 본다. PoC는 mock form 준비까지만 하며 실제 사이트 입력·제출 경로와 연결되지 않는다.

`PROJECT_WORKFLOW_ENABLED=true`로 켠 뒤 `/project brief title:<이름> file:<.md/.txt> repository:<선택>`을 실행하거나 공모전 카드의 `기획 시작`을 누르면, 출처가 기록된 프로젝트 카테고리와 조사·아이디어·토론·개발·보안·리뷰 채널을 만들고 durable SQLite 원장에 작업을 저장한다. 업로드는 Discord CDN의 UTF-8 Markdown/plain text만 받고 최대 300 KB다. 같은 첨부로 재실행하면 저장된 workflow와 누락된 채널만 복구한다. 선택한 repository는 `PROJECT_GITHUB_REPOSITORIES` 허용목록 안에서만 연결하며, research stage가 SQLite cache/rate budget을 거쳐 공개 GET 또는 별도 read-only token으로 issue·PR·CI·security 요약을 가져온다. 저장소를 선택하지 않으면 GitHub API를 호출하지 않는다.

창업자 ID는 `MODEL_OWNER_DISCORD_IDS`로 제한한다. 이설·구인윤은 역할 작업 ledger를 통해 독립 조사, 각자 전체 기획, 교차 검토, 반박 반영을 수행한다. 종료 조건은 라운드 수나 점수가 아니라 같은 최신 plan version/digest에 대한 양쪽의 명시 승인, blocker 해소, rubric 검증이다. 불일치가 남으면 멈추고 차이를 상태에 보존한다. 기획 승인 뒤에도 개발은 별도 owner 버튼과 Codex 실행 설정, 허용 workspace가 필요하다. 작업 카드의 `자동 진행 중지` 버튼은 활성 작업 취소를 요청한다. 승인되지 않은 merge, deploy, 공식 제출, 외부 게시, GitHub write를 자동으로 완료하지 않는다.

Contest research is an opt-in, fail-closed path requiring `CONTEST_CODEX_RESEARCH_ENABLED=true`, the role-task coordinator, the Iseol `CODEX_WORKFLOW_ENABLED` handler, and a configured model owner. When any dependency is absent, unresearched collector/Gmail candidates remain held, including audience-feed, repost, and planning entrypoints. Gmail candidates are persisted to the outbox before the publication decision and re-enter the shared feed after research; messages remain pending if the queue is unavailable. As of 2026-12-15, the Iseol server runs release `b80eb2b` and a Discord UI `/contest sync` test completed with 2 configured channels, 0 new posts, 0 channel failures, and 2 incomplete sources (위비티, 링커리어). No new candidate was available, so that run did not exercise card publication, project creation, research completion, or dual-bot approval. The Guinyoon worker is a separate runtime; a same-digest role-task round trip remains unverified. See `docs/program/PROGRESS.md` for the observed evidence and remaining limits.

`CONTEST_RESEARCH_OUTBOX_DATABASE` optionally selects its SQLite file (default `data/contest-research-outbox.sqlite`). The outbox hashes stable candidate identity and content revision, deduplicates re-polls, retries dispatch through the role-task ledger's idempotency key, allows at most 3 new tasks/hour, and caps outstanding Codex workflow tasks at 20. A completed, revision-bound result is stored for seven days. Current researched candidates feed a shared publication gate; the same dossier is passed as untrusted evidence to both independent planning prompts, and each role must reopen sources. A dossier is not proof that sources or claims are official. Invalid legacy completed results are revalidated and marked failed; known failed/expired work allows one bounded correction retry on a later observation, while uncertain tasks are never replayed. Intake does not create a project or start debate; the project action remains owner-only. No consensus, email, public post, or official contest submission is triggered by intake. Provider quota is not introspectable, so the app-level cap is the only automated budget guard. Collection tests do not make live Codex calls.

이 플래그는 기본 `false`이며 실제 명령 등록·서버 환경 변경은 별도 승인 없이는 하지 않는다. 프로젝트 채널 권한은 시작 버튼을 누른 텍스트 채널의 권한을 복사한다.

GitHub 근거는 `/project github-review workflow:<ID> repository:<허용 저장소>`로 읽는다. `PROJECT_GITHUB_REVIEW_ENABLED=true`와 `PROJECT_GITHUB_REPOSITORIES` allowlist가 필요하며 선택적인 `GITHUB_READONLY_TOKEN`은 read-only 자격만 쓴다. 결과는 SQLite cache/rate budget, 프로젝트별 finding 원장에 저장한다. workflow가 아직 research/debate면 제한된 issue·PR/check·security 요약과 근거 링크를 SHA-256 고정 research artifact로 붙인다. 이 변경은 workflow version을 올려 진행 중인 이전 GPT 응답을 폐기하고 최신 근거로 다시 claim되게 한다. 승인 단계 이후에는 이미 승인된 기획을 수정하지 않는다. GitHub API 제목·본문·alert는 불신 입력으로 표시하고 GitHub 쓰기는 발생하지 않는다.

```powershell
npm test
```

---

## 5분 빠른 시작

가장 간단한 방법은 Docker Compose입니다. 호스트에 Node.js를 별도로 설치하지 않아도 됩니다.

### 1. 저장소 준비

```bash
git clone https://github.com/guinyoon/career-on.git
cd career-on/apps/discord
cp .env.example .env
```

Windows PowerShell에서는 다음처럼 복사할 수 있습니다.

```powershell
Copy-Item .env.example .env
```

### 2. `.env`의 Core 값 입력

최소한 아래 5개가 필요합니다.

```env
DISCORD_TOKEN=...
DISCORD_CLIENT_ID=...
GITHUB_TOKEN=...
FIGMA_TOKEN=...
NOTION_TOKEN=...
```

Google Calendar는 나중에 연결해도 됩니다.

### 3. 이미지 빌드 + 설정 진단

```bash
docker compose build
docker compose run --rm iseol npm run doctor:prod
```

`doctor`는 secret 값을 출력하지 않고 다음만 알려줍니다.

- Core 설정 준비 여부
- Google OAuth 준비 여부
- Google 계정 1회 연결 필요 여부
- GitHub Code Review 권한 확인 항목

Core 항목이 빠져 있으면 종료 코드 `1`, 선택 연동만 빠져 있으면 `0`입니다.

### 4. Slash Command 등록

```bash
docker compose run --rm iseol npm run register:prod
```

### 5. 실행

```bash
docker compose up -d
```

로그 확인:

```bash
docker compose logs -f iseol
```

종료:

```bash
docker compose down
```

호스트의 웹훅 포트는 127.0.0.1에만 게시합니다. 공개 HTTPS 콜백은 승인된 역방향 프록시에서 연결합니다.

`data/` 런타임 상태는 Docker named volume `iseol-data`에 영속 저장됩니다.

---

## Discord Bot 준비

Discord Developer Portal에서 Application과 Bot을 생성합니다.

권장 Bot 권한:

- View Channels
- Send Messages
- Embed Links
- Attach Files
- Manage Channels
- Manage Webhooks
- Manage Messages
- Connect
- Speak
- Mention Everyone

OAuth2 URL Generator에서는 다음 scope를 사용합니다.

- `bot`
- `applications.commands`

`DISCORD_CLIENT_ID`에는 Discord Application ID를 넣습니다.

Slash Command는 글로벌 명령으로 등록됩니다. `DISCORD_GUILD_ID`는 예전 Guild Command를 정리할 때만 선택적으로 사용합니다.

---

## GitHub Token 준비

Fine-grained Personal Access Token을 만들고 이설이 관리할 저장소에 접근 권한을 부여합니다.

권장 Repository Permission:

- Metadata: Read
- Contents: Read and write
- Workflows: Read and write
- Actions: Read
- Pull requests: Read and write
- Issues: Read and write
- Webhooks: Read and write

Organization 초대 기능까지 사용할 경우 Organization Members 쓰기 권한도 필요합니다.

이설은 Discord에 PAT 입력창을 만들지 않습니다. `GITHUB_TOKEN`은 서버의 `.env`에만 두고, Discord에서는 `🔐 GitHub 권한 안내`를 통해 필요한 권한만 확인합니다.

---

## 첫 프로젝트 만들기

Discord에서 다음 명령을 실행합니다.

```text
/project create
```

진행 순서:

1. 모달에 **프로젝트 이름**만 입력합니다.
2. 봇의 `GITHUB_TOKEN`으로 볼 수 있는 공개 Organization 저장소 목록에서 **1~2개**를 고릅니다. 25개가 넘으면 `🔎 검색`으로 좁힐 수 있습니다.
3. 저장소마다 역할(프론트엔드·백엔드·기타)을 바꿀 수 있습니다. 그대로 두면 이름으로 추측한 역할을 씁니다.
4. `✅ 프로젝트 만들기`를 누릅니다. 결과 메시지의 `Notion 설정`·`Figma 설정` 버튼으로 선택 연동을 붙입니다.

목록을 불러올 수 없으면(토큰 없음, 권한 부족, API 오류, 시간 초과) 이유를 보여 주고 `✍️ 직접 입력`으로 공개 저장소 주소를 붙여 넣게 합니다. 프로젝트 생성 직전에 모든 저장소가 공개 상태인지 다시 확인합니다. 선택 상태는 15분 동안 유지됩니다.

저장소는 같은 GitHub Organization 아래에 있어야 합니다. 저장소가 하나면 GitHub 로그는 `💻・frontend-log`에 모입니다.

`/project delete`는 프로젝트 채널 안에서 실행하면 `name`을 비워도 되고, 삭제 전에 확인 버튼을 보여 줍니다.

생성되는 기본 구조:

```text
📁 프로젝트명
├─ 📢・공지
├─ 📌・프로젝트
├─ 📄・기능명세서
├─ 🎨・figma
├─ 💬・토론
├─ 🗓・데일리스크럼
├─ 💻・frontend-log
├─ 🛠・backend-log
└─ 📅・일정
```

고정 메시지는 안내/이동용이고 실제 버튼 조작은 `📌・프로젝트`의 live hub에서 합니다.

---

## 일반 팀원 사용 흐름

### 작업 만들기

`➕ 작업 만들기` 버튼에서 다음만 입력합니다.

- 작업 제목
- 마감 시간 · 빠른 선택 또는 직접 입력
- 설명 · 선택

예시 시간:

```text
내일 18:00
9/3 14:30
2026-09-03 14:30
```

이설은 가능한 경우 자동으로 다음을 연결합니다.

```text
작업 입력
  ↓
GitHub Issue 생성
  ↓
Google Calendar 일정 생성
  ↓
Discord 작업 카드 생성
  ↓
[완료] [수정] [더보기]
```

등록 뒤 표시되는 마감 시간을 확인하고 필요하면 수정 버튼으로 고칠 수 있습니다. 일정 추가에서도 시작 시간을 빠르게 고르거나 직접 입력할 수 있습니다. 새 일정의 종료 시각을 직접 입력하면 다음 일정의 기본 길이로 기억합니다.

작업 완료/수정은 작성자 또는 프로젝트 관리자만 할 수 있습니다.

### Daily Scrum

프로젝트 허브의 `📋 스크럼`에서 다음 기능을 사용합니다.

- 오늘 TODO/DID 작성 또는 수정
- 전날 TODO 중 완료한 항목을 여러 개 선택해 오늘 DID로 가져오기
- 내 최근 기록 확인

매일 오전 8시(Asia/Seoul)에 프로젝트 Scrum 채널로 작성 알림을 보냅니다.

/scrum write로 전날 완료한 일을 선택하고 오늘 할 일을 줄바꿈이나 쉼표로 입력합니다. 프로젝트 카테고리 안에서는 프로젝트를 자동으로 선택하고, 다른 채널에서는 project 옵션으로 지정합니다. 아래처럼 바로 입력할 수도 있습니다.

```text
/scrum write todo:<오늘 할 일> did:<완료한 일>
```

### GitHub 계정 연결

프로젝트 허브의 `🐙 GitHub` → `GitHub 계정 연결` 또는 `/github connect`(사용자명 비움)를 누르면, 프로젝트 Organization 멤버 중 Discord 이름과 비슷한 계정을 위에 둔 목록이 나옵니다. 고르기만 하면 연결됩니다. 목록에 없으면 `✍️ 직접 입력`으로 사용자명을 적고, 봇이 GitHub에서 바로 확인합니다. 한 번 연결하면 같은 Discord 서버에서 재사용합니다.

연결 후에는:

- 프로필 확인
- Organization 참여
- 프로젝트 작업의 GitHub identity 재사용
- 연결 해제

이 가능합니다.

기존 `/github connect`, `/github profile`, `/github disconnect`도 유지됩니다.

---

## Google Calendar 연결

사용자가 refresh token을 직접 복사할 필요가 없습니다.

### 서버 관리자 1회 설정

`.env`에 다음을 설정합니다.

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
PUBLIC_BASE_URL=https://iseol.example.com
GOOGLE_TOKEN_KEY=... # 32바이트 난수의 base64. refresh token 암호화 키
```

`GOOGLE_TOKEN_KEY`가 없으면 Calendar 연동만 꺼지고 나머지 기능은 동작합니다. 키 생성, 기존 평문 `data/google-oauth.json` 1회 이전, 롤백은 [`docs/operations/google-token-encryption.md`](docs/operations/google-token-encryption.md)를 따릅니다.

Google Cloud Console에서 Calendar API를 활성화하고 OAuth 2.0 Client의 Authorized redirect URI에 다음 주소를 등록합니다.

```text
https://iseol.example.com/google/oauth/callback
```

`PUBLIC_BASE_URL` 뒤의 `/google/oauth/callback`이 기본 callback입니다. 특별한 경우에만 `GOOGLE_REDIRECT_URI`로 직접 지정합니다.

설정을 바꿨다면 컨테이너를 재시작합니다.

```bash
docker compose up -d --build
```

---

## 공고 전체 재수집

기존에 등록된 공고를 다시 확인하려면 서버 관리자가 `/contest sync`를 실행합니다. 현재 Discord 서버에 설정된 기본·참가대상 공모전 채널만 대상으로 수집 출처를 한 번 조회하고 그 결과를 각 채널에 재사용합니다. 명령은 수집 시작을 먼저 표시한 뒤 완료 결과를 같은 비공개 응답에 갱신하며, 같은 서버의 중복 수동 실행은 거절합니다. 접수 중이며 GUINYOON 범위에 맞는 공고 중 누락된 카드만 게시하고, 이미 등록된 카드는 중복 생성하지 않습니다. 마감된 공고와 게임·음악 분야는 수집 대상이 아니며, 일부 채널의 수집이 실패하면 비공개 응답에 성공/실패 개수와 안전한 오류 종류를 표시합니다.

기존 `/contest repost all:true` 명령은 의도적으로 기존 카드까지 다시 게시하는 별도 명령이므로, 전체 재수집에는 `/contest sync`를 사용합니다.

## Gmail 공고 접수

창업자가 수집한 공고를 `hello.guinyoon@gmail.com`으로 보내면 이설 서버가 기존 공모전 채널에서 URL 중복을 확인한 뒤 상세 카드와 `기획` 버튼을 게시합니다. 메일 제목은 `[커리온] [D-3] 공고명 | 마감 YYYY-MM-DD` 형식을 사용하고, 본문에는 주최기관·접수 기간·마감 날짜 및 정확한 시각·참가 자격·개인/팀 조건·시상 및 상금·공모 주제·제출 방법 및 제출물·추천 이유·공식 공고 링크를 라벨로 적습니다. Gmail 수신은 OAuth·허용 발신자·명시적 `CONTEST_GMAIL_INTAKE_ENABLED=true`가 설정된 경우 새 메일을 60초마다 확인합니다. `/contest status`는 포털 채널과 마지막 수집 성공/오류, Gmail 설정 상태를 비공개로 보여줍니다. Discord `/목록`은 공고를 마감 임박 순으로 한 줄씩 보여줍니다. 포털 자동 크롤링은 기본 켜져 있고 `CONTEST_AUTO_COLLECTOR_ENABLED=false`로 명시해 끌 수 있습니다. 수집 실패는 상태/로그에 실패로 남기며 신규 공고 없음으로 처리하지 않습니다.

### 서버 관리자 설정

`CONTEST_GMAIL_CLIENT_ID`, `CONTEST_GMAIL_CLIENT_SECRET`, `CHATGPT_PLAN_STORAGE_KEY`를 서버의 보호된 `.env`에 둡니다. Gmail credentials는 Calendar 설정과 분리합니다. Google API에서는 Gmail API를 켜고 OAuth Client를 준비합니다. Callback은 아래 loopback 주소를 씁니다. 서버의 공용 포트를 열지 않습니다.

```env
CONTEST_GMAIL_INTAKE_ENABLED=false
CONTEST_GMAIL_FINAL_DELIVERY_ENABLED=false
CONTEST_GMAIL_ALLOWED_SENDERS=창업자가_메일을_보내는_주소@example.com
CONTEST_GMAIL_CLIENT_ID=...
CONTEST_GMAIL_CLIENT_SECRET=...
CONTEST_GMAIL_REDIRECT_URI=http://127.0.0.1:53682/oauth2/callback
```

Gmail 연동은 `gmail.readonly`와 `gmail.send` scope를 요청합니다. 읽기 권한 자체는 계정의 전체 메일에 접근할 수 있고, 발송 scope는 메일을 보낼 수 있습니다. intake 앱은 허용 주소와 제목 조건의 공고만 가져옵니다. 최종 발송은 `CONTEST_GMAIL_FINAL_DELIVERY_ENABLED=true`일 때만 활성화되며, 양 봇이 같은 `planVersion`과 SHA-256을 승인하고 차단 문제가 없는 새 최종 통합안만 `공모전 이름 기획안` 제목으로 본인 계정에 보냅니다. 본문에 검토용이며 공식 접수가 아님을 밝히고 통합 기획안 Markdown만 첨부합니다. 발송 이력은 버전 digest로 중복 억제합니다. 발송 결과가 불확실하게 끊긴 경우 자동 재발송하지 않으므로 outbox를 확인해야 합니다. scope 동의와 Gmail 앱 검수 요건을 확인하고, 토큰을 다시 발급한 후에만 발송 flag를 켭니다.

Discord 게시와 로컬 공고 원장 기록은 한 트랜잭션이 아닙니다. 게시 직후 프로세스가 종료되면 다음 재시도에서 같은 URL 카드가 다시 게시될 수 있습니다. 정상 재시도는 공고 URL과 Gmail 메시지 ID로 중복을 억제합니다.

OAuth callback은 Iseol 서버의 `127.0.0.1:53682`에만 바인딩됩니다. 로컬 PC에서 SSH port forward를 열고, 서버에서 프로젝트 폴더를 확인한 다음 `npm run gmail:contest:auth`를 실행합니다. 출력된 승인 URL을 같은 PC 브라우저에서 열고 `hello.guinyoon@gmail.com`으로 직접 로그인·동의합니다. refresh token은 `CHATGPT_PLAN_STORAGE_KEY`에서 용도 분리 키를 파생해 `data/gmail-contest-oauth.enc`에 암호화 저장하고 로그에 출력하지 않습니다.

Gmail 읽기 scope는 Google의 restricted scope입니다. Google OAuth 앱의 사용 모드와 검수·보안 요구를 확인한 뒤에만 서버에서 수신을 켭니다. 승인이 끝나고 허용 발신 주소를 설정한 다음에만 `CONTEST_GMAIL_INTAKE_ENABLED=true`로 바꿉니다. 실제 이메일을 읽거나 Discord에 게시하기 전, 사용자가 Google 동의 화면에서 범위를 확인해야 합니다.

### Discord에서 사용자 1회 연결

```text
📌 프로젝트 허브
→ ⚡ 연동 도우미
→ 📅 Calendar 만들기
→ Google Calendar 연결
→ Google 로그인/권한 승인
```

승인이 끝나면 이설이 자동으로:

1. refresh token을 `GOOGLE_TOKEN_KEY`로 암호화해서 `data/google-oauth.enc`에 저장
2. 프로젝트 Calendar 생성
3. 프로젝트에 Calendar ID/URL 저장
4. Discord 허브 상태 갱신

을 수행합니다.

`GOOGLE_REFRESH_TOKEN`은 기존 설치 호환 또는 강제 override 용도로만 남아 있으며 일반 설치에서는 비워둡니다.

---

## 빠른 연동 도우미

프로젝트에 빠진 연결이 있으면 허브에 `⚡ 연동 도우미`가 표시됩니다.

```text
[🚀 가능한 항목 자동 연결]
[🐙 GitHub 복구]
[📅 Calendar 만들기]
[🔐 GitHub 권한 안내]
[📄 Notion 설정]
[🎨 Figma 설정]
```

자동 연결은 기존 리소스를 가능한 한 재사용하며 같은 webhook/channel/workflow를 중복 생성하지 않도록 동작합니다.

외부 API 오류 원문이나 token 값은 일반 사용자 메시지에 노출하지 않습니다.

---

## 무료 PR Code Review

기본 리뷰는 Gemini/OpenAI 등 유료 LLM API를 호출하지 않습니다.

```text
PR opened / reopened / synchronize
  ↓
Iseol Code Review GitHub Actions
  ↓
ESLint / TypeScript / npm audit / Knip / dependency-cruiser
  ↓
선택: Semgrep / Gitleaks / Trivy / OSV / actionlint
  ↓
정규화된 review artifact
  ↓
이설 outbound polling
  ↓
변경된 RIGHT-side line 필터링
  ↓
PR summary + inline review comments
```

정책:

- 같은 `repository + PR + HEAD SHA`는 한 번만 리뷰
- 변경된 line 위주로 comment
- 스타일/quote/semicolon 같은 낮은 가치의 잡음 제거
- 중복 finding 병합
- 일반 inline comment 최대 5개
- 중요한 security finding은 별도 유지 가능
- 자동 merge/merge 차단은 하지 않음
- fork PR은 신뢰된 self-hosted runner에서 실행하지 않음

Public 저장소는 GitHub-hosted runner를 사용합니다.

Private 저장소는 격리된 `iseol-review` self-hosted runner가 필요합니다. 운영 방법은 `docs/operations/iseol-review-runner.md`를 참고하세요.

기존 프로젝트에 workflow를 수동으로 한 번 설치하려면:

```bash
npm run review:install-workflows
```

GitHub API가 `403` 또는 workflow 권한 오류를 반환하면 Discord의 `🔐 GitHub 권한 안내`에서 필요한 PAT 권한을 확인한 뒤 `🚀 가능한 항목 자동 연결`을 다시 실행하면 됩니다.

---

## Notion / Figma

서버 API token은 Core 환경변수로 설정합니다.

```env
FIGMA_TOKEN=...
NOTION_TOKEN=...
```

각 프로젝트의 Notion/Figma URL은 프로젝트 생성 시 생략해도 되고, 나중에 `⚡ 연동 도우미`에서 링크만 추가할 수 있습니다.

허용 URL 예:

- Notion: `https://www.notion.so/...`, `https://*.notion.site/...`
- Figma: `/design/...`, `/file/...`, `/board/...`, `/proto/...`

---

## Docker 운영

기본 Compose 구성:

- Node.js 22
- TypeScript multi-stage build
- production dependency만 runtime image에 설치
- non-root `node` 사용자 실행
- Integration HTTP port `8787`
- named volume `iseol-data:/app/data`
- `.env`, `data/`, `.git`은 Docker build context에서 제외

외부 포트를 바꾸고 싶다면:

```env
ISEOL_PORT=18787
```

컨테이너 내부 integration port는 항상 `8787`로 유지됩니다.

데이터까지 제거하고 완전히 초기화할 때만 다음을 사용하세요.

```bash
docker compose down -v
```

`-v`는 저장된 프로젝트/OAuth/runtime 상태를 삭제하므로 일반 업데이트에서는 사용하지 마세요.

업데이트:

```bash
git pull
docker compose up -d --build
```

---

## Docker 없이 실행

Node.js 22 기준입니다.

```bash
npm ci
cp .env.example .env
npm run doctor
npm run register
npm run build
npm start
```

개발 모드:

```bash
npm run dev
```

---

## 환경변수 요약

### Core

```env
DISCORD_TOKEN=
DISCORD_CLIENT_ID=
GITHUB_TOKEN=
FIGMA_TOKEN=
NOTION_TOKEN=
```

### Google Calendar · 선택

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
PUBLIC_BASE_URL=
GOOGLE_TOKEN_KEY=
GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP=
GOOGLE_REFRESH_TOKEN=
GOOGLE_REDIRECT_URI=
```

`GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP=1`은 평문 토큰 파일 이전 때 평문 백업을 남기는 opt-in입니다. 기본값(비움)은 평문을 남기지 않습니다.

### 기타 선택 기능

```env
DISCORD_GUILD_ID=
ISEOL_REVIEW_COLLECTOR_REF=
GEMINI_API_KEY=
GITHUB_WEBHOOK_SECRET=
WEBHOOK_HOST=127.0.0.1
WEBHOOK_PORT=
ISEOL_PORT=8787
```

`GEMINI_API_KEY`와 `GITHUB_WEBHOOK_SECRET`은 기존 signed-webhook AI fallback을 사용할 때만 필요합니다.

### 이설 ↔ 구인윤 토론 명령 · 기본 비활성

기존 `DISCORD_TOKEN`/`DISCORD_CLIENT_ID`는 이설 앱입니다. 새 구인윤 앱은 아래의 별도 토큰과 Application ID를 사용합니다.

```env
DUAL_BOT_DEBATE_ENABLED=false
DUAL_BOT_DEBATE_COMMANDS_ENABLED=false
GUINYOON_DISCORD_TOKEN=
GUINYOON_DISCORD_CLIENT_ID=
```

`DUAL_BOT_DEBATE_COMMANDS_ENABLED=true`일 때만 `npm run register`가 양쪽 애플리케이션에 `/debate`를 포함합니다. 이설 앱에는 표준 이설 명령을, 구인윤 앱에는 `/guinyoon status`, `/gpt`, `/codex`와 `/debate`를 함께 유지합니다. 별도 `npm run register:guinyoon`도 기존 `/debate` 등록을 보존합니다. 런타임 플래그와는 분리되어 있습니다. 등록 명령은 Discord에 실제 쓰기를 하므로 창업자 승인 뒤에만 실행해야 합니다. Discord의 두 앱 쓰기는 원자적이지 않아서 한쪽만 성공할 수 있습니다. 실패·재시도 전에 두 앱의 등록 상태를 각각 확인하세요. 현재는 등록·로그인·AI 연결을 하지 않았습니다.

---

## 데이터와 보안

- `.env`는 Git에 커밋하지 않습니다.
- `data/` 전체가 Git ignore 대상입니다.
- Google OAuth refresh token은 runtime `data/google-oauth.enc`에 AES-256-GCM으로 암호화해서만 저장합니다. 키(`GOOGLE_TOKEN_KEY`)는 `.env`/비밀 저장소에만 둡니다.
- `data/*.json` 상태 파일은 임시 파일 → fsync → rename으로 원자적으로 씁니다(`src/storage/atomic-file.ts`).
- Docker build context에도 `.env`와 `data/`가 들어가지 않습니다.
- Discord UI에서 PAT/OAuth Client Secret을 입력받지 않습니다.
- 자동 복구는 사용자 채널/메시지를 임의 삭제하지 않습니다.
- 프로젝트별 데이터는 Discord `guildId`를 기준으로 분리합니다.

---

## 웹훅 배달 기록 운영

서명이 확인된 GitHub 웹훅은 `data/github-deliveries.sqlite`에 delivery ID, 이벤트 이름, 받은 원문, 처리 결과를 남깁니다. 같은 delivery ID는 한 번만 처리합니다.

| 상태 | 뜻 |
|---|---|
| `pending` | 받았고 처리 중이거나, 처리 중 프로세스가 멈췄습니다 |
| `completed` | 처리가 끝났거나 운영자가 직접 확인하고 닫았습니다 |
| `unknown` | 처리 중 오류가 났습니다. Discord 알림·PR 리뷰·Calendar 반영이 일부 실행됐을 수 있습니다 |

### 조회와 처리 (봇 호스트에서만)

봇 호스트의 셸과 `data/` 접근 권한이 곧 관리자 권한입니다. Discord 명령으로는 열지 않습니다. 여러 서버가 같은 기록을 공유하기 때문입니다. `list`, `show`, `purge` dry-run은 읽기 전용입니다. `reprocess`, `resolve`, `purge --apply`는 `GITHUB_DELIVERY_OPERATOR`(운영자 이름)가 있어야 실행되고, 그 이름이 기록에 남습니다.

```bash
# Docker: 실행 중인 컨테이너 안에서 같은 data 볼륨으로 실행
docker compose exec iseol npm run github:deliveries:prod -- list
# Docker 없이
npm run github:deliveries --workspace apps/discord -- list

npm run github:deliveries --workspace apps/discord -- show <delivery-id>
GITHUB_DELIVERY_OPERATOR=<이름> npm run github:deliveries --workspace apps/discord -- reprocess <delivery-id> --confirm <delivery-id>
GITHUB_DELIVERY_OPERATOR=<이름> npm run github:deliveries --workspace apps/discord -- resolve <delivery-id> --confirm <delivery-id>
npm run github:deliveries --workspace apps/discord -- purge              # dry-run
GITHUB_DELIVERY_OPERATOR=<이름> npm run github:deliveries --workspace apps/discord -- purge --apply --confirm purge
```

`list`는 delivery ID, 상태, 이벤트, 저장소, action, 받은 시각, 경과 일수, 삭제까지 남은 일수, 원문 저장 여부, 재처리 이력만 보여 줍니다. 원문 본문은 출력하지 않습니다.

### unknown·pending 수동 처리 절차

1. `list`로 대상을 찾고 `show <id>`로 재처리 가능 여부를 봅니다.
2. 외부 효과를 먼저 대사합니다. 해당 저장소의 Discord 로그 채널, PR 리뷰 코멘트, Calendar 일정에 이미 반영됐는지 확인합니다.
3. 이미 반영됐으면 `resolve <id> --confirm <id>`로 닫습니다. 다시 실행하지 않습니다.
4. 반영되지 않았으면 `reprocess <id> --confirm <id>`로 저장된 원문을 봇의 로컬 처리기로 **한 번만** 다시 실행합니다. Discord에 로그인해 알림·리뷰·Calendar 반영을 실제로 다시 실행하므로, 확인 문구 없이는 실행하지 않습니다.
   - 같은 delivery ID는 재처리를 한 번만 허용합니다. 동시에 두 번 실행해도 하나만 진행됩니다.
   - 재처리가 실패하면 `unknown`으로 남습니다. 자동으로 다시 시도하지 않습니다. 2단계로 돌아가 직접 확인하고 `resolve`로 닫습니다.
   - `pending`은 받은 지 30분이 지나야 재처리할 수 있습니다. 그 전에는 봇이 아직 처리 중일 수 있습니다. 봇이 멈추지 않았는데 30분 넘게 pending이면 봇 로그를 먼저 확인합니다.
   - 원문이 없는 기록(P1-L 이전에 받은 것)은 재처리할 수 없습니다. 확인 후 `resolve`로 닫습니다.
5. 이 CLI는 GitHub의 redeliver API를 부르지 않습니다. GitHub 저장소 설정 → Webhooks → Recent Deliveries의 Redeliver는 같은 delivery ID로 다시 보내므로, 기록이 남아 있는 동안에는 중복으로 보고 무시합니다. 원문을 다시 받아야 하는 예외 상황이면 창업자 승인 후 진행하고 결과를 기록합니다.

### 보존 정책 (30일)

- 모든 상태의 기록은 받은 시각부터 `GITHUB_DELIVERY_RETENTION_DAYS`일(기본 30일) 동안 보존합니다. 값은 7~365 정수만 허용하고, 잘못된 값이면 봇이 시작하지 않습니다.
- GitHub의 재전송 가능 기간은 며칠이라 30일이면 모든 재전송을 중복으로 걸러냅니다. 7일보다 짧으면 GitHub가 다시 보낸 배달을 처음 받은 것으로 보고 두 번 처리할 수 있어서 허용하지 않습니다.
- 봇은 새 배달을 받을 때 보존 기간이 지난 기록을 자동으로 지웁니다. `unknown`도 30일이 지나면 지워지므로 `list`의 `purge-in` 값을 보고 그 전에 처리합니다.
- 원문에는 저장소·사용자 이름 같은 GitHub 메타데이터가 들어 있습니다. 원문은 `data/`(Git·Docker 빌드 제외, 디렉터리 0700)에만 있고 보존 기간 뒤 함께 지워집니다.
- `purge`는 기본 dry-run으로 삭제 예정 건수를 상태별로 보여 줍니다. `--days N`으로 기준을 바꿔 볼 수 있습니다(7~365). 실제 삭제는 `--apply --confirm purge`와 운영자 이름이 있어야 합니다.

---

## 문제 해결

### 무엇이 빠졌는지 모르겠음

```bash
npm run doctor
```

Docker:

```bash
docker compose run --rm iseol npm run doctor:prod
```

### Google 로그인 후 callback이 안 됨

확인할 항목:

- `PUBLIC_BASE_URL`이 외부에서 접근 가능한 HTTPS 주소인지
- Google Cloud Authorized redirect URI가 정확한지
- reverse proxy가 `/google/oauth/callback`을 컨테이너 `8787`로 전달하는지
- `docker compose logs -f iseol`에 callback 오류가 있는지

### Code Review workflow 설치가 403

Discord:

```text
⚡ 연동 도우미 → 🔐 GitHub 권한 안내
```

에서 Contents / Workflows / Actions / Pull requests / Issues / Webhooks 권한을 확인하세요.

### 기존 프로젝트 채널/패널이 사라짐

프로젝트 관리자 화면의 자동 복구 또는 빠른 연동을 실행하면 저장된 ID와 실제 Discord 카테고리를 기준으로 managed resource를 재확인합니다.

---

## 현장실습·인턴·대외활동 피드

워크스페이스에서 `npm run --silent job:feed -- <candidate-ledger-export.json>`을 실행하면 최근 후보를 분류한 JSON을 확인할 수 있습니다. 입력은 공고 원장 전체 export입니다. 제목 규칙으로 현장실습·인턴·대외활동을 판별하고 수집이 끝나지 않은 출처는 `incompleteSources`에 표시합니다. 최신 수집 시각 또는 파일 생성 시각이 3시간보다 오래되면 갱신이 필요합니다. 출력은 로컬 파일로 확인할 수 있습니다.

## 공모전 준비 일정 미리보기

`/contest prep-plan`으로 준비 일정을 본인에게만 표시합니다. 공고 ID, 현재 리비전, 확정 마감 ID를 지정하고, 준비 단계를 `research:45;draft:90:research;submit:15:draft`처럼 입력합니다. 첫 번째 값은 단계 ID, 두 번째는 예상 분, 세 번째는 쉼표로 구분한 선행 단계입니다. `buffer`는 마감 전에 남길 분입니다.

기존 루프백 공고 원장 HTTP 설정(`CONTEST_LEDGER_API_URL`, `CONTEST_LEDGER_API_TOKEN`의 `opportunity:read` 권한)을 사용합니다. 미리보기는 공고 원장이나 캘린더를 수정하지 않습니다.

## 공모전 공용 일정

공모전 카드에서 실제 지원을 마친 뒤 창업자가 **지원 등록**을 누르면 개인 지원 일정이 SQLite에 중복 없이 저장되고, 공모전 카테고리의 단일 `📅・일정` 채널에 반영된다. `/일정`은 이번 달 달력을 보여주고 이전/다음 달 버튼으로 고정 달력을 이동할 수 있다. `/일정 행사이름:<이름>`은 등록된 행사와 마감 날짜를 검색한다. 새 프로젝트 카테고리에는 프로젝트·기획안·자료·토론·개발·검수 채널만 둔다. 기존 프로젝트 카테고리 정리 시 마커가 맞는 빈 채널만 제거하고 메시지가 있는 채널은 보존한다.

## 개발 검증

```bash
npm ci
npm test
npm run build
git diff --check
```

테스트에는 Calendar, Scrum, GitHub identity, project migration/repair, task sync, Code Review aggregation, OAuth, setup doctor, Docker deployment contract가 포함됩니다.

## 구인윤 워크스페이스

이 앱은 구인윤 저장소의 npm workspace `apps/discord`입니다. 출처 커밋과 통합 후 변경, GitHub·Google SDK 배치 결정은 [`ORIGIN.md`](ORIGIN.md)에 있습니다. 저장소 루트에서 `npm run typecheck:discord`, `npm run test:discord`로 검증합니다.

## 활동 기반 스크럼 초안

F-3는 전날 KST의 활동 기록을 기존 스크럼 작성 모달의 빈 DID에만 넣는다. 사용자가 확인하고 제출하면 기존 저장·표시 절차로 반영한다.

- `SCRUM_ACTIVITY_API_URL`은 loopback HTTP 원장 주소다.
- `SCRUM_ACTIVITY_API_TOKEN`은 activity:read 전용 토큰이다.
- `SCRUM_ACTIVITY_BINDINGS`는 합성 예시로 `[{"guildId":"fixture-guild","localProjectId":"fixture-project","userId":"fixture-user","backendProjectId":"PRJ-1","actorRef":"opaque:fixture"}]` 형태다.
- 백엔드에는 대응하는 프로젝트 grant와 `CAREERON_V1_ACTIVITY_SCRUM_ACTOR_GRANTS`가 필요하다. 실제 사용자 매핑과 운영 principal 설정은 별도 승인 뒤 비밀·설정 관리 경로에 둔다.

잘못된 매핑·권한 없음·응답 오류·조회 시간 초과는 수동 작성으로 돌아간다. 조회와 본문 읽기는 400ms·64KiB, 표시 초안은 근거 URL을 자르지 않는 900자 이내다. 초안 일부만 표시하면 DID 라벨에 일부임을 표시한다. 채널 권한 재조회를 포함한 실제 Discord 전체 응답 시간은 별도 검증이 필요하다.

## 팀원 모집 (F-13)

프로젝트 리드가 프로젝트 채널에서 `/recruit open`으로 모집 글을 올리고, 팀원은 글의 버튼으로 지원한다.

- `/recruit open`: 프로젝트 카테고리 관리 권한(채널 관리)이 있는 사람만 쓴다. 모달에 역할(쉼표·줄바꿈), 필요 기술, 마감(KST `YYYY-MM-DD` 또는 `YYYY-MM-DD HH:mm`, 90일 이내), 인원(1~20, 선택), 백엔드 프로젝트 id(선택)를 적는다.
- 모집 글: 역할·기술·인원·마감·백엔드 프로젝트·지원/합류 수만 공개한다. 멘션 알림을 보내지 않는다. 버튼은 [지원하기] [내 지원 취소·삭제] [지원자 보기 (리드)] [모집 마감 (리드)].
- 지원: 역할을 고르고 한 줄 소개(선택, 300자)를 적는다. 소개는 리드의 비공개(ephemeral) 검토 화면에만 보이고 수락·거절하면 지워진다. 이메일·전화번호는 받지 않는다.
- 수락·거절과 마감은 모집한 리드만 한다. 같은 사람을 다시 수락해도 팀원 기록은 프로젝트당 하나다. 인원이 차거나 마감 시각이 되면 새 지원을 막는다(5분 주기 점검). 마감 뒤에도 대기 지원자는 결정할 수 있다.
- `/recruit mine`은 내 지원 현황만, `/recruit forget`은 이 서버의 내 지원·팀원 기록·내가 연 모집을 모두 지운다. 마감 30일 뒤 모집과 지원 기록은 자동 삭제된다. 서버 초기화(`!관리자권한초기화`)도 함께 지운다.
- 저장: `data/team-recruit.json`(0600, 원자적 쓰기, 손상 시 덮어쓰지 않고 멈춤). 저장하는 신원은 Discord 사용자 id뿐이고 프로필·DM·메시지 본문은 읽지 않는다.

## 분리 서버 역할 작업 브리지 (BOT-01)

GSMSV 두 서버의 역할 배치와 환경 변수 연결 순서는 [`BOT-01-GSMSV-DEPLOYMENT.md`](../../docs/program/BOT-01-GSMSV-DEPLOYMENT.md)에 있다. 문서는 무비밀 설정표이며 어떤 설정도 실제 서버에 적용하지 않는다.

`role-task-ledger.ts`는 역할별 작업을 SQLite에 저장하고, `role-task-api.ts`는 기존 integration HTTP server에 인증 handler만 제공한다. 두 봇 서버는 `role-task-worker.ts`로 coordinator를 HTTPS outbound polling하며 listener를 열지 않는다. coordinator의 HTTP listener는 기존 `WEBHOOK_HOST` 기본값인 `127.0.0.1`을 유지한다. 외부 접근에는 창업자가 설정한 TLS reverse proxy가 필요하다.

- `ROLE_TASK_COORDINATOR_ENABLED=true`일 때만 coordinator 원장을 연다. `ROLE_TASK_ISEOL_TOKEN`과 `ROLE_TASK_GUINYOON_TOKEN`은 각각 24자 이상이며 서로 달라야 한다. 파일은 `ROLE_TASK_DATABASE` 또는 `data/role-tasks.sqlite`에 둔다.
- 각 bot host는 `ROLE_TASK_WORKER_ENABLED=true`, 자기 역할에 맞는 `ROLE_TASK_WORKER_ROLE`, `ROLE_TASK_COORDINATOR_URL`(HTTPS), `ROLE_TASK_WORKER_TOKEN`, `ROLE_TASK_WORKER_ID`를 설정해야 한다. worker ID는 coordinator의 `ROLE_TASK_ISEOL_WORKER_ID`(기본 `iseol-server`) 또는 `ROLE_TASK_GUINYOON_WORKER_ID`(기본 `guinyoon-server`)와 정확히 일치해야 한다. claim 시 bearer token의 역할·worker ID 조합도 검증한다.
- GPT task handler는 해당 host의 `iseol` 또는 `guinyoon` profile만 사용한다. `codex.*` 작업은 구인윤 역할과 기획 digest·버전에 묶인 owner approval이 없으면 queue에 넣을 수 없다.
- 만료된 queued task는 `expired`; lease를 잃은 실행은 외부 호출 여부가 불명확하므로 `uncertain`으로 남고 자동 재실행하지 않는다. provider token은 task payload에 넣지 않는다.

이 브리지는 현재 기본 비활성이다. 공모전/project workflow는 조사·기획 토론·GPT 리뷰를 역할별 task로 enqueue하고 결과를 workflow artifact로 기록한다. 이설·구인윤 토론 발언과 리뷰 요약은 각자 역할 worker가 자기 Discord 계정으로 프로젝트 채널에 게시한다. 개발·보안·코드 리뷰 단계는 승인 기획 digest를 붙여 구인윤 server의 Codex worker에 넘기며 Codex CLI workspace allowlist를 다시 확인한다.

`ROLE_TASK_DEBATE_ENABLED=true`와 coordinator를 함께 켜면 이설 coordinator의 `/debate start`가 두 역할별 GPT worker를 순서대로 실행하고 발언은 각 bot 계정으로 게시한다. 이설과 구인윤의 `/debate start|result|stop|decide`는 같은 durable session을 사용한다. 구인윤 쪽 명령은 별도 `ROLE_TASK_DEBATE_REMOTE_ENABLED=true`, HTTPS coordinator URL, 구인윤 역할 worker token/ID가 있어야 하며 오너 ID와 worker ID를 서버에서 다시 검증한다. 같은 시작 interaction이 재전달되면 Discord root message ID로 기존 session을 돌려줘 중복 session을 만들지 않는다. `/debate stop`은 현재 이벤트 ID를 요구하고 실행 중 GPT role task도 취소 상태로 전환한다. `/debate decide`의 수정 요청은 새 자동 검토를 시작한다. coordinator 재시작 때 active session은 저장된 이벤트의 idempotency key로 이어받는다. 답글 기반 명시 멘션은 원장 세션·오너·현재 차례·root message가 일치할 때만 처리한다. 모든 기능은 기본 off이며 slash command 실제 등록은 별도 동작이다. 모바일/실서버 TLS, restart/중지, Discord 권한, 명령 UX와 메시지 검수는 아직 하지 않아 운영 완료로 간주하지 않는다.

`/guinyoon status`는 서버가 이미 가지고 있는 상태만 보여준다: 저장된 GPT 연결 정보, 구성된 Codex workspace 수(실제 Codex 로그인은 작업 전까지 미검증), role task relay의 최근 성공 응답 시각/마지막 안전 오류 코드, remote debate 설정 여부다. 상태 조회로 GPT 모델·quota를 호출하지 않으며 relay가 켜져 있어도 coordinator 응답을 한 번 받기 전에는 연결됨으로 표시하지 않는다.

백엔드 연결:

- `TEAM_RECRUIT_API_URL`(loopback)과 `TEAM_RECRUIT_API_TOKEN`(team:read 주체)을 두면 모집 글의 백엔드 프로젝트 id를 기존 `GET /v1/projects/{projectId}/tasks?limit=1`로 확인한다. 404면 글을 올리지 않고, 그 밖의 실패는 "확인 못 함"으로 표시한다. 설정이 없으면 "백엔드 연결 설정 없음"이다.
- `TEAM_RECRUIT_ACTOR_BINDINGS`는 합성 예시로 `[{"guildId":"fixture-guild","userId":"fixture-user","actorRef":"opaque:fixture"}]` 형태다. actorRef는 운영자가 정한 불투명 값이며 Discord id를 담을 수 없다. 중복이나 형식 오류가 있으면 전체를 쓰지 않는다.
- /v1에는 아직 팀원 등록(쓰기) 경로가 없다(Needs backend). 수락하면 팀원 기록에 `needs_backend`(actorRef 있음) 또는 `needs_actor_binding`으로 남기고 백엔드에는 아무것도 보내지 않는다. 백엔드로 보낼 값은 프로젝트 id, actorRef, 역할뿐이며 Discord id·소개·이름은 보내지 않는다. 실제 매핑과 운영 principal 설정, 명령 등록은 별도 승인 대상이다.
