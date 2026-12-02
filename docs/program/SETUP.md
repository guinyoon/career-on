# 개발 환경 세팅

신규 합류자가 첫날 세 저장소의 검증 명령을 초록으로 만드는 데 필요한 것만 적는다.
**[확인]** 표시는 2026-12-01에 Windows 11 + Git Bash에서 실제로 실행해 본 명령이다.

## 1. 공통

| 도구 | 버전 | 이유 |
|---|---|---|
| Git | Git for Windows 기본 설치 | 시스템 설정이 `core.autocrlf=true`다 [확인]. 구인윤은 `.gitattributes`로 LF를 고정했다 (S0-17) |
| Node.js | 22.x, 22.13 이상 (`career-on/package.json` engines) | 확인한 버전: v22.23.2 [확인] |
| JDK | 17 이상 (`--release 17`로 컴파일) | 확인한 버전: OpenJDK 21.0.12.1 [확인] |
| Python 3 (선택) | — | YAML 검사 등 보조 스크립트 |

- 저장소를 받는 위치: `GUINYOON/` 아래에 `career-on-codex`, `iseol-bot`, `jebris`를 나란히 둔다. 이 배치를 전제로 AGENTS.md가 상대 경로를 쓴다.
- git 작성자: 저장소마다 로컬로 설정한다 (`git config user.name/user.email`). PC 전역 설정은 바꾸지 않는다 (D11).
- 작업 폴더: 작업마다 `git worktree add ../.worktrees/<repo>-<TASK-ID> -b <branch> develop` (WORKFLOW §3).

## 2. 구인윤 (`career-on-codex`)

```bash
npm ci --ignore-scripts      # 외부 의존성 0. lockfile만 있다
npm run verify               # [확인] 769개 중 757 pass/0 fail/12 skip (develop 794afa2, 2026-12-02)
npm run typecheck:discord    # [확인] exit 0 (apps/discord = 이설, P1-C)
npm run test:discord         # [확인] 토큰 없이 193/193
npm run program:check        # 작업 목록 일관성 [확인]
npm run docs:erd             # ERD 재생성. 임시 DB만 사용 [확인]
```
- 운영 데이터 폴더 `.enterprise-data`, `.enterprise-staging`은 저장소에 없고 만들지 않는다. 원본 `GUINYOON/career-on`에만 있다.
- 포털·회사 서버 실행 명령은 README의 V1 절을 따른다. 운영 데이터를 쓰는 실행은 창업자 승인이 필요하다.

## 3. 이설 (`iseol-bot`) — 보존용

P1-C(2026-12-02) 이후 이설 코드는 구인윤 `apps/discord`에 있다. 새 작업은 그쪽에서 한다. 이 저장소는 운영 봇 전환(B3) 전까지 원본으로 보존한다.

```bash
npm ci
npx tsc --noEmit -p .        # [확인] exit 0
npm test                     # P0-04 반영 후: 토큰 없이 148/148 [확인, 브랜치 fix/P0-04]
```
- `.env`는 `.env.example`을 복사해서 만든다. **테스트에는 `.env`가 필요 없다.** 실제 토큰을 테스트에 넣지 않는다.
- 봇 실제 실행(`npm run dev`, Docker, pm2)은 운영 토큰이 필요하므로 창업자 승인 후에만 한다.

## 4. 제브리스 (`jebris`)

```bash
bash tools/run-tests.sh
bash tools/run-tests.sh --fetch-servlet-api
```

```powershell
powershell -NoProfile -File tools/run-tests.ps1
powershell -NoProfile -File tools/run-tests.ps1 -FetchServletApi
```

- 공유 계약 fixture 검사(P0-03)는 `JEBRIS_CONTRACTS_DIR=../career-on-codex/contracts/v1`을 지정한다. 경로가 없으면 명시적으로 건너뛰고, 잘못된 경로는 실패한다. [확인] develop `1627968`에서 테스트 클래스 25개와 전체 컴파일 61개 통과. `JEBRIS_REQUIRE_NODE=1`이면 GestureCommandsTest의 Node 검사를 건너뛰지 않는다.
- 두 번째 명령은 P0-05(develop `124e2f7`)에 추가됐다. Jakarta Servlet API 6.0.0을 Maven Central에서 받아 `tools/servlet-api.sha256`으로 확인한 뒤 `build/dependencies/`에 저장한다. 이후 같은 명령은 캐시를 다시 검증해 사용한다. 이미 받은 JAR은 `JEBRIS_SERVLET_API`에 경로를 지정한다. 이 경로도 같은 SHA-256 검사를 거친다. 검증에 실패한 캐시 파일만 제거하고 다시 실행한다.
- 전체 컴파일은 Java 17을 대상으로 한다. Oracle·Tomcat 실행은 필요 없다. [Jakarta Servlet 6.0 배포 좌표](https://jakarta.ee/specifications/servlet/6.0/)
- 웹앱 실행: `start_jebris.bat`. Tomcat 10.1(`C:\tomcat`), Oracle 11g XE, `src/main/java/config.properties`(예시 파일에서 복사, AI Hub 키)가 필요하다. 이 PC에는 Tomcat이 없다 [확인] (HANDOVER B6).
- `sql/02_schema.sql`은 기존 테이블을 DROP한다. 운영 DB에 실행하지 않는다.

## 5. 승인 요청과 기록

| 하려는 일 | 누가 승인 | 기록 위치 |
|---|---|---|
| 로컬 브랜치·커밋·테스트·feature-list 범위 코드 변경 | 이미 승인됨 (D9) | feature-list evidence |
| 로컬 `develop` 통합 (일반 변경) | 조율자 (작성자가 아닌 사람·세션) | WORKFLOW §5.1, PROGRESS |
| `risk:*` 변경 통합 | 창업자 확인 | PROGRESS에 "창업자 확인 YYYY-MM-DD" |
| push, PR, 머지, 배포, 외부 효과, AI Hub·유료 호출, 실제 개인 데이터 | 창업자, 매번 | HANDOVER §6, PROGRESS |
| 제브리스 원격(`yeondon125/jebris`) 반영 | 저장소 소유자의 쓰기 권한 또는 포크 PR (HANDOVER B2) | HANDOVER §5 |
