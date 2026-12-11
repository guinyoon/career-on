# BOT-01 두 서버 배치표

## 역할 배치

| 서버 | 앱/역할 | 책임 |
| --- | --- | --- |
| `ssh.gsmsv.site:24160` | 기존 이설 앱 · coordinator + `iseol` worker | durable 작업 원장, 이설 GPT/Codex 계정, 두 역할 작업 중계, 이설 Discord 게시 |
| `ssh.gsmsv.site:24136` | 신규 구인윤 앱 · `guinyoon` worker | 구인윤 GPT/Codex 계정, 코드 개발·검수, 구인윤 Discord 게시 |

구인윤 서버는 coordinator listener를 열지 않는다. 두 worker 모두 coordinator로 HTTPS outbound 요청을 보낸다. coordinator의 `WEBHOOK_HOST`는 `127.0.0.1`로 두며, 이설 서버에 외부 진입점이 필요하면 TLS reverse proxy만 `/v1/role-tasks/*`를 loopback `WEBHOOK_PORT`(기본 `8787`)로 전달한다. 8787, 1455, 7790, 9333을 공용 인터넷에 직접 열지 않는다.

## 비밀값 준비

- Iseol 역할 토큰과 Guinyoon 역할 토큰은 각각 독립된 무작위 값(최소 32자)을 만든다. 토큰은 Iseol coordinator의 `ROLE_TASK_ISEOL_TOKEN`·`ROLE_TASK_GUINYOON_TOKEN`과 각 서버 worker의 대응 `ROLE_TASK_WORKER_TOKEN`에 같은 값으로 저장한다.
- `CHATGPT_PLAN_STORAGE_KEY`는 서버마다 다른 32바이트 base64url 값이다. 생성한 키를 암호 관리자에 보관하고 서버별 비밀 환경 변수에만 둔다. GPT OAuth 연결 정보는 각 Linux 서버의 로컬 `data/chatgpt-profiles.enc`에 저장되며 다른 서버와 파일을 공유하지 않는다.
- `.env`와 SQLite 데이터 디렉터리는 저장소 밖에 두고 소유자만 읽을 수 있게 관리한다. Discord bot token, GPT 저장 키, 역할 토큰, GitHub token을 채널·작업 payload·로그에 넣지 않는다.

## Iseol 서버 `24160`

Iseol 앱 `.env`에 coordinator와 Iseol worker를 함께 설정한다. 기존 Discord token은 Iseol 서버 값 그대로 유지한다.

```dotenv
ROLE_TASK_COORDINATOR_ENABLED=true
ROLE_TASK_ISEOL_TOKEN=<unique-iseol-role-token>
ROLE_TASK_GUINYOON_TOKEN=<different-guinyoon-role-token>
ROLE_TASK_ISEOL_WORKER_ID=iseol-server
ROLE_TASK_GUINYOON_WORKER_ID=guinyoon-server
ROLE_TASK_DATABASE=data/role-tasks.sqlite

ROLE_TASK_WORKER_ENABLED=true
ROLE_TASK_WORKER_ROLE=iseol
ROLE_TASK_WORKER_ID=iseol-server
ROLE_TASK_WORKER_TOKEN=<same-value-as-ROLE_TASK_ISEOL_TOKEN>
ROLE_TASK_COORDINATOR_URL=https://<owner-configured-tls-host>
ROLE_TASK_CODEX_WORKSPACE_ID=career-on

ROLE_TASK_DEBATE_ENABLED=true
PROJECT_WORKFLOW_ENABLED=true
MODEL_OWNER_DISCORD_IDS=<founder-discord-user-id>
CHATGPT_PLAN_PROFILE=iseol
CHATGPT_PLAN_STORAGE_KEY=<unique-32-byte-base64url-key-for-this-server>
CHATGPT_PLAN_SSH_TUNNEL_COMMAND=ssh -N -L 1455:127.0.0.1:1455 -p 24160 ubuntu@ssh.gsmsv.site

CODEX_WORKFLOW_ENABLED=true
CODEX_CLI_JS=/home/ubuntu/.npm-global/node_modules/@openai/codex/bin/codex.js
CODEX_HOME=/home/ubuntu/.codex

DUAL_BOT_DEBATE_ENABLED=false
DUAL_BOT_DEBATE_COMMANDS_ENABLED=false
PROJECT_GITHUB_WRITES_ENABLED=false
```

`PROJECT_GITHUB_REVIEW_ENABLED`와 `PROJECT_GITHUB_REPOSITORIES`는 읽을 저장소와 권한을 확인한 뒤에만 별도로 설정한다. 저장소 선택은 프로젝트 단위로 하며 allowlist 밖 저장소는 거부된다. 실제 GitHub 이슈/PR 쓰기 플래그는 이 설정표에서 켜지 않는다.

## 구인윤 서버 `24136`

구인윤 앱 `.env`에 구인윤 worker와 Codex를 설정한다. coordinator는 꺼둔다.

