# career-on CLI (조회 + opt-in 모바일 명령 요청, X-8/MRO-03)

career-on `/v1` API를 터미널에서 **조회하고 파일로 내보내는** 명령행 도구다. 외부 의존성은 없다(Node ≥ 22.13). 설계는 MCP 서버(`apps/mcp/`, X-3)와 같다.

- 일반 `/v1` 조회·내보내기 명령은 읽기 전용이며 HTTP 클라이언트가 `GET` 외 메서드를 연결 전에 거부한다(`src/http-client.mjs`). 별도 `mobile` 명령만 opt-in/전용 토큰으로 공통 모바일 entry를 호출한다. 제어 요청은 owner 확인 전에는 배차되지 않는다. 읽기 요청 실행에는 별도 worker가 필요하다.
- 기준 URL은 `https`만 허용한다. 개발용으로 loopback(`127.0.0.1`, `localhost`, `[::1]`)만 `http`를 쓸 수 있다. 리다이렉트는 따라가지 않는다. 응답 크기 상한과 시간 제한이 있다.
- 토큰은 **환경 변수로만** 받는다. `--token` 같은 인자는 거부하고 그 값을 다시 출력하지 않는다(명령행은 프로세스 목록과 셸 기록에 남는다). 토큰은 `Authorization` 헤더로만 보내고 출력·오류에 넣지 않는다(`health`는 토큰을 보내지 않는다).
- API 데이터는 신뢰하지 않는 데이터다. 실행하거나 해석하지 않는다. 표 출력과 CSV에서는 제어 문자(ESC 등)·양방향 제어·폭 0 문자를 지우고, JSON에서는 `\u` 이스케이프로 바꾼다. CSV 칸이 `= + - @`로 시작하면 앞에 `'`를 붙여 스프레드시트 수식으로 실행되지 않게 한다.

## 환경 변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `CAREERON_API` | 예 | 백엔드 주소. 예: `https://careeron.example.org`, 개발용 `http://127.0.0.1:8787`. 끝의 `/v1`은 있어도 된다 |
| `CAREERON_API_TOKEN` | `health` 외 | `/v1` principal bearer 토큰(32~256자 `[A-Za-z0-9_-]`) |
| `CAREERON_API_TIMEOUT_MS` | 아니요 | 요청 시간 제한, 100~60000, 기본 10000 |
| `CAREERON_API_MAX_RESPONSE_BYTES` | 아니요 | 응답 한 건 크기 상한, 1024~8388608, 기본 1048576 |

백엔드에는 CLI 전용 principal을 둔다(출입구별 토큰, REQ-EXT-017). 예: `CAREERON_V1_PRINCIPALS`에 `{"id":"plugin:cli","scopes":["opportunity:read","event:read"],"tokenSha256":"<토큰의 SHA-256>"}`. 운영 토큰 발급은 창업자 승인 사항이다. 읽기 scope만 준다.

## 실행

```sh
npm install                                   # 저장소 루트에서 한 번 (워크스페이스 링크)
export CAREERON_API=http://127.0.0.1:8787
read -rs CAREERON_API_TOKEN && export CAREERON_API_TOKEN   # 화면·기록에 남지 않게 입력
node apps/cli/src/index.mjs help              # 또는 npx careeron help
```

## 명령

