# GUINYOON 공모전 자동화: 시스템 로직과 운영 안내

이 문서는 공모전 하나의 기획서가 아니라 **여러 공모전을 접수부터 제출 준비·결과 관리까지 별도 프로젝트로 처리하는 시스템**의 실제 구현을 설명한다. 저장소를 처음 읽는 사람은 [GUINYOON V1 시스템 안내](GUINYOON-MAP.md)를 먼저 보고, 이 문서에서 공모전 세부 흐름과 코드 위치를 확인한다.

> 구현 설명은 현재 소스 기준이다. 서버 환경변수·Discord 권한·OAuth 연결·최신 프로세스가 이 문서에 쓰인 기본값과 다를 수 있으므로 `/contest status`, 보호된 운영 설정, 런타임 로그로 현재 상태를 확인한다. 이 문서는 실제 접수 완료나 특정 공모전의 최신 공고를 보증하지 않는다.

## 1. 시스템 구성

GUINYOON에는 서로 다른 Discord 애플리케이션으로 로그인하는 봇이 정확히 둘 있다.

| 봇/프로세스 | 수행 역할 | 코드 진입점 |
|---|---|---|
| 이설 | 공고 자동 수집, Gmail 공고 인입, 프로젝트 workflow 조정, 이설 역할 조사·기획·검토 및 Discord 게시 | [`apps/discord/src/index.ts`](../apps/discord/src/index.ts) |
| 구인윤 | 구인윤 역할 조사·기획·검토, 역할 작업 수신 및 자기 Discord 계정으로 게시 | [`apps/discord/src/guinyoon.ts`](../apps/discord/src/guinyoon.ts) |

두 역할은 조사 전용·개발 전용으로 나뉘지 않는다. 공모전 workflow에서는 각자 독립 조사와 완성 기획안을 만들고, 상대 안을 검토하고, 받은 근거 있는 지적을 반영한다. 별도 개발 단계는 기획 승인 후 별도 창업자 승인과 실행 환경 조건을 검사한다.

## 2. 공고가 들어오는 경로

### 자동 수집

- 이설 프로세스는 활성화되면 시작 시 한 번 실행하고 이후 60분마다 공고 feed를 동기화한다. 여러 source 중 실패·부분 실패한 곳은 상태와 안전한 로그에 실패로 남긴다. 실패를 “새 공고 없음”으로 바꾸지 않는다.
- 기본 경로는 공고 collector다. `CONTEST_FEED_SOURCE=ledger`이면 설정된 후보 원장을 읽는다. ledger는 기본 최근성 한도가 3회의 수집 간격이며, HTTP는 loopback에만 허용한다. 잘못된 모드·stale/잘못된 응답은 조용히 collector로 대체하지 않고 오류로 처리한다.
- 제목만으로 합치지 않는다. 정규화된 공식 URL/출처 식별자를 중심으로 기존 항목과 비교하고, 갱신·중복 억제 키를 사용한다.
- 공고 후보 수집은 공식 요건 확인을 대신하지 않는다. 공식 원문·정정·질의응답·원본 양식과 실제 접수 화면에서 확인할 항목은 프로젝트 조사와 창업자 검토에서 각각 증거를 남긴다.
- **중요한 제한:** 현재 정기 수집 시점에는 후보 목록을 직접 웹 검색해 공식 마감·정정과 대조하지 않는다. Codex의 독립 live web research는 카드에서 `기획 시작`을 누른 뒤 프로젝트 research 단계에서 실행된다. 따라서 수집 피드 게시 시점의 최신 공식 상태가 확인됐다고 주장하지 않는다. 수집-시점 직접 조사는 durable outbox/연구 결과 원장을 연결하는 후속 구현 항목이다.
- 플랫폼 목록은 범주 파라미터를 두지 않고 가능한 넓게 읽지만 출처별 페이지 상한(최대 50, 대티즌 1페이지), 사이트 접근/파서 오류, 게시 플랫폼의 노출 범위가 남아 있어 전체 웹의 모든 공모전 수집을 보장하지 않는다. 실패 출처는 별도 상태로 표시한다.
- 상세 주소가 원천 사이트 내부의 HTTPS canonical 주소로 이동할 때만 최대 5회 리다이렉트를 따라간다. 외부 도메인 이동, 비HTTPS, 순환 및 횟수 초과는 보류 후보로 남기고 안전 경계를 넘지 않는다.

