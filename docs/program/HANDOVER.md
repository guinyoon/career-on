# 통합 프로그램 인수인계 (살아있는 문서)

최종 갱신: 2026-12-02 KST · 단계: **4차 묶음까지 통합 완료, 5차 병렬 묶음 진행 (P0-11·P0-12·P1-D3·P0-08·P0-09·F-17·S0-14)**
이 문서는 "지금 상태"만 담는다. 과거 경위는 PROGRESS.md에, 작업 상태의 원본은 feature-list.json에 있다.
표기: **[확인]** 실제 실행·코드로 확인한 것 · **[결정]** 창업자 결정 · **[제안]** 미승인 · **[미확인]** 검증하지 않은 것

---

## 1. 한 줄 요약

학생(고등학생)이 지원 가능한 공모전·장학금·대외활동을 찾고 준비까지 돕는 **개인 비서 제브리스**를 중심으로, 구인윤(AI 회사 운영 백엔드)과 이설(공고 수집·Discord)을 **기능은 전부 연결하고, 프로그램은 분리해서** 만든다.

## 2. 창업자 결정 [결정] (2026-12-01)

| # | 결정 | 근거 위치 |
|---|---|---|
| D1 | 제브리스가 메인 제품이고, 구인윤과 이설은 보조 프로그램이다 | ADR-012 |
| D2 | 이설을 구인윤 저장소로 통합한다. 실행은 백엔드와 `apps/discord` 두 개로 나눈다 | ADR-012 |
| D3 | 구인윤의 조직 구조(직책 163개, 부서, 아카데미 등)는 그대로 유지한다. 통합은 추가만 한다 | ADR-012 |
| D4 | 모든 기능에 역할을 부여한다. 삭제는 이설의 음악·음성 채널 기능뿐이다 | ARCHITECTURE §4 |
| D5 | GitHub·Figma 연결의 주목적은 활동 기록이다 | ARCHITECTURE §4 |
| D6 | Discord는 봇(대화형)과 웹훅(알림) 둘 다 쓴다. 외부 개발 도구용 플러그인 출입구를 둔다 | ARCHITECTURE §5 |
| D7 | 제브리스는 확장(manifest + HTTP) 구조로 기능을 붙인다 | ADR-013 |
| D8 | 규칙이나 코드로 처리할 수 있는 일에는 AI를 쓰지 않는다 | ADR-014 |
| D9 | **개발 승인**: 이 핸드북 범위의 통합 개발을 승인한다. 현재 단계는 개발 전 세팅(S0)이다 | 아래 §6 |
| D10 | 이설 원격 저장소(`sunwoo162/iseol-bot`)는 창업자 본인 저장소다. 코드 이동이 가능하다 | — |
| D11 | 커밋 작성자: 세 저장소 로컬 설정 `sunwoo162 <205418898+sunwoo162@users.noreply.github.com>` (실제 이메일 비공개, PC 전역 설정은 변경하지 않음) | `git config --local` |
| D12 | "관심 없음" 공고는 마감 변경·취소 알림도 보내지 않는다. 단, 저장했거나 지원 중인 공고는 계속 보낸다 | REQ-JEB-012 |
| D14 | 제브리스는 창업자 계정 포크(`sunwoo162/jebris`)에서 개발하고, 완성 기능을 PR로 나눠 원본(`yeondon125/jebris`, 같은 팀)에 합친다. 원본 변경은 주기적으로 받아오고, 합치기 전까지 학교 서버 배포는 원본 기준으로 유지한다 | WORKFLOW §2.1 |
| D15 | 서비스 간 계약은 JSON Schema + 공유 fixture로 버전 관리한다 | ADR-015 |
| D16 | 첫 병렬 묶음(P1-A, P1-B, P0-04, P2-F)을 develop에 통합한다. P1-A(risk:data-migration), P2-F(risk:privacy) 포함 | PROGRESS 2026-12-01 |
| D17 | 방해 금지 시간(기본 22:00–07:00)에는 긴급 알림도 기본으로 보류하고, 회원이 켜면 예외로 즉시 보낸다 | P2-D, REQ-NOTI-012 |
| D18 | 공고의 "조건 일치"는 당분간 회원의 '추천 받기 켜짐'으로만 판단한다. 학년·분야 등 세부 조건 비교는 후속 | P2-D |
| D19 | 구인윤 `develop`은 외부 원문(`research/ceo-desk/artifacts/`) 포함 그대로 원격에 올린다. 저장소 비공개 전환은 창업자가 직접 | B8 |
| D20 | 작업자(에이전트)가 끝낸 작업은 조율자가 다시 검증한다. risk 없는 작업은 조율자가 바로 통합하고, risk 작업은 창업자 확인 뒤 통합한다. 운영 DB 이전·Oracle SQL 실행·운영 봇 전환·배포는 실행 시점마다 따로 승인 | WORKFLOW §5.1 |
| D13 | REQUIREMENTS의 [제안] 수치(재시도 5회, circuit 10분, 재경보 6시간, 입력 2,000토큰, 재작업 2회)는 초기값으로 채택하고, 운영 기록을 보고 조정한다 | REQUIREMENTS |