| 명령 | `/v1` 경로 | scope | 출력 |
|---|---|---|---|
| `health` | `GET /v1/health` | 없음(토큰 미전송) | 표, `--json` |
| `whoami` | `GET /v1/principal` | 인증만 | 표, `--json` |
| `opportunities [--kind KIND] [--since ISO] [--state STATE] [--cursor CURSOR] [--limit N] [--json]` | `GET /v1/opportunities` | `opportunity:read` | JSON 목록·공식 원문 버전 digest |
| `opportunity <id> [--revision N]` | `GET /v1/opportunities/{id}` | `opportunity:read` | JSON (공고 원장이 연결되지 않으면 404) |
| `deadlines <id>` | 위 응답의 마감·자격 조건·출처만 | `opportunity:read` | 표, `--json` |
| `tasks <projectId> [--status STATUS] [--cursor C] [--limit N]` | `GET /v1/projects/{id}/tasks` | `team:read` + 프로젝트 권한 | 표, `--json` |
| `events [--cursor C] [--limit N] [--types a,b]` | `GET /v1/events` | `event:read` | 표, `--json` (피드 미설정이면 503 `unavailable`) |
| `events --all [--max-pages N]` | 위 경로를 처음부터 끝까지 | `event:read` | 표, `--json` |
| `candidates [--cursor C] [--limit N]` | `GET /v1/candidates/ledger` | `opportunity:read` | JSON. 백엔드가 `discord`·`jebris` 주체만 허용하므로 `plugin:` 주체는 403 |
| `mobile submit <command> --payload JSON --key KEY [--ttl-ms N]` | `POST /v1/mobile/entry` | 전용 CLI token의 명령 catalog scope | 공통 원장에 요청, owner 확인 대기 |
| `mobile status <commandId>` | `GET /v1/mobile/commands/{id}` | 전용 CLI token | 요청 상태 JSON |
| `export <대상> ...` | 아래 | | 파일 또는 표준 출력 |

내보내기:

```sh
careeron export events --out events.csv              # 전체 피드(최대 --max-pages, 기본 50쪽 × 100건), 확장자로 CSV 선택
careeron export events --types opportunity.revised --format json --out revised.json
careeron export deadlines OPP-1 --out deadlines.csv
careeron export opportunity OPP-1 --out opp-1.json
careeron export candidates --out -                   # '-' 또는 --out 생략 = 표준 출력
```

- 형식: `events`·`deadlines`는 `json`/`csv`, `opportunity`·`candidates`는 `json`만. `--format`이 없으면 `--out`이 `.csv`로 끝날 때 CSV, 아니면 JSON.
- **기존 파일은 덮어쓰지 않는다.** 대상 파일이 있으면 API를 호출하기 전에 멈춘다. 덮어쓰려면 `--force`. 새 파일은 배타적으로 만들고(`O_EXCL`) 소유자만 읽을 수 있게(0600) 만든다.
- JSON 파일은 `{source, resource, exportedAt, note, data}` 형태이고 `note`에 신뢰하지 않는 데이터라는 표시가 있다. 여러 쪽을 읽는 내보내기는 `data.complete`가 `false`면 `--max-pages`에서 멈춘 것이다(표준 오류에도 경고).
- CSV는 UTF-8 BOM과 CRLF를 쓴다(Excel에서 한글이 깨지지 않게).

종료 코드: `0` 성공, `1` API·네트워크·파일 오류, `2` 사용법·설정 오류(기존 파일 거부 포함). 오류는 `error <code> HTTP <status>: <message> [correlationId …]` 형태로 표준 오류에 쓴다. `code`는 `/v1` 오류 봉투 코드이거나 클라이언트 코드(`method_refused`, `redirect_refused`, `response_too_large`, `timeout`, `network_error`, `invalid_response`, `missing_token`, `http_<status>`)다.

## 아직 없는 것

- 공고 목록은 PS-I3의 opportunities 명령으로 제공한다. 기획안 CLI 조회는 여전히 별도 명령으로 제공하지 않는다.
- 일정 ICS(`GET /v1/calendar/feeds/{token}.ics`): 경로 안의 토큰이 자격 증명이라 CLI 인자로 받지 않는다. 캘린더 앱에서 피드 URL을 직접 구독한다.
- `GET /v1/ai-usage`: 백엔드가 `jebris` 주체만 허용한다.
- 모바일 entry는 기본 비활성이다. 사용 시 `CAREERON_CLI_MOBILE_ENTRY_ENABLED=true`와 `CAREERON_CLI_MOBILE_ENTRY_TOKEN`(읽기 token과 별도)을 설정한다. 전용 token은 backend의 `MOBILE_OPS_CLI_API_TOKEN`에 대응하며 owner 확인 identity와 gateway가 필요하다. worker가 비활성이면 queued 요청은 실행되지 않는다.

## 테스트

```sh
npm run test:cli        # 저장소 루트에서 (npm run verify에도 포함)
```

테스트는 `127.0.0.1` 스텁 서버와 합성 토큰만 쓴다. 실제 네트워크·AI 호출은 없다.
