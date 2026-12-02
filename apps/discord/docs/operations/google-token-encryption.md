# Google refresh token 암호화 (P1-K)

이설은 Google Calendar refresh token을 **암호화해서만** 저장한다.

| 항목 | 값 |
|---|---|
| 저장 파일 | `data/google-oauth.enc` (JSON: `version`, `alg`=`AES-256-GCM`, `iv`, `tag`, `ciphertext`. 모두 base64) |
| 암호화 | AES-256-GCM (`node:crypto`), 저장할 때마다 새 12바이트 IV, 인증 태그 16바이트, AAD `iseol/google-oauth-refresh-token/v1` |
| 키 | 환경 변수 `GOOGLE_TOKEN_KEY` = 32바이트 난수의 base64. Git, 로그, Discord, 모델 프롬프트에 넣지 않는다 |
| 쓰기 | `src/storage/atomic-file.ts`: 임시 파일 → fsync → rename. 같은 파일 쓰기는 프로세스 안에서 직렬화. POSIX에서 파일 권한 0600 |
| 레거시 파일 | `data/google-oauth.json` (평문 `{refreshToken}`). 새 코드는 이 파일을 토큰으로 **읽지 않는다**. 아래 이전만 한다 |

구현: `src/services/calendar/google-token-store.ts`. 로그에는 상태와 경로만 남고 토큰과 키는 남지 않는다.

## 키가 없을 때

- `GOOGLE_TOKEN_KEY`가 없거나 32바이트 base64가 아니면 Google Calendar 연동만 꺼진다. 봇의 나머지 기능은 그대로 동작한다.
- 시작 로그에 이유가 한 줄 나온다. `npm run doctor`는 `❌ Token 암호화 키 (GOOGLE_TOKEN_KEY)`로 표시한다.
- Discord 연동 도우미는 Google 로그인을 시작하지 않고 "관리자 설정 필요"(`GOOGLE_TOKEN_KEY`)로 안내한다. OAuth callback은 503으로 거부한다.
- `GOOGLE_REFRESH_TOKEN` 환경 변수 override는 기존 설치 호환용으로 그대로 동작한다(키와 무관). 새 설치에서는 비워 둔다.

## 키 만들기

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

출력값을 운영 비밀 저장소(서버 `.env` 또는 배포 플랫폼의 secret)에 `GOOGLE_TOKEN_KEY=`로 넣는다. 터미널 기록과 채팅에 남기지 않는다. 키를 잃으면 토큰을 복구할 수 없다. 이 경우 Discord에서 Google Calendar를 다시 연결하면 새 토큰이 저장된다.

## 기존 설치 이전 (1회)

조건: `data/google-oauth.json`이 있고 `GOOGLE_TOKEN_KEY`가 설정되어 있다.

1. 봇을 멈추기 전에 `data/` 전체를 평소 방식으로 백업한다(선택, 운영자 책임).
2. `.env`에 `GOOGLE_TOKEN_KEY`를 추가한다.
3. (선택) 평문 백업을 남기려면 `GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP=1`을 설정한다. **기본값은 평문을 남기지 않는다.**
4. 새 버전으로 봇을 시작한다. 시작 시 `initializeGoogleTokenStorage()`가:
   1. 평문 토큰을 읽어 암호화하고 `data/google-oauth.enc`에 원자적으로 쓴다.
   2. 다시 읽어 복호화 결과가 같은지 확인한다.
   3. 평문 파일을 삭제한다. opt-in이면 `data/google-oauth.json.plaintext-backup-<UTC 시각>`으로 이름만 바꾼다.
   4. 이미 `.enc`가 있으면 `.enc`가 우선이고 평문 파일은 삭제(또는 백업)만 한다.
5. 로그에 `Google refresh token을 data/google-oauth.enc로 암호화 이전했습니다.`가 나오는지 확인한다.
6. opt-in 백업을 만들었다면 동작 확인 후 백업 파일을 지운다.

키 없이 새 버전을 시작하면 이전은 건너뛰고 평문 파일은 그대로 남지만 사용하지 않는다(Calendar 꺼짐). 키를 설정하고 다시 시작하면 그때 이전된다.

이전 실패(파일 손상 등) 시 평문 파일은 그대로 두고 Calendar만 끈다. 로그에는 오류 종류만 나온다.

## 롤백

새 버전을 되돌려 예전 빌드(평문 `data/google-oauth.json`을 읽는 버전)로 돌아가야 할 때:

- **opt-in 백업이 있는 경우**: `data/google-oauth.json.plaintext-backup-<시각>`을 `data/google-oauth.json`으로 이름을 바꾸고 예전 빌드를 시작한다.
- **백업이 없는 경우 (기본)**: 아래 중 하나.
  1. 예전 빌드에서 Discord의 `Google Calendar 연결` 버튼으로 다시 승인한다(Google 로그인 1회). 가장 안전하다.
  2. 새 버전 코드와 `GOOGLE_TOKEN_KEY`가 있는 상태에서 `apps/discord`에서 평문 파일을 다시 만든다. 토큰은 화면에 출력되지 않고 파일(POSIX 0600)로만 쓰인다.

     ```bash
     node --import tsx --import dotenv/config -e "import('./src/services/calendar/google-token-store.ts').then(m => new m.GoogleOAuthTokenStore().restorePlaintextForRollback())"
     ```

  그 다음 예전 빌드를 시작한다.
- 롤백 후에도 `data/google-oauth.enc`는 남겨 둬도 된다. 다시 새 버전으로 올리면 `.enc`가 우선 사용되고 평문 파일은 삭제된다.

## 로컬 OAuth 도우미 (`npm run google:auth`)

`scripts/google-calendar-auth.ts`는 개발/설치용 로컬 승인 도구다.

- redirect는 loopback만 허용한다: `http://127.0.0.1|localhost|[::1]:<port>/<path>` (명시적 포트, query·fragment 없음).
- 요청마다 32바이트 난수 `state`를 붙이고 callback의 `state`가 일치해야 한다. 일치하는 state는 한 번만 쓰이고 5분 뒤 만료된다. 다른 state의 요청은 400으로 거부되지만 진짜 callback을 막지 않는다.
- 발급받은 refresh token은 `.env`에 쓰지 않고 `data/google-oauth.enc`에 암호화해서 저장한다. `GOOGLE_TOKEN_KEY`가 없으면 시작하지 않는다.
