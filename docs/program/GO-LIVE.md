# 운영 반영 체크리스트

2026-12-04 기록 · Codex A · 구인윤 기준 `b98939e`, 제브리스 기준 `3a36527`.

이 문서는 실행 계획이다. 체크되지 않은 운영 단계는 모두 창업자 승인 대기다. develop push 상시 승인은 운영 DB 접근·SQL·배포·main/upstream·PR·운영 설정·외부 발송·실호출 승인을 포함하지 않는다. 실행 담당자는 각 단계의 승인 일자·대상·정확한 SHA·실행 범위·결과·복구 담당자를 기록한다. 실패하면 다음 단계로 넘어가지 않는다.

근거는 [HANDOVER §6](HANDOVER.md#6-승인-범위-무엇이-허용되고-무엇이-별도-승인인가), [레인 공통 규칙](lanes/README.md), 제브리스 `AGENTS.md`·`README.md`·`tools/deploy-guard.sh`다. HANDOVER §4.1의 V15 명령은 과거 기록이다. 현재 Enterprise 목표 버전은 **V16**이며 아래 V16 스크립트를 직접 사용한다.

> P1-K2(2026-12-05, 미통합·창업자 확인 대기) 이후 develop 코드는 **V17**을 목표로 하며 `scripts/migrate-enterprise-data-v16.mjs`는 그 코드에서 실행을 거부한다. 아래 V16 절차는 V16을 목표로 하는 승인 SHA의 체크아웃에서만 유효하다. V17 코드로 반영한다면 같은 절차를 `scripts/migrate-enterprise-data-v17.mjs`로 바꾸고, V17 적용과 이설 상태 이전(`scripts/migrate-discord-state.mjs`)은 각각 별도 승인을 받는다.

## 0. 승인 전 준비 — 합성 검수만 완료

- [x] V16 스크립트 `scripts/migrate-enterprise-data-v16.mjs`를 확인했다. F-12 커밋 `c4dd542`에 이미 포함되어 있어 같은 스크립트로 리허설했다.
- [x] 다음 명령은 임시 합성 DB만 사용했고 44개 중 44 통과, 실패·건너뜀 0이었다. V15→V16의 새 테이블 3개, V12·V14 호환 이전, 읽기 전용 plan, 백업, 기존 행 보존, 재실행, 실패 시 원자적 롤백, 격리 복구와 권한 폐기를 검증했다.

  ```powershell
  node --test test/migrate-enterprise-data-v16.test.mjs test/schema-migration.test.mjs test/collection-failure-events.test.mjs
  ```

- [x] `sql/05_push_subscriptions.sql`·`sql/06_school_calendar_optin.sql`과 DAO·Servlet을 정적으로 대조했다. Oracle 연결이나 SQL 실행은 하지 않았다. 상세 범위는 §2다.
- [x] 제브리스에서 아래 합성 검사를 종료 0으로 실행했다. 전체 83개 소스 컴파일, 테스트 클래스 36/36, 배포 가드 30/30이다. DAO의 Oracle 실행을 증명하는 결과는 아니다. 기본 `bash`는 이 PC의 WSL 디스크 경로 오류로 시작에 실패하여 Git Bash를 명시해 실행했다.

  ```powershell
  $env:JEBRIS_REQUIRE_NODE='1'
  $env:JEBRIS_CONTRACTS_DIR='C:/Users/user/Documents/GUINYOON/.worktrees/career-on-GO-LIVE/contracts/v1'
  & 'C:/Program Files/Git/bin/bash.exe' tools/run-tests.sh --fetch-servlet-api
  ```

- [x] 구인윤 `npm run verify` 종료 0. 본체 996개 중 984 통과·실패 0·건너뜀 12, MCP 24/24, CLI 34/34. `node scripts/check-feature-list.mjs`도 종료 0이다.
- [ ] 운영자 지정과 실제 운영 경로·현재 스키마·이전 배포 SHA·백업 위치 확인을 승인받는다. 현재 작업에서 운영 DB와 개인 데이터는 열지 않았다.
- [ ] 승인된 릴리스 SHA와 독립 검토·CI를 고정한다. main/upstream 반영·PR은 별도 승인과 권한 있는 통합 담당자가 필요하다. 제브리스 배포 가드가 요구하는 upstream/main 포함 여부를 충족한다. 우회 옵션은 별도 승인 없이는 사용하지 않는다.
- [ ] 점검 창, 모든 writer·스케줄러·outbox 중지 방법, 재시작 담당자, 백업 보관·복원 시각과 예상 중단 시간을 정한다. 운영 supervisor 명칭은 아직 확인하지 않았으므로 임의의 서비스 중지 명령을 만들지 않는다.
- [ ] 기존 앱·DB·안전한 설정 백업의 복원 가능성을 운영자가 확인한다. 비밀값·구독 endpoint·학생 정보는 Git·대화·명령행·테스트 로그에 남기지 않는다.

## 1. Enterprise V16 — 운영 DB 이전 별도 승인

- [ ] **승인 V16**. 대상 Enterprise DB 경로와 SHA, 읽기 점검·백업·적용·복구 범위를 승인받는다. Personal DB에는 적용하지 않는다.
- [ ] 승인된 점검 창에 모든 writer를 종료한다. 열린 WAL·journal을 지우거나 무시하지 않는다. 기존 `.enterprise-data/ENTERPRISE` 표식과 `.enterprise-data/backups/`가 있는 실제 런타임 부모 폴더인지 확인한다. DB를 저장소로 복사하지 않는다.
- [ ] 아래 템플릿의 경로를 승인된 절대 경로로 확정한 뒤 실행한다. 스크립트는 **현재 폴더의 `.enterprise-data/enterprise.sqlite`**를 대상으로 삼는다. 저장소 위치를 DB 위치로 추측하지 않는다.

  ```powershell
  Set-Location -LiteralPath '<승인된 런타임 부모 폴더>' -ErrorAction Stop
  $approvedDatabasePath = '<승인된 enterprise.sqlite 절대 경로>'
  $observedDatabasePath = (Resolve-Path -LiteralPath '.enterprise-data/enterprise.sqlite' -ErrorAction Stop).Path
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals($approvedDatabasePath, $observedDatabasePath)) { throw 'DB 경로 불일치' }
  node '<승인된 코드 체크아웃>/scripts/migrate-enterprise-data-v16.mjs' --plan
  if ($LASTEXITCODE -ne 0) { throw 'plan 실패, 적용 중단' }
  ```

  운영자가 plan을 대조하고 적용을 확인한 뒤 **별도 단계**로 실행한다. 경로 확인은 적용 직전 반복한다.

  ```powershell
  Set-Location -LiteralPath '<승인된 런타임 부모 폴더>' -ErrorAction Stop
  $approvedDatabasePath = '<승인된 enterprise.sqlite 절대 경로>'
  $observedDatabasePath = (Resolve-Path -LiteralPath '.enterprise-data/enterprise.sqlite' -ErrorAction Stop).Path
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals($approvedDatabasePath, $observedDatabasePath)) { throw 'DB 경로 불일치' }
  node '<승인된 코드 체크아웃>/scripts/migrate-enterprise-data-v16.mjs' --apply
  if ($LASTEXITCODE -ne 0) { throw 'apply 실패, writer 재개 금지 및 종료 코드 확인' }
  ```

- [ ] 호환되는 V12·13·14·15만 이전한다. V15에서는 `collection_event_feed`, `collection_event`, `collection_failure_receipt`가 빈 상태로 추가된다. V12~14는 누락된 중간 스키마도 포함하므로 plan 전체를 검토한다. 이미 V16이면 apply는 변경 없이 끝난다.
- [ ] 출력된 `before-v16-v1-durability-*` 백업 디렉터리와 manifest·해시·행 수를 기록한다. 기존 테이블의 행 수·digest, FK·integrity 검사와 새 테이블 비어 있음을 확인한다. 과거 수집 실패는 소급 발행하지 않는다.
- [ ] 종료 1은 거부 또는 트랜잭션 롤백, 2는 사용법 오류다. 종료 3은 커밋 뒤 검증 실패이므로 writer를 계속 중지하고 복구 담당자에게 넘긴다. 성공한 것처럼 재시도하지 않는다.
- [ ] 구 P1-D `candidate-ledger.db`가 있으면 `--import-ledger`는 별도 범위를 승인받아 실행한다. V16에서만 가능하며 자체 백업·행 검증을 한다. 필수 마이그레이션에 묵시적으로 포함하지 않는다.
- [ ] 운영 범위 토큰과 `CAREERON_V1_COLLECTION_EVENT_BINDINGS`의 principal→workspace 매핑 변경도 별도 승인받는다. `event:read`만으로 작업공간 경계를 열지 않는다. 일반 피드와 `types=collection.failed` 커서는 서로 다르다.

**되돌리기**: 커밋 전 실패는 스크립트가 롤백한다. 커밋 뒤 자동 다운그레이드 명령은 없다. writer를 멈춘 상태에서 백업을 보존하고 먼저 새 디렉터리에 격리 복원한다.

```powershell
node '<승인된 코드 체크아웃>/scripts/recovery.mjs' restore-isolated '<출력된 백업 디렉터리>' '<아직 없는 격리 복원 디렉터리>'
```

이 명령은 운영 DB를 덮어쓰지 않는다. 복원본은 현재 V16으로 이전되며 principal·grant 폐기, 실행 fencing, 이벤트 epoch 회전을 적용하고 `ENTERPRISE` 표식 없이 격리한다. 이 복원본을 곧바로 운영에 연결하지 않는다. 운영 복원·재권한 부여·커서 초기화·outbox 재조정은 추가 승인된 운영 절차가 필요하다. V15 바이너리로 돌아가려면 V15 백업과 바이너리를 짝으로 복구해야 한다. 이후 기록의 유실 범위와 외부 발송 영수증을 검토한 뒤 담당자가 승인한다. 표식 생성이나 DB 덮어쓰기를 자동화하지 않는다.

## 2. 제브리스 sql/05·06 — 각각 별도 승인

**정적 확인 결과**: 두 파일은 CREATE TABLE만 포함하고 `WHENEVER SQLERROR EXIT FAILURE`로 SQL 오류에서 종료한다. MEMBER 기본키를 참조하는 FK와 회원 삭제 cascade가 있으며 DAO는 회원 ID를 조건으로 PreparedStatement를 사용한다. 식별자는 Oracle 11g의 30바이트 범위다. Oracle 문법·JDBC·트랜잭션 잠금·실제 제약 위반은 이 PC에서 검증하지 못했다.

05는 `(member_id, device_id)` 기본키, endpoint 해시 유일성, 활성 구독의 자격정보 필수·폐기 구독의 자격정보 삭제 CHECK를 둔다. 폐기된 여러 행의 NULL endpoint 해시는 [Oracle 11g UNIQUE의 NULL 허용 규칙](https://docs.oracle.com/html/E26088_02/clauses002.htm)에 맞는다. 브라우저 키·auth 길이는 Java 검증값과 대조했다. 06은 회원당 학교 한 건과 학년 1~6 범위를 둔다. 학교 저장은 로그인한 회원이 명시적으로 켠 경우에만 수행하고 끄면 삭제한다. 키 미설정 시 기능은 비활성이다.

- [ ] **승인 sql/05**. 대상 DB·스키마, MEMBER 키, 테이블 부재 또는 기존 구조, 여유 공간·CREATE TABLE/INDEX 권한, 백업과 복구 담당자를 확인한다.
- [ ] **승인 sql/06**. 같은 점검을 별도로 하고 회원의 학교 저장 동의 UI를 확인한다. 실행 승인이 NEIS 실호출 승인을 의미하지 않는다.
- [ ] 운영자 인증을 사용하는 SQL*Plus 세션을 연다. 비밀번호를 명령행에 적지 않는다. 아래는 SQL*Plus 내부 명령이다. 접속 대상과 USER를 먼저 확인한 뒤 **각각 승인된 파일만** 실행한다.

  ```sql
  SHOW USER
  SELECT SYS_CONTEXT('USERENV', 'DB_NAME') AS DB_NAME,
    SYS_CONTEXT('USERENV', 'SERVER_HOST') AS SERVER_HOST,
    SYS_CONTEXT('USERENV', 'SERVICE_NAME') AS SERVICE_NAME FROM DUAL;
  SELECT table_name FROM user_tables
    WHERE table_name IN ('MEMBER', 'PUSH_SUBSCRIPTION', 'SCHOOL_CALENDAR_OPTIN');
  ```

  운영자가 위 출력을 승인 대상과 대조한 후 같은 세션에서 별도 실행한다.

  ```sql
  @"<승인된_절대경로>/sql/05_push_subscriptions.sql"
  ```

  05의 `EXIT`가 세션을 끝내므로 06은 새로 인증·접속 대상을 확인한 세션에서 실행한다.

  ```sql
  @"<승인된_절대경로>/sql/06_school_calendar_optin.sql"
  ```

- [ ] 파일은 멱등 스크립트가 아니다. 이미 있으면 재실행하지 않고 USER_TAB_COLUMNS·USER_CONSTRAINTS·USER_CONS_COLUMNS로 승인된 정의와 대조한다. 생성 후에도 필수 열·PK·FK·UNIQUE·CHECK가 ENABLED/VALIDATED인지 대조한다.
- [ ] Oracle 격리 검증 환경이 준비되면 합성 MEMBER로 활성·폐기 구독, 중복 해시·장치, 타 회원, 1·6 학년과 범위 밖, 회원 삭제 cascade를 검증한다. 생산 회원으로 부정 접근 테스트를 하지 않는다.

**되돌리기**: [Oracle DDL은 암묵적으로 커밋](https://docs.oracle.com/cd/E15586_01/server.1111/e25789/sqllangu.htm)하므로 `ROLLBACK`으로 CREATE TABLE을 취소할 수 없다. 기능을 끄고 호환 앱으로 되돌리며 추가 테이블은 보존한다. 생성 직후 빈 테이블 제거도 별도 파괴적 SQL 승인과 행 수 확인이 필요하다. 데이터가 들어갔다면 백업·보존 및 별도 복구 계획 없이 DROP하지 않는다. `sql/02_schema.sql`은 DROP을 포함하므로 복구에 사용하지 않는다.

## 3. 배포·봇 등록 — 승인된 순서로 진행

- [ ] **승인 구인윤 배포**. V16 성공 뒤 승인된 릴리스를 운영자가 지정한 supervisor로 시작한다. 루트 `npm start`는 현재 폴더 `.enterprise-data`를 열고 `127.0.0.1:5186`에 바인딩한다. 기존 운영 실행 구성·노출 경로·별도 DB·principal 설정은 먼저 확인하고 승인한다. 이 명령만으로 웹훅 worker가 연결되지는 않는다.

  ```powershell
  Set-Location -LiteralPath '<승인된 런타임 부모 폴더>' -ErrorAction Stop
  $approvedDatabasePath = '<승인된 enterprise.sqlite 절대 경로>'
  $observedDatabasePath = (Resolve-Path -LiteralPath '.enterprise-data/enterprise.sqlite' -ErrorAction Stop).Path
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals($approvedDatabasePath, $observedDatabasePath)) { throw 'DB 경로 불일치' }
  node '<승인된 코드 체크아웃>/src/server.mjs'
  ```

  이 기본 진입점에는 `preparationWork` 바인딩도 없다. SW 승인에서 실제 업무 한 건을 만드는 운영 흐름은 준비 공고 공급·준비 원장 설정과 `makeServer(store, {preparationWork: ...})`를 제공하는 승인된 운영 runner가 필요하다. 해당 runner·프로젝트 매핑·시작 명령은 아직 미확정이므로 기본 진입점만으로 P5-A 운영 연결이 완료됐다고 판단하지 않는다.

- [ ] **승인 제브리스 배포**. Tomcat 10.1·Java 17·Oracle JDBC·환경 설정·백업을 운영자가 확인한다. 승인된 JDBC JAR를 **배포 체크아웃의** `src/main/webapp/WEB-INF/lib/ojdbc6.jar`에 배치한다. 이 파일이 업로드되어 서버 컴파일에 사용되며 서버에만 JAR가 있어서는 충분하지 않다. 깨끗한 배포 worktree와 upstream/main에 포함된 승인 SHA에서 다음을 실행한다. 가드 실패 시 중단한다.

  ```powershell
  Set-Location -LiteralPath '<승인된 제브리스 배포 체크아웃>' -ErrorAction Stop
  git fetch upstream
  if ($LASTEXITCODE -ne 0) { throw 'fetch 실패' }
  $observedReleaseSha = git rev-parse HEAD
  if ($LASTEXITCODE -ne 0) { throw 'SHA 조회 실패' }
  if ($observedReleaseSha.Trim() -ne '<승인된 전체 SHA>') { throw '승인 SHA 불일치' }
  # 가드는 최신 로컬 upstream ref를 사용한다.
  & 'C:/Program Files/Git/bin/bash.exe' tools/deploy-guard.sh
  if ($LASTEXITCODE -ne 0) { throw '배포 가드 실패' }
  .\deploy_server.bat nopause
  if ($LASTEXITCODE -ne 0) { throw '배포 실패, 복구 담당자 확인 필요' }
  ```

  스크립트는 학교 서버 소스를 업로드하고 `/opt/tomcat/webapps/JEBRIS`를 교체하며 Tomcat을 재시작한다. `DEPLOYED_COMMIT`와 `/JEBRIS/login` 응답을 확인한다. `start_jebris.bat`도 DB·배포 동작이 있어 단순 화면 점검용으로 실행하지 않는다. 현재 PC에는 `C:\tomcat`과 Oracle XE가 없어 실화면 검증을 완료할 수 없다.

- [ ] **승인 이설 운영 전환**. 기존 Docker/pm2 실행 방식과 기존 프로세스·volume을 확인하고 중복 실행을 막는다. 앱 시작 시 Google refresh token 암호화 이전이 저장소를 변경하고 기존 평문을 제거할 수 있으며, 준비 완료 뒤 feed polling·예약 작업·프로젝트/공모전 채널 생성이 실행될 수 있다. 이 효과까지 승인하거나 차단 가능한 검증 구성을 마련하기 전에는 시작하지 않는다. volume과 대응하는 `GOOGLE_TOKEN_KEY`·토큰 상태를 비밀 저장소에서 함께 백업한다. 아래는 `apps/discord`의 기존 Compose 배포를 선택한 경우의 명령이다. 운영 env와 토큰 접근은 별도 승인된 담당자만 수행한다.

  ```sh
  set -eu
  cd '<승인된 구인윤 배포 체크아웃>/apps/discord'
  test "$(git rev-parse HEAD)" = '<승인된 전체 SHA>'
  docker compose build
  docker compose run --rm iseol npm run doctor:prod
  ```

- [ ] **승인 register:prod**. application ID와 대상 guild, 기존 전역·guild 명령 목록의 안전한 백업, 되돌릴 이전 SHA를 확인한다. 이 명령은 네 개 전역 명령(project·contest·github·scrum)을 PUT으로 덮어쓴다. guild ID가 있으면 해당 guild 명령도 빈 배열로 지운다. 전역 반영 성공 뒤 guild 정리 실패는 경고만 남기므로 두 결과를 따로 확인한다.

  ```sh
  set -eu
  cd '<승인된 구인윤 배포 체크아웃>/apps/discord'
  test "$(git rev-parse HEAD)" = '<승인된 전체 SHA>'
  docker compose run --rm iseol npm run register:prod
  ```

  등록 결과를 확인하고 운영 봇 시작·예약 작업·외부 효과까지 승인된 뒤 다음을 별도로 실행한다.

  ```sh
  set -eu
  cd '<승인된 구인윤 배포 체크아웃>/apps/discord'
  test "$(git rev-parse HEAD)" = '<승인된 전체 SHA>'
  docker compose up -d
  docker compose logs -f iseol
  ```

  Compose를 사용하지 않는 승인된 환경에서는 루트에서 `npm run build --workspace apps/discord` 후 `npm run register:prod --workspace apps/discord`가 같은 전역 등록 코드다. 둘을 연속 실행하지 않는다. 봇 시작은 실제 Discord 연결과 예약 발송을 유발할 수 있으므로 발송 차단을 확인하기 전에는 시작하지 않는다.

**되돌리기**: 구인윤은 승인된 이전 바이너리와 호환 DB 쌍을 운영 supervisor에서 복구한다. 제브리스는 별도의 깨끗한 배포 체크아웃에서 `git switch --detach '<직전 승인 SHA>'` 후 가드를 통과해 `deploy_server.bat nopause`로 재배포한다. 이전 SHA가 배포 가드 도입 전이면 그 배치 파일을 그대로 실행하지 않는다. 운영자가 현재 가드를 적용할 별도 복구 절차를 검토·승인받는다. 승인된 기존 설정도 복구한다. 이설 Compose는 `docker compose down`으로 중지하고 승인된 이전 릴리스에서 재빌드·시작한다. 영속 상태를 지우는 `down -v`는 사용하지 않는다. 명령 등록은 앱 롤백만으로 돌아가지 않는다. 이전 명령 세트를 재등록하는 외부 변경과 지워진 guild 명령의 복구를 별도 승인받는다.

## 4. Tomcat·Oracle 실화면 — 외부 효과 차단 상태에서 확인

- [ ] **승인 실환경 검증**. 먼저 격리 Tomcat·Oracle 환경과 합성 계정으로 검증한다. 운영 환경·실제 계정 접근은 그 대상을 따로 승인받는다. NEIS·AI Hub 키 미주입(기존 config.properties에도 실제 키가 없는지 담당자가 확인), 푸시 구독·F-15 후보 쓰기 비활성, 발송 worker 중지 상태로 시작한다. §3의 승인된 준비 runner 연결이 선행되어야 한다.
- [ ] 제브리스 공고 조회 → 준비 → 기획안 비교 → 승인 흐름에서 SW 업무 정확히 1개, 보완·거절·장학금은 0개인지 확인한다. 새로고침·재전송·재시작과 타 사용자 차단도 확인한다.
- [ ] F-7 준비 일정·F-9 서류 체크리스트, F-15 QR·인쇄 URL의 기기 내 처리, 키 없는 F-8 비활성·구독 상태 화면을 확인한다. 학교 opt-in/해제의 실제 저장은 격리된 합성 응답 주입 환경에서만 확인하며 실제 키를 넣어 대신하지 않는다. AI·브라우저 PushManager.subscribe·NEIS 네트워크 동작은 각각 승인 전 진행하지 않는다. F-10은 현재 제브리스 화면에 연결되지 않은 백엔드 기능이다. `POST /api/contest-workflow/{projectId}/judging-self-check` API를 별도로 검증하고 Tomcat 화면 통과로 기록하지 않는다.
- [ ] 실제 브라우저·Tomcat·Oracle 버전, 릴리스 SHA, 합성 시나리오와 결과를 기록한다. 로그인 페이지 HTTP 200만으로 위 검증을 통과 처리하지 않는다.

**되돌리기**: 실패 기능은 비활성으로 유지하고 §3 배포 복구로 돌아간다. 합성 계정의 정리 범위도 정해진 담당자만 수행한다. 실화면 검증 실패를 합성 단위 검사 성공으로 대체하지 않는다.

## 5. 외부 연동 — 각 항목 승인 후 하나씩 활성화

- [ ] **PS-I2~I4 실제 연결은 계속 금지(2026-12-05 창업자)**. 코드 후보3719ec5의privacy확인/develop push승인은 Studio principal 실제발급·actor grant 실제설정·운영활성화를포함하지않는다. 실제토큰/grant/env연결과자동poller는미실행·기본connector disabled유지. 개인데이터는Studio에만두고구인윤에는코드·계약·합성검사·집계만기록한다.

- [ ] **X-4 API·기록 연결은 계속 금지(2026-12-04 창업자)**. 후보010174d의 develop push 승인은 코드 통합에 한정한다. api 모드·record-activity 활성화·실제 backend 토큰 연결을 실행하지 않는다. snapshot/record=false 기본을 유지하며 실제 workflow 설치·운영 기록·grant 설정은 별도 승인 전 미실행이다. PR 코멘트·라벨·머지 실행자는 없다.

- [ ] **D26/F-18 프로젝트 자동 생성 활성화**. 승인된 D26 기획안·개발 업무·workspace를 확인하고 B의 채널/저장소 생성 worker를 별도로 승인한다. 기본 비활성이며 현재 공개 API 읽기 외 외부 효과는 금지다. 채널·저장소 각 1회 영수증과 외부 성공 후 기록 실패·재시작 복구·결과 불명 조회를 합성 검수한 뒤에만 운영 활성화를 결정한다. 승인 시 프로젝트 자동 생성 동의·부품·커리큘럼이 digest에 고정돼 있어야 한다. 복구는 worker 비활성·대기열/생성 ID 보존이며 이미 만든 채널·저장소를 자동 삭제하지 않는다. 자원 삭제·토큰 발급·운영 설정·배포는 각각 별도 승인 대상이다.

- [x] **F-14 공개 GitHub 읽기 허용(2026-12-04)**. 토큰 없는 공개 PR·head SHA·CI 상태 GET만 허용됐다. 쓰기·코멘트·머지·프로필·로그 조회는 포함하지 않는다. 제한 응답은 캐시 시각 표시 또는 대기다. 로컬 실제 읽기 검증은 API.md §2.2.10에 기록했다.
- [ ] **F-14 운영 활성화·배포**. 승인된 환경의 `CAREERON_V1_DEVLOG_GITHUB_PUBLIC=true` 적용과 기존 사용자/workspace/activity grant를 확인한다. 공개 읽기 허용은 운영 DB·설정 접근이나 배포 실행 승인을 포함하지 않는다. AI는 비활성을 유지한다. 복구는 플래그를 끄고 앱을 재시작하는 방식이다.

- [ ] **승인 X-7 브라우저 확장 후보 접수**. 라우터 Origin 예외(API.md §2.1.3)는 창업자 결정 대기 중인 제안이다. 운영 `CAREERON_V1_EXTENSION_ORIGINS`에 실제 확장 ID를 넣는 것, `plugin:browser-extension` principal(`candidate:ingest`만)과 토큰 발급, 후보 원장 workspace 연결은 각각 승인받는다. 합성 페이지 1건으로 검증 대기 후보 접수를 확인한다. 복구는 변수를 비우고 재시작(모든 Origin 다시 403), principal 토큰 비활성이다. 이미 접수된 후보는 별도 데이터 변경 승인 없이 삭제하지 않는다.
- [ ] **승인 F-15 후보 쓰기 활성화**. `JEBRIS_POSTER_ENABLED=true`, 검토한 `JEBRIS_POSTER_OFFICIAL_HOSTS`, `candidate:ingest` 범위의 `JEBRIS_CAREERON_SERVICE_TOKEN` 설정을 승인받는다. 합성 포스터·승인된 URL 1건으로 후보 쓰기를 확인한다. 사진·인식 전체 문장은 전송하지 않고 AI 인식은 비활성을 유지한다. 복구는 ENABLED를 끄고 프로세스를 재시작한다. 이미 접수된 후보는 별도 데이터 변경 승인 없이 삭제하지 않는다.
- [ ] **승인 NEIS 키 주입**. 창업자가 open.neis.go.kr에서 직접 발급하고 `NEIS_API_KEY`를 승인된 env 비밀 저장소에만 넣는다. 값을 복사·출력하지 않는다. 코드가 키 존재로 기능을 켜므로 **NEIS 실호출까지 승인되기 전에는 키가 주입된 프로세스를 시작하지 않는다**.
- [ ] **승인 NEIS 실호출**. 허용 학교·기간·쿼터·재시도 상한과 시험 회원의 명시적 opt-in을 정한다. 로그인 뒤 학교 설정에서 켜고 `/api/school-calendar` 경로로 동작을 확인한다. 무단 학교 정보 저장 없이 시험일의 일상 브리핑 보류와 중요 알림 유지, 시간초과·오류 때 동작을 확인한다. 복구는 기능 비활성·env에서 키 제거 후 프로세스 재시작, 회원의 명시적 해제 경로 사용이다. 학교 행 전체 삭제는 별도 데이터 변경 승인 대상이다.
- [ ] **승인 브라우저 실구독**. `PUSH_ENROLLMENTENABLED=true`와 유효한 `PUSH_PUBLICKEY` 설정 변경, 테스트 기기에서 알림 권한 요청·실구독을 별도 승인받는다. 브라우저 push 서비스와 통신하는 단계다. 키와 endpoint는 로그로 남기지 않는다. 복구는 신규 구독 기능을 끄고 테스트 기기 구독 해제·서버 폐기 API로 자격정보를 제거한다. 기존 서버 폐기 영수증을 임의로 삭제하지 않는다.
- [ ] **승인 실제 푸시 발송**. 현재 P2-E는 브라우저·서버 구독 관리까지만 구현했고 **실제 sender와 운영 발송 명령은 없다**. sender·비밀키 보관·재시도·영수증·오발송 차단·중지 경로를 구현·독립 검토하기 전에는 승인받았어도 발송 단계로 넘어가지 않는다. 준비 후 테스트 기기·한 건·시간 창을 승인받아 발송한다. 복구는 sender 중지와 신규 발송 차단이며 이미 전달된 알림은 회수할 수 없다.
- [ ] **승인 실제 웹훅/Discord 발송**. 대상 채널·테스트 이벤트 1건·시간 창·중복 키·재시도 상한을 정한다. F-12 전용 `CollectionFailureLog(db, workspace)`와 작업공간별 outbox DB·커서를 연결한 릴리스가 먼저 필요하다. 현재 `npm start`에는 실제 전송 함수가 연결되지 않으며 기본 `includeCollectionFailures=false`는 실패 경보 발송을 차단한다. 준비된 worker의 실제 운영 시작 명령은 B가 연결 구현 후 확정한다. 존재하지 않는 발송 CLI로 대신하지 않는다. 복구는 worker 중지·실패 발송 비활성·pending 보존이며 결과 불명 발송은 조회·영수증 확인 전 재전송하지 않는다. 이미 보낸 메시지는 코드 롤백으로 회수되지 않는다.
- [ ] **P1-L 이설 GitHub 웹훅 배달 기록 운영**. 보존 정책: `data/github-deliveries.sqlite`의 모든 상태 기록과 받은 원문을 받은 시각부터 30일(`GITHUB_DELIVERY_RETENTION_DAYS`, 7~365, 잘못된 값이면 시작 실패) 보존하고, 새 배달을 받을 때 자동 삭제한다. GitHub 재전송은 같은 delivery ID라 보존 기간 동안 중복으로 무시된다. 운영 CLI `npm run github:deliveries(:prod) -- list|show|reprocess|resolve|purge`는 봇 호스트에서만 쓴다. 조회·dry-run은 읽기 전용이다. `reprocess`는 Discord 로그인 후 알림·PR 리뷰·Calendar 반영을 다시 실행하는 외부 효과이므로 운영 반영 후에도 건마다 창업자 승인·대상 ID·대사 결과를 기록한 뒤 `--confirm <id>`와 `GITHUB_DELIVERY_OPERATOR`로 실행한다. 같은 ID는 한 번만 재처리되고 실패하면 `unknown`으로 남아 수동 대사 후 `resolve`로 닫는다. GitHub redeliver API 호출은 CLI에 없다. `purge --apply --confirm purge`는 운영 데이터 삭제이므로 별도 승인 대상이다. 2026-12-05 기준 합성 테스트로만 검증했고 실제 재처리·삭제·운영 기록 조회는 미실행이다. 절차는 `apps/discord/README.md` "웹훅 배달 기록 운영"에 있다.
- [ ] **승인 AI Hub 실호출**. 팀이 발급한 키를 env 비밀 저장소에만 넣고 모델·허용 입력·대상·최대 호출/크레딧·시간 창·중단자를 승인받는다. 제브리스는 `JEB_APIKEY`를 읽으므로 키를 넣은 앱 시작과 UI 질의도 호출 범위에 포함한다. 구인윤 평가의 실제 공개 공고 30건, 사용량 산식·동시 원장 검증은 미완이다. 승인된 실험 절차·정확한 명령을 먼저 확정하고 개인 대화·일정·학교 정보는 입력하지 않는다. 복구는 호출 경로 중지·키 제거 후 재시작·예약 크레딧과 결과 불명 호출의 원장 조정이다. 이미 사용한 비용은 되돌릴 수 없다.

  구인윤 평가 CLI는 존재한다. 실제 실행은 계속 금지이며 승인 후 다음 템플릿의 데이터·상한·승인 참조·원장 경로를 확정한다. 키는 `AIHUB_API_KEY` env로만 주입한다. 원장을 공유하는 서버와 CLI의 동시 사용은 검증되지 않았고 서버는 재시작할 때 원장을 다시 읽으므로 평가 중 다른 호출자를 중지하고 종료 뒤 원장을 대조한 후 재시작한다.

  ```powershell
  node '<승인된 코드 체크아웃>/src/eval/run-opportunity-eval.mjs' --dataset '<승인된 공개 평가 JSON>' --live --approval '<ASCII 승인 참조>' --max-cases 30 --data-root '<승인된 원장 데이터 루트>' --out '<승인된 보고서 경로>'
  ```
- [ ] **P4-B는 계속 비활성**. ADR-010 해제·실제 Codex/Claude 호출·활성화는 이 체크리스트의 일반 배포 승인에 포함하지 않는다. OS 격리 검증과 별도 창업자 결정이 필요하다.

## 6. 최종 인계

- [ ] 위 승인별 실행자·승인 일자·SHA·명령·종료 코드·비밀값 없는 결과·백업 참조·복구 담당자를 기록한다. 실행하지 않은 칸은 비워 둔다.
- [ ] 장애·권한 격리·중복·재시작 검증과 운영 감시·보존 기간을 확인한다. 외부 호출·발송은 승인된 시험 범위만 기록한다.
- [ ] A.md §8과 B에게 필요한 메모를 갱신한다. F-14는 B의 F-1이 원격 develop에 들어오면 진행한다. 운영 준비 문서 작성은 F-1 완료나 운영 반영 완료의 증거로 사용하지 않는다.