## 3. 저장소 현황 [확인] (2026-12-02)

| 저장소 | 통합 기준 (`develop`) | 기준선 재실행 | 원격 |
|---|---|---|---|
| 구인윤 `career-on-codex` | `794afa2` 이후 문서 커밋. 회사 DB **스키마 V14** | `npm run verify` exit 0, 769개 중 757 통과·0 실패·12 skip, 핵심 import 659개 node:/src만. `typecheck:discord` exit 0, `test:discord` 토큰 없이 193/193 | `guinyoon/career-on` `develop` push (현재 공개, D19) |
| 이설 `iseol-bot` | `f2faf21` (보존용. 코드는 구인윤 `apps/discord`) | 타입 검사 exit 0, 148 통과 | `sunwoo162/iseol-bot` `develop` |
| 제브리스 `jebris` | `1627968` | 두 러너 exit 0, 테스트 클래스 25개·전체 컴파일 61개, 배포 가드 30/30. Tomcat·Oracle 미검증 | 포크 `sunwoo162/jebris` `develop` push, GitHub Actions 성공 기록 있음. 원본·포크 `main`은 `3197f9c` |

**통합된 기능 (작업 ID · 한 줄)**

- 구인윤: P1-A 배치 digest 멱등·409 · P1-B/B2 공식 원문 스냅샷 URL별 · P0-01/02 공통 계약 v1과 검증기 · P1-G 복수 마감 revision 원장 · P1-C 이설 통합(`apps/discord`, 음악·음성 삭제) · P1-A2 V13 이전 스크립트(이제 V14 스크립트가 대체) · P0-10 `/v1` 골격·서비스 토큰·개인정보 차단 · P1-D 수집 결과 → 후보 원장 · P1-E 출처별 수집 상태 · P1-D2 원장 V14 편입·`/v1` 후보 API·주기 실행 · P1-K Google 토큰 암호화·OAuth state·원자적 상태 파일.
- 제브리스: P2-F 프롬프트 개인정보 최소화 · P2-A/A2 복수 마감·서울 시각 판단 · P0-05 전체 컴파일 · P0-07 배포 가드 · P0-03 공유 계약 테스트 · P2-B 확장 라우터 · P2-G CSRF·POST 로그아웃·로그인 제한·채팅 멱등 · P2-C 영속 알림함 · F-16 박수·제스처 명령 · P2-C2 알림함 화면·동기화 · P2-D 관심·브리핑·방해 금지 시간.

**실행하지 않은 운영 작업 (각각 실행 때 승인, D20)**

| 작업 | 명령·파일 | 주의 |
|---|---|---|
| 구인윤 운영 DB 이전 | `npm run db:migrate:v14:plan` → `db:migrate:v14` → (기존 원장 파일이 있으면) `db:migrate:v14:import-ledger` | V12·V13 모두 받는다. V13 스크립트는 V14 코드에서 거부됨. 이전 전에는 후보 경로가 503 |
| 제브리스 Oracle | `sql/03_notification_inbox.sql` → `sql/04_interest_briefing.sql` 순서 | CREATE만. 두 번 실행하면 ORA-00955로 멈춤 |
| 이설 운영 봇 전환 (B3) | `apps/discord` 빌드·배포 | `GOOGLE_TOKEN_KEY` 없이 전환하면 캘린더만 꺼짐. 평문 토큰은 첫 실행 때 암호화 이전 |
| 제브리스 학교 서버 배포 | `deploy_server.bat` (P0-07 가드) | upstream/main에 합쳐진 커밋만 배포됨 |

