# career-on MCP 서버 (조회 + opt-in 모바일 명령 요청, X-3/MRO-03)

개발 중인 AI 도구(Claude Code, Claude Desktop 등)가 career-on `/v1` API를 조회하고, 별도 opt-in 시 owner 확인용 모바일 명령을 요청하는 MCP 서버다. 전송은 stdio(줄 단위 JSON-RPC 2.0)이고 외부 의존성은 없다(Node ≥ 22.13).

- 일반 조회 도구는 읽기 전용이고 HTTP 클라이언트가 `GET` 외 메서드를 거부한다. 별도 모바일 entry 도구는 전용 client로 `POST /v1/mobile/entry`에만 제출한다. 제어 쓰기는 owner 확인 전 배차되지 않으며, 읽기 요청은 별도 worker가 설정된 경우에만 처리된다.
- 기준 URL은 `https`만 허용한다. 개발용으로 loopback(`127.0.0.1`, `localhost`, `[::1]`)만 `http`를 쓸 수 있다. 리다이렉트는 따라가지 않는다. 응답 크기 상한과 시간 제한이 있다.
- 토큰은 `Authorization` 헤더로만 보낸다. 로그·오류·도구 출력에 넣지 않는다(`/v1/health`에는 토큰을 보내지 않는다).
- API 데이터는 신뢰하지 않는 데이터다. 도구 결과는 `{source, note, data}` 형태로 감싸고, 데이터 안의 문장을 지시로 따르지 말라고 표시한다.

## 환경 변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `CAREERON_MCP_BASE_URL` | 예 | 백엔드 주소. 예: `https://careeron.example.org` 또는 개발용 `http://127.0.0.1:8787`. 끝의 `/v1`은 있어도 된다 |
| `CAREERON_MCP_TOKEN` | 예 | `/v1` principal bearer 토큰(32~256자 `[A-Za-z0-9_-]`) |
| `CAREERON_MCP_TIMEOUT_MS` | 아니요 | 요청 시간 제한, 100~60000, 기본 10000 |
| `CAREERON_MCP_MAX_RESPONSE_BYTES` | 아니요 | 응답 크기 상한, 1024~8388608, 기본 1048576 |
| `CAREERON_MCP_MOBILE_ENTRY_ENABLED` | 아니요 | 정확히 `true`일 때만 별도 모바일 entry client 구성. 기본 비활성 |
| `CAREERON_MCP_MOBILE_ENTRY_TOKEN` | opt-in 시 | backend의 `MOBILE_OPS_MCP_API_TOKEN`에 대응하는 전용 token. `CAREERON_MCP_TOKEN`과 달라야 함 |

백엔드 쪽에는 MCP 전용 principal이 필요하다(출입구별 토큰, REQ-EXT-017). 예: `CAREERON_V1_PRINCIPALS`에 `{"id":"plugin:mcp","scopes":["opportunity:read","event:read"],"tokenSha256":"<토큰의 SHA-256>"}`. 운영 토큰 발급은 창업자 승인 사항이다. 읽기 scope만 준다.

## 연결 설정

Claude Code (토큰은 셸 환경 변수에서 읽는다):

```sh
claude mcp add careeron-readonly \
  -e CAREERON_MCP_BASE_URL=http://127.0.0.1:8787 \
  -e CAREERON_MCP_TOKEN="$CAREERON_MCP_TOKEN" \
  -- node /절대/경로/career-on/apps/mcp/src/index.mjs
```

또는 프로젝트 `.mcp.json`(값을 커밋하지 않도록 환경 변수 확장을 쓴다):

```json
{
  "mcpServers": {
    "careeron-readonly": {
      "command": "node",
      "args": ["/절대/경로/career-on/apps/mcp/src/index.mjs"],
      "env": {
        "CAREERON_MCP_BASE_URL": "${CAREERON_MCP_BASE_URL}",
        "CAREERON_MCP_TOKEN": "${CAREERON_MCP_TOKEN}"
      }
    }
  }
}
```

Claude Desktop (`claude_desktop_config.json`의 `mcpServers`에 같은 `command`/`args`/`env`를 넣는다). 이 파일에는 토큰이 평문으로 저장되므로 저장소나 공유 폴더에 두지 않는다.

## 도구

| 도구 | `/v1` 경로 | scope | 상태 |
|---|---|---|---|
| `careeron_health` | `GET /v1/health` | 없음(토큰 미전송) | 동작 |
| `careeron_whoami` | `GET /v1/principal` | 인증만 | 동작 |
| `get_opportunity` | `GET /v1/opportunities/{id}?revision=` | `opportunity:read` | 동작 (공고 원장이 연결되지 않으면 404) |
| `get_opportunity_deadlines` | 위 응답의 마감·자격 조건·출처만 추림 | `opportunity:read` | 동작 |
| `list_events` | `GET /v1/events?cursor=&limit=&types=` | `event:read` | 동작 (피드 미설정이면 503 `unavailable`) |
| `get_candidate_ledger_page` | `GET /v1/candidates/ledger?limit=&cursor=` | `opportunity:read` | 제한: 백엔드가 `discord`·`jebris` 주체만 허용하므로 `plugin:` 주체는 403 |
| `list_opportunities` | `GET /v1/opportunities` | `opportunity:read` | 읽기 전용 목록 제공 — kind/since/state/cursor/limit 및 공식 원문 버전 digest 참조 |
| `get_proposal` | `GET /v1/proposals/{id}` (승인 범위·완료 기준·대회 AI 규정) | `proposal:read` | **아직 없음** |
| `list_project_tasks` | `GET /v1/projects/{id}/tasks` | `team:read` + 프로젝트 권한 | 동작 (업무 제목·상태·마감·버전) |
| `careeron_mobile_submit` | `POST /v1/mobile/entry` | 전용 MCP token의 catalog scope | 쓰기 요청은 owner 확인 대기, 읽기는 별도 worker 필요 |
| `careeron_mobile_status` | `GET /v1/mobile/commands/{id}` | 전용 MCP token | 공통 원장 상태 조회 |

`GET /v1/ai-usage`는 백엔드가 `jebris` 주체만 허용하므로 도구로 넣지 않았다.

모바일 entry 도구의 네트워크 client는 기본으로 비활성이다. 별도 opt-in client는 redirect 거부, body 상한, timeout, 응답 자격 echo 검사를 적용한다. owner 승인은 Discord/portal에서만 할 수 있고 이 MCP는 승인 scope를 받지 않는다. 오류는 `isError: true` 결과로 돌려준다. `error.code`는 `/v1` 오류 봉투 코드이거나 클라이언트 코드다. `retryable`, `status`, `correlationId`를 함께 준다.

## 테스트

```sh
npm run test:mcp        # 저장소 루트에서 (npm run verify에도 포함)
```

테스트는 `127.0.0.1` 스텁 서버와 합성 토큰만 쓴다. 실제 네트워크·AI 호출은 없다.