```dotenv
ROLE_TASK_COORDINATOR_ENABLED=false
ROLE_TASK_WORKER_ENABLED=true
ROLE_TASK_WORKER_ROLE=guinyoon
ROLE_TASK_WORKER_ID=guinyoon-server
ROLE_TASK_WORKER_TOKEN=<same-value-as-ROLE_TASK_GUINYOON_TOKEN-on-iseol>
ROLE_TASK_COORDINATOR_URL=https://<same-owner-configured-tls-host>

ROLE_TASK_DEBATE_REMOTE_ENABLED=true
GUINYOON_OWNER_DISCORD_IDS=<founder-discord-user-id>
CHATGPT_PLAN_PROFILE=guinyoon
CHATGPT_PLAN_STORAGE_KEY=<different-32-byte-base64url-key-for-this-server>
CHATGPT_PLAN_SSH_TUNNEL_COMMAND=ssh -N -L 1455:127.0.0.1:1455 -p 24136 ubuntu@ssh.gsmsv.site

CODEX_EXECUTION_ENABLED=true
CODEX_WORKFLOW_ENABLED=true
CODEX_WORKSPACES={"career-on":"/srv/career-on"}
CODEX_MODEL_WORKSPACE=career-on
CODEX_JOBS_DATABASE=data/codex-jobs.sqlite
```

`/srv/career-on`은 이설 서버 경로가 아니라 구인윤 서버에서 실제 checkout한 별도 작업 경로여야 한다. Codex CLI가 서버별 별도 계정으로 로그인되어 있고 allowlist 경로가 존재하는지 확인한 후 실행 플래그를 켠다. `CODEX_WORKFLOW_ENABLED=true`는 공모전 조사·기획 역할 호출 중 이설 관점은 이설 서버의 Codex CLI, 구인윤 관점은 구인윤 서버의 Codex CLI로 처리한다. 두 서버 모두 `gpt-6-luna` 모델과 `medium` reasoning을 사용한다. 이 작업은 빈 임시 폴더에서 읽기 전용으로 실행하며 조사 목적에만 Codex live web search를 요청한다. `CODEX_EXECUTION_ENABLED`와 달리 workflow planning은 코드 workspace를 읽거나 수정하지 않는다. 이설 coordinator의 `ROLE_TASK_CODEX_WORKSPACE_ID`는 개발 handoff를 구인윤 Codex worker로 보낸다. 이설 서버의 `CODEX_EXECUTION_ENABLED`는 비워 두거나 `false`로 둔다.

공모전 workflow의 이설 관점 요청은 이설 서버 Codex 계정, 구인윤 관점 요청은 구인윤 서버 Codex 계정으로 실행된다. 두 계정은 각 서버의 `CODEX_HOME`에 독립적으로 저장되며, 각 CLI는 `gpt-6-luna`와 `medium`으로 고정한다. `/gpt` 명령은 기존대로 사용할 수 있지만 공모전 workflow는 GPT로 fallback하지 않는다. 해당 역할 서버에서 Codex CLI가 없거나 로그인되지 않았으면 명시적 작업 실패로 남으며 다른 계정으로 자동 대체하지 않는다.

## 연결 확인 순서

1. 서버별 TLS 프록시가 유효하고 `/v1/role-tasks/*`가 이설 loopback API에만 전달되는지 운영자가 확인한다. 방화벽의 직접 public port 노출은 확인하고 닫는다.
2. 기존 각 봇 앱을 해당 서버에서 시작한다. 이설 로그에 coordinator와 `role=iseol`, 구인윤 로그에 `role=guinyoon` outbound worker가 켜졌는지 확인한다.
3. 각 서버의 로컬 profile을 별도 OAuth로 연결한다. Iseol Discord에서 `/gpt connect profile:이설`, Guinyoon Discord에서 `/gpt connect profile:구인윤`을 쓴다. 명령이 표시한 SSH tunnel은 해당 PC PowerShell에서 실행해 유지하고, OAuth URL은 같은 PC 브라우저에서 연다.
4. 구인윤에서 `/guinyoon status`를 확인한다. relay가 coordinator에 연결되기 전에는 연결 완료로 표시하지 않으며, Codex workspace는 실제 설정에 성공한 수만 표시한다.
5. 창업자가 검수용 최소 `/debate start`를 명시적으로 실행한 뒤 두 봇의 역할 발언·중지·결과를 확인한다. 이는 실제 GPT 사용량을 발생시키며, 이 문서를 작성하는 동안 실행하지 않았다.
6. 기능이 안정된 뒤에만 project workflow와 선택적 GitHub 읽기를 켠다. 계획 승인, 개발 시작, GitHub 쓰기, merge, 배포, 제출은 각각 별도 창업자 승인을 유지한다.

이 문서는 설정 준비표이며 실제 `.env`, TLS, Discord 명령 등록, OAuth 연결, 서버 재시작 또는 배포를 수행한 기록이 아니다. 토큰·키가 없는 현재 기본 상태는 계속 비활성이다.