주요 구현: [`contest-feed.ts`](../apps/discord/src/services/contest-feed.ts), [`contest-audience-feed.ts`](../apps/discord/src/services/contest-audience-feed.ts), [`contests.ts`](../apps/discord/src/services/contests.ts).

### GUINYOON 대상 공모전 범위 필터

수집 후보를 공고 채널에 보내기 전에 `contest-fit.ts`가 제목·분야·제출요건을 보수적으로 분류한다. 게임/게임잼과 음악 분야는 제외한다. 제출 결과물 없이 아이디어·기획·제안서만 내는 공모전은 분야와 관계없이 포함한다. 결과물 제작이 요구되면 앱·코드·소프트웨어 서비스처럼 소프트웨어 결과물인 경우만 포함한다. 서로 다른 출처가 소프트웨어 결과물과 비소프트웨어 제작물을 상충되게 말하면 `conflicting_source_requirements`로 보류한다. 제출요건을 확인하지 못했거나 문구만으로 판단할 수 없는 후보도 `needs_review`로 집계하고 공개 피드에서 보류한다. 수집 세부정보는 완전한 공식요강 검증을 뜻하지 않는다.

분류의 `kind/reasonCode`, 분야, 제출 세부사항은 후보 원장 계약에 선택 필드로 보존되며, 잘못 조합된 판정은 거부한다. 실제 collector와 ledger가 함께 쓰는 피드 경계에서 동일한 규칙을 적용한다. 원문 분류를 대신하는 정규식이므로 오분류 가능성은 남아 있고, 공식 자료 확인 뒤 수정할 수 있어야 한다. 회귀 테스트는 기획형(비소프트웨어 분야), 소프트웨어 해커톤, 게임, 음악, 비소프트웨어 제작물, 미확인 요건을 포함한다.

구현/테스트: [`contest-fit.ts`](../apps/discord/src/services/contest-fit.ts), [`contest-fit.test.ts`](../apps/discord/tests/contest-fit.test.ts), [`opportunity-ledger.test.ts`](../apps/discord/tests/opportunity-ledger.test.ts), [`candidate.schema.json`](../contracts/v1/candidate.schema.json).

### 마감·공식 상태 게시 차단