## 4. 현재 상태와 다음 할 일

**5차 병렬 묶음 (2026-12-02 착수, 창업자 승인 "진행해")**

| 작업 | 저장소 · worktree · 브랜치 | 범위 | 통합 조건 |
|---|---|---|---|
| P0-12 + P0-11 | 구인윤 · `.worktrees/career-on-P0-12` · `feat/P0-12-v1-durability-events` | 내구성 멱등 저장, 토큰 실패 제한, 원격 접근 방식, ext 범위·manifest 연결, 이벤트 피드(`GET /v1/events?cursor=`), `rule_violation` 오류 코드. **회사 DB 스키마 V15 단독 소유** | risk:security·data-migration → 창업자 확인 |
| P1-D3 | 구인윤 · `.worktrees/career-on-P1-D3` · `feat/P1-D3-ledger-view` | 출처별 마지막 시도·부분·실패 시각, 연속 미완료, 최신 실행 신규 수, 예상 출처 등록부, 후보 조회 페이지 나눔·1MiB 제한, 검증 전 후보 읽기 범위 정리 | **통합 완료 `64e410a`** (verify 780/768/0/12). 1MiB는 P0-12의 router 변경 뒤 테스트 단언 뒤집기 |
| X-9 Discord 입력 줄이기 A | 구인윤 · `.worktrees/career-on-X-9` · `feat/X-9-discord-project-ux` | 프로젝트 채널 맥락으로 프로젝트 자동 선택, `/project create` 저장소 선택 메뉴, GitHub 연결 후보 제안 | 조율자 재검증. 운영 반영은 명령 재등록 승인 |
| X-10 Discord 입력 줄이기 B | 구인윤 · `.worktrees/career-on-X-10` · `feat/X-10-discord-input-ux` | 날짜·시간 빠른 선택과 해석 확인, 스크럼 다중 선택·줄바꿈 입력, 자주 쓰는 값 기억 | 조율자 재검증. 운영 반영은 명령 재등록 승인 |
| P0-08 + P0-09 | 구인윤 · `.worktrees/career-on-P0-08` · `fix/P0-08-09-discord-types-tokens` | `@types/node` 22, Figma·Notion 토큰을 실제 사용 지점에서만 요구 | **통합 완료 `664ad6f`** (discord 199/199) |
| F-17 | 제브리스 · `.worktrees/jebris-F-17` · `feat/F-17-voice-briefing` | 아침 브리핑 화면·음성(템플릿 문구, AI 0회, 음성 변환은 회원 선택), 브리핑 실행 주기 | **통합 완료 `44d1789`** (28/28) |
| S0-14 | 제브리스 · `.worktrees/jebris-S0-14` · `docs/S0-14-skills-guide` | `.claude/skills` 안내를 실제 스킬과 Java Servlet/JSP 실정에 맞춤 | **통합 완료 `934fc4c`** |

**다음 묶음 후보 (스키마 V15 통합 뒤):** X-1 Discord 웹훅 outbox, F-1 활동 기록 원장, P1-K2 이설 상태 → WorkStore, P2-H 준비 요청, P1-F 중복 후보 그룹. 그 뒤 P3-A(기획안) 계열.

**후속 확인:** P0-03 단독 CI의 공유 fixture 경로. 구인윤 GitHub Actions 워크플로 0개(조직 Actions 설정, 창업자). P2-F2는 AI Hub 실호출 허가(B4) 뒤.

## 4.1 다음 세션 재개 지점

