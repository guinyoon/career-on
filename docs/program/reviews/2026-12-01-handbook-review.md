# 핸드북 독립 리뷰 — 2026-12-01

| 항목 | 값 |
|---|---|
| 리뷰어 | Claude (Claude Code) 별도 세션. 이 핸드북의 어떤 문서도 작성하지 않았다 |
| 관점 | 내일 합류해서 아무와도 대화하지 않고 작업을 이어가야 하는 시니어 엔지니어 |
| 대상 | `docs/program/` 전체(README, HANDOVER, ARCHITECTURE, WORKFLOW, feature-list.json, PROGRESS, REQUIREMENTS, GLOSSARY, FLOWS, SCREENS, API, TECH-STACK, erd/*), `docs/architecture/ADR-012~015`, `docs/templates/project-kit/README.md`, 세 저장소 AGENTS.md |
| 기준 시점 | `career-on-codex` `develop` = `67263a4` (2026-12-01 23:05 KST 확인). **리뷰 도중 `67263a4`가 커밋되어 feature-list.json이 바뀌었다** (S0 7개 done, P0-04·P1-A·P1-B·P2-F in_progress). 이 리뷰는 커밋 후 상태 기준이다 |
| 방법 | 문서 대조, 인용된 코드 줄을 직접 열어 확인, `git branch/log/worktree list`(읽기 전용), `node scripts/check-feature-list.mjs`(읽기 전용) 실행 |
| 실행하지 않은 것 | `npm run verify`, `npm test`(이설), `tools/run-tests.*`(제브리스), `generate-erd.mjs`. 기준선 수치(621/0/12, 77/9, passed=1, 105/114)는 **[미검증: 재실행하지 않음]** |
| 표기 | [확인] 직접 열어 봄 · [추론] 근거에서 이끈 판단 · [제안] 리뷰어 권고(미승인) |

---

## 0. 요약표

| # | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| 1 | 높음 | `career-on-codex/AGENTS.md` "Start gate" ↔ 같은 파일 "Integration program" 절, HANDOVER §6 | 원래 Start gate("G0/G1 검증 전 제품 코드 금지", "Begin with DEV-01 only")가 수정 없이 남아 있고, 추가 절은 승인 사실만 적는다. 어느 쪽이 우선인지, G0/G1 상태가 무엇인지 적혀 있지 않다. 외부 v3.1 handbook과 program handbook의 우선순위도 없다 | AGENTS.md Start gate 각 줄에 "통합 프로그램 범위에서는 D9로 대체(HANDOVER §6)"를 명시. 문서 우선순위 1줄 추가(보안 규칙 > 창업자 결정 D# > program handbook > v3.1 design baseline) |
| 2 | 높음 | WORKFLOW §2·§5, HANDOVER §6, 실제 git 상태 | push·PR이 매번 승인 대상인데, push 전 로컬에서 작업이 `develop`에 들어가는 절차(누가, 어떤 리뷰 후, 어떤 방식으로)가 없다. 실제로 `67263a4`는 PR 없이 `develop`에 직접 커밋되었다. 병렬 worktree 4개가 이미 열려 있다 | "로컬 통합 절차" 절 추가: 독립 리뷰 세션 기록 → 지정 머저가 로컬 `develop`에 squash merge → 로컬 검증 명령 결과를 "CI 초록" 대체 증거로 기록. 머저(창업자 또는 지정 세션)를 명시 |
| 3 | 높음 | feature-list.json 전체, ARCHITECTURE §3·§4.2, REQ-OPP-028·REQ-SEC-015·REQ-JEB-018·REQ-CO-019 | 핵심 기반 작업에 개발 항목이 없다: (a) 백엔드 `/v1` HTTP API 서버와 서비스 간 인증·`userRef` (b) 이설 `data/*.json` 상태(프로젝트·업무·투표·캘린더)를 WorkStore로 옮기는 작업 (c) 이벤트 피드 cursor API (d) 준비 요청 엔드포인트. P2-C·P3-C·F-14가 이것을 "있다"고 가정한다 | 항목 신설(예: P1-K `/v1` 서버·서비스 토큰·userRef, P1-L 봇 상태 이전, P1-M 이벤트 피드). 각 Must REQ와 연결 |
| 4 | 높음 | feature-list.json 스키마, REQUIREMENTS §3, WORKFLOW §4·§5 | feature-list 항목에 REQ 필드가 없고, REQUIREMENTS 추적표는 REQ→단계만 잇는다. 그런데 커밋 `Refs: REQ-…`와 PR 템플릿은 REQ ID를 요구한다. 작업자가 어떤 REQ를 닫는지 결정할 근거가 없다 | feature-list 각 항목에 `requirements: ["REQ-…"]` 추가, `check-feature-list.mjs`가 REQ ID 존재를 검사. REQUIREMENTS §3에 "개발 항목" 열 추가 |
| 5 | 높음 | WORKFLOW §3 "owns 밖 파일 금지" + §6 DoD 4번 + feature-list `owns` | DoD는 모든 작업에 REQUIREMENTS/API/ERD/PROGRESS/feature-list 갱신을 요구하지만 그 파일들은 S0-03·S0-05(in_progress)가 `owns`로 잡고 있다. 또 P2-B(확장 라우터)는 `AssistantService.java`를 고쳐야 하는데 그 파일은 P2-F 소유이고 P2-B `owns`에 없다. 규칙을 그대로 지키면 모든 작업이 막힌다 | 공용 기록 파일(PROGRESS, feature-list, REQUIREMENTS, API, GLOSSARY, erd)은 "추가만 허용, owns 대상 아님"으로 명시. P2-B `owns`에 `AssistantService.java` 추가하고 P2-F 뒤로 의존성 설정 |
| 6 | 높음 | HANDOVER §5 B2, D1, D10, WORKFLOW §5 | 제브리스는 메인 제품(D1)이지만 원격 소유자는 `yeondon125`이다. 제브리스 변경의 머지·배포 승인권자가 창업자인지 저장소 소유자인지 정해져 있지 않다(P0-07 notes만 "소유자 합의 필요") | HANDOVER §6에 저장소별 승인권자 표 추가(이설=창업자, 구인윤=창업자, 제브리스=? + 합의 기록 위치) |
| 7 | 중간 | HANDOVER §4 "S0→P0 진입 조건" ↔ feature-list `rules[3]` ↔ 실제 상태 | HANDOVER는 "S0 항목 전부 done이어야 P0 진입"이라 하지만 S0-14(P2)·S0-16(P3) 같은 표기 정리까지 막는다. 실제로는 S0 9개가 미완료인데 P1-A·P1-B·P2-F가 시작되었다. 문서와 실천이 어긋난다 | 단계 게이트를 지우고 "depends_on이 모두 done이면 시작"만 남긴다(안전상 이유 없음). 꼭 필요한 S0(예: S0-09 공개 검토)은 해당 항목의 depends_on으로 표현 |
| 8 | 중간 | WORKFLOW §3 "공통 계약·package.json·DB 스키마 변경은 혼자" ↔ P1-A(`work-schema.mjs` 소유) 병렬 착수 | "혼자"의 범위가 정의되지 않았다. 문자 그대로면 P1-A가 진행되는 동안 P1-B·P0-04·P2-F는 멈춰야 한다. 안전상 필요한 것은 "같은 저장소·같은 스키마 파일 동시 변경 금지"뿐이다 | "같은 저장소의 `contracts/`, 루트 package.json, 같은 `*-schema.mjs`를 동시에 바꾸지 않는다"로 좁힌다 |
| 9 | 중간 | `scripts/check-feature-list.mjs` | `owns` 충돌 검사가 문자열 완전 일치만 본다. `apps/discord/` ↔ `apps/discord/src/services/…`, `src/intake/` ↔ `src/intake/sources/` 같은 접두·glob 겹침을 못 잡는다(리뷰어 계산으로 전체 항목 간 owns 겹침 32쌍, 상당수가 접두 겹침). in_progress 항목의 depends_on 완료 여부도 검사하지 않는다 | 접두·glob 겹침 검사와 "in_progress면 depends_on 모두 done" 검사 추가 |
| 10 | 중간 | HANDOVER §3, S0-10 acceptance, WORKFLOW §2 | 상태가 낡았다: 작업 브랜치는 `chore/baseline-2026-12-01`이 아니라 세 저장소 모두 `develop`이다. "develop = 기준선 커밋"(S0-10 acceptance, WORKFLOW §2)과 "develop은 세팅 커밋에서"(HANDOVER §3)가 서로 다르고, 실제는 세팅 커밋(`117e4d1`/`b8c2724`/`4d0cd54`)이다. `chore/baseline-2026-12-01` 브랜치도 세팅 커밋으로 옮겨져 "기준선 커밋"이 `fe579eb`인지 `117e4d1`인지 모호하다 | "기준선 커밋 = fe579eb/89ca3e9/4001c77, develop 시작점 = 세팅 커밋"으로 용어를 고정하고 세 문서를 맞춘다 |
| 11 | 중간 | S0-13 status `done` ↔ notes "독립 리뷰 대기", ADR-012/013 "Reviewers: 독립 리뷰 대기", WORKFLOW §5 | 문서 변경에도 독립 리뷰 1이 필요한데 리뷰 전에 done 처리되었다. evidence는 "independent review via handbook review"로 아직 끝나지 않은 이 리뷰를 가리킨다 | 이 리뷰 결과 반영 후 evidence에 리뷰 파일 경로·커밋을 적거나 in_progress로 되돌린다 |
| 12 | 중간 | REQUIREMENTS §4 열린 질문 3~6, REQ-JEB-012, GLOSSARY "보류"·"개발 항목", TECH-STACK §0·§8.2·G6 | 이미 결정·해소된 내용이 "미확인/없음"으로 남아 있다: `defer` 통일(HANDOVER §3), 관심 없음 정책(D12), 병렬 상한 2종(HANDOVER §3), feature-list·WORKFLOW·ADR 존재, CI 추가(S0-08) | 각 문서에서 해당 행을 [결정]/[확인]으로 갱신하고 변경 이력에 기록 |
| 13 | 중간 | PROGRESS "D1~D10", S0-02 acceptance "D1~D10, B1~B6" ↔ HANDOVER D1~D13, B2~B6 | 결정 개수와 막힘 범위가 문서마다 다르다. S0-06·S0-07 notes는 해소된 B1을 아직 "커밋 대기(B1)"로 적는다 | S0-02 acceptance를 D1~D13·B2~B6으로, notes의 B1 언급 제거. B1 해소 기록을 HANDOVER §5에 1줄 남긴다 |
| 14 | 중간 | ARCHITECTURE §4.1·§4.2·§5·§6 ↔ feature-list | 역할만 있고 개발 항목이 없는 기능: 아카데미 자격 관문(REQ-CO-004 Must), AI Hub 크레딧 회계(REQ-CO-009 Must), 개선·재검증(REQ-CO-007 Must), 로컬 모델 대체, 트렌드, 인쇄 검사, 모의투자, 자원·온도, Google Calendar 이전, Gemini 리뷰 기본 끔, Discord 명령(`/공고` 등, REQ-TEAM-004~008), 초기 확장 `team`·`portfolio`(제브리스 쪽), 백업·복구 확장(§8) | Must REQ는 개발 항목 신설. 나머지는 "기존 유지, 신규 작업 없음"을 feature-list notes나 ARCHITECTURE 표에 명시 |
| 15 | 중간 | feature-list acceptance | 시험할 수 없는 acceptance가 있다: P3-A "실질적으로 다른 안", P3-B "비교", P2-D "설정에 따라 분리", P1-I/P1-J "규칙과 테스트", X-5/X-6/X-8 "표시/명령", F-7 "세 곳으로 출력", F-8 "조절", F-13 "연결", F-16 "취소 가능" | 각 항목을 연결된 REQ의 수락 기준(fixture·기대 결과)으로 바꾸거나 REQ ID만 참조하게 한다 |
| 16 | 중간 | feature-list `priority` P0~P3 ↔ `phase` P0~P5 | 같은 기호가 두 뜻이다. 예: `P4-A`는 priority `P2`, `P0-04`는 phase P0·priority P0. README 루틴은 "우선순위가 가장 높은 것", rules는 "phase 순서 → priority 순서", HANDOVER §4는 "X·F는 의존성이 풀리는 대로 병렬" | priority를 `high/medium/low` 등 다른 기호로 바꾸고, 선택 규칙을 한 곳(feature-list rules)에만 둔다 |
| 17 | 중간 | ADR-012 Invariants ↔ D3, P1-H·P3-D·P3-E·F-7b·F-10b·P4-A | ADR-012는 "구인윤 기존 파일은 package.json·lockfile·README·명시된 결함 수정 파일 말고 바뀌지 않는다"고 하나, 다른 항목들이 `work.mjs`, `contest-workflow.mjs`, `schedule-analysis.mjs`, `providers.mjs` 등을 고친다. D3는 "조직 구조"만 보존 대상이다 | 불변식을 "P1-C(이설 이동) PR 한정"으로 범위를 좁힌다 |
| 18 | 중간 | PROGRESS·feature-list 갱신 방식 | 최대 10개 병렬 작업이 모두 `PROGRESS.md` 맨 위와 단일 `feature-list.json`을 고친다. rebase마다 충돌이 난다 [추론] | 작업 중에는 PR 본문에 기록하고, 머지 시점에 머저가 PROGRESS·feature-list를 갱신하는 방식으로 바꾸거나 항목별 파일로 나눈다 |
| 19 | 중간 | 신규 합류자용 세팅 정보 부재 (README·WORKFLOW·HANDOVER) | 설치·실행 절차가 없다: Node 버전 고정(.nvmrc 없음), 이설 `npm ci`·`.env.example`, 제브리스 JDK 17·Git Bash·`JEBRIS_SERVLET_API` jar 출처·`config.properties.example`, 각 앱 로컬 실행 명령(구인윤 서버 5186, 관리자 포털, 이설 봇), worktree 경로 규칙의 실제 위치(`GUINYOON/.worktrees/`) | WORKFLOW에 "§0 로컬 세팅" 절 추가 (아래 상세 3.1 초안) |
| 20 | 중간 | CI ↔ WORKFLOW §5 "CI 초록" | push 전에는 CI가 돌 수 없고, 이설 CI는 P0-04 전까지 항상 빨강이다. "일반 기능 = 독립 리뷰 + CI 초록"을 지금은 아무도 만족할 수 없다. 구인윤 CI는 `ubuntu-latest`인데 TECH-STACK G7은 운영층이 Windows 전용이라 한다(skip 12개의 원인 [미확인]) | push 전에는 "로컬 검증 명령 출력 + 종료 코드"를 CI 대체 증거로 인정한다고 명시. 이설 CI는 기존 실패 9개 허용 목록으로 비교 |
| 21 | 낮음 | REQ-JEB-005 "오늘부터 7일" ↔ API.md "8일 미만" ↔ `TodayApiServlet.java` | 코드는 `today.plusDays(8)`까지(오늘 포함 8일)다. REQUIREMENTS가 틀렸다 | REQ-JEB-005를 "오늘 포함 8일(오늘~+7일)"로 수정 |
| 22 | 낮음 | ARCHITECTURE §2, GLOSSARY "통합 백엔드" | 루트 `server.mjs`라고 적었지만 파일은 `src/server.mjs`다 | 경로 수정 |
| 23 | 낮음 | ARCHITECTURE §6·GLOSSARY manifest 필드 ↔ ADR-013 | ARCHITECTURE·GLOSSARY에는 `displayName`이 있고 ADR-013 필드 목록에는 없다 | 한쪽으로 맞춘다(계약은 P0-01에서 확정) |
| 24 | 낮음 | `docs/architecture/README.md:38` | ADR 목록이 ADR-011에서 끝난다. program README는 "ADR-012부터가 통합 결정"이라 안내한다 | ADR-012~015 한 줄씩 추가 |
| 25 | 낮음 | GLOSSARY ↔ WORKFLOW·HANDOVER·project-kit | 용어 충돌: "리뷰"는 AI 코드 리뷰에만 쓴다(GLOSSARY §8)지만 WORKFLOW는 사람 코드 리뷰를 "독립 리뷰"라 부른다. "검증"(필드 대조)과 "검증 명령"(테스트), "작업"(금지)과 WORKFLOW의 "작업", "창업자"와 project-kit·SCREENS의 "창립자", Discord `/내일정`(팀 업무인데 "개인 일정"처럼 읽힘) | 아래 상세 5절 |
| 26 | 낮음 | PROGRESS "미커밋 303 대 298" ↔ HANDOVER·S0-01 "540개 파일" | 같은 저장소의 미커밋 수가 다르다(세는 단위가 다른 것으로 보임 [추론]) | 단위를 적는다(예: `git status --short` 줄 수 vs 스테이지 파일 수) |
| 27 | 낮음 | project-kit README §5 | 부서 목록이 A~K 11개뿐인데 표는 L·M·N 직책(N-R010 등)을 쓴다. 실제 부서는 14개(A~N) [확인 department-expertise.json]. K 이름도 JSON은 "영업·마케팅·홍보실" | 부서 목록 14개로 갱신 |
| 28 | 낮음 | D13 ↔ REQUIREMENTS | D13이 채택한 [제안] 수치가 REQUIREMENTS에는 여전히 [제안]이다. "재시도 5회"가 REQ-OPS-003(발송 재시도 5회)인지 REQ-AI-010(연속 실패 5회 → circuit)인지 모호하다 | 해당 REQ 5개에 "[결정 D13 초기값]"으로 표기하고 REQ ID를 D13 행에 적는다 |
| 29 | 낮음 | 기존 `src/intake.mjs`·`import-intake.mjs`·`queue-intake.mjs`·`v1-intake-*.mjs` ↔ feature-list `src/intake/` | 새 폴더 `src/intake/`가 기존 `intake*.mjs` 모듈 옆에 생기는데 관계가 설명되어 있지 않다 | ARCHITECTURE §4.2 또는 P1-D notes에 기존 intake 모듈과의 관계(대체/확장) 기록 |

일치하는 것(문제 없음)은 2절 표와 6절에 따로 적었다.

---

## 1. 문서 간 모순 (상세)

### 1.1 Start gate와 승인 범위 (#1)
- `career-on-codex/AGENTS.md` "Start gate": "Do not write product code before explicit founder development approval and G0/G1 verification", "Begin with DEV-01 only".
- 같은 파일 "Integration program (added 2026-12-01)": "Founder development approval … was granted". G0/G1과 DEV-01-only 제한이 해제되었는지는 적혀 있지 않다.
- HANDOVER §6 마지막 문단: "D9로 '제품 코드 작성 전 STOP' 게이트(설계 기준선 v3.1 00_README)는 이 프로그램 범위에서 해제되었다."
- 결과: AGENTS.md만 읽는 에이전트(CLAUDE.md가 `@AGENTS.md`만 불러옴 [확인])는 작업을 거부하거나 DEV-01로만 제한할 수 있다. HANDOVER를 읽는 사람은 진행한다. 두 문서가 한 저장소 안에서 다르게 말한다.
- 또 AGENTS.md 첫 줄은 외부 GitHub의 v3.1 handbook을 "source of design requirements"라 하고, program README는 "공통 기준을 이 폴더 한 곳에" 둔다고 한다. 충돌 시 우선순위가 없다.

### 1.2 단계 진입 조건과 실제 (#7)
- HANDOVER §4: "다음 단계 진입 조건 (S0 → P0): feature-list의 S0 항목이 모두 done".
- feature-list `rules[3]`: "depends_on이 모두 done인 항목 중 phase 순서, priority 순서로 고른다." 단계 게이트 언급 없음.
- 실제 [확인 `check-feature-list.mjs` 출력]: todo 57 · in_progress 10 · blocked 2 · done 7. S0-02·03·04·05·11·12 in_progress, S0-09·14·16 todo인데 P1-A·P1-B·P0-04·P2-F가 in_progress다.
- HANDOVER 첫 줄은 여전히 "단계: S0 개발 전 세팅".

### 1.3 develop 시작점 (#10)
| 위치 | 내용 |
|---|---|
| HANDOVER §3 | "그 위에 S0 세팅 커밋이 있고, develop은 세팅 커밋에서 만든다" |
| WORKFLOW §2 | "develop은 각 저장소의 기준선 커밋(`chore/baseline-2026-12-01`)에서 만든다" |
| S0-10 acceptance | "각 저장소 develop = 기준선 커밋" |
| S0-10 evidence | "develop: career-on 117e4d1, iseol b8c2724, jebris 4d0cd54" (세팅 커밋) |
| 실제 [확인] | `chore/baseline-2026-12-01` = `117e4d1`(구인윤), develop = `67263a4`(그 위 1커밋). 이설·제브리스 develop = 세팅 커밋 |

S0-01 evidence의 "기준선 커밋"은 `fe579eb`인데 같은 이름의 브랜치는 `117e4d1`을 가리킨다.

### 1.4 결정·막힘 번호 (#13)
- HANDOVER §2: D1~D13. PROGRESS: "창업자와 결정 D1~D10을 정했다". S0-02 acceptance: "결정 D1~D10과 막힘 B1~B6".
- HANDOVER §5는 B2~B6만 있다(B1 = 작성자 정보, D11로 해소된 것으로 보임 [추론]). 해소 기록이 없다.
- S0-06·S0-07 notes: "커밋 대기(B1)". 두 항목은 이미 done.
- ADR-015는 "Decision owner: 창업자, Status: accepted"인데 D1~D13에 계약 버전 정책 결정이 없다. D7(ADR-013), D8(ADR-014), D2/D3(ADR-012)는 있다. ADR-015가 창업자 결정인지 기술 제안인지 불분명하다.

### 1.5 해소되었는데 남아 있는 "미확인" (#12)
| 위치 | 남은 문구 | 해소 근거 |
|---|---|---|
| REQUIREMENTS:12 | "feature-list.json … 해당 파일이 없다 [확인]" | 파일 존재 |
| REQUIREMENTS §4-3, GLOSSARY "보류" | `defer` vs `all_defer` 확정 필요 | HANDOVER §3 "계약 기준 `defer`로 통일" |
| REQUIREMENTS §4-4, REQ-JEB-012 수락 기준 | "관심 없음 후 마감 변경 알림 여부 [미확인]" | D12 (저장·지원 중 예외 포함). REQ-JEB-012 수락 기준에 예외 조건이 없다 |
| REQUIREMENTS §4-5 | "최대 10개 병렬 vs ops.mjs:122" | HANDOVER §3 두 종류 상한 설명 |
| REQUIREMENTS §4-6, TECH-STACK G6 | ADR-012~014, feature-list, WORKFLOW, PROGRESS 없음 | 모두 존재 |
| GLOSSARY "개발 항목" | "파일은 … 작업본에 없음 [확인]" | 존재 |
| TECH-STACK §0 CI 행, §8.2 | "CI 없음 (`.github/` 없음) [확인]" | S0-08로 세 저장소에 `.github/workflows/ci.yml` 존재 [확인] |
| REQUIREMENTS §3 | 저장소 통합을 "P1→P2 [미확인 배정]" | feature-list P1-C는 phase P1 |

### 1.6 기타 숫자·이름 불일치
- `/api/today` 기간: REQ-JEB-005 "7일" vs API.md "오늘(KST 00:00)부터 8일 미만" vs 코드 `today.plusDays(8)` [확인 TodayApiServlet.java]. API.md가 맞다 (#21).
- 이설 테스트 명령: WORKFLOW §1 "`tsx --test`" vs 실제 `node --import tsx --test` [확인 package.json:13]. 실행 명령(`npm test`)은 같으므로 영향은 작다.
- TECH-STACK G1 "`@types/node` package.json:34" vs 실제 33행 [확인].
- FLOWS §4.1 "끝에 receipt를 넣는다 (186행)" vs 실제 184행 [확인].
- manifest `displayName`: ARCHITECTURE §6·GLOSSARY에 있음, ADR-013 필드 목록에 없음 (#23).

---

## 2. 코드 사실 점검 (34건)

인용된 파일:줄을 직접 열었다. 일치 29 · 부분 일치 2 · 불일치 3.

| # | 주장 (위치) | 결과 | 본 것 |
|---|---|---|---|
| 1 | `work.mjs:172` 같은 batchId면 payload 무관 `alreadyImported:true` (HANDOVER §3) | 일치 | 172행 `SELECT 1 FROM intake_receipt WHERE workspace=? AND batch_id=?` 결과만으로 반환. digest 비교 없음 |
| 2 | `work.mjs:169` principal scope `work:write` 검사 (WORKFLOW §8) | 일치 | `p=this.require(p,'work:write');this.require(p,'calendar:write')` |
| 3 | `work.mjs:23` kind 5종 (P3-D notes) | 일치 | `['development','contest','business','research','internal']` |
| 4 | `official-opportunity-discovery.mjs:289` 이전 스냅샷을 sourceId만으로 선택 | 일치 | 289행 `item.sourceId===entry.id` 중 최신 `observedAt` 선택. 디렉터리도 `sourceDir=join(dir,entry.id)` |
| 5 | 같은 파일 `:22-35` 공식 출처 14개 시드 (REQ-OPP-011) | 일치 | 22행 배열 시작, 23~36행에 14개 |
| 6 | 같은 파일 `:12,14` 1MiB·10초 (REQ-SEC-009) | 일치 | `MAX_HTML_BYTES=1024*1024`(12), `TIMEOUT_MS=10000`(14) |
| 7 | 같은 파일 `:238` fieldLedger 13필드 unknown | 일치 | 238행 `fieldLedger:Object.fromEntries([...])` |
| 8 | `research/ceo-desk/company-loop.mjs:5` 최대 10 | 일치 | `export const MAX_PARALLEL=10;` |
| 9 | `src/v1-parallel-cycle.mjs:33` 본체 최대 2 | 일치 | `batchLimit:Math.min(2,Math.max(1,workers.length))` |
| 10 | `src/ops.mjs:122` 로컬 병렬 2개 미만 | 일치 | `running.length>=2`면 claim 안 함 |
| 11 | `schedule-analysis.mjs:5` 업무 1~24 | 일치 | `v.tasks.length<1||v.tasks.length>24` → `'1 to 24 tasks required'` |
| 12 | `server.mjs:362` `127.0.0.1` (REQ-CO-015) | 일치 | `server.listen(5186,'127.0.0.1',...)` |
| 13 | `role-slots.json` 직책 163 (D3) | 일치 | `slots.length === 163` (A2·B8·C15·D14·E14·F17·G20·H18·I6·J8·K12·L8·M8·N13) |
| 14 | 직책 코드 `contest-workflow.mjs:33-40` (GLOSSARY) | 일치 | 35행 C-R004, 36행 D-R008, 40행 J-R005 |
| 15 | 부서명 표기 차이 (S0-16) | 일치 | JSON "경영전략·운영실"/"독립감사실", 문서 47행 "B — 전략·운영실", 385행 "J — 독립 감사실" |
| 16 | `work_outbox`를 발송하는 worker 없음 (FLOWS §7.1) | 일치 | src·scripts에서 INSERT/CREATE 외 참조 0건 |
| 17 | `AssistantService.java:136-149` 이름·14일 일정·메모를 프롬프트에 넣음 (P2-F) | 일치 | 136행 `member.getMemberName()`, 139행 SCHEDULE_DAYS(37행 `=14`), 145-146행 메모 |
| 18 | `AssistantService.java:32` `ZONE=Asia/Seoul` | 일치 | 32행 |
| 19 | `AssistantService.handle`이 매 메시지 flash-next 호출 | 일치 | handle 안 `jeb.chat(messages, 600)` 무조건 호출, 의도는 응답 JSON에서 파싱 |
| 20 | `JebService.java:30-33` baseUrl·chatModel·ttsModel | 일치 | 30~33행 `flash-next`, `supertonic` |
| 21 | `OpportunityBrief.java:32` NEW_MATCH가 만료를 안 봄 | 일치 | `change()`에 today 인자 없음 |
| 22 | 같은 파일 `:41-43` NEEDS_REVIEW→OPEN이면 마감 같아도 DEADLINE_CHANGED | 일치 | 조건 `prior.state() != State.OPEN || !equals(deadline)` |
| 23 | 같은 파일 `:57` 임박 키에 revision 없음, `:43` 변경 키는 revision 포함 | 일치 | 57행 occurrence `deadline + ":" + leadDays`, 키 = `id:kind:occurrence`. 43행 `Long.toString(current.revision())` |
| 24 | `LogoutServlet.java:28-29` doGet→doPost | 일치 | 28행 `doGet` → 29행 `doPost(req, resp)` |
| 25 | `deploy_server.bat`이 미커밋 변경까지 올림 | 일치 | `tar -cf - … src sql tools/server_deploy.sh`로 작업 트리를 그대로 업로드, clean 검사 없음 |
| 26 | `vision.js`는 MediaPipe 자세·손 인식, 포스터 기능 없음 | 일치 | 1~12행 주석 PoseLandmarker·HandLandmarker, 브라우저 안 처리 |
| 27 | 제브리스 `.claude/skills/README.md`가 Kotlin/Spring·없는 스킬 안내 | 일치 | 17·20·26·27·35행 code-review(Kotlin), test, api-design, kotlin-spring-arch, kotest-guide. 실제 폴더는 git-commit, planning, resolve-reviews, security-checklist, systematic-debugging, write-pr |
| 28 | 이설 `config.ts:32-33` 선택 기능 토큰을 필수로 요구 | 부분 일치 | 32·33행 FIGMA·NOTION `required` 맞음. 그러나 31행 `GITHUB_TOKEN`, 29행 `DISCORD_CLIENT_ID`도 required다. P0-04 acceptance가 이 둘을 언급하지 않는다 |
| 29 | `webhook-server.ts:381` `listen(port)` 전체 인터페이스 | 일치 | `server.listen(port, () => …)` 호스트 인자 없음 |
| 30 | `/job`은 `index.ts:180`에서 처리되지만 등록 안 됨, 투표는 `contest.ts:279` | 부분 일치 | 180행 처리 맞음, `register-commands.ts:11-18`에 job 없음 맞음. 투표 처리 함수 `handleContestVoteButton`은 277행 시작(279행은 본문) |
| 31 | 이설 포털 7곳, 의존성 10+3 | 일치 | `ContestSource` 7개 유니온, SOURCES 7개 / dependencies 10, devDependencies 3 |
| 32 | `TodayApiServlet` 7일 (REQ-JEB-005) | 불일치 | `today.plusDays(8)` — 오늘 포함 8일 |
| 33 | ARCHITECTURE §2 "`career-on` 루트 (`src/`, `server.mjs`)" | 불일치 | 루트에 `server.mjs` 없음, `src/server.mjs` |
| 34 | TECH-STACK §0 "CI 없음 (`.github/` 없음) [확인]" | 불일치(낡음) | 세 저장소에 `.github/workflows/ci.yml` 존재 |

그 밖에 확인한 것(일치): 원격 `guinyoon/career-on`·`yeondon125/jebris` [확인 `git remote -v`], 이설 `origin/develop`이 로컬 develop의 조상 [확인 `merge-base --is-ancestor`], ERD 헤더 "테이블 105개 · 외래키 114개"(재생성은 안 함), 제브리스 `02_schema.sql` MEMBER 19행·SCHEDULE 30행, 이설 slash command 6개(API.md §1.5.2), 이설 HTTP 경로 3개, 제브리스 servlet 9개 경로(API.md 15개 메서드·경로와 정합), `package.json` engines `>=22.13.0`, scripts `verify`·`docs:erd`·`program:check`·`docs:departments` 존재.

---

## 3. 신규 합류자에게 빠진 것과 과도한 제한

### 3.1 시작하려면 아직 필요한 정보 (#19)
문서만으로 알 수 없어서 저장소를 뒤져야 했던 것:

| 필요한 것 | 현재 상태 | 위치 제안 |
|---|---|---|
| Node 버전 | engines 하한만, `.nvmrc` 없음. 기준선은 v22.23.2 | WORKFLOW §0 |
| 이설 준비 | `npm ci`, `.env.example`(필수 5개: DISCORD_TOKEN, DISCORD_CLIENT_ID, GITHUB_TOKEN, FIGMA_TOKEN, NOTION_TOKEN) — 핸드북 언급 없음 | WORKFLOW §0 + "테스트에는 가짜 값만" |
| 제브리스 준비 | JDK 17, Windows에서 bash(Git Bash) 필요 여부, `JEBRIS_SERVLET_API` jar를 어디서 받는지, `src/main/java/config.properties.example` 존재 | WORKFLOW §0 |
| 각 앱 로컬 실행 | 구인윤 서버(`node src/server.mjs`, 127.0.0.1:5186), 관리자 포털(`scripts/v1-founder-portal.ps1`), 이설 봇(`npm run build && npm start`이지만 실제 토큰 필요 → 로컬 실행 금지 여부), 제브리스 `start_jebris.bat`(Oracle 필요) | WORKFLOW §0 "실행" 표 |
| worktree 실제 위치 | WORKFLOW `../.worktrees/<repo>-<TASK-ID>` → 실제 `GUINYOON/.worktrees/career-on-P1-A` 등. README 작업 공간 배치 그림에 `.worktrees/`, `INTEGRATION-PLAN.md`, `SNAPSHOT-MANIFEST.json`이 빠짐 | README |
| 승인 요청 방법 | "창업자 승인 필요"만 있고 요청 채널, 승인 기록 위치(PROGRESS? PR?), 형식이 없다. "창업자가 지정한 사람"이 현재 누구인지 없음 | HANDOVER §6 |
| 저장소별 승인권자 | 제브리스 소유자 yeondon125와 창업자의 관계 (#6) | HANDOVER §6 |
| 지금 진행 중인 작업 | feature-list에는 있으나 HANDOVER §4에는 "S0"만 | HANDOVER §4에 "진행 중: P0-04, P1-A, P1-B, P2-F (worktree 경로)" |

### 3.2 안전상 이유 없이 병렬 작업을 늦추는 규칙
보안 게이트(push·PR·머지·배포·외부 효과·유료/AI Hub 호출·실제 개인 데이터 승인, 독립 리뷰, fail-closed)는 **유지해야 한다.** 아래는 그 게이트와 무관하게 속도만 떨어뜨리는 것이다.

| 규칙 | 문제 | 제안 |
|---|---|---|
| HANDOVER §4 S0 전부 done 후 P0 (#7) | 표기 통일(S0-16), 스킬 안내(S0-14)까지 기다림. 이미 지켜지지 않음 | depends_on만으로 판단 |
| WORKFLOW §3 "계약·package.json·DB 스키마는 혼자" (#8) | 저장소·파일 범위 없음 | 같은 저장소·같은 파일로 범위 축소 |
| WORKFLOW §3 "owns 밖 파일 금지" (#5) | 공용 문서와 누락된 owns 때문에 DoD와 충돌 | 공용 기록 파일 예외 + "owns 추가는 feature-list notes에 기록 후 진행" 허용 |
| ADR-012 "기존 파일 불변" (#17) | P1-C 밖까지 적용되면 결함 수정·기능 추가 불가 | P1-C 한정 |
| PROGRESS·feature-list 단일 파일 동시 갱신 (#18) | 병렬 rebase 충돌 | 머지 시점 갱신 |
| "CI 초록" (#20) | push 전 불가능 | 로컬 검증 증거로 대체 명시 |
| push 승인 "매번" | 보안상 유지가 맞다(S0-09 공개 검토 전 원격 게시 위험). 다만 S0-09가 끝난 뒤에도 PR마다 승인을 받으면 10개 병렬에서 병목이 된다 [추론] | **유지하되** S0-09 완료 후 "기능 브랜치 push + draft PR 생성"은 묶음(웨이브) 단위 사전 승인을 받을 수 있게 하는 선택지를 창업자에게 제시. 머지·main·배포·외부 효과는 계속 매번 승인 |

### 3.3 그 밖의 운영 공백
- `check-feature-list.mjs`의 검사 한계 (#9). 리뷰어가 전체 항목 간 owns 겹침 32쌍을 찾았다. 현재 in_progress 사이에는 겹침이 없다(P1-A↔P3-D 등은 한쪽이 todo).
- 이설 CI는 P0-04 전까지 빨강이다. "새 실패 0"을 기계적으로 확인하려면 기존 실패 9개 이름 목록이 필요하다. 핸드북에 실패 테스트 이름이 없다.
- 제브리스에 `publish_github.bat`(gh로 업로드)이 있다. 제브리스 AGENTS.md는 금지 목록에 넣었다 [확인]. 이설 AGENTS.md는 `register:prod`·`github:webhooks`를 금지한다 [확인]. 구인윤 AGENTS.md에는 이런 "실행 금지 스크립트" 목록이 없다(예: 포털 Start, Windows 예약 작업 등록 스크립트). [추론] 확인 후 목록화 권고.

---

## 4. 추적성 구멍

### 4.1 ARCHITECTURE §4·§5·§6 기능 → feature-list
REQ는 대부분 있다(S0-03 acceptance "ARCHITECTURE §4·§5 모든 기능이 최소 1개 REQ"는 CO-001~019, TEAM, EXT로 대체로 충족 [확인 REQUIREMENTS §2.8]). 빠진 것은 **개발 항목**이다.

| ARCHITECTURE 기능 | 관련 REQ | feature-list | 판정 |
|---|---|---|---|
| 백엔드 기회 조회 API (§3 기회) | REQ-OPP-028 Must | 없음 (P2-C가 "백엔드 기회 API 조회"를 소비) | 구멍 |
| 서비스 간 인증·호출 제한·userRef (§2 원칙) | REQ-SEC-002·015 Must | 없음 | 구멍 |
| 준비 요청 계약·엔드포인트 (§3) | REQ-JEB-018 Must | 없음 (P0-01은 스키마만) | 구멍 |
| 이벤트 피드 cursor (§3) | NOTI 계열 | 없음 (X-1은 outbox 발송) | 구멍 |
| 프로젝트·업무·스크럼 원장 이전 (§4.2, "봇은 자체 원장 없음") | REQ-CO-019 Must | 없음 (P1-C는 코드 이동, P1-D는 수집만) | 구멍 |
| 아카데미 자격 관문 (§4.1) | REQ-CO-004 Must | 없음 | 구멍 |
| AI Hub 크레딧 예산·회계 (§4.1, ADR-014 5항) | REQ-CO-009 Must | 없음 (P4-A는 어댑터). 제브리스가 쓰는 크레딧을 구인윤 재무로 보내는 경로도 정의 없음 | 구멍 |
| 개선·재검증 (§4.1) | REQ-CO-007 Must | 없음 | 구멍 |
| 로컬 모델 대체 (§4.1) | REQ-AI-018·019 | 없음 | 구멍 |
| Google Calendar 백엔드 이전 (§4.2) | TEAM 계열 | P1-C acceptance에 "결정 기록"만 | 부분 |
| Gemini 리뷰 기본 끔 (§4.2) | AI 계열 | 없음 | 구멍(작음) |
| Discord 명령 `/공고` `/내일정` `/업무 완료` `/스크럼` `/투표` (§5) | REQ-TEAM-004~008 | 없음 (추적표상 X 단계인데 X 항목 없음) | 구멍 |
| 초기 확장 `team`, `portfolio`(제브리스 쪽) (§6) | EXT 계열 | 없음 (F-1은 백엔드) | 구멍 |
| 백업·복구 확장 (§8) | OPS 계열 | 없음 | 구멍 |
| 트렌드·인쇄 검사·모의투자·사업 분석·자원·온도 (§4.1) | CO-010~013·016·018 (Could/Should) | 없음 | "기존 유지, 신규 작업 없음" 명시 필요 |

### 4.2 feature-list → 시험 가능한 acceptance
대부분 항목은 수치·fixture가 있어 시험 가능하다(P1-A, P1-B, P1-G, P2-A, P3-C, P4-A, X-1, P2-F, P2-G 등 [확인]). 시험할 수 없거나 판정자가 필요한 것:

| 항목 | acceptance | 문제 |
|---|---|---|
| P3-A | "2~3개 실질적으로 다른 안" | "실질적으로 다른"의 판정 기준 없음 |
| P3-B | "같은 역할의 현재 방식·A·B 비교" | 통과 조건 없음 |
| P2-D | "설정에 따라 브리핑 묶음과 중요 이벤트 분리" | REQ-NOTI-010 수치(새 추천 5→1, 변경 2→2)를 쓰면 됨 |
| P1-I | "새 출처마다 수집 테스트와 이용 조건 기록" | 출처 수·대상 없음 |
| P1-J | "카테고리 분류 규칙과 테스트" | 기대 결과 없음 |
| X-5, X-6, X-8 | "표시", "조회·내보내기 명령" | 시험 조건 없음 |
| F-7 | "제브리스·Discord·ICS로 출력" | 출입구 3개 의존, 수치 없음 |
| F-8 | "시험 기간 추천·알림 조절" | 조절 규칙 없음 |
| F-13 | "모집 → 백엔드 프로젝트 연결" | 기대 결과 없음 |
| F-16 | "오작동 취소 가능" | 시간·방법 없음 |
| S0-09 | "게시 가능 여부 결정" | 결정 주체(창업자) 미기재 |
| P5-A | "ROADMAP P5 흐름" | 갱신하지 않는 역사 문서(`GUINYOON/ROADMAP.md`)에 의존 |

---

## 5. GLOSSARY 대비 모호한 용어 (#25)

| 용어 | 충돌 | 제안 |
|---|---|---|
| 리뷰 | GLOSSARY §8 "'리뷰'는 AI 코드 리뷰에만". 검수의 금지 동의어에 "리뷰, 검토". WORKFLOW §5는 사람 PR 리뷰를 "독립 리뷰", 이 문서 이름도 "리뷰" | GLOSSARY는 제품 도메인 용어집임을 명시하고, 개발 과정 용어(독립 리뷰, 머저, 검증 명령, 기준선 커밋, 개발 항목)를 별도 절로 추가 |
| 검증 / 확인 | GLOSSARY "검증" = 필드 원문 대조, 금지 동의어 "확인". 그러나 HANDOVER·WORKFLOW는 [확인] 태그와 "검증 명령"(테스트)을 쓴다 | 위와 같이 개발 과정 절에서 정의 |
| 작업 | GLOSSARY §8: 개발 계획에서는 "개발 항목". README·WORKFLOW는 "작업 목록", "작업 하나는 PR 하나" 등 "작업"을 계속 쓴다 | 둘 중 하나로 통일 |
| 창업자 / 창립자 | GLOSSARY는 "창업자"(금지: 대표, 관리자, 사장). project-kit 8개 파일과 SCREENS §A2는 "창립자", 코드 acceptance 문구도 "창립자" [확인 contest-workflow.mjs] | GLOSSARY에 "창립자 = 코드·키트 표기, 문서에서는 창업자"로 추가 |
| `/내일정` | GLOSSARY는 "개인 일정"(제브리스 밖으로 안 나감)과 "팀 일정"을 구분. REQ-TEAM-005는 `/내일정`이 "팀 업무·마감(개인 일정 제외)"이라 정의 | 명령 이름을 `/내업무` 또는 `/팀일정`으로 바꾸거나 GLOSSARY에 명시 |
| P0, P1 … | phase와 priority가 같은 기호 (#16) | GLOSSARY 개발 과정 절에 정의, 기호 분리 |
| 기준선 | "기준선 커밋"(fe579eb), "기준선 브랜치"(지금 117e4d1), "기준선 결과"(621/0/12) (#10) | 각각 정의 |
| 승인 | GLOSSARY "승인" = 사용자 기획안 결정 `approve`. HANDOVER §6 "승인 범위"는 창업자 승인. GLOSSARY는 "배포 승인과 별개"라고만 함 | "창업자 승인"을 별도 용어로 추가 |
| 백엔드 | GLOSSARY는 통합 백엔드만. ARCHITECTURE §2는 일관됨. 문제 없음 | — |

---

## 6. 확인 결과 문제가 없었던 것

- HANDOVER §3의 결함 2건(P1-A, P1-B)과 OpportunityBrief 결함 3건, 개인정보 관찰(P2-F), 웹 보안 관찰(P2-G의 logout 부분)은 코드와 정확히 일치한다.
- 병렬 상한 "연구 데스크 10 / 본체 2" 설명은 코드와 일치하고, 이전 인수인계의 혼동을 정확히 해소한다.
- REQUIREMENTS 집계(298행, Must 190 · Should 68 · Could 39 · Won't-now 1)는 표 행 수와 일치한다 [확인 grep]. REQ ID 중복 0건.
- feature-list는 현재 `check-feature-list.mjs` 기준으로 일관적이다(76항목, 의존성 순환 없음, done 7개 모두 evidence 5필드 보유) [확인 실행, exit 0].
- 브랜치 이름 규칙은 실제 worktree 브랜치(`fix/P1-A-intake-digest-conflict`, `fix/P1-B-snapshot-key-per-url`, `fix/P0-04-tests-without-discord-token`, `fix/P2-F-prompt-privacy-minimization`)와 일치한다. P1-B는 TDD 흐름대로 "red" 테스트 커밋(`0d175be`)부터 시작했다.
- 커밋 작성자 D11(`sunwoo162 <…noreply…>`)이 실제 커밋에 적용되었다 [확인 `67263a4`].
- API.md 1부의 이설·제브리스 표면(slash command 6개, HTTP 3개, servlet 경로)은 코드와 일치한다.
- 이설·제브리스 AGENTS.md는 짧고, 금지 목록(운영 봇, 배포 스크립트, push)이 실제 스크립트 이름과 일치한다. 제브리스 `.claude/settings.json`에 secret-guard·command-guard 훅이 실제로 연결되어 있다.
- 보안 게이트(push·PR·머지·배포·외부 효과·유료 호출·개인 데이터 별도 승인)는 HANDOVER §6, 세 AGENTS.md, WORKFLOW §5에서 서로 일관된다. 약화된 곳은 찾지 못했다.

---

## 7. 우선 처리 10건

1. **(#1)** 구인윤 AGENTS.md Start gate에 "통합 프로그램 범위는 D9로 대체"를 명시하고 문서 우선순위를 정한다.
2. **(#2)** push 전 로컬 통합 절차(독립 리뷰 → 지정 머저 → 로컬 develop squash merge → 로컬 검증 증거)를 WORKFLOW에 추가한다. `67263a4`처럼 develop 직접 커밋이 반복되지 않게 한다.
3. **(#3)** `/v1` API 서버·서비스 인증·userRef, 봇 상태 원장 이전, 이벤트 피드, 준비 요청에 개발 항목을 만든다.
4. **(#4)** feature-list에 `requirements` 필드를 추가하고 검사 스크립트로 REQ ID를 확인한다.
5. **(#5)** 공용 기록 파일을 owns 규칙 예외로 두고, P2-B owns에 `AssistantService.java`를 추가한다(P2-F 뒤).
6. **(#6)** 제브리스 머지·배포 승인권자(창업자 vs yeondon125)를 HANDOVER §6에 적는다.
7. **(#7, #8)** S0 전체 완료 게이트와 "혼자" 규칙을 depends_on·같은 파일 기준으로 좁힌다.
8. **(#10, #13)** 기준선 커밋·develop 시작점·D/B 번호·B1 언급을 세 문서에서 맞춘다.
9. **(#12)** 해소된 미확인 항목(defer, D12, 병렬 상한, CI 존재, 파일 존재)을 REQUIREMENTS·GLOSSARY·TECH-STACK에서 갱신한다.
10. **(#19, #20)** WORKFLOW에 "§0 로컬 세팅·실행" 절과 "push 전에는 로컬 검증 출력이 CI 대체 증거" 규칙을 추가한다.