- 게시 후보는 파싱 가능한 마감일/시각이 있어야 한다. 날짜만 있으면 한국 시간 기준 해당 날짜 끝을 사용하고, 명시 시각이 있으면 그 순간부터 마감으로 본다. 마감일 불명은 수집/원장에는 남아도 공개 피드에서 보류한다.
- 이미 마감된 공고와 남은 시간이 24시간 미만인 공고는 피드에서 보류한다. Gmail 인입/전체 재게시에도 같은 마감 및 GUINYOON 범위 검사를 적용한다. 이는 게시 시점을 위한 안전 기준이며 공식 원문 대조 자체를 대체하지 않는다.
- 투표·기획 시작·지원 일정 버튼도 저장된 공고의 상태를 서버 측에서 다시 확인한다. UI에서 버튼을 비활성화한 것만으로는 만료 공고의 상호작용을 승인하지 않는다. 마감/확인 불가/24시간 미만 항목의 오래된 버튼 요청은 부작용 전에 중단한다.
- 2026-12-14에 Discord에서 관찰한 가평군 「우리 동네 무명(無名) 공간」 명칭 아이디어 공모 카드의 집계 사이트 날짜는 12월 14일만 표기했지만, [가평군 공식 공고](https://www.gp.go.kr/portal/selectGosiData.do?key=2148&not_ancmt_mgt_no=57702&not_ancmt_se_code=04)는 당일 18:00 마감이었다. 카드는 23:54에 게시되어 공식 마감보다 5시간 54분 늦었다. 날짜만 있고 공식 시각 대조가 없는 항목은 마감 하루 안에 올라오지 않도록 24시간 보류창을 둔다. 이 실제 사례는 deadline regression fixture의 근거다.
- 후보 계약/ledger에는 수집처가 보고한 기간·상태는 보존하지만, 이것이 공식 원문 revision이나 정확한 시각 검증을 뜻하지는 않는다. 불명확한 시각을 확인했다고 표시하지 않으며, 수집 단계의 공식 조사 artifact와 후보 revision 계약을 연결해야 한다.

### Gmail 인입

- Gmail intake는 명시적 `CONTEST_GMAIL_INTAKE_ENABLED=true`, OAuth 설정, 허용 발신자 목록, 유효한 refresh token이 모두 있어야 켜진다. 60초마다 새 메시지를 읽고, 허용 주소·제목 접두어·공식 HTTPS 공고 URL을 확인한다.
- 지원하는 라벨을 파싱한 후보는 Gmail message ID와 URL 중복 확인 뒤 outbox에 먼저 기록한다. 이메일의 주장만으로 피드에 게시하지 않는다. outbox를 사용할 수 없거나 조사가 끝나지 않은 메일은 보류하고, 유효한 최신 구조화 dossier가 feed gate를 통과한 뒤에만 카드로 나온다.

주요 구현: [`gmail-contest-intake.ts`](../apps/discord/src/services/gmail-contest-intake.ts), [`gmail-contest-token-store.ts`](../apps/discord/src/services/gmail-contest-token-store.ts).

## 3. 공고 카드에서 별도 프로젝트까지

공고 카드의 `기획`/`기획 시작` 동작은 공고 ID·공식 URL과 창업자·Discord 서버에 묶인 workflow를 열고 전용 Discord 카테고리를 준비한다. 다시 실행할 때 동일한 workflow를 재사용하며 저장된 채널 ID와 workflow 표식을 확인해 누락 채널만 복구한다. 다른 사람이 소유한 workflow, 다른 서버의 채널, 표식이 맞지 않는 방은 재사용하지 않는다.

새 공모전은 workflow ID, SQLite workflow 원장, artifact reference/digest, 계획 버전으로 분리된다. 개발 단계의 Codex/역할 작업 ledger는 별도 원장이다. 각 서비스가 같은 DB를 공유한다고 가정하지 않는다.

수집기는 후보 발견·중복 제거·초기 범위 분류를 담당할 뿐, 공식 공고 조사 완료를 뜻하지 않는다. 창업자가 공고 카드에서 `기획 시작`을 누르면 workflow의 `research` 단계가 이설과 구인윤 역할별 Codex 작업자를 통해 각각 live web search를 수행한다. 공식 주최기관 공고·정정·질의응답·신청 양식·기존 서비스 원문을 찾고, 확인한 URL·날짜·주장·한계·미확인 정보를 독립 자료로 저장한다. 원문을 찾지 못하거나 역할별 worker/API 인증이 실패하면 확인 필요/실패로 멈추며 스크랩 요약을 공식 사실로 승격하지 않는다. Codex CLI 계정 인증은 각 서버의 비공개 런타임 설정이며, 이 문서와 로컬 테스트만으로 현재 두 계정의 로그인/검색 가능 상태를 보증하지 않는다.

전용 카테고리에는 6개 채널을 둔다.

| 채널 | 용도 |
|---|---|
| `📌・프로젝트` | 현재 상태·버전·오류와 창업자 전용 이어하기/중지/승인 버튼 |
| `📄・기획안` | 기획 결과 Markdown 문서와 최종 기획안 첨부 |
| `🔎・자료` | 이설·구인윤으로 귀속한 독립 조사 산출물. 긴 내용은 순서가 있는 여러 Discord 메시지로 나눈다. |
| `💬・토론` | 양쪽 독립안의 게시, 상호 검토의 필수 수정·선택 개선·차단 의견 전체, 반박 반영 상태. 원문 프롬프트/모델 내부 추론은 게시 대상이 아니다. |
| `🛠・개발` | 승인된 기획에 연결된 개발/트러블슈팅 결과 |
| `🛡️・검수` | 보안·코드 검토 결과 |

게시물은 workflow event와 역할별 idempotency marker를 사용한다. 본문이 Discord 길이 제한을 넘으면 여러 조각으로 나눈다. 자료와 토론의 원본 artifact·검토 session은 workflow 원장에도 보존되므로 Discord 채널이 감사 원장의 대체품은 아니다.

채널 상수: [`project-workflow-discord.ts`](../apps/discord/src/services/project-workflow-discord.ts). 상태 카드와 버튼: [`project-workflow-discord-controls.ts`](../apps/discord/src/services/project-workflow-discord-controls.ts). 게시·분할·역할 귀속: [`project-workflow-discord-publisher.ts`](../apps/discord/src/services/project-workflow-discord-publisher.ts).

## 4. 자동 workflow와 두 봇의 합의

| 단계/상태 | 실제 동작 |
|---|---|
| `research` | 양 역할의 독립 조사 요청을 병렬 수행하고, 각 결과를 출처 포함 research artifact로 저장한다. 둘 중 한쪽의 실패를 성공처럼 숨기지 않는다. |
| `debate` / `review` | 이설과 구인윤이 각각 두 개의 완성안을 만들고, 매 검토 라운드에 각자 상대 안을 검토한다. 최초 공식/내부 기준선 평가 뒤에는 점수 목표 반복 대신 반드시 고칠 사항·선택 개선·실제 차단 문제를 구조화한다. |
| `debate` / `revise` | 두 봇이 받은 근거 피드백을 검토해 자기 안을 각각 다시 작성한다. 취향 차이·근거 없는 지적은 이유를 들어 보류할 수 있다. 다음 라운드에서 이전 지적의 해결 여부를 다시 본다. |
| `final_evaluation` | 개선이 끝난 두 안에 최종 검토를 수행한다. 점수는 정보일 뿐 통과 기준이 아니다. 사실 오류·안전/법 문제·필수 제출 요건 누락은 점수로 상쇄되지 않는다. |
| `plan_approval` / `awaiting_owner` | workflow는 멈추고, 최신 동일 `planVersion`과 SHA-256 digest를 승인한 양쪽 봇의 결정을 검사한다. 양쪽 명시 승인, 양쪽 blocker 없음, 합의 blocker 없음, rubric/근거 검증이 충족되어야 기획 검토 합의로 확정된다. 그 뒤에도 창업자 검토가 남는다. |
| `development_approval` | 계획 승인은 개발 승인이 아니다. 별도 창업자 `개발 시작` 및 Codex 실행 설정/허용 workspace가 필요하다. |

합의 조건은 횟수나 임의 점수로 종료하지 않는다. 같은 버전·digest를 명시 승인하지 않았거나 blocker가 남았거나 두 안이 합의되지 않으면 “완료”로 꾸미지 않고 상태·오류/차이를 보존해 멈춘다. 운영자가 `이어하기` 또는 `조사부터 다시`를 선택할 수 있고, stale 버전 버튼은 거부된다.

점수·consensus schema 및 digest binding: [`project-workflow.ts`](../apps/discord/src/services/project-workflow.ts). 조사·검토·수정·최종 합의: [`project-workflow-planning.ts`](../apps/discord/src/services/project-workflow-planning.ts). workflow worker/lease와 재개: [`project-workflow-worker.ts`](../apps/discord/src/services/project-workflow-worker.ts). 역할별 분산 작업자: [`role-task-runtime.ts`](../apps/discord/src/services/role-task-runtime.ts), [`role-task-worker.ts`](../apps/discord/src/services/role-task-worker.ts).

### 진행 표시

현재 `📌・프로젝트` 카드가 workflow 전이와 검토 회차에 따라 상태를 갱신하는 영속적인 진행 표시다. Discord의 일시적 “입력 중…”은 네트워크 지연·재시작 때 작업 상태를 정확히 대변하지 않으므로 완료 신호로 쓰지 않는다. 역할별 실시간 세부 단계 heartbeat는 이 카드에서 보장되지 않는다. 운영 판단은 상태 카드와 workflow ledger, worker/Discord 로그를 대조한다.

## 5. 자료와 제출물 관리

- 조사 본문에서 출처 URL·관찰 시점·공식 근거와 가정을 구분한다. 공고 자격, 마감 시간대, 평가기준, 제출 항목, 원본 양식, 글자/페이지 수, 파일 형식·용량 중 못 확인한 항목은 확인 필요로 둔다.
- 루브릭이 공식 심사표를 충분한 근거로 확인하지 못하면 내부 보조기준으로 표시한다. 공식 기준 확인을 필수로 요구하는 최종 합의 게이트를 통과하지 못하면 기획 완료로 표시하지 않는다.
- 각자 전체 기획안을 만들고, 상대 검토를 반영한 뒤 최종 통합안을 만든다. Markdown 정리, 요약 순서와 기준별 근거 등은 문서 생성 로직에 포함된다.
- 현재 자동 산출물은 텍스트/Markdown 및 Discord 첨부에 초점이 있다. 공고가 배너·포스터·발표자료·프로토타입·코드 파일을 요구한다고 해서 실제 이미지/영상/코드가 자동 생성되었다고 간주하지 않는다. 요구물별 제작 작업과 검수 증거가 추가되어야 한다.
- 미실시 현장 인터뷰·MVP 시험·사용자 검증·기관 연계는 수행한 것처럼 쓰지 않고 계획/가정으로 표시한다. 별도 외부 웹 조사 기능이나 승인된 개발 작업이 없으면 해당 작업을 완료로 주장할 수 없다.
- 기존 사례에서 추린 범용 기획 교훈과 평가·검증 기준은 [공모전 기획 지식](CONTEST-PLANNING-KNOWLEDGE.md)에 둔다. 원본 기획서·개인자료는 공개 저장소에서 제외한다.
- 브라우저 측 mock form 준비 실험과 라이브 입력 미구현 구간은 [공모전 브라우저 자동화](CONTEST-BROWSER-AUTOMATION.md)에 기록한다.

### 현재 확인한 결과물 격차

코드에 있는 독립안 작성, 중간 피드백, 최종 통합과 동일 digest 승인이 전체 기획 품질을 보장하지는 않는다. 이번 변경은 중간 지적을 `PF-…` 안정 ID, 기준/관점/본문 위치, 원인·영향·근거, 수정 요청·수용 조건, 작성자 답변, 리뷰어의 수정 위치·본문 근거와 함께 구조화한다. 해결 보고에는 기존 수용 조건 전체에 대한 리뷰어의 확인과 본문 인용이 필요하며, 인용과 근거는 지목한 Markdown heading의 같은 section 안에 있어야 한다. 이전 미해결 지적의 누락·ID 변경, 다른 section의 해결 증거, 형식만 바꾼 반복안을 거부/정체로 멈춘다. 리뷰어의 수용 조건 판단은 인용과 함께 checkpoint되어 감사 가능하지만, 의미 판단을 기계가 완전히 증명하는 것은 아니다. 이는 workflow checkpoint의 finding lifecycle이지 blind holdout에서 유효성이 검증된 품질 보증은 아니다. 현행 내부 rubric은 stakeholder value/operation/sustainability/form compliance 축을 추가했으며, 실제 새 공모전 holdout에서 일관성은 아직 검증하지 않았다.

브라우저 측에서는 제공된 합성 모의 양식에 Playwright를 적용해 채움·되읽기·digest 결속 및 안전 중지를 로컬에서 검증했다. MV3 확장은 사용자가 현재 탭에서 명시적으로 눌렀을 때만 양식의 필드 구조를 로컬로 보여준다. 값 입력·첨부·제출은 하지 않는다. Chrome/Edge 확장 UI, 로그인 브라우저 연결, 창업자 확인 화면, 실제 포털 적용과 접수증 인식은 아직 구현·실환경 검증되지 않았다.

## 6. Gmail 최종본과 공식 제출은 다른 상태

최종 Gmail 전달은 `CONTEST_GMAIL_FINAL_DELIVERY_ENABLED=true` 및 Gmail OAuth가 있을 때만 시도한다. 발송 함수는 `plan_approval` 상태, 양쪽의 같은 digest 명시 승인, blocker 없음, quality pass, 문서 추출 조건을 다시 검사하며, 계정 주소와 digest별 중복 발송 기록도 확인한다. 메일 제목은 공모전 제목 뒤에 `기획안`을 붙이고 Markdown을 첨부하며 본문에 **검토용이며 공식 접수가 아님**을 쓴다. 불확실한 발송 결과를 임의로 자동 재발송하지 않는다.

발송 hook: [`index.ts`](../apps/discord/src/index.ts). 메일 gate/outbox: [`gmail-contest-final-delivery.ts`](../apps/discord/src/services/gmail-contest-final-delivery.ts).

이 메일은 공모전 포털의 제출이 아니다. 공식 홈페이지 접수·약관/개인정보 동의·외부 게시·결제는 별도 경로와 창업자 승인 대상이며 자동으로 수행·완료 처리하지 않는다. 지원 등록 후 `/schedule`(한국어 `/일정`)에서 행사명으로 결과 대기/수상/미선정과 공개 결과 URL 또는 접수 증빙 URL을 기록한다. 자료는 Discord 사용자별 비공개로 저장된다. 접수 증빙 URL은 링크 자체와 실제 접수 여부를 시스템이 검증하지 않으므로 owner-reported/증빙 링크 연결 상태를 실제 접수 완료로 과장하지 않는다.

## 7. 데이터 원장과 개인정보

| 데이터 | 기본 저장 위치/설정 |
|---|---|
| 공고 feed 상태 | `data/contest-feed.json` 계열 상태 파일 (환경/서비스 인스턴스별 확인) |
| workflow/전이/artifact | `PROJECT_WORKFLOW_DATABASE`, 기본 `data/project-workflows.sqlite` |
| 역할 작업 ledger | `ROLE_TASK_DATABASE`, 기본 `data/role-tasks.sqlite` |
| 지원 일정·사용자 접수/결과 기록 | 기본 `data/contest-schedule.sqlite` |
| Gmail intake 중복 처리 | `data/gmail-contest-intake.json` |
| Gmail 최종발송 기록 | `data/gmail-contest-final-outbox.json` |
| Gmail OAuth token | 암호화 token store. 저장 키와 실제 token 값은 문서/로그/Git에 복사하지 않는다. |

서버별 데이터 경로와 두 봇의 원장 공유 여부는 실제 protected env와 배포 구성을 확인해야 한다. `.env`, 토큰, refresh token, OAuth client secret, 실제 메일 본문, 개인 식별정보, 운영 SQLite를 Git·공개 Discord·이 문서에 넣지 않는다. Discord 프로젝트 방은 시작 채널 권한을 복사한다. 방 접근권한을 확인하기 전 민감한 개인 자격/수상 자료를 업로드하지 않는다.

## 8. 운영자가 확인할 것

1. 이설에서 `/contest status`를 실행해 수집 마지막 성공/오류와 Gmail intake 설정/실행 상태를 본다. 구성 상태와 실제 최근 polling 성공은 구분한다.
   기존에 등록된 공고를 지금 다시 확인하려면 서버 관리자가 `/contest sync`를 실행한다. 현재 서버에 설정된 기본·참가대상 채널만 대상으로 수집을 한 번 실행한 뒤 결과를 재사용하며, 수집 시작 상태를 먼저 응답하고 완료 결과를 같은 비공개 응답에 갱신한다. 같은 서버에서 동시 수동 실행은 거절한다. 접수 중이고 GUINYOON 범위에 맞는 공고를 누락분만 추가하며, 이미 있는 카드는 중복 게시하지 않는다. 마감된 공고와 게임·음악 분야는 대상이 아니다.
2. 공고 카드에서 공식 사이트·첨부 원본·정정 여부를 직접 열어 project source reference가 맞는지 확인한다.
3. 프로젝트 상태 카드의 workflow ID, stage, version, 상태, 오류 코드를 확인한다. 멈춘 상태는 오류 코드를 조사한 뒤 owner-only `이어하기`나 `조사부터 다시`를 사용한다.
4. `🔎・자료`에서 두 역할의 조사 결과와 출처를, `💬・토론`에서 라운드별 양측의 모든 구조화된 필수 수정·선택 개선·차단 의견을, `📄・기획안`에서 각 안/통합본을 대조한다. 검토 기록 원본은 workflow artifact/session에도 남는다.
5. 양 봇 승인과 별개로 창업자가 분량·개인 자격·실제 제출 폼을 최종 확인한다. 공식 제출/접수증이 없다면 미접수다.
6. 지원 등록 후 `/schedule`(한국어 `/일정`)에서 행사명과 함께 결과 상태·공개 근거 링크 또는 접수 증빙 URL을 입력한다. 시스템은 URL 형식/소유자 기록을 저장하지만 실제 접수와 결과의 진위를 자동 확인하지 않는다.

### 개발자 검증 명령

앱 디렉터리에서 실제 `package.json` scripts를 확인한다. 개발 회귀 검증은 아래와 같이 수행한다.

```powershell
node --import tsx --test tests/project-workflow-planning.test.ts
npm run typecheck
npm run build
```

테스트는 합성 fixture를 사용한다. 운영 Discord/Gmail 접속, 수집 결과의 최신성, 실제 제출, 운영 배포까지 검증하는 것은 아니다.

## 9. 구현 지도

| 목적 | 파일 |
|---|---|
| 공고 수집 주기·source 선택·중복 | [`contest-feed.ts`](../apps/discord/src/services/contest-feed.ts), [`contests.ts`](../apps/discord/src/services/contests.ts) |
| Gmail intake | [`gmail-contest-intake.ts`](../apps/discord/src/services/gmail-contest-intake.ts) |
| workflow 스키마·상태 전이·SQLite | [`project-workflow.ts`](../apps/discord/src/services/project-workflow.ts) |
| Discord 방 생성·복구·이름 | [`project-workflow-discord.ts`](../apps/discord/src/services/project-workflow-discord.ts) |
| 조사·양안 작성·상호검토·합의 | [`project-workflow-planning.ts`](../apps/discord/src/services/project-workflow-planning.ts) |
| Discord 채널 게시·토론 분할·최종 첨부 | [`project-workflow-discord-publisher.ts`](../apps/discord/src/services/project-workflow-discord-publisher.ts) |
| owner 버튼과 상태 표시 | [`project-workflow-discord-controls.ts`](../apps/discord/src/services/project-workflow-discord-controls.ts) |
| 양 봇 분산 작업 | [`role-task-ledger.ts`](../apps/discord/src/services/role-task-ledger.ts), [`role-task-runtime.ts`](../apps/discord/src/services/role-task-runtime.ts), [`role-task-discord-publisher.ts`](../apps/discord/src/services/role-task-discord-publisher.ts) |
| 수집 후보→공식 조사 작업 내구성 큐 | [`contest-research-outbox.ts`](../apps/discord/src/services/contest-research-outbox.ts), [`contest-feed.ts`](../apps/discord/src/services/contest-feed.ts) |
| 최종 검토안 이메일 | [`gmail-contest-final-delivery.ts`](../apps/discord/src/services/gmail-contest-final-delivery.ts) |
| 개인별 지원 일정·접수 링크·결과 상태 | [`schedule.ts`](../apps/discord/src/commands/schedule.ts), [`contest-schedule-store.ts`](../apps/discord/src/services/contest-schedule-store.ts) |
| 회귀 검증 | [`project-workflow-planning.test.ts`](../apps/discord/tests/project-workflow-planning.test.ts), [`contest-workflow-e2e.test.ts`](../apps/discord/tests/contest-workflow-e2e.test.ts), [`contest-research-outbox.test.ts`](../apps/discord/tests/contest-research-outbox.test.ts), [`gmail-contest-final-delivery.test.ts`](../apps/discord/tests/gmail-contest-final-delivery.test.ts) |

### Opt-in intake research outbox

Collector mode and newly published Gmail leads may pass raw listings (including leads whose deadline still needs confirmation) to the outbox before the Discord eligibility filter or after successful mail publication. The outbox accepts only public HTTPS URLs, stores the aggregator listing URL separately, and binds dossier identity to the same canonical source URL the project workflow uses (`homepage || url`). Revision digest covers the listing snapshot and research prompt version, so a changed same-URL notice or changed research contract invalidates the prior dossier. It dispatches `codex.workflow` / `purpose=research` to the Iseol role through `SQLiteRoleTaskLedger`, with deterministic idempotency, seven-day task expiry, maximum 3 new tasks per hour, and at most 20 pending/active Codex tasks. On successful settlement, an exact task/revision-bound dossier is durably stored for seven days. Project planning passes this dossier to both independent research prompts as untrusted evidence; both roles must reopen sources and develop independent plans.

The structured research contract (`official-notice-research-v3-structured-kst-deadline`) requests JSON for notice/application URLs, eligibility, deadline, rubric, deliverables, specifications, scope, unknowns, and citations. `getPromotion()` accepts only a current, unexpired revision with eligibility, deadline, and deliverables marked verified, no conflicting rubric/specification, and planning-only or software-deliverable scope. A changed listing or research prompt cannot reuse an older result; current-prompt digest and canonical-identity head checks reject stale prompt results and old listing URL aliases. Promotion also requires a canonical `YYYY-MM-DD` or `YYYY-MM-DD HH:mm[:ss]` deadline accepted by the existing deadline gate. A shared publication gate covers collector, backend ledger, Gmail, audience-specific feed, manual add, and repost paths. It enqueues leads first and publishes only promotion-ready candidates; when the outbox/resolver is absent, as well as on enqueue errors, stale digests, unclear scope/deadlines, or failed resolution, it holds all raw leads. Gmail candidate heads are re-entered into the same feed on refresh and re-observed at startup so a changed research prompt invalidates/requeues prior dossiers. Completion schedules a feed refresh, and already posted cards are refreshed against the same source identity. Their plan action always requires the card digest to match the current dossier digest, even when research configuration is unavailable.

Promoted cards show the reported official notice and application URLs in separate high-priority fields and buttons, before long research text, followed by cited facts, unknown fields, and an explicit human-check caveat. This remains an **AI-researched candidate**, not independently verified official truth: URL syntax, HTTPS, citation shape, and an aggregator denylist do not prove that a host belongs to the organizer or that a cited claim is true. Do not describe these cards as official-source verified; operators must open source pages before relying on them. Unverified attachments from listing aggregators are not carried forward. The outbox remains opt-in, with a maximum of 3 new tasks per hour and 20 pending/active tasks. Structurally invalid completed output is recorded as failed rather than as a dossier; the next observation may issue one bounded correction retry with a fixed validation error code. Explicit failed/expired work also gets at most one retry. Uncertain work is never replayed. No official submission, public post, or email is initiated by this flow.

Prompt version v3 changes the research revision digest. On deployment, existing v2 dossiers are stale by design and candidates may be re-enqueued subject to the rate limit. Monitor held counts and outbox state; do not interpret an empty feed as proof that no eligible contests exist.