- 작업 기준은 세 저장소의 `develop`이다. `git status --short --branch`, `git log -5 --oneline`, `git worktree list`로 위 표와 대조한다.
- 다음 스프린트 범위는 [로드맵](ROADMAP.md)과 위 표를 따른다. 병렬 착수 시 `owns` 경로가 겹치지 않게 worktree를 나눈다 (`npm run program:check`가 검사).
- 작업 보고에는 [회의 연습과 실무 산출물](PRACTICE.md)을 적용한다. 토큰 3% 전 저장 기준은 [WORKFLOW §12](WORKFLOW.md#12-스프린트와-세션-인수인계).

## 5. 막힌 것 · 결정 대기 [미확인]

| ID | 내용 | 필요한 것 |
|---|---|---|
| B2 | 제브리스: 포크 `sunwoo162/jebris` 생성 완료 [확인]. 팀 공지는 창업자가 완료했다고 알렸다. 라이선스 합의 대기 | 창업자 |
| B3 | 운영 중인 이설 봇(Docker/pm2)을 통합본으로 전환하는 시점 | 통합 테스트 통과 후 창업자 승인 |
| B4 | AI Hub(flash-next) 학교 측 이용 허가와 정책, 키 만료(2026-12-31) | 학교 확인 |
| B5 | 나이스 학사일정 API 키 발급 | 창업자 승인 |
| B6 | 제브리스 전체 웹앱 테스트 환경 (Tomcat 10.1, Oracle XE) 재현 | 로컬 설치 확인 또는 CI용 대체 DB 결정. 이 PC에는 `C:\tomcat`이 없다 [확인] |
| B7 | 새 제브리스 배포 경로의 서버 JDBC와 첫 전환 복원 환경 미확인 | 별도 배포 승인 후 운영자가 `/etc/jebris/lib/ojdbc6.jar`와 복원 절차 확인 |
| B8 | [결정 2026-12-02] 구인윤 `develop`을 `research/ceo-desk/artifacts/`(외부 기관 원문 97개) 포함 그대로 push했다. 저장소 `guinyoon/career-on`은 현재 공개이고, 창업자가 나중에 비공개로 바꾼다 | 창업자: 저장소 비공개 전환. 전환 전까지 외부 원문이 공개 상태임 |

## 6. 승인 범위 (무엇이 허용되고 무엇이 별도 승인인가)

**D9로 허용 (작업자가 바로 진행 가능):**
- 로컬 브랜치 생성과 커밋, 로컬 테스트·빌드 실행, 의존성 설치(lockfile 기준)
- 합성(가짜) 데이터 fixture 작성, 문서 작성
- feature-list 범위 안의 코드 변경

**매번 창업자 승인이 필요:**
- `git push`, PR 생성, 머지
- 운영 배포 (학교 서버 `deploy_server.bat`, 이설 Docker/pm2 운영 봇)
- 외부로 나가는 효과: Discord 웹훅 실제 발송, 외부 제출, 메일, 결제, 키 발급
- 유료 API 호출, AI Hub 실제 호출
- 실제 개인 데이터나 운영 DB에 접근하는 일

기존 보안 게이트(구인윤 AGENTS.md의 격리, 독립 검수, fail-closed 원칙)는 우회하지 않는다. 다만 D9로 "제품 코드 작성 전 STOP" 게이트(설계 기준선 v3.1 00_README)는 이 프로그램 범위에서 해제되었다.

## 7. 핵심 위험

- **할루시네이션:** 공고 자격과 마감을 근거 없이 확정하면 안 된다. 미확인 값은 `unknown`으로 둔다. 모델 출력은 형식 검증과 원문 인용 대조를 통과해야 쓴다.
- **공고 누락:** 수집 실패를 "새 공고 없음"으로 처리하지 않는다. 출처별 상태(완료, 부분 성공, 실패, 미실행)를 기록한다.
- **중복:** 제목이나 도메인만 같다고 공고를 병합하지 않는다. 가능한 중복은 후보 그룹으로만 묶는다.
- **일정 변경:** 마감이 A→B→A로 바뀌면 알림 2회가 맞다. 같은 이벤트의 재전송은 중복 제거한다. D-day 변화는 내용 변경이 아니다.
- **개인정보:** 개인 프로필과 개인 일정은 제브리스 밖으로 나가지 않는다.
