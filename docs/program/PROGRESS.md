### 2026-12-15 · BOT-03 수집기 과다 요청 차단 · PR #148 실서버 배포 및 Discord 실테스트

- [실환경 원인] 안전 오류 진단을 배포한 뒤 테스트 서버 동기화 로그에서 링커리어 상세 페이지 HTTP 500이 한 번의 관측에서 최대 314건, 위비티 상세 요청은 `TypeError`로 실패하는 사례를 확인했다. 기존 코드는 첫 서버/네트워크 실패 뒤에도 같은 출처의 나머지 상세 페이지를 계속 요청했다.
- [수정] 오류 코드를 남기는 앞선 변경에 더해, 상세 수집 중 403·429·5xx·timeout·network `TypeError`가 발생하면 해당 실행의 출처별 detail circuit을 연다. 이미 시작된 최대 6개 요청은 끝내고 나머지는 추가 요청 없이 `detailStatus=unavailable`로 보존한다. 미확인 상세를 게시 적격으로 바꾸거나 차단을 우회하지 않는다.
- [검증] synthetic 429에서 20개 목록을 모두 보존하고 실제 상세 요청을 동시성 상한 6개로 제한하며 나머지 14개를 미확인으로 표시하는 회귀를 추가했다. source-health 집중 테스트 6/6, Discord typecheck/build, `program:check`(125 items), `git diff --check` 통과.
- [배포] PR #148의 병합 커밋 `87cb0b0`을 이설 서버 release `/home/ubuntu/iseol-bot-release-87cb0b0-20261215`에 배포했다. 기존 `.env`와 `data` symlink를 유지했고 PM2 `iseol-bot` online, restart 0 및 새 release의 실행 경로를 확인했다. 서버 `npm ci`, 운영 의존성 audit(취약점 0), typecheck/build, source-health 집중 회귀 6/6도 통과했다.
- [Discord UI 실테스트 · 2026-12-15 14:51 KST] 테스트 서버 `#📢・전체-공모전`에서 `/contest sync`를 실행했다. 응답은 설정 채널 2개, 신규 게시 0개, 채널 실패 0개, 불완전 출처 2개(위비티·링커리어)였다.
- [실측 효과] 제한 배포 전 링커리어 상세 오류가 한 실행에서 HTTP 500 최대 314건까지 반복됐다. 배포 후 로그에 HTTP 500 2건 뒤 circuit open 및 242건 skip, 6건 뒤 circuit open 및 308건 skip, 2건 뒤 circuit open 및 242건 skip이 기록됐다. 따라서 출처 오류는 계속 표시되지만 이후 상세 요청을 중단하는 수정은 운영에서 작동했다. 위비티 `TypeError`의 배포 후 circuit 동작은 이번 로그에서 확인되지 않았다.
- [한계] 오류 원천은 해결되지 않았고, 두 출처는 계속 불완전하다. 새 후보가 없어 카드→공식 조사→두 봇의 동일 digest 독립 승인 전체 경로는 미검증이다. 이설 외 구인윤 서버에 이 변경을 배포한 것으로 간주하지 않는다. BOT-03은 `in_progress`.
- [외부 효과] 이번 실행은 테스트 서버에서 수동 수집만 했다. 새 공고 공개 게시, Gmail 발송, 공식 접수 또는 약관 동의는 없었다.

### 2026-12-15 · BOT-03 outbox 재검증 배포 및 Discord UI 동기화 검증

- [배포] PR #144의 research outbox 검증·제한 재시도 변경(`b80eb2b`)을 이설 서버 release `/home/ubuntu/iseol-bot-release-b80eb2b-20261215`에 적용했다. PM2 `iseol-bot`은 해당 release의 `dist/index.js`에서 online, restart 0이다. 기존 `.env`와 `data`는 외부 경로로 유지했다.
- [DB] `contest-research-outbox.sqlite` 읽기 전용 검사에서 `PRAGMA quick_check=ok`; 상태는 completed 12, malformed_json 실패 5, queued 2, uncertain 1이다. 따라서 이전에 `completed`로 남아 있던 잘못된 결과가 실패로 격리된 것은 확인했지만, 수정 요청 이후 새로 유효해진 결과나 재시도 완료는 아직 확인되지 않았다.
- [Discord UI 실테스트 · 2026-12-15 14:13 KST] 테스트 서버 `#📢・전체-공모전`에서 `/contest sync`를 직접 실행했다. Discord 응답은 설정 채널 2개, 새 게시 0개, 채널 실패 0개, 불완전 출처 2개(위비티·링커리어)였다. 테스트 서버에서 수행했으며 새 카드 게시, 실제 공고 카드의 `기획 시작`, 프로젝트 생성, 두 봇의 동일 digest 최종 승인까지 이어지지는 않았다.
- [한계/다음 확인] 현재 수집에서 새 후보가 없고 두 출처가 불완전하므로 후보 검증→조사 outbox→기획 워크플로의 실데이터 E2E는 미완료다. Guinyoon 서버는 별도 프로세스로 online이나 같은 digest에 대한 양 역할의 실제 작업·승인 증거는 없다. Discord 동기화 응답만으로 공고 수집의 완전성이나 두 봇 승인을 주장하지 않는다.
- [외부 효과] 이 실행은 테스트 서버의 수동 수집 명령만 수행했다. 새 카드 공개 게시, Gmail 발송, 공식 공모전 제출, 약관 동의는 없었다. BOT-03은 `in_progress` 유지.

### 2026-12-15 · 구인윤 작업 중계 실환경 재확인 · 9366ad2 배포

- [배포] 구인윤 서버 `guinyoon-bot`을 승인된 `9366ad2` 빌드로 전환했다. PM2 online, script/cwd가 새 release를 가리키며 기존 `.env`·`data` symlink를 유지한다. 서버에서 `npm ci`(audit 취약점 0), typecheck, build, 집중 회귀 10/10을 확인했다. `/guinyoon status` 명령을 등록했고 Discord 상호작용에서 봇 온라인 응답을 확인했다.
- [중계 실환경 호출] 이설 서버의 SQLite 원장을 읽기 전용으로 확인했다. `queued=0`, `leased=0`이며 DB quick_check는 `ok`였다. 구인윤 서버 프로세스의 Node `fetch`와 같은 endpoint/body 형식으로 claim을 호출해 HTTP 200 `{"task":null}`을 받았다. 따라서 현재 outbound 경로·인증·원장 조회의 idle 응답은 확인했다. 과거 로그의 `role_task_claim_http_502`가 발생한 시점 원인은 확정하지 못했고, 처리할 대기 작업이 없어 실제 작업 lease·완료 전달은 검증되지 않았다.
- [기능 한계] Discord의 상태 명령은 봇 온라인 응답까지 확인했지만 중계 상태 문구 전체를 확인하지 못했다. 이 확인은 양 봇의 실질적인 조사·기획 작업 완료, 동일 digest 최종 승인, 또는 A–Z 자동화 검증을 뜻하지 않는다. BOT-03은 `in_progress`다.
- [외부 효과] 공식 공모전 접수·공개 게시·공통 승인 전 Gmail 발송은 하지 않았다. 이전 기록의 “구인윤 미배포/접속 불가”는 당시 점검 기록이며 이 항목이 현재 상태를 갱신한다.

### 2026-12-15 · 부분 출처 상태 표시 실환경 검증 · PR #141

- [구현/병합] PR #141이 `develop`에 병합됐다. collector 목록의 부분 출처 상태를 수동 동기화 결과에 전달하고, 채널 게시 실패와 출처 불완전 상태를 구분해 결과에 표시한다.
- [운영 배포] Iseol의 `/home/ubuntu/iseol-bot-release-7abd3a5-20261215`에 반영했다. PM2 `iseol-bot` online, 새 release script/cwd, restart 0을 확인했고 기존 `.env`·`data` symlink를 유지했다. 서버 `npm ci` audit 0 vulnerabilities, typecheck/build, 수동 동기화·source-health 집중 테스트 10/10 통과.
- [Discord 실테스트 · 2026-12-15 11:41 KST] 테스트 서버 `#📢・전체-공모전`에서 `/contest sync`가 종료됐다. 설정 채널 2개, 새 게시 0개, 채널 실패 0개, 불완전 출처 2개로 응답했고 위비티·링커리어를 이름으로 표시했다. 이로써 이전 배포의 `실패 0개`가 출처 누락을 가리던 문제는 사용자 응답에서 드러난다. 신규 카드가 없어 실제 카드 게시 경로는 이번 실행에서 검증되지 않았다.
- [남은 출처 문제] Iseol 서버의 링커리어 상세 페이지가 HTTP 500과 ApolloError 429 응답을 반환해 상세 정보가 불완전하다. 데스크톱 네트워크에서는 같은 페이지가 HTTP 200으로 열렸지만, 서버 collector에서의 제한은 해소되지 않았다. 제한 우회는 하지 않았다. 위비티도 현재 실행에서 incomplete로 보고돼 로그 원인별 추가 진단이 필요하다.
- [검증 한계/차단] 앱 패키지만 배포하는 릴리스에는 저장소 루트 통합 테스트 의존 파일이 없어 `opportunity-ledger` 통합 테스트 3건은 실행 불가/실패했다. 해당 테스트는 저장소 전체 CI에서 별도 검증해야 한다. 구인윤 SSH(24136)는 인증 거부로 동일 release 확인/배포를 하지 못했다. 양 봇의 동일 digest 최종 승인은 검증되지 않았으므로 BOT-03은 `in_progress`다. 공식 제출·공개 게시·Gmail 발송은 하지 않았다.
### 2026-12-15 · 수동 공모전 동기화 중복 크롤링 제거 · PR #138 배포 및 Discord 실검증

- [구현] `/contest sync`가 설정 채널마다 전체 출처를 다시 수집하던 동작을 한 번의 수집 결과 재사용으로 바꿨다. 같은 서버에서 진행 중인 동기화의 중복 실행은 거부하고, 사용자에게 즉시 진행 응답을 보낸 뒤 동일 interaction을 최종 결과로 갱신한다.
- [검증] 집중 회귀 5/5, Discord typecheck/build, GitHub CI `verify`와 diff 검사를 통과했다. PR #138은 `555d81c79a5962e39b68527a1608e243680eea09`로 `develop`에 병합됐다.
- [운영] Iseol release `/home/ubuntu/iseol-bot-release-555d81c-20261215`로 배포했다. PM2 `iseol-bot` online, restart 0, 새 release cwd 및 기존 `.env`/`data` symlink 유지 확인. Discord 테스트 서버에서 배포 후 `/contest sync` 실행 결과: 설정 채널 2개, 새 게시 0개, 실패 0개. 이미 등록된 카드 중복 없이 실행이 종료됐고 진행 응답이 최종 결과로 갱신됐다.
- [한계] 이 결과는 동기화 UX와 채널별 재수집 중복 제거의 실환경 검증이지 후보 수집 품질이나 두 봇의 동일 digest 최종 승인 검증은 아니다. 운영 로그에는 링커리어 상세 조회 실패가 계속 보여 해당 항목은 정상 수집됐다고 간주하지 않는다. 구인윤 서버의 동일 release 반영 및 양쪽 승인 확인도 남아 BOT-03은 `in_progress`다. 외부 공모전 제출·공개 게시·Gmail 발송은 하지 않았다.

### 2026-12-15 · 관리자 공고 재수집 명령 배포

- PR #136 (`011c0c6`) CI `verify` 통과 후 `develop` merge commit `ebd0e8d`로 병합. `/contest sync`는 현재 서버의 설정 피드를 재조회하고, GUINYOON 범위·접수 중 공고만 기존 중복 방지 경로로 추가하며 부분 실패를 비공개 응답에 표시한다.
- 이설 서버에 `ebd0e8d` release를 분리 배포했다. `npm ci` 취약점 0, `contest-manual-sync` 회귀 4/4, typecheck/build/doctor 통과. PM2 `iseol-bot` online, 새 release 경로, 재시작 0. `register:prod`로 전역 명령 11개 등록과 구 길드 명령 정리 확인. 구인윤 런타임은 변경하지 않았다.
- 서버에서 앱 패키지 단독 전체 테스트는 601개 중 592 통과·9 실패했다. 실패 원인은 저장소 루트 통합 테스트 의존 파일을 단독 패키지 release에 함께 포함하지 않은 점으로 확인 중이다. 전체 저장소 GitHub CI `verify`는 통과했으며 대상 기능 4/4와 배포 빌드 검증은 통과했다.
- Discord에서 `/contest sync` 실수집 결과와 예전 공모전 카테고리 정리는 아직 확인하지 못했다. 공식 접수·공개 게시·Gmail 발송은 하지 않았다. BOT-03은 `in_progress` 유지.

### 2026-12-15 · 관리자 공고 재수집 명령 배포

- PR #136 (`011c0c6`) CI `verify` 통과 후 `develop` merge commit `ebd0e8d`로 병합. `/contest sync`는 현재 서버의 설정 피드를 재조회하고, GUINYOON 범위·접수 중 공고만 기존 중복 방지 경로로 추가하며 부분 실패를 비공개 응답에 표시한다.
- 이설 서버에 `ebd0e8d` release를 분리 배포했다. `npm ci` 취약점 0, `contest-manual-sync` 회귀 4/4, typecheck/build/doctor 통과. PM2 `iseol-bot` online, 새 release 경로, 재시작 0. `register:prod`로 전역 명령 11개 등록과 구 길드 명령 정리 확인. 구인윤 런타임은 변경하지 않았다.
- 서버에서 앱 패키지 단독 전체 테스트는 601개 중 592 통과·9 실패했다. 실패 원인은 저장소 루트 통합 테스트 의존 파일을 단독 패키지 release에 함께 포함하지 않은 점으로 확인 중이다. 전체 저장소 GitHub CI `verify`는 통과했으며 대상 기능 4/4와 배포 빌드 검증은 통과했다.
- Discord에서 `/contest sync` 실수집 결과와 예전 공모전 카테고리 정리는 아직 확인하지 못했다. 공식 접수·공개 게시·Gmail 발송은 하지 않았다. BOT-03은 `in_progress` 유지.### 2026-12-15 · 1단계 공모전 자동화 운영 점검·구조화 조사 계약 배포

- [피드 조사 연동 · 로컬 후보] collector·backend ledger·Gmail·대상별 피드·전체 재게시·수동 추가의 공통 피드 경로에 구조화 조사 outbox gate를 연결했다. 현재 revision digest, KST canonical 마감, 자격/제출물/범위 조건을 만족한 조사 결과만 노출하고, 설정이 없거나 enqueue/resolver 오류·stale digest·불확실 사항이 있으면 모든 원문 후보를 보류한다. 조사 완료 시 피드를 즉시 갱신하고 기존 카드를 source identity로 수정한다. 모든 기획 버튼은 현재 dossier와 카드 digest가 일치할 때만 시작한다. 모델이 보고한 주최기관은 확인된 host로 기록하지 않는다.
- [입력·중복·표시] Gmail 후보를 게시 전에 durable outbox에 기록하고 공유 피드로 재진입시킨다. 재시작 시 이메일 후보는 현재 프롬프트 revision으로 다시 관찰한다. 이전 prompt digest 및 낡은 listing URL 별칭의 dossier 재사용도 차단한다. 공고 URL과 접수 URL은 각각 카드 필드/버튼으로 분리하고 긴 조사 텍스트에 접수 링크가 잘리지 않게 우선 배치한다. 512자를 넘는 URL은 Discord link button에서 빼되 카드 링크 필드에는 남긴다.
- [표시·한계] 카드에는 조사 사실·인용·확인 필요 항목과 원문 직접 확인 경고가 표시된다. URL·인용을 구조적으로 검사해도 사이트 소유 및 사실 진위가 자동 증명되지 않는다. aggregator 첨부는 공식 첨부로 승격하지 않는다. v3 프롬프트로 바뀐 이전 dossier는 재조사 대상으로 취급한다.
- [회귀·검증] collector/ledger fail-closed, Gmail durable replay, 오래된 revision, 개별 URL 필드 및 장문 링크 동작을 포함해 Discord 테스트 605/605, typecheck/build, `program:check`(125 items), `git diff --check` 통과. 독립 재리뷰에서 ledger·Gmail·old alias의 우회 경로를 다시 확인해 추가 차단점이 없었다. 최신 commit `396d346`에 대한 PR #134 CI 통과 후 merge commit `5b4ac6ede221ce47c61f73bc2c8f4307f1c87cb2`로 `develop`에 병합했다. Startup backlog 재큐잉 자체의 end-to-end 실행은 아직 서버에서 검증하지 않았다.
- [운영 차단] 코드는 merge했지만 실운영 배포는 안 했다. SSH 연결 시 현재 alias의 host-key 검증이 실패했으므로 확인 절차를 우회하지 않았다. Guinyoon SSH(24136)의 별도 인증 거부도 여전히 미해결이다. 따라서 실제 환경의 연구 outbox 설정·봇 동작·양 봇 동일 digest 승인은 미검증이며 A–Z 자동화 완료라 하지 않는다. 공식 공모전 접수·외부 공개 게시·공통 승인 전 Gmail 발송은 실행하지 않았다.

- [저장소/변경 보호] 원본 저장소의 기존 사용자 변경사항은 건드리지 않고 clean worktree에서 작업했다. PR #129(연구 outbox 실패·미확인 공고 보류), #130(오래된 범위 이탈 카드의 기획 버튼 재검사), #131(구조화 조사 결과 schema), #132(프롬프트 revision binding 및 승격 적격성 parser)를 `develop`에 반영했다. 각 PR CI 통과를 확인했다.
- [실제 확인] Iseol 운영 서버에서 collector가 1,191개 후보를 내고 7개 출처 중 0 실패·2 부분 오류를 기록한 것을 확인했다. 조사 outbox 3건이 모두 Codex workflow를 거쳐 dossier를 만들었고, 연구 outbox/role-task SQLite `quick_check`는 `ok`였다. 실제 결과 텍스트나 개인정보는 출력하지 않았다. live Discord의 만료 공고는 `마감`으로 갱신되고 기획/지원 버튼이 비활성화되는 것도 확인했다.
- [최신 반영] PR #132 merge `b3087d84eb92ecc26661cd3d687ce7e0cb34d7e6`의 archive를 별도 release에 구성했다. 서버에서 `npm ci`/production audit(취약점 0)/Discord typecheck/build 및 조사 outbox·공식 결과·계획 테스트를 통과시킨 뒤 Iseol PM2를 해당 release로 교체했다. PM2 `online`, restart 0, script/cwd 확인. 운영 `.env`와 `data` symlink는 종전 외부 저장 위치를 유지했다.
- [남은 차단/완료 판단] PR #132의 `getPromotion()`은 구조화 결과를 revision과 필수 사실 기준으로 읽는 적격성 판정이며 피드 게시 경로에는 아직 연결하지 않았다. parser는 HTTPS/인용 구조만 검사하고 주최기관 도메인 소유나 주장 진실성을 증명하지 못하므로 공식성 교차검증·공식 근거가 표시된 피드 카드·새 후보가 양 봇의 동일 최종 digest 승인에 이르는 실운영 검증은 남았다. 구인윤 SSH(24136)는 설정 키를 거부해 새 release를 확인·배포하지 못했다. 현재 두 봇의 완전한 end-to-end 운영 자동화가 끝났다고 볼 수 없다.
- [외부 효과] 공식 공모전 접수, 공개 게시, 두 봇 공통 승인 전 Gmail 발송은 실행하지 않았다. 제출 완료를 주장하지 않는다.

### 2026-12-14 · BOT-03 기획 품질 기준·브라우저 입력 PoC · 로컬 검증 완료, 운영 미배포

- [자료 확인] 개발 패키지 00–07, private reference ZIP의 사례/작성 기록, 제출 초안, DOCX 사례 두 건을 읽었다. 원문 proposal과 개인 자료는 저장소에 복사하지 않았고 공개 채널에도 게시하지 않았다. 공유 ChatGPT 링크는 본문 접근이 안 됐고, 신청서 PDF는 image-only여서 한국어 OCR을 수행하지 못했다. 이 두 자료를 읽었다고 간주하지 않는다.
- [재사용 지식] 사례에서 추린 source/claim/evidence 상태, 대안 기각 근거, 이해관계자 욕구·부담, 운영·안전 하드 조건, 실증 가설과 실제 수치 분리, 공식 양식 매핑 교훈을 개인정보 없는 일반 규칙으로 `docs/CONTEST-PLANNING-KNOWLEDGE.md`에 작성했다. Golden regression과 미관찰 공모전 holdout을 분리했다.
- [기획 품질 수정] 내부 rubric을 문제 근거, 공모/주최 적합성, 이해관계자, 대안 대비, 실현성, 사용자 흐름, 지속성, 검증, 제출 규격 9축(합계 100)으로 바꿨다. 점수 합계/통과를 완료 근거로 쓰지 않는다. 새 회귀 테스트는 기존 6축 rubric에서 RED, 수정 후 GREEN(29/29).
- [Playwright PoC] 별도 `apps/contest-browser-agent` package에 Apache-2.0 Playwright 1.66.0을 고정했다. 제공된 외부 mock HTML/합성 JSON은 저장소에 추가하지 않고 실행 인자로 읽었다. 19개 값 입력·되읽기 일치, UTF-16 및 필드 옵션 검사, 중복 참고설명 거부, required file 동의 사람 이관, 승인 digest 불일치 거부, 외부 네트워크 차단 0회, 실제 제출 0회를 확인했다. PoC 4/4 및 제공된 `validate_fixture.py` 6/6 통과. 페이지에 파일 byte limit이 없어 JSON의 25 MB와 일치 여부는 확인할 수 없다.
- [피드백 구현] 새 checkpoint schema에 안정 `PF-…` ID와 기준/관점/위치/심각도/문제/원인/영향/evidenceRefs/수정 요청/수용 조건/상태/작성자 답변/해결 증거를 저장한다. 이전 미해결 ID는 유지 또는 실제 변경 본문·근거를 인용해 해결해야 한다. 리뷰어 해결 보고는 기존 수용 조건 전체를 대응시킨 인용을 제출하고, 위치·인용·근거 ref가 지정한 동일 Markdown heading section에 있어야 한다. 다른 section의 인용을 사용한 해결 시도를 거부한다. 이 인용 검사는 의미 판단을 완전 자동 증명하는 것은 아니다. 작성자가 수용·부분수용했다고 주장할 때도 위치와 인용이 수정 본문에 있어야 한다. 포맷만 다른 반복 수정 2회는 정체 오류로 멈춘다. 집중 33/33, Discord 전체 567/567 통과.
- [검증] `npm run verify` 전체 성공(구문/아키텍처/루트·모바일·MCP·CLI·확장·브라우저 PoC), Discord 테스트 567/567, 집중 planning 33/33, Discord typecheck/build, `program:check`, `git diff --check`, 외부 fixture validator 6/6, 실제 로컬 fixture PoC를 통과했다. 신규 AI 피드백의 장기 실운영 라운드와 미관찰 공모전 holdout 품질은 테스트하지 않았다. 독립 현재 diff 재리뷰는 해결 증거 bypass 차단을 확인했고 추가 차단 이슈는 없었다. PR #125의 GitHub CI는 2분 41초에 통과했다. Node.js 20 deprecation annotation만 남았다. PR은 창업자 최종 검토를 위해 draft로 열어 두었고 운영 배포는 보류했다.
- [운영 경계] 브랜치 `feat/BOT-03-quality-browser-poc`, 최신 커밋 `05b9317`, PR #125 draft. 창업자 최종 검토/승인 전이므로 merge와 서버 배포는 하지 않았다. 이후 읽기 전용 SSH 접속을 재확인했으나 구성된 공개키가 서버에서 거부됐고 Remote Desktop 장치는 모두 offline이었다. 운영 명령은 실행하지 않았다. 배포를 이어가려면 소유자가 관리하는 유효한 SSH 인증 세션과 PR 최종 승인이 필요하다. Discord DB/버튼/서버 프로세스는 이번 변경에서 건드리지 않았다. 공식 제출·동의·외부 게시·Gmail 발송·테스트 fixture 내용의 공개 저장은 없었다.

### 2026-12-14 · BOT-03 토론 게시 기준선·재시도 안전성 보완 · PR #124 갱신

- [독립 리뷰] 초기 기준선 평가가 `초기 기준선 · 점수/100` 형식으로 저장되어 기존 토론 게시 파서가 건너뛴다는 점과, 직접 게시 fallback의 긴 글/재시도 멱등성이 role-task 게시와 다르다는 점을 확인했다.
- [수정] 초기 기준선도 양 역할의 점수·평가기준별 근거·피드백·차단 이슈를 게시한다. 직접 fallback도 role-task 경로와 같은 이벤트·역할·조각 marker를 붙이고, 최근 100개에서 현재 봇이 보낸 marker만 중복으로 처리한다. 이력 조회 실패 또는 봇 ID 미확인 때는 중복 게시 위험 때문에 전송을 건너뛴다.
- [회귀] 저장 형식 그대로인 양쪽 기준선 heading, 긴 다중 조각·순서, 재호출 dedupe, 사용자가 위조한 marker 무시, 이력 조회 실패 fail-closed를 테스트한다.
- [검증] 집중 계획 테스트 28/28, 최종 전체 Discord 테스트 562/562, typecheck/build 및 feature-list/diff 검사를 통과했다. 독립 재검토에서 발견한 위조 marker 및 이력 조회 실패 위험도 수정 후 차단 문제가 없다는 확인을 받았다. 새 커밋 CI는 진행 중.
- [운영] SSH에서 양 서버를 읽기 전용 조회했고 두 PM2 앱 모두 online이다. 이설은 `8a289d3` 릴리스 경로로 확인되어 이 PR보다 뒤처져 있다. 구인윤도 온라인이며, 양쪽 모두 새 PR 변경은 배포하지 않았다. 실제 workflow 상태는 아직 읽지 않았다. 외부 제출·공개 게시·Gmail 발송은 없다.

### 2026-12-14 · 창업자 요청으로 4단계 포트폴리오·채용 지원 자동화 범위 추가

- [범위] 공모전(1단계)·개발(2단계)·외주(3단계) 이후 확장으로, 검증된 사용자 경험을 근거로 포트폴리오와 채용공고별 지원 자료 초안을 준비하고 지원 상태·면접/결과·증빙을 추적하는 일을 기록했다. 링크된 Velog는 아이디어 참고이며 제품/성과 규칙의 근거로 사용하지 않는다.
- [개인정보 경계] 지원서 근거 없는 경력/주장 생성, 승인 없는 민감정보 전달, 지원 포털 제출은 범위에 넣지 않았다. 사용자 프로필 데이터 분리와 제출 전 확인이 필요하다.
- [상태] `docs/GUINYOON-MAP.md` 단계 4와 루트 README에서 확인할 수 있다. 이 확장은 미구현이며 현재 완료 목표는 공모전 자동화 1단계다.

### 2026-12-14 · 공모전 시스템 상세 안내 및 토론 채널 전체 항목 게시 보강

- [문서] [`docs/CONTEST-AUTOMATION.md`](../CONTEST-AUTOMATION.md)에 공고 collector/Gmail intake, 프로젝트별 6개 Discord 채널, 양 봇 조사·기획·상호검토, 동일 digest 승인, SQLite 원장, 메일 gate, 공식 접수 경계, 일정·접수증·결과 관리, 운영 확인과 코드 지도를 작성했다. 루트 README, GUINYOON MAP, Discord 앱 README에서 링크한다.
- [수정] 토론 채널 게시가 필수 수정 3개·차단 이슈 2개·각 420자까지만 보이던 제한을 제거했다. 필수 수정·선택 개선·차단 의견 전체를 올리고 Discord 길이 제한을 넘으면 idempotency marker가 다른 순서 조각으로 나눈다. 기준선 피드백도 해당 항목이 없을 때 게시한다.
- [검증] `apps/discord/tests/project-workflow-planning.test.ts` 25/25, 전체 Discord `npm test` 559/559, typecheck/build, `git diff --check` 통과. 긴 검토 항목 전체 전달 회귀 포함. 새 테스트는 합성 fixture만 사용했다.
- [실환경/남은 일] 직전 Discord 실테스트 관찰은 BAGELJAM workflow가 양측 검토/수정 단계에 있고 동일 버전 최종 승인 전인 상태였다. 이 문서/코드 변경은 현재 branch에만 있으며 운영 재배포는 아직 하지 않았다. 독립 리뷰·PR CI·운영 release 반영 뒤 live workflow의 최종 합의와 Gmail 전송 여부를 다시 확인한다. 실제 접수·공개 게시는 수행하지 않는다.

### 2026-12-14 · BOT-03 BAGELJAM 일반 공모전 실테스트 기반 보정 · 리뷰 대기

- [실테스트 관찰] Discord 테스트 서버에서 BAGELJAM 프로젝트 채널 6개는 정상 생성됐으나, 기획 단계는 `planning_draft_failed:planning_rubric_source_missing`로 멈춰 두 초안이 게시되지 않았다. 원문 조사 결과 이 공모전은 스마트시티 전용 서비스/6개 고정 입력란과 관계없고, 독립 조사에서 확인되지 않은 공식 심사표가 있어 내부 rubric 점수의 근거 URL 요구도 초안 차단 원인이었다. 독립 코드 검토에서는 official rubric URL이 JSON의 자기 `sourceUrl` 값만으로 인용 처리될 수 있는 별도 fail-open 결함도 발견했다.
- [원문 재확인] 2026-12-14 직접 GET으로 `https://bageljam-campus.bagelcode.ai/snu-2027` HTTP 200, 56,783 bytes를, 별도 `https://bageljam-campus.bagelcode.ai/snu-2027/apply` GET으로 HTTP 200, 68,862 bytes를 확인했다. 공고 본문은 모집 마감 2026-12-20 23:59 KST, 서울대 학생(미성년자 불가), 개인 지원 후 팀 빌딩, 1차 HTML5 모바일 게임 데모를 안내한다. 실제 신청 폼은 이름·서울대 이메일·연락처 등 개인정보 입력, 팀 빌딩 참석 선택, 선택 아이디어 소개 최대 1,000자, PNG/JPG/JPEG/WEBP/PDF 선택 첨부 최대 5개·합계 20 MiB, 작품 권리/이용 동의 체크를 포함한다. 작품 권리는 참가자에게 귀속된다고 안내하나 주최 측의 대회 운영·심사·보관·홍보 목적 이용 조항도 있다. 필수 동의·개인정보 입력은 사용자만 직접 검토해야 하므로 자동화에 넣지 않는다. 심사 세부 배점은 여전히 원문에서 확인되지 않았다.
- [수정] 미확인 내부 보조 rubric은 초안 내 설명문을 evidence로 저장하고 URL은 요구하지 않는다. URL 모양의 값이 evidence에 있으면 기존 공개 HTTPS·출처 검증을 적용해 비공개/비정상 URL은 계속 거부한다. 공식 rubric 출처 URL은 각 JSON rubric block 바깥의 독립 조사 본문에도 정확히 인용되어야만 확인된다. 미확인 rubric이면 최종 `passed`는 여전히 false다. 공모전 기본 지침은 실제 조사에서 확인한 원문 양식의 항목명·순서를 따르고, 모르는 필드·분량·규격은 확인 필요로 남긴다. 스마트시티 17개 서비스/특정 6항목 validator는 해당 공식 카탈로그가 식별된 프로젝트에서만 적용한다.
- [검증] 미확인 rubric으로 두 독립 초안을 checkpoint하는 통합 회귀와 JSON 자체 인용 반례를 추가했다. citation 테스트는 수정 전 실패·수정 후 통과. 계획 테스트 25/25, 전체 `apps/discord` `npm test` 559/559, `npm run typecheck`, `npm run build` 통과. feature-list consistency/diff 검사 통과. 독립 리뷰는 일반 공모전/스마트시티 gate 분기에 문제없음을 확인했고, 마지막 citation 보강에 대한 재검토와 CI가 남았다. 이번 최종 보강은 아직 운영 release/DB/Discord 상태를 바꾸지 않았다.
- [다음/경계] 독립 리뷰와 main PR의 머지·CI 후에만 운영 승인 범위 안에서 새 release를 준비한다. 기존 paused workflow에는 운영 SQLite 직접 변경 없이 Discord 오너 복구 동작으로 재개해 실제 두 초안·상호 검토·동일 버전 승인 대기까지 확인한다. 2026-12-14 17:30 KST 목표 시간은 이미 경과했다. 제출 포털, 공개 게시, Gmail 발송은 하지 않았다.

### 2026-12-14 · BOT-03 gate 오판 복구 · PR #110 배포 및 후속 수정

- [운영 원인] 이설 workflow를 SQLite read-only로 확인했다. version 760에서 두 봇이 `G0 — PASS` 등 실제 긴 대시를 썼지만 validator는 ASCII 하이픈만 받아 175회차까지 구조 누락으로 재작성했다.
- [수정/배포] 회귀 테스트와 정규식을 고쳐 en/em dash도 인정했다. PR #110 CI 성공 후 develop `92a36aa`로 merge. 독립 release `/home/ubuntu/iseol-bot-release-92a36aa-full`에서 앱 위치 확인, `npm ci --workspaces=false --ignore-scripts`, audit 0, typecheck/build 통과 후 PM2를 교체·저장했다. PM2 script/cwd가 새 release를 가리키고 기존 `.env`·data symlink는 기존 저장 위치로 연결되는 것을 확인했다.
- [검증] 계획 테스트 18/18, 전체 앱 테스트 537/537, typecheck/build 통과. 서버에서 기본 `npm test --workspaces=false`는 운영 `.env`의 기능 설정 때문에 격리 테스트 1건이 예상과 다르게 실패했다. `.env`를 읽지 않도록 `DOTENV_CONFIG_PATH=/dev/null`을 둔 재실행은 537/537 통과했다. 운영 파일은 수정하지 않았다.
- [후속 구현/독립 리뷰] completeness feedback에서 공식 심사기준 누락을 항목별로 표시한다. `시민 체감도/시민 필요`, `국가시범도시 적용성/도시 적용성`만 인정하고 일반 `필요성`, `적용성` 언급은 오판 방지를 위해 제외했다. `실현가능성`과 `실현 가능성` 간격 및 긴 대시 gate 표기는 허용한다. 일반 단어만 있는 반례도 추가했고 독립 리뷰 재검토에서 문제없음.
- [최신 검증/후속] 후보 `fix/BOT-03-rubric-space-normalization`에서 계획 테스트 18/18, 전체 앱 테스트 537/537, typecheck/build, diff check 통과. PR/CI와 배포 전이다. 새 worker가 기존 DB lease를 인계했고 workflow는 version 794 `running/debate/revise`, round 192 / revision 191, 이설 required 0·구인윤 required 2·blockers 0이다. 새 validator 기준 양쪽의 실질 누락은 창의성·독창성 및 국가시범도시 적용성 연결이다. 누락을 통과 처리하지 않고 봇 재작성 피드백에 각각 명시한다.
- [경계] 창업자 최종 평가·승인 대기 결과 확인 전까지 BOT-03=`in_progress`. 승인 버튼, 실제 개발, 외부 제출·게시를 실행하지 않는다.

### 2026-12-13 · BOT-03 진단 경로 개인정보 보정 · PR #92 갱신 예정

- [독립 리뷰/수정] 독립 리뷰가 동적 Zod 경로 키가 문자열 형태면 저장될 수 있음을 찾았다. 경로는 고정 schema 필드 허용 목록만 보존하고, 나머지 문자열은 `field`로 치환하며 최대 8개 segment·32자씩 제한한다. 비정상 path 속성 접근은 안전한 generic 오류로 접는다.
- [회귀 검증] 동적 민감 키, 긴 경로, malformed getter, 허용된 workflow 소스 위치, provider code/메시지 비저장 사례를 추가했다. 집중 workflow 테스트 24/24, 전체 앱 테스트 526/526, typecheck/build, feature-list, diff 검사 통과. 독립 재검토는 Ready to merge, 직전 커밋 CI도 통과했다. 마지막 path formatter 변경은 PR 최신 커밋으로 push 후 CI 재확인한다.
- [경계/다음] 기존 운영 DB 직접 변경이나 계획 재개는 없었다. 재검토와 CI 통과 후 Iseol 배포 및 같은 오너 버튼 재개를 이어간다. BOT-03=`in_progress`.

### 2026-12-13 · BOT-03 재개 실패 안전 진단 · PR 준비

- [관찰] PR #91 배포 후 오너가 이어하기를 눌렀으나 workflow v373이 `step_failed`로 다시 멈췄다. 읽기 전용 DB에서 이전 v372 이설/구인윤 리뷰 작업은 완료됐고 각 JSON은 파싱 가능했다. 저장된 세션과 같은 상태를 메모리 핸들러 및 임시 DB에 재현했을 때는 단계 전이가 성공해, 현재까지 원인을 특정하지 못했다.
- [수정] worker가 알 수 없는 예외를 안전하게 분류하도록 보강했다. 검증 오류는 정규화한 첫 필드 경로만 기록하고, 제한된 프로젝트 workflow 소스 위치를 보고하며, provider의 임의 `code`/메시지 값은 기록하지 않는다. 비밀 형태 오류 code가 저장되지 않는 회귀 테스트를 추가했다. 운영 SQLite는 직접 변경하지 않았다.
- [검증] 마지막 보안 회귀를 포함해 `apps/discord` 전체 테스트 523/523, typecheck, build 통과. `node scripts/check-feature-list.mjs` 및 `git diff --check`도 통과했다.
- [다음/경계] 아직 PR·배포·Discord 재개 전이다. 독립 검토와 최신 CI를 통과하면 Iseol 단독 반영 후 같은 오너 버튼으로 한 번 재현한다. 오류 분류로 실제 원인을 특정하고 다시 수정해야 할 수 있다. 외부 제출·게시·개발 승인 없음. BOT-03=`in_progress`.
### 2026-12-13 · BOT-03 상호검토 구조 오류 복구 · 로컬 검증

- [운영 원인 확인] 이설 운영 DB를 SQLite `mode=ro`로 읽었다. workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 v385, `paused`, `autoMode=false`, `planning_peer_review_failed:planning_peer_review_invalid`였다. v384 구인윤 리뷰에는 기준 항목 8개가 들어와 기존 rubric 보정이 진행됐고, 이설의 10개 피드백 리뷰는 `blockingIssues` 필드가 빠져 있었다. 필수 차단 필드를 빈 배열로 추정하지 않은 것은 옳지만 복구 경로가 없어 멈췄다. 운영 DB는 변경하지 않았다.
- [수정] 상호검토 JSON이 `feedback`/`blockingIssues` 형식을 어기면 해당 역할 Codex에 명시적 보정을 요청한다. 차단 항목이 없다고 판단할 때도 `blockingIssues: []`를 명시해야 한다. schema/rubric 보정 요청 키에 시도 번호를 붙여 반복 보정이 같은 idempotency 키와 충돌하지 않게 했다. 보정은 최대 3회 뒤에도 형식이 잘못되면 fail-closed다.
- [회귀/독립 검토] 통합 테스트는 필수 `blockingIssues` 누락, 첫 보정도 누락된 상황, 두 번째 보정의 고유 키 및 성공, 세 번 모두 실패하면 중단하는 경계를 재현한다. 독립 리뷰에서 같은 idempotency 키 충돌 가능성을 찾아 재시도 번호를 추가했고, 재검토에서 수정 및 fail-closed를 확인했다. 점수·출처 검증·버전 결속은 그대로 적용한다.
- [검증/상태] `apps/discord`에서 집중 테스트 13/13, 전체 테스트 527/527, typecheck/build, diff 검사 통과. PR/CI·이설 배포·오너 버튼 재개가 남아 있다. 새 코드가 실제 계획 리뷰에 적용됐는지는 미검증이다. 90점 미달 상태이므로 승인·개발·제출 단계로 넘기지 않으며 BOT-03=`in_progress`.

### 2026-12-14 · BOT-03 공공 인용 URL의 빈 검색키 예외 수정 · 로컬 검증

- [원인] 운영 workflow가 공식 부산 공개자료 URL을 인용했지만, `srchKey=`가 비어 있어도 민감 파라미터 이름 규칙에 걸려 근거 URL을 제거했다. 이에 최종 rubric 출처 검사에서 `planning_rubric_source_missing`으로 중지할 수 있었다.
- [수정/회귀] 정확히 빈 값인 정규화 `srch_key`만 허용하고, 값이 있으면 기존 비밀값 차단을 유지한다. 실제 부산 기사 URL이 peer evidence로 인정되는 사례와 populated `srchKey` 차단 회귀를 추가했다. 독립 리뷰에서 중복 파라미터·query/fragment 경계 및 인코딩 동작까지 확인했고 구체적 보안 우회는 발견하지 못했다.
- [검증] `node --import tsx --test tests/project-workflow-planning.test.ts` 21/21, `npm run typecheck`, `npm run build`, `npm test --workspace apps/discord` 551/551 통과.
- [운영 경계] 공식 공고 재확인 결과 마감은 2026-12-14 18:00 KST, 홈페이지 Track 01 직접 입력만 허용된다. 디스코드 최신 글은 서로 다른 1-1/1-2 문서이며 현재 통합본 동일 digest에 대한 양측 승인 기록을 확인하지 못했다. GUI 전환은 앱이 사용자 입력 충돌 후 접근 불가로 끝나 실제 재개 버튼을 누르지 않았다. 이 수정은 `fix/BOT-03-busan-empty-srchkey`에 있고 아직 PR/배포/운영 workflow 재개 전이다. 외부 제출·공개 게시·Gmail 전송 없음. BOT-03=`in_progress`.

# 진행 기록

### 2026-12-13 · BOT-03 리뷰 저장 상한 수정 · PR 준비

- [관찰] PR #90 배포 후 owner-bound 이어하기로 Iseol workflow v371→v372를 실제 재개했다. 두 역할 리뷰 작업은 완료됐으나 v373 `step_failed`로 중단됐다. 읽기 전용 DB에서 Iseol 리뷰 피드백 10개, 구인윤 6개가 확인됐다.
- [원인/수정] 응답 파서는 최대 12개를 허용했지만 durable session schema는 `feedback`과 `repeatedFeedback`을 최대 8개로 제한해 정상 체크포인트를 저장하지 못했다. 두 저장 상한을 12로 맞추고 12개 회귀 테스트를 추가했다. 기존 운영 workflow DB는 수정하지 않았다.
- [검증] `apps/discord`에서 targeted project workflow 테스트 통과, 전체 `npm test` 521/521, `npm run typecheck`, `npm run build` 통과. 테스트 전 프로젝트 경로를 확인했다.
- [다음] 독립 코드 리뷰·CI 후 창업자 승인 범위에 따라 Iseol 단독 릴리스에 반영하고 v373을 다시 이어간다. 양 봇의 점수·문서 품질과 기획안 채널 게시 전까지 BOT-03 `in_progress`; 개발·제출은 시작하지 않는다.

### 2026-12-12 · BOT-03 기획 출처 보정 배포·운영 점검 · `1ab5858`

- [통합/배포] PR #57의 최신 코드(`4cfb0e4`)를 독립 보안 재검토와 CI(`verify` 성공: 타입검사·Discord 전체 테스트·진행표 일관성)를 확인한 뒤 `1ab5858`로 develop에 squash merge했다. 두 학교 서버 모두 해당 커밋을 새 release worktree에 배치하고 기존 `.env`·`data` 외부 경로의 심볼릭 링크를 연결했다. 앱 폴더에서 양쪽 `npm ci --ignore-scripts` 및 `npm audit --audit-level=moderate` 0 vulnerabilities. 이설 원격 typecheck/build 종료0, 구인윤 build 산출물 생성 확인; 동일 커밋의 GitHub CI 및 로컬 검사에서 전체 성공을 확인했다.
- [런타임] PM2 `iseol-bot-release`와 `guinyoon-bot`을 각각 새 `1ab5858` release 경로로 교체하고 둘 다 online, restart count 0을 확인했으며 `pm2 save`로 재부팅 복구 목록을 갱신했다. 기존 서버 데이터 디렉터리·환경파일은 수정/삭제하지 않았다.
- [워크플로] 이설 workflow SQLite를 `mode=ro`로 조회했다. workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 여전히 `paused/debate`, version 6, `planning_draft_failed:planning_rubric_source_missing`, autoMode=false다. 배포 뒤 실제 기획 버튼 클릭이나 모델 요청은 발생시키지 않았다.
- [검수 경계] Discord 창은 최소화돼 있었고 UI 도구가 창 활성화/상태 캡처에 실패했다. 따라서 버전 결속 `이어하기` 버튼, 양 역할의 최신 조사·기획 산출물, 실제 Codex 응답·사용량은 아직 화면에서 확인하지 못했다. workflow DB를 직접 변경하거나 Discord 쓰기 API를 우회하지 않았다. BOT-03은 `in_progress` 유지; Discord 창을 열어 둔 상태에서 같은 workflow의 owner/version 버튼으로 재개하고 산출물을 검수해야 한다. 제출·게시·외부 개발 승인 없음.

### 2026-12-12 · BOT-03 기획 자료조사·완성도 게이트 · 로컬 후보

- [구현] 자료조사를 `기획.md v4.1` G0~G1/STEP 1~5 기준으로 구체화했다. 공고·최신 정정·Q&A·접수 양식과 공식 서비스 상세를 먼저 대조하고, 사용자 문제와 공식 문제 진술을 분리하며, 출처 URL·날짜·범위·한계·반대 근거와 FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN 구분, 후보 3개와 비AI/현행 대안을 요구한다. 네 번의 이설↔구인윤 역할 교환은 서비스 적합성·근거 감사 → 대안 비교 → 레드팀 반박 → 양식 맞춤 최종 기획으로 강화했다.
- [검증] 최종 기획에 문제-근거, 대안 비교, 사용 시나리오, 검증 계획, 미확인/가정, 3개 URL이 없으면 한 번만 구인윤 보완 요청을 하고, 공모전이면 공식 서비스 번호·도시·평가기준·접수 양식·두 출처 도메인도 요구한다. 보완 후에도 부족하면 `planning_artifact_incomplete`로 승인 대기에 보내지 않는다. `apps/discord`에서 집중 테스트 2/2, `npm run typecheck` 종료0, `git diff --check` 통과. 2026-12-12 공식 공모요강·가이드 페이지와 공개 서비스 데이터 스크립트를 읽기 전용 확인했다.
- [경계] 서버 반영·Discord 기획 시작 실행·실제 모델 호출은 하지 않았다. 현재 운영 릴리스는 이 코드 변경을 포함하지 않으며 BOT-03은 `in_progress` 유지.

### 2026-12-11 · BOT-03 persona Codex queue role validation · 작업 브랜치

- [재현] 독립 검토에서 `role-task-codex-workflow-router`가 이설 persona 작업을 `iseol`로 enqueue하지만 `role-task-ledger`가 `codex.*` 전체에 `guinyoon`만 허용해 큐에서 실패하는 것을 찾았다. 추가한 회귀 테스트가 수정 전 `codex_tasks_require_guinyoon_role`로 실패하는 것을 확인했다.
- [수정] `codex.workflow`는 payload persona와 task role이 같을 때 두 역할을 허용하고, persona 불일치는 ledger와 개별 worker handler 양쪽에서 거부한다. `codex.development` 등 실행·검수 작업은 계속 구인윤 전용이다.
- [검증] `apps/discord` 폴더에서 `npm test` 500/500, `npm run typecheck`, `npm run build` 종료 0. 루트 `node scripts/check-feature-list.mjs`와 `git diff --check` 통과. 변경 전체 독립 재검토 통과.
- [서버 상태] 이설(24160)과 구인윤(24136) Codex CLI가 모두 ChatGPT 로그인 상태를 보고했다. 현재 PM2는 이설 `iseol-bot-release-e5f8556`, 구인윤 `guinyoon-bot-release-b8cca06`에서 온라인이며 두 실행본에 새 역할 라우터 파일은 없다.
- [미완/경계] BOT-03 PR #53은 CI 통과했지만 아직 open이고 새 수정분 CI가 필요하다. 서버 새 릴리스·runtime flag·재시작·slash 등록·실 Discord 흐름 및 실제 모델 호출은 하지 않았다. BOT-03은 `in_progress` 유지.

### 2026-12-11 · BOT-03 공모전 전 단계를 Codex로 전환 · 로컬 후보

- [수정] 공모전 프로젝트 workflow의 조사, 이설/구인윤 관점 토론, 기획 초안, 최종 역할 검수도 이제 구인윤 서버의 Codex worker로 간다. 조사에만 Codex live web search를 요청하며, 기획은 임시 빈 디렉터리와 read-only sandbox에서 실행한다. 같은 Codex 계정/model이 역할별 관점을 맡으며 별도 GPT 계정인 것처럼 표시하지 않는다. 기존 `/gpt` 명령은 유지한다.
- [안전] durable task에 workflow ID/version/owner/purpose/persona를 묶고, 최종 코드 검수는 승인된 기획에 결합한다. 승인 전 개발 handoff는 기존 gate를 유지한다. Codex CLI 미설치·로그인 실패 시 명확히 실패하며 GPT fallback을 하지 않는다. 리뷰 JSON은 CLI token usage footer를 제외한 뒤 검증한다.
- [검증] 프로젝트 workflow Codex 전용 회귀 및 임시 디렉터리·read-only·조사만 웹검색·owner/승인 거부 테스트를 추가했다. `apps/discord`에서 npm test 496/496, typecheck, build 통과. 루트 `node scripts/check-feature-list.mjs`와 `git diff --check`도 통과했다.
- [미완] 구인윤 학교 서버의 이전 read-only 점검에서 Codex CLI가 없었다. 서버 설치·로그인, `CODEX_WORKFLOW_ENABLED=true`, 재시작/배포, 실제 Codex/Discord 실행은 하지 않았다. 서버 설정 및 live 검수가 남아 BOT-03은 `in_progress` 유지.

### 2026-12-11 · BOT-03 공고 메일 카드와 `/목록` 로컬 구현

- [구현] Gmail 공고 제목 `[커리온] [D-n] 이름 | 마감 YYYY-MM-DD`와 기존 `[공고 접수]`를 함께 받도록 하고, 라벨 본문에서 주최기관·기간·마감·자격·시상·주제·제출·추천 이유·공식 URL을 파싱해 기존 Discord 상세 카드/`기획 시작`에 연결했다. `/목록` 슬래시 명령은 저장된 미마감 공고를 정확한 마감 시각 기준으로 정렬해 한 줄씩 표시한다. Codex CLI는 `gpt-6-luna`, reasoning `medium`으로 고정했다.
- [검증] `apps/discord` 폴더에서 `npm run typecheck` 종료 0, `npm run build` 종료 0, `git diff --check` 종료 0. PR #50 CI run 48699348755 통과. 로컬 테스트는 실행하지 않았다.
- [미완/경계] 실제 Gmail OAuth·허용 발신자 설정이 없어 Gmail 수신은 계속 비활성이고, 실메일/Discord 게시 및 `/목록`의 앱 명령 등록은 미검증이다. 운영 서버·Discord REST 호출은 하지 않았다.

### 2026-12-11 · BOT-03 Gmail 공고 접수 구현 · 로컬 후보

- 구인윤 수신함 `hello.guinyoon@gmail.com`에서 `[공고 접수]` 메일만 읽는 Gmail read-only poller와 허용 발신자/받은 계정 일치 검사, HTTPS 공식 URL 중복 방지, 기존 이설 공고 카드/목록 연계를 추가했다. 원문/첨부 저장·AI 전달은 하지 않는다. 자동 포털 수집은 기본 비활성으로 바꿨다.
- `apps/discord`에서 경로 확인 후 typecheck/build 통과. 실제 OAuth 동의, 발신자 설정, 서버 배포/재시작, 실메일/Discord 게시 검증은 미완료다. Gmail restricted-scope OAuth 모드와 검수 요구 확인이 남았다. BOT-03은 `in_progress`.

### 2026-12-11 · BOT-02 Codex 누적 사용 토큰 조회

- [구현] `/codex usage`가 현재 오너의 최근 완료 작업 최대 500건 중 Codex CLI가 제공한 구조화 input/output, cached input, reasoning output token 수를 합산한다. CLI metadata가 없는 작업은 보고 건수에서 제외한다.
- [한계] Codex CLI가 계정 잔여 quota를 제공하지 않으므로 API를 추측하거나 호출하지 않고 “조회 불가”로 표시한다. 외부 Codex 실행은 하지 않았다.
- [검증] `apps/discord` 위치 확인 후 `npm run typecheck`, `npm run build`, feature-list consistency, `git diff --check` 통과. 테스트는 실행하지 않았다.

### 2026-12-11 · BOT-01 GSMSV 두 서버 연결 준비표

- [문서] 이설 `24160`을 coordinator+Iseol worker, 구인윤 `24136`을 Guinyoon worker+Codex host로 분리한 비밀값 없는 환경 매트릭스를 작성했다. loopback listener와 TLS 경계, 양쪽 별도 GPT OAuth 저장소/암호 키, coordinator 토큰과 worker role 매칭, owner test 순서를 기록했다.
- [검증 경계] 설정은 feature-off 상태로 남겼다. 실제 서버 `.env`, reverse proxy, Discord 등록, SSH 접속, GPT/Codex 호출, 배포는 하지 않았다.

### 2026-12-11 · BOT-01 구인윤 상태 명령에 역할 서버 상태 표시

- [구현] `/guinyoon status`가 GPT 연결 정보 보유 여부, 구성된 Codex workspace 수, 구인윤 역할 relay의 최근 성공 coordinator 응답과 마지막 안전 오류 코드, 원격 토론 bridge 설정을 표시한다. GitHub/OpenAI 호출은 하지 않으며 실제 Codex 로그인 여부는 미검증임을 구분한다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build` 통과. 실제 서버 상태는 요청하지 않았다.

### 2026-12-11 · BOT-03 공모전 버튼의 단일 GPT fallback 제거

- [수정] 공모전 `기획 시작`은 durable project workflow가 켜지고 창업자 권한이 확인될 때만 프로젝트 공간을 만든다. 설정이 빠지거나 비활성인 서버에서 예전 단일 GPT 초안 경로로 우회하지 않는다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build` 통과. 외부 AI/Discord 호출 없음.

### 2026-12-11 · BOT-03 오너 중지 시 GitHub 조사 요청 취소

- [구현] 프로젝트 조사 중 GitHub 스냅샷 GET에 workflow `AbortSignal`을 전달한다. 오너가 자동 진행을 중단하면 Octokit 요청도 취소하고, 취소를 일반적인 권한/네트워크 오류로 바꿔 GPT 조사를 계속하지 않는다.
- [동시성] 다른 workflow가 같은 저장소 snapshot을 기다리는 중 한쪽 취소가 다른 쪽을 취소하지 않도록, 취소 가능한 요청은 취소 불가능 요청의 in-flight promise와 공유하지 않는다. 기존 캐시와 durable 시간당 예산은 그대로 적용한다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build`, feature-list 일관성 검사, `git diff --check` 통과. 실제 GitHub/GPT/Discord 호출은 하지 않았다.

### 2026-12-11 · BOT-03 기획 시작에서 GitHub repo 사전 바인딩

- [구현] `/project brief`에 선택 repository를 추가했다. 창업자가 명시한 값은 기존 GitHub allowlist를 거쳐 project workflow와 먼저 고정한다. 연구 worker는 bound repo가 있는 경우에만 cached/rate-budgeted read snapshot과 security/CI findings를 가져와 prompt에 넣고 finding 원장에 기록한다. 저장소 선택 없이 GitHub GET을 하지 않는다.
- [경계] GET 실패·비공개 권한 없음·budget 소진은 “경고 없음”으로 해석하지 않고 `unavailable` 문맥을 남긴 채 조사 workflow를 계속한다. artifact binding은 변경되지 않고 승인 후 계획도 덮지 않는다. 실제 GitHub 호출은 하지 않았다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build`, feature-list 일관성 검사, `git diff --check` 통과. 테스트와 실제 GitHub/GPT/Discord 호출은 하지 않았다. BOT-03/BOT-04는 실제 server/API와 Discord 검수가 남아 `in_progress`다.

### 2026-12-11 · BOT-01 원격 토론 RPC 최소 역할 권한

- [수정] 원격 `/debate` 제어 API는 owner ID 확인에 더해 구인윤 worker credential만 허용한다. 이설 token은 coordinator 내부 동작은 수행하지만 외부 remote-control endpoint를 호출할 수 없다.
- [검증] `apps/discord`에서 typecheck/build 및 diff 검사 통과. 실제 요청/서버 변경은 없다.

### 2026-12-11 · BOT-01 두 앱 slash 등록 목록 보존

- [원인] dual-app registration plan이 구인윤 앱 명령 전체를 `/debate` 하나로 교체했고, 별도 `register:guinyoon`도 `/debate`를 지웠다. 이를 실행하면 이미 연결한 `/gpt`·`/codex`·`/guinyoon status`가 사라질 수 있었다.
- [수정] central plan은 구인윤 역할 명령 목록을 별도로 받도록 하고 debate가 켜졌을 때 네 명령을 모두 등록하게 했다. 전용 등록 스크립트는 기존 `/debate` 존재 여부를 읽어 다시 포함한다. 외부 Discord 쓰기 자체는 스크립트 실행에만 발생하며 실행하지 않았다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build` 통과. 테스트와 Discord REST 호출은 하지 않았다. BOT-01은 실제 명령 등록·서버 검수가 남아 `in_progress`.

### 2026-12-11 · BOT-03 승인 전 GitHub evidence를 기획 workflow에 연결

- [구현] owner-only `/project github-review`의 허용 repo snapshot을 current workflow의 `research` artifact로 선택 첨부한다. issue/PR/check/security finding, endpoint unavailable, capture time과 GitHub 근거 URL을 요약하고 SHA-256을 저장한다. workflow stage가 `research` 또는 `debate`이고 아직 `running`인 동안에만 첨부한다.
- [경합·승인] artifact attach는 workflow version을 올리고 이전 lease를 제거해 해당 version에서 실행 중인 GPT 결과가 commit되지 않게 한다. stale worker가 끝나면 최신 artifact로 다시 claim한다. 같은 snapshot은 ref/digest 멱등 처리한다. 승인 단계 이후 실행한 읽기 검수는 원장 finding만 갱신하고 승인 계획은 건드리지 않는다.
- [경계] 기존 allowlist, 20분 cache, 시간당 55-unit read budget, HTTPS GitHub GET만 재사용한다. 실제 API 조회·GitHub 쓰기·AI 호출은 없었다. 구현은 feature flags default-off.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build`, feature-list 일관성 검사, `git diff --check` 통과. 테스트는 추가·실행하지 않았다. BOT-03/BOT-04는 live API·실 Discord 화면과 server QA가 남아 `in_progress`다.

### 2026-12-11 · BOT-01 양쪽 앱 토론 명령 + 오너 중지

- [구현] 분리 coordinator 사용 시 구인윤 전용 앱의 `/debate start|result|stop|decide`를 HTTPS 역할 worker credential로 이설 coordinator에 전달한다. Discord interaction owner ID는 coordinator의 owner allowlist에서 다시 확인하고 worker ID도 bearer token에 묶인 값과 대조한다. 역할/GPT 계정·세션·프로젝트 channel은 기존 durable debate session을 공유한다.
- [안전] `/debate stop`은 현재 `pendingEventId`와 일치할 때만 active session을 중지하고 pending event를 교체해 늦은 GPT 응답을 거부한다. 대기/leased GPT task도 취소 상태로 바꾸며 worker의 상태 감시가 provider AbortSignal까지 전달한다. `revise` 결정은 자동 검토를 다시 시작한다. coordinator 재시작은 active session을 불러와 같은 role-task idempotency key로 이어가며, 같은 Discord root message의 원격 start 재전달은 기존 session으로 귀결된다. 모든 coordinator/worker/remote command는 default off다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build` 통과. 테스트·실 Discord 명령 등록·실AI 호출·서버 변경은 하지 않았다.
- [남음] Discord 등록/버튼·message 권한·학교 서버 TLS 경로, 장시간 restart/pause/resume 검수 및 독립 리뷰는 미완료. API 경로는 `127.0.0.1` 기본이며 서버 설정에 맞춘 reverse proxy가 별도 필요하다. BOT-01은 계속 `in_progress`다.

### 2026-12-11 · BOT-01 coordinator 기반 `/debate` 및 명시 멘션 연결

- [구현] 한 bot coordinator에서 `/debate start` 자동 실행을 추가했다. 이설/구인윤 GPT 발언은 별도 role task로 각 서버 profile에 전달하고, outbox event·root·reply ID·역할을 묶어 해당 bot 계정으로 발행한다. `MessageCreate` 명시 멘션은 active session/root/owner/다음 차례가 일치할 때만 같은 runner를 호출한다. 결과 발행 ack는 task settlement callback으로 outbox에 반영한다. 오너는 `/debate result`에서 상태를 확인하고 필요한 경우 수동 GPT fallback을 쓸 수 있다.
- [활성화 경계] `ROLE_TASK_DEBATE_ENABLED=true`와 coordinator가 모두 있을 때만 Iseol coordinator listener가 붙는다. 토론 turn runner와 Discord publisher worker는 역할별 authenticated queue를 쓴다.
- [검증] `apps/discord`에서 typecheck/build 통과. 테스트 미실행. 실제 Discord 메시지 관찰·명령 등록·GPT 호출·학교 서버 설정은 하지 않았다.
- [미완] GUINYOON 전용 app에서 시작하는 `/debate` interaction은 coordinator RPC에 미연결이다. 실제 message content intent, 양 bot channel 권한, worker disconnect/cancel, TLS reverse proxy, end-to-end 화면 검수 및 독립 검토가 남아 BOT-01/02 상태는 `in_progress`다.

### 2026-12-11 · BOT-01 worker credential binding 보강

- [수정] task claim body의 `workerId`가 bearer credential에 고정된 역할/worker identity와 일치하는지 coordinator가 확인한다. coordinator는 역할별 worker ID를 명시 env 또는 `iseol-server`/`guinyoon-server` 기본값으로 바인딩한다.
- [검증] 앱 위치 확인 후 typecheck/build, feature-list, diff checks 통과. 테스트는 미실행.

### 2026-12-11 · BOT-01 workflow 결과를 역할별 Discord bot으로 게시

- [구현] project workflow publisher는 분리 coordinator mode에서 research를 GUINYOON, 토론 각 차례를 실제 이설/구인윤 역할별 `discord.publish` task로 분리한다. 리뷰의 Codex 결과와 GPT 독립 의견도 역할에 맞춰 게시한다. 각 server의 Discord worker는 자신의 client로만 발언하고 event marker·idempotency key로 재시도를 막으며 `allowedMentions`를 비운다.
- [검증] `apps/discord`에서 `npm run typecheck`, `npm run build` 통과. 테스트는 추가·실행하지 않았다.
- [미완] 기존 standalone `/debate` start/result·명시 멘션 inbox는 여전히 same-process two-client runtime이라 분리 서버 토론 경로에 붙지 않았다. 실제 Discord 채널 권한·메시지 검수, coordinator proxy/env 설정, 계정·worker 운영 검수도 남아 있다. 기본 비활성 및 외부 요청 미실행 유지.
- [다음] direct debate command/mention route를 같은 원장에 연결하고, 취소·재시작·결과 불명에 대한 synthetic 검수와 API/worker 계약 검토를 이어간다.

### 2026-12-11 · BOT-01 두 서버 역할 작업 브리지 기초 · `feat/BOT-01-model-adapter`

- [발견] 기존 `DualBotDebateApplication`은 두 Discord client와 SQLite를 한 Node 프로세스에서 사용한다. 별도 학교 서버 배치에서는 공통 작업 ID와 저장소가 공유되지 않으므로 단일 프로세스 wiring만으로는 목표를 만족하지 못한다.
- [구현] SQLite 역할 task 원장, 역할 토큰 인증 API, HTTPS outbound poller를 추가했다. project workflow는 역할별 GPT 연구·토론·리뷰 task를 enqueue하고 결과를 artifact로 받는다. Codex 개발·보안·코드 리뷰는 승인 기획 원문 SHA-256, owner, workflow version에 결합해 구인윤 역할로 enqueue하고, 구인윤 worker의 existing Codex job service가 allowlisted workspace로 실행한다. 취소 상태 감시와 lease renewal도 추가했다. 만료 lease는 외부 실행 결과가 모호하므로 `uncertain`으로 남기고 자동 재실행하지 않는다. coordinator·worker 시작 gate는 기본 off이며 HTTP bind 기본값은 loopback이다.
- [검증] `apps/discord` 위치 확인 후 `npm run typecheck`, `npm run build` 통과. `node scripts/check-feature-list.mjs` 일관성 검사와 `git diff --check` 통과. 테스트는 추가·실행하지 않았다.
- [미완] 기존 `/debate`의 직접 세션·멘션을 분리 원장/outbox로 라우팅, GitHub 이슈/보안 finding의 프로젝트 workflow 연결, TLS reverse proxy·양 서버 env, 실제 restart/취소/Discord 화면 검수가 남아 BOT-01/02/03/04 `in_progress` 유지. 실제 GPT/Codex inference, Discord/GitHub 쓰기, 서버 활성화는 하지 않았다.
- [다음] direct debate/outbox 연결과 workflow 프로젝트 채널/공동 결과 UX를 이어 만들고, 코드 전반의 재시작·취소 경계를 점검한다. 이후 외부 계정·서버 설정이 필요한 항목만 명확히 인수인계한다.

세션마다 한 항목을 **맨 위에** 추가한다. 작업 상태의 원본은 feature-list.json이고, 여기에는 무엇을 했고, 무엇을 확인했고, 무엇이 남았는지를 적는다.
형식: 날짜 · 작업자 · 단계 / 한 일 / 확인한 증거 / 결정·발견 / 다음

### 2026-12-11 · BOT-01/BOT-02 실제 역할 계정 모델 라우팅 · 작업 worktree

- [원인] dual-bot debate가 기존 role adapter를 거쳐도 `index.ts`의 GPT callback이 항상 `in_house_gpt_program_adapter_not_connected`를 던졌고, 고정 `gptConnected` boolean은 프로세스 시작 뒤 OAuth 연결을 반영하지 못했다. 추가로 각 프로필에 존재한다는 보장이 없는 `gpt-iseol`/`gpt-guinyoon` 슬러그를 강제해 기본 역할도 정상 모델 선택이 불가능했다.
- [구현] 같은 ChatGPT client를 `/gpt`, 프로젝트 workflow, debate router가 공유한다. 역할별 `iseol`/`guinyoon` 프로필 연결 상태를 요청마다 확인하고, 기본 GPT와 허용 목록 모델을 각각 해당 프로필의 실제 모델 목록/Responses 경로에 연결했다. `/gpt plan`·`/gpt research`도 Discord application ID에 맞춰 프로필을 선택하고 모르는 앱은 거부한다. 이설 공모전 버튼은 이설 프로필을 사용한다. Debate purpose는 계획 ZIP을 요구하지 않고 웹 검색 도구를 붙이지 않으며, 자료·이전 발언을 불신 입력으로 취급하고 JSON turn 출력만 지시한다. 두 역할은 모델 ID를 공유할 수 있지만 Discord identity와 GPT account reference는 계속 달라야 한다.
- [검증] `apps/discord`에서 라우팅·debate focused 6/6, GPT command focused 2/2, 전체 테스트 490/490, `npm run typecheck`, `npm run build` 통과. 회귀 실행에서 발견된 workflow planning fixture의 Discord category/control-card binding 누락을 테스트 준비 단계에 반영했다. 가짜 adapter만 사용했으며 ChatGPT 네트워크 요청·추론·Discord 로그인/등록·Codex 실행은 하지 않았다.
- [경계/다음] 사용자가 각각 `/gpt connect`로 두 프로필을 연결하고 `/debate` 런타임을 명시 활성화하기 전에는 실토론이 동작하지 않는다. BOT-01/BOT-02는 Discord 양 앱 명령 등록·실기기/실계정 검수와 Codex-개발 흐름의 실제 안전 검수 때문에 `in_progress` 유지. 자동 워크플로·GitHub 경로의 경계 점검과 전체 변경 review를 이어서 한다.

### 2026-12-11 · BOT-03/BOT-04 kickoff · local worktree `career-on-BOT-01-model-adapter`

- [범위] 창업자 요청에 따라 공모전/기획서 → 근거 조사 → 이설·구인윤 검토 → 오너 승인 → Codex 개발 → 상호 리뷰·보안·트러블슈팅 흐름과 멈출 때까지 안전 범위 작업을 잇는 자동 모드, GitHub 이슈/PR/security 활용을 BOT-03/04와 REQ-MRO-013~018로 분리 등록했다.
- [설계] 이설 `createProjectExperience()`는 캘린더, Discord/GitHub webhook, review workflow 등 부수 효과가 있으므로 그대로 호출하지 않는다. 채널 convention만 참고하고 project-scoped 공간과 기록은 별도 idempotent provisioner로 만든다. 자동 모드는 owner stop/approval/budget/failure gate를 우회하지 않는다. GitHub write는 정확한 repo/action/version/payload digest에 결합한 owner action으로 둔다.
- [입력/경계] 사용자 제공 기획-v4.1 ZIP과 수집-v1.2 ZIP을 읽기 전용으로 확인했다. 실제 provider/Discord/GitHub 호출·로그인·등록·배포·외부 write는 수행하지 않는다. 기존 서버/백업/original/upstream은 건드리지 않는다.
- [다음] 단계 1 durable workflow state/lease/idempotency와 stop/resume tests부터 BOT-03을 구현한다. 이어 project channel provisioning, research/debate/owner/development handoff, auto runner, BOT-04 GitHub/security gates를 순차 구현한다. 검증 후 독립 whole-branch review를 거쳐 push 승인 대기 상태로 남긴다.

### 2026-12-11 · BOT-03 durable workflow foundation

- [구현] `project-workflow.ts`에 SQLite workflow ledger, idempotency key, optimistic version, stage DAG, owner-only stop/resume/plan approval/development approval, plan digest binding, bounded transition receipts, fenced lease claim/renewal, 3-attempt exponential retry를 추가했다. `project-workflow-worker.ts`는 injected handlers만 호출하고 owner gate에서 멈춘다. DB claim/worker는 실제 provider나 Discord를 호출하지 않는다.
- [검증] `apps/discord` focused `node --import tsx --test tests/project-workflow.test.ts` 11/11 통과. `npm run typecheck` 통과. Full package `npm test`와 `npm run build`를 이어 확인한다.
- [실패/시정] 최초 typecheck는 Zod record API의 `.min()`/`.strict()` 미지원으로 실패했다. key/value validation을 유지하고 map cardinality를 명시 검사하도록 고쳐 typecheck를 재통과했다. retry backoff와 lease heartbeat를 RED 테스트로 추가한 뒤 통과시켰다.
- [경계] Discord 채널 생성, GPT/Codex 호출, slash 등록, GitHub API, 서버/운영 연결은 아직 수행하지 않았다. automatic mode는 중단 가능하고 안전한 queued stage만 처리하며 승인 대기 시 자동으로 넘어가지 않는다.

### 2026-12-11 · BOT-03 project space, durable artifacts, owner controls

- [구현] Iseol project convention을 따르는 별도 Discord 프로젝트 공간 provisioner를 추가했다. owner/guild 검증, 채널 marker, 저장된 Discord ID 재사용, 부분 생성 뒤 누락 채널만 복구한다. 기존 `createProjectExperience()`의 부수 효과는 호출하지 않는다.
- [구현] 워크플로 산출물 본문을 SQLite 원장에 제한 크기로 기록하고, digest 불일치를 거부한다. 카드에는 현재 단계·상태·최근 결과·작업 버전을 표시한다. 버튼 ID가 작업 ID·버전에 묶이고 owner/guild 검증 후 중지·재개·기획 승인·개발 시작만 허용한다. 구버전 버튼은 거부한다.
- [검증] 앱 경로 `apps/discord`에서 `npm run typecheck` 통과, focused workflow/provisioning/control tests 18/18 통과, `git diff --check` 통과.
- [다음] 기존 공모전 기획 버튼과 파일 업로드 intake를 workflow 원장·공간·결과 카드에 연결하고, 두 봇의 분리된 GPT 조사/반박 단계를 signal/timeout과 예산 제한으로 구성한다. 이후 Codex 작업 큐, 상호 코드·보안 검토, GitHub read/write approval gate를 연결한다. 실제 Discord/GPT/Codex/GitHub 실행은 계속 하지 않는다.

### 2026-12-11 · BOT-03 planning brief intake

- [구현] Discord CDN에서만 HTTPS 첨부를 가져오고 `.md`/`.txt` UTF-8 파일을 300 KB로 제한한다. redirect, 외부 host, 지원하지 않는 MIME/확장자, 빈·이진 파일은 거부한다. 기획서 본문은 오너 소유의 `brief` workflow artifact에 SHA-256과 함께 영속 저장한다.
- [검증] `apps/discord`의 `npm run typecheck` 통과, workflow·Discord 공간·버튼·파일 입력 집중 테스트 21/21 통과, `git diff --check` 통과.
- [다음] 입력을 Discord `/project` UX와 기존 공모전 `기획 시작` 버튼에 잇고, 요청된 GPT 두 계정 연구·상호 토론과 Codex 개발 job을 workflow stage handler에 연결한다. 실제 호출은 하지 않는다.

### 2026-12-11 · BOT-03 dual-account research and planning stages

- [구현] injectable workflow handler를 추가했다. 구인윤 GPT 계정이 출처·첨부 기반 조사를 하고, 이설↔구인윤이 4회 정해진 왕복(반박→계획 제안→레드팀→최종안)으로 기획을 다듬는다. 호출 수는 제한되며, 결과가 계획 승인 단계에 도착하면 자동 worker는 멈춘다. GPT 요청은 owner stop/timeout AbortSignal을 전달한다. 개발/보안/코드 리뷰는 host가 주입한 Codex 실행기로만 처리한다.
- [검증] `apps/discord` typecheck 통과. GPT를 모의 응답으로 대체한 workflow 통합 검증과 upload/store/engine 테스트 16/16 통과. 실제 GPT나 Codex 호출은 하지 않았다.
- [다음] 이 handler를 오너 전용 `/project` 기획 첨부와 공모전 버튼에 연결하고, 등록되지 않은 명령의 REST 등록은 하지 않는다. Codex JobService 및 GitHub 읽기 전용 검토/오너 write 승인 게이트를 이어 붙인다.

### 2026-12-11 · BOT-03 bounded automatic troubleshooting

- [구현] 코드 리뷰가 수정 필요를 반환하면 workflow가 Codex troubleshooting → 보안 재검토 → 코드 리뷰로 되돌아가게 했다. 자동 수정 반복은 최대 3회이며 남은 지적이 있으면 `troubleshooting_budget_exhausted`로 자동 일시 정지한다. 오너가 현재 버전의 재개 버튼을 눌러야 다시 진행한다.
- [검증] `apps/discord` typecheck 통과, workflow/계획·버튼 테스트 17/17 통과. 세 번의 수정 pass 이후 추가 루프가 멈추는 synthetic SQLite 테스트를 포함한다.
- [다음] 리뷰 결과의 `needsChanges` 구조화 계약을 실제 Codex job output에 결합하고, runtime을 Discord project/contest UI에 연결한다.

### 2026-12-11 · BOT-03 Discord and provider runtime integration

- [구현] 오너 전용 `/project brief`(MD/TXT 첨부)와 기존 공모전 `기획 시작` 버튼을 SQLite workflow로 연결했다. 공모전/첨부 출처와 hash를 기록하고 Iseol-style project category, overview/spec/research/discussion/development/security/review channels, 현재 버전 제어 카드를 만든다. 채널 생성은 source text channel의 permission overwrite를 복사한다.
- [구현] `PROJECT_WORKFLOW_ENABLED`(기본 false), `PROJECT_WORKFLOW_DATABASE`로 host worker를 opt-in 연결했다. worker는 두 GPT profile의 조사·4턴 토론 뒤 계획 승인에서 정지하고, 개발 시작 승인을 받은 후 기존 Codex JobService에 allowlisted implement/security/review job을 보낸다. 최종 코드 검토는 Codex→Iseol GPT→GUINYOON GPT 순서로 독립 판정한다. 작업 카드 stop은 GPT signal과 Codex cancel을 전달한다. 결과는 SQLite 원장과 event marker 포함 Discord project channels에 게시된다.
- [안전성] API/Discord 명령 등록·로그인·실제 GPT/Codex 요청은 수행하지 않았다. 설정 기본 비활성, profile/owner/Codex workspace 부재 시 실패 폐쇄, stale version/guild/owner 거부, 결과/첨부 크기 제한, workflow 실패 재시도 상한, 3회 자동 수정 상한을 유지한다.
- [검증] 앱 폴더 `apps/discord`에서 `npm run typecheck`, `npm run build`, `npm test` 468/468 통과. root에서 `node scripts/check-feature-list.mjs` 125항목 통과, `git diff --check` 통과. workflow 관련 focused 테스트는 분리 계정 토론, 승인 gate, stop cancellation, upload digest/host 제한, version-bound button, 최대 troubleshooting loop를 검증한다.
- [다음] BOT-04: allowlist-bound GitHub read snapshot, security/CI evidence aggregation, exact payload digest owner gate, idempotent issue creation/retry를 구현한다. 이어 whole-branch independent review; 실환경 등록·테스트는 별도 승인/설정 필요.

### 2026-12-10 · BOT-02 local Codex 실행기 연결 · 작업 worktree

- [구현] `/codex request`를 명시 활성화 가능한 local Codex CLI worker에 연결했다. 서버가 허용한 절대 workspace 경로에서만 동작하고, review는 read-only, implement/test는 workspace-write sandbox, 사용자 Codex CLI 인증을 쓰며 ephemeral/non-interactive 실행으로 한다. 오너 ID allowlist, SQLite 원장, 단일 순차 queue, `/codex status` 완료 요약을 연결했다. `/model Codex`는 `CODEX_MODEL_WORKSPACE`가 허용된 경우 같은 로그인으로 read-only 요청을 처리한다. 기본 비활성이다.
- [검증] `apps/discord` focused Codex/config 32/32, 전체 `npm test` 432/432, `npm run typecheck`, `npm run build` 종료 0. feature-list 123항목 검사와 `git diff --check` 통과. `codex login status`는 ChatGPT 로그인됨을 반환했지만 실제 모델 호출은 하지 않았다. Discord 로그인·명령 등록·비밀 환경설정 변경도 하지 않았다.
- [경계/다음] `.env`에서 `CODEX_EXECUTION_ENABLED=true`, `MODEL_OWNER_DISCORD_IDS`, `CODEX_WORKSPACES`와 필요한 경우 `CODEX_MODEL_WORKSPACE`를 직접 설정하고 봇을 다시 켜야 실사용 가능하다. workspace 내부 읽기/쓰기는 사용자가 Codex에 맡긴 범위에 따라 발생한다. BOT-02는 GPT provider 연결과 실제 Discord `/codex`·`/model` live 확인이 남아 `in_progress`다.

### 2026-12-10 · BOT-01 Discord 수동 GPT 버튼·응답 제출 · 작업 worktree

- [구현] `/debate` 시작·결과 화면에 이설/구인윤 역할별 버튼을 추가했다. 현재 차례 버튼만 활성이고, 프롬프트는 각 role의 별도 accountRef/model 표식으로 만들어진다. 오너 전용 modal 제출은 session·pending event·next actor·expected turn kind를 다시 확인하고 기록한 뒤 발언을 해당 bot client 발행 outbox에 넣는다.
- [검증] discord.js InteractionCreate 버튼/모달 합성 흐름, 수동 turn/stale event/오너 거부 focused 10/10; `apps/discord` 전체 `npm test` 426/426, `npm run typecheck` 통과. 실제 토큰·Discord 로그인·AI 호출 없이 수행했다.
- [결정/경계] 공식 discord.js interaction 패턴에 맞춰 버튼 클릭은 owner 권한을 매번 검사하고 modal은 버튼 interaction의 첫 응답으로 열며 modal submit을 전역 InteractionCreate에서 처리한다. accountRef는 표식이라 ChatGPT 계정을 자동 전환하지 않는다. 이는 Plus 수동 복사/붙여넣기 흐름이며 봇 간 실AI 자동 대화는 아직 provider 연결이 필요하다. Codex 개발 실행은 별도 `/codex` 경로다. BOT-01은 `in_progress`.

### 2026-12-10 · BOT-01 role GPT adapter + default-off host wiring · 작업 worktree

- [구현] 각 DebateAgent를 기존 `ModelRequestRouter`의 역할별 계정/model 선택에 연결했다. pending event+역할로 멱등 요청 ID를 만들고 JSON turn·예상 차례를 검증한다. `index.ts`는 `DUAL_BOT_DEBATE_ENABLED=true`일 때만 별도 구인윤 Discord Client를 로그인하고, 설정된 두 앱 ID 확인 뒤 listener를 붙인다. secondary 로그인·ID·app 시작 실패는 secondary를 정리하고 기존 이설 실행을 유지한다. 기본값은 계속 비활성이다.
- [검증] adapter focused 4/4, host focused 4/4, `apps/discord` 전체 `npm test` 423/423, `npm run typecheck`, `npm run build` 종료 0. 루트 `npm run verify` 종료 0: 본체 1185개 중 1172 통과·0 실패·13 skip, MCP 26/26, CLI 35/35, 브라우저 확장 34/34. feature-list check 및 `git diff --check` 통과.
- [경계/다음] 합성 client만 썼으며 Discord 계정 로그인·slash 등록·GPT API/프로그램 호출·Codex 실행·token·운영 활성화는 없었다. 기존 GPT callback은 아직 throw하는 미연결 adapter라 토론 시작과 client wiring은 됐어도 실제 봇 간 모델 발언은 불가하다. BOT-01은 `in_progress`; 다음은 기존 GPT 프로그램의 안전한 연결 방식과 시작/종료 수명주기를 검증한다. live test가 필요해지면 Discord 두 bot token과 기존 GPT 연결 경로를 요청하고, 이 데모에는 Codex CLI 로그인이 필요 없다.

### 2026-12-10 · BOT-01 dual-app command registration plan · `824d6a7`

- [구현] `/debate` registration plan을 추가했다. 기본은 비활성이며 기존 이설 명령만 포함하고 구인윤 앱 credential을 읽지 않는다. 별도 commands flag가 정확히 `true`일 때만 두 개의 서로 다른 token/application ID를 먼저 모두 검증한 뒤, 이설은 기존 명령+토론 명령, 구인윤은 토론 명령만 계획한다. `register-commands.ts`는 이 계획을 사용하지만 실제 REST 쓰기는 실행하지 않았다.
- [검증] 새 plan/config focused 15/15, `npm test` 415/415, `npm run build`, `git diff --check` 통과. 첫 전체 실행에서 기존 `ux-time-flows.test.ts` teardown이 Windows `EBUSY`로 한 번 실패했지만, 해당 파일 단독 10/10 및 전체 재실행 415/415로 재현되지 않은 임시 폴더 정리 경합을 확인했다.
- [검토/경계] 독립 검토 blocker 0. Discord의 두 앱 REST 쓰기는 비원자적이라 한쪽만 성공할 수 있음을 README에 기록했다. 실제 등록·로그인·토큰 발급·AI/provider 연결은 하지 않았다. 앱 entry point와 별도 provider adapter는 여전히 미연결이므로 BOT-01은 `in_progress`.

### 2026-12-10 · BOT-01 identity guard 통합 · PR #45

- [검증] 이전 기록의 “tests and CI not run”은 당시 후보 기록이다. 이월 후 회귀 케이스를 보완하고 `apps/discord` 전체 `npm test` 410/410 및 `npm run typecheck` 통과, CI `48428732020` 통과를 확인했다.
- [통합] 독립 검토와 CI 통과 후 [PR #45](https://github.com/guinyoon/career-on/pull/45)를 `896a2b22615e88f1e5bc8d281f7d115bbf29e387`로 squash 병합했다. 실제 Discord 로그인·명령 등록·provider 호출은 하지 않았다.

### 2026-12-10 · MRO-02 relay shutdown fencing · `cba3882`

- [수정] relay loop의 취소 신호를 heartbeat/claim HTTP 요청까지 전달해 host stop 시 진행 중 요청을 즉시 abort한다. 이미 명령을 claim한 뒤에는 로컬 handler와 결과 ack를 기다려 실행 결과가 불명확하게 유실되지 않도록 했다. target version을 다시 읽은 뒤 종료 신호가 확인되면 handler 실행을 시작하지 않는다.
- [검증] `apps/discord`에서 focused runtime shutdown test 통과, `npm test` 411/411, `npm run typecheck`, `git diff --check` 통과. `npm ci --ignore-scripts`는 해당 프로젝트 폴더에서 lockfile대로 실행했다(5 moderate advisory, audit fix 안 함).
- [발견/남음] 실제 local factory operations API는 없다. 현재 `GET /api/management`은 read-only dashboard, `POST /api/management/tick`은 별도 management cycle이며 task resume/stop 또는 실행 중인 supervisor의 pause/status API로 사용할 수 없다. 운영 동작을 임의 연결하지 않았고 MRO-02는 `in_progress` 유지.
- [경계/다음] 테스트는 합성 relay만 사용했다. relay env/token, worker, server, Discord 및 factory operation은 활성화하지 않았다. 다음은 기존 공장 host에 명시적 local control API를 추가하는 설계/구현이며 기본 비활성을 유지한다.

### 2026-12-10 · BOT-01 debate client identity guard · `6e0dd07` / `501070f`

- [구현] 시작 시 이설·구인윤 Discord client가 설정된 각 계정 ID와 일치해야 listener를 붙이도록 했다. follow-up은 역할별 client/account mapping을 생성 시점에 복사·동결하고, interaction 처리·mention 처리·발행 직전에 identity를 재확인한다. identity가 바뀌거나 사라지면 listener/runtime을 멈추고 동작을 거부한다.
- [검토] 독립 검토에서 identity 검증이 `start()` 한 번에만 적용되는 중간 수준 이슈를 지적했다. follow-up에서 매핑 snapshot과 실행 경계 검사를 추가했다.
- [확인] 두 코드 커밋은 `6e0dd07ca5dce11526191b495f5d20ffac577659`, `501070f6a0081c3035a1831df56b97daa1b9ce7c`. 각 변경에서 `git diff --check` 통과. 테스트와 CI는 실행하지 않았다.
- [남음/경계] 앱 entry point에는 기존 단일 client만 있고 debate composition은 연결하지 않았다. 두 계정/client와 실제 agent/provider adapter, slash command 등록, live-device 검수 및 기본 비활성 startup wiring이 남는다. 로그인·등록·provider 호출·runtime 활성화·push/merge는 하지 않았다. BOT-01은 `in_progress`.

### 2026-12-09 · MRO-02 default-off relay runtime composition · `b276324`

- [구현] trusted host가 `CAREERON_REMOTE_WORKER_ENABLED=true`를 명시하고 local factory operations 및 target-version reader를 주입한 경우에만 HTTPS relay loop를 시작하는 composition을 추가했다. stop handle은 loop를 취소하고 종료를 기다린다. app entry point에는 연결하지 않았다.
- [검증] `apps/discord`에서 `npm ci --ignore-scripts`, `npm run typecheck` 종료 0. `node scripts/check-feature-list.mjs`, `git diff --check` 통과. 자동 테스트는 실행하지 않았다.
- [경계] 환경 변수·토큰은 설정하지 않았고 실제 worker/API/공장 작업은 시작하지 않았다. 내부 operations, 운영 allowlist/principal, relay host는 미연결이므로 MRO-02는 `in_progress`.
- [통합] PR #41 CI run `48236726110` 통과, `3ae632a94a88e7e617658386e0dcf81f9318e00d`로 develop 병합. 앱 시작점 연결이나 운영 활성화는 없고 MRO-02는 계속 `in_progress`.

### 2026-12-09 · BOT-02 prompt cancellation settlement · `aac47ee`

- [수정] Codex executor가 abort signal을 무시해도 `/codex cancel`은 signal 경합으로 원장 작업을 즉시 `cancelled` 처리한다. timeout은 계속 `executor_timeout`으로 기록한다. 실제 프로세스 종료는 주입된 executor가 abort에 응답해야 한다.
- [검증] `apps/discord`에서 `npm ci --ignore-scripts`로 lockfile 의존성을 복원한 뒤 `npm run typecheck` 종료 0. 자동 테스트는 실행하지 않았다. 설치 출력에 moderate 취약점 5개 경고가 있었고 audit fix는 실행하지 않았다.
- [경계] Codex CLI/executor 연결, 실제 프로세스, 토큰 및 AI 호출은 없다. BOT-02는 계속 `in_progress`.
- [통합] PR #40 CI `48236060406` 통과, merge `69efed82cf3c5777f5435135bacd57272ddb4ceb`. executor가 abort를 무시하면 실제 프로세스가 계속될 수 있는 한계는 유지한다.

### 2026-12-09 · F-4 persisted metadata identity check · `becfd00`

- [수정] 저장된 artifact declaration의 `artifactId`와 submission manifest의 `input.submissionId`가 SQLite lookup key와 일치하는지 조회 시 다시 확인한다. 달라지면 `contract_violation`으로 fail closed한다.
- [확인] `node --check src/ai-usage-evidence-ledger.mjs`, `node scripts/check-feature-list.mjs`, `git diff --check` 통과. 자동 테스트는 실행하지 않았다.
- [남음] declaration 수정 UI/API, 공유 response fixture, AI 사용 규정 및 실제 artifact 진실의 실환경 검수는 남아 F-4는 `in_progress`다. 실제 AI 호출·운영 활성화·grant 생성 없음.

### 2026-12-09 · BOT-02 model request timeout boundary · 작업 브랜치

- [수정] model catalog의 custom model 목록 조회와 GPT/Codex/custom model adapter에 기본 90초, 설정 범위 1~120초 제한을 둔다. `/model` 카탈로그 조회는 먼저 ephemeral defer하고 결과/timeout을 수정 응답으로 돌려 Discord 응답 기한을 지킨다. 실행마다 AbortSignal을 주입하고 timeout이면 중단 신호와 `request_timeout` 오류를 반환한다. GPT로 조용히 fallback하지 않는다. Codex job executor는 기본 15분, 최대 60분으로 제한하고 `executor_timeout` 실패를 영속한다.
- [검증/경계] PR #35 CI `48232096143` 통과 후 merge `c3b5c9695c4295b1b3410db86770763b6f146b47`; PR #36 CI `48232860854` 통과 후 Codex timeout merge `96bb2a2a97764265bba98fa6f9287e6826728275`. provider adapter·계정·토큰 및 Codex executor는 연결하지 않았다. 실제 외부 호출 없음.

### 2026-12-09 · BOT-02 Discord model/Codex output safety · 작업 브랜치

- [수정] 모델 카탈로그·응답과 Codex job/log 결과를 Discord에 보낼 때 최대 1850자로 제한한다. 모델 결과의 `@`는 zero-width separator로 무력화하고, 그 외 동적 응답은 `allowedMentions`를 끈다. 긴 응답은 surrogate pair를 보존하며 자른다.
- [검증/경계] 독립 검토에서 동적 모델 라벨 응답 한 곳의 mention 설정 누락을 찾아 보완했다. PR #34 CI `48230999214` 통과 후 merge `04fcb2f7561a923222d4199b8525d8f23ba0fd45`. 첫 CI는 mock의 `editReply(string)` 계약과 객체 호출 차이로 실패해 문자열 호출과 @ neutralization으로 고쳤다. router, executor, 계정·토큰 연결과 실제 호출은 하지 않았다.

### 2026-12-09 · BOT-01 mention claim fencing · PR #33 `e06c7fa`

- [수정] mention inbox가 120초 넘은 processing row를 재claim할 때 claim token을 교체하도록 했다. 늦게 끝난 이전 handler는 token 조건 때문에 완료 기록을 덮거나 새 claim을 해제할 수 없고, 사용자에게 중복 응답도 보내지 않는다. 기존 SQLite DB에는 nullable token column을 자동 추가한다.
- [검증/경계] 이전 callback 자체는 취소하지 않으므로 lease reclaim 뒤 두 callback이 일시 중첩될 수 있다. token은 DB 완료/해제와 Discord 응답만 fence한다; 외부 AI·Discord 실행은 하지 않았다. 동시 schema migration도 재조회 후 안전 처리한다. 독립 코드 검토와 CI `48229809694` 통과, merge `e06c7fadc01c360dae7e74e1cb3592bcc3c2204f`. BOT-01은 app entry/login/provider 연결이 남아 `in_progress`.

### 2026-12-09 · MRO-03 승인 카드 대상 식별 · 작업 브랜치

- [수정] 승인 요청·승인 대기 목록·승인 완료·결과 확인 카드에 대상 task ID와 버전을 표시하도록 했다. 마크다운 메타문자는 escape해 식별자가 카드 서식을 바꾸지 않도록 했다. factory 명령은 `대상 공장 전체`로 표시한다.
- [검토/경계] 독립 코드 검토에서 차단 이슈 없음, feature-list 정합성 및 `git diff --check` 통과. 명령 내용과 저장된 대상은 바꾸지 않고 표시에만 반영했다. 테스트·타입검사는 미실행.

### 2026-12-09 · MRO-03 Discord 결과 확인 버튼 · PR #31 `cef40d9`

- [구현] 원격 명령 승인 직후 같은 Discord 카드에 `결과 확인` 버튼을 제공한다. 버튼은 원장 command ID와 카탈로그 버전에 묶이고, 누른 사용자의 principal로 해당 명령을 다시 읽는다. 삭제·버전 불일치 명령은 거부하며 상태 갱신은 읽기 전용이다.
- [검증/경계] 독립 코드 검토 통과, CI `48227732296` 통과, merge `cef40d9f8fe6c54b021b1bf55ec9ec3de37ea813`. Discord 등록·로그인, worker·relay·AI 호출 및 토큰 설정은 하지 않았다. MRO-03은 실계정·실기기 확인과 결과 경로 연결을 위해 `in_progress`.

### 2026-12-09 · MRO-02 outbound relay response bound · 작업 브랜치

- [수정] relay 응답을 `response.text()`로 전부 버퍼링한 뒤 제한하던 부분을 스트림 단위 최대 32 KiB 읽기로 바꿨다. 한도 초과 시 스트림을 취소하고 JSON parsing을 중단한다.
- [검토] 별도 코드 리뷰에서 차단 이슈 없음. 취소 오류가 나도 크기 초과 처리는 유지하도록 보완했다. `git diff --check` 통과. 테스트·타입검사는 실행하지 않았다.
- [경계/다음] relay·worker·공장 작업은 시작하지 않았고 토큰이나 운영 설정도 사용하지 않았다. MRO-02는 실제 factory operation 모델 및 기본 비활성 runtime composition이 남아 `in_progress`.

### 2026-12-09 · MRO-02 fixed factory handler port · PR #28 `60ef254`

- [구현] `factory.status|pause`, `task.resume|stop`의 고정 handler map을 추가했다. 입력 command 이름·엄격 payload·task ID/version이 일치해야 주입된 로컬 작업 포트로 전달한다. 모든 변경 명령은 원장 command ID를 멱등 operation ID로 전달하며, 응답은 상태와 집계 수치로 제한한다.
- [경계] 실제 factory operation 구현과 handler 주입, PC worker 실행, relay token/server 설정은 연결하지 않았다. `localhost:7790`/9333 bind·공개 없음.
- [검증] 로컬 테스트/타입검사 미실행. PR #28 CI `48225017763` 통과·독립 검토 통과 후 merge commit `60ef2542650a1542346a79c1e6c8ffae6cd78d08`으로 develop 반영.
- [다음] 기존 로컬 작업 모델에 작업 포트를 붙이고 기본 비활성 worker 구동 경계를 이어간다. MRO-02는 `in_progress`.

### 2026-12-09 · MRO-01 worker lease clock consistency · PR #26 `016ccad`

- [수정] `MobileCommandWorker.processOne()`의 완료·실패 시각을 입력된 원장 시각에 실제 경과 시간만 더하도록 바꿨다. 합성 시각으로 시작한 lease를 호스트 epoch와 비교해 즉시 만료시키던 불일치를 없앴다.
- [범위] MRO-01 `apps/discord/src/services/mobile-command-ledger.ts` 한 파일. 외부 연결·worker 활성화 없음.
- [검증] 로컬 테스트/타입검사 미실행, 테스트 파일 미수정. PR #26 CI `48099888438` 통과 후 merge commit `016ccad27790ca29a8317205f92cc9ee44c69be8`으로 develop 반영.
- [다음] 남은 catalog·입구 adapter 연결을 계속 검토. MRO-01은 실제 client/API 연동이 남아 `in_progress`.

### 2026-12-09 · BOT-01 application bundle synthetic walkthrough · PR #24 `cf94506`

- [구현] `debate:transport-demo`를 low-level runtime 조립에서 실제 `DualBotDebateApplication` 사용으로 바꿨다. 합성 `/debate start` interaction을 거쳐 오너 멘션 → durable inbox → 고정된 두 agent → 역할별 outbox 발행 → 요약 응답을 흘린다. startup gate는 데모에서만 명시적으로 켜며, 전부 로컬 EventEmitter와 memory SQLite다.
- [경계] 실제 Discord client/login·명령 등록·provider/AI·파일 DB 쓰기 없음. 운영 `index.ts`는 수정하지 않았다.
- [검증] 로컬 테스트·타입검사·데모 실행은 하지 않았다. PR #24 CI `48098146145` 통과 후 merge commit `cf945067504f6cc86ab754a5941fd464d31dc310`으로 develop 반영.
- [다음] BOT-01은 계속 `in_progress`; 실제 계정/agent adapter 연결, command registry 연결, 실환경 검수는 남는다.

### 2026-12-09 · BOT-01 default-off startup gate · PR #22 `34e71a3`

- [구현] config의 `DUAL_BOT_DEBATE_ENABLED`는 정확히 `true`일 때만 활성로 읽고, `startDualBotDebateIfEnabled()`는 비활성 시 앱 factory도 호출하지 않는다.
- [경계] 기존 `index.ts`와 slash registration list는 변경하지 않았다. 기본 설정으로 로그인·listener·명령 등록·provider 호출은 발생하지 않는다. 활성 호스트 연결은 아직 없다.
- [검증] 로컬 테스트/타입검사는 실행하지 않았다. PR #22 CI `48096137143` 통과 후 merge commit `34e71a33478c550eedfa76098e59787232a2b20c`로 develop 반영.
- [다음] 실제 이설/구인윤 클라이언트·agent 공급자·운영 시작은 별도 구현/승인 대기. BOT-01은 `in_progress`.

### 2026-12-09 · BOT-01 synthetic transport demo · PR #20 `bb6b046`

- [구현] 기존 수동 토론 데모와 분리해 `npm run debate:transport-demo`를 추가했다. 가짜 Discord 이벤트를 두 봇 runtime에 전달하고, memory SQLite 인박스·토론 원장·발언 아웃박스와 역할별 가짜 발행을 통과해 오너 요약을 출력한다. 각 역할은 고정된 합성 응답만 반환한다.
- [경계] 실제 네트워크·로그인·provider/AI 호출·명령 등록·파일 DB 쓰기는 없다. 기존 앱 `index.ts` 연결은 여전히 꺼져 있다.
- [검증] 로컬 테스트/타입검사는 실행하지 않았다. CI run `48094200667`에서 `verify`, Discord typecheck/tests, progress tracker 통과를 확인했고 merge commit은 `bb6b0460cbfe0ded8005202d52617b045944eb4b`이다. 합성 데모 자체는 수동 실행하지 않았다.
- [다음] 데모 수동 실행 및 기본 비활성 startup boundary 설계를 이어간다. command registration은 별도 활성화 대기. BOT-01은 `in_progress`.

### 2026-12-08 · BOT-01 full application composition 통합 · PR #18

- [확인] 첫 CI run `48053490517`은 Discord typecheck에서 required `botUserIds` 인자 누락으로 실패했다. 수정 commit `e437f1b`를 올렸고 run `48053939236`의 verify·typecheck·test·progress tracker가 모두 통과했다. PR #18 merge commit `7cbeb4b543fbb2bdfba50c2e932483b83f71fa0e`.
- [구현] two-client/agent ID 대조, SQLite store 세 종류, owner slash adapter, mention runtime, per-role publication dispatcher를 dormant application bundle로 조립했다. 생성 시 로그인하지 않으며 `start()`만 message/interaction listener를 연결한다.
- [남음/금지] `index.ts`가 구성하지 않으며 command builder도 registration list에 추가하지 않았다. 실제 계정/login·token/provider·모델 호출·운영 활성화·휴대폰 E2E는 미실시. BOT-01은 `in_progress`.
- [다음] 구현 코어는 준비됐으며 실환경 전에는 synthetic transport로 모든 inbox→runner→outbox→owner decision을 검증하고 command registry/disabled startup 연결을 마무리한다. 운영 연결은 별도 승인 후.

### 2026-12-08 · BOT-01 application composition bundle

- [구현] One dormant bundle composes the two already-created clients, SQLite debate/inbox/publication stores, owner controller, slash adapter, injected agent runner, mention bridge, and per-role publication dispatcher. It checks client-object and bot-agent ID separation.
- [경계] Constructor/start never call `Client.login()` and command registration remains separate. `start()` only attaches message/interaction handlers. Provider execution requires the caller to inject agent adapters and start this instance. `index.ts` still does not construct it.
- [검증] feature-list/JSON/whitespace checks 통과. 첫 CI `48053490517`에서 required `botUserIds` adapter option 누락이 잡혀 수정했다. PR #18 CI rerun `48053939236`에서 verify/typecheck/test/progress tracker 통과. No instance/DB/Discord/provider calls occurred.
- [다음] CI 확인 후 app startup config boundary and real user command registration plan, keeping default disabled; actual tokens/provider require separate authorization.

### 2026-12-08 · BOT-01 publication recovery · PR #17 통합

- [확인] PR #17 CI `48052589788` 성공(verify, Discord typecheck/test, progress tracker), merge `76f7e3bca81b2714c9627788aa7a2a4ad11479f8`.
- [구현] Owner-only result lists publication states and allows a single uncertain event to be explicitly requeued with duplicate-send warning. It never sends from the button handler.

### 2026-12-08 · BOT-01 오너 승인형 uncertain 발언 재발행

- [구현] 오너만 볼 수 있는 `/debate result`에 delivered/pending/uncertain 발언 집계를 넣고, uncertain 항목마다 session ID + event ID에 묶인 재발행 버튼을 제공한다. owner controller는 session 소유권을 확인하고 outbox가 해당 session/event의 `uncertain` 상태일 때만 `pending`으로 돌린다.
- [안전성] 이전 Discord send가 실제 게시됐는지 불명확하므로 확인 화면에 중복 가능성을 경고한다. 버튼은 메시지를 직접 보내지 않고 대기열만 만든다. dispatcher는 여전히 미연결·미호출.
- [검증] PR #17 CI `48052589788`에서 앱 typecheck/test 통과.
- [다음] CI 확인 뒤 slash adapter + owner controller + outbox의 production-free composition API와 조회 권한/명령 흐름을 결합한다. live setup remains disabled.

### 2026-12-08 · BOT-01 발언 publication outbox 통합 · PR #16

- [확인] PR #16 CI `48051808114` 성공(verify, Discord typecheck/test, progress tracker), merge `c1904bc3f5dc84f65c634e4da3e2dbdc71410332`.
- [구현] 재시작 때 기존 debate turn을 outbox에 멱등 재등록하고, 역할 계정 client 발행 receipts를 기록한다. uncertain 전송은 자동 retry하지 않는다.
- [한계] dispatcher/worker는 앱에서 시작하지 않는다. 명시 owner recovery action은 이 후속 작업이다.

### 2026-12-08 · BOT-01 per-role turn publication outbox

- [구현] Agent runner가 저장된 turn을 idempotent callback으로 재제출하고 새로 기록된 turn도 outbox로 넘길 수 있다. SQLite outbox는 본문을 복제하지 않고 event/session receipt만 저장하며 역할 계정 client로 root message 답글을 보낸다.
- [안전성] 발행은 명시 호출형이다. 중복 event는 한 row로 합치고, 발행 중 프로세스가 사라지거나 Discord 응답이 불명확하면 `uncertain` terminal로 두어 자동 재전송하지 않는다. failed send의 재검토/재시도는 별도 오너 동작으로 남는다.
- [검증] PR #16 CI `48051808114`에서 typecheck/test 통과. dispatcher는 앱 진입점에 연결하거나 호출하지 않았다.
- [다음] CI에서 Discord types 검증 후 pending/uncertain 조회와 오너의 explicit retry decision, 그다음 런타임 wiring(비활성).

### 2026-12-08 · BOT-01 `/debate` adapter + owner controller 통합

- [확인] PR #13 CI `48048903293` 성공, merge `0b4bc8d9d2965ab4abad84805f5ab6231fa60f4c`; PR #14 CI `48049795807` 성공, merge `34f81b3f16c5183cc870c400a928815cd3a8008f`; PR #15 CI `48050618984` 성공, merge `330362ac36573990cf672174ca4652d99df1526b`. 세 CI 모두 verify·Discord typecheck/test·progress tracker 성공.
- [구현] mention 입력을 agent context로 넘기는 경계, owner-only session controller, `/debate start`/`result` 및 version-bound decision button adapter를 develop에 반영했다.
- [한계] slash adapter는 registration list/index에 넣지 않았다. real Discord login/token, command registration, AI/provider 호출과 mobile/device QA는 0이다. BOT-01은 계속 in_progress.

### 2026-12-08 · BOT-01 Discord debate slash adapter

- [구현] `/debate start`는 owner allowlist를 통과한 사용자만 서버 채널에 thread root를 만들고 작업 ID·주제·revision·첫 bot role로 session을 연다. `/debate result`는 해당 owner의 발언/공동 결론을 보여주고 `accept/revise/reject` 버튼을 session ID + `pendingEventId`에 묶는다.
- [경계/미완료] Adapter/builder는 앱 진입점과 registration list에 연결하지 않았고 `register-commands` 실행도 하지 않았다. 실제 Discord 게시·토큰·모델 호출은 0. 결과 버튼 action은 기존 owner controller가 DB transaction 안에서 stale version을 재검사한다.
- [검증] PR #15 CI `48050618984`에서 typecheck/test 통과.
- [다음] runtime controller composition과 per-role turn publication/outbox; 실계정 등록은 별도 승인 대기.

### 2026-12-08 · BOT-01 owner session controller · PR #14 통합

- [확인] PR #14 CI `48049795807` 성공(verify, Discord typecheck/test, progress tracker), merge `34f81b3f16c5183cc870c400a928815cd3a8008f`.
- [남음] controller는 현재 slash adapter와 아직 결합되지 않았다. owner/session/pendingEventId guard 코드가 develop에 존재한다.

### 2026-12-08 · BOT-01 owner-only debate session controller

- [구현] Owner controller가 owner allowlist를 기준으로 session start/read/decide를 감싼다. start 시 bot IDs는 controller 설정에서만 들어오고 bot IDs를 owner allowlist에서 제외한다. session 조회는 다른 owner의 ID를 `not_found`로 숨긴다.
- [안전성] decide는 Discord button/action이 받은 `pendingEventId`를 요구하고 debate DB transaction 안에서 현재 값과 비교해 stale action을 거부한다. 실제 slash command/버튼 등록과 앱 wiring은 넣지 않았다.
- [검증] PR #14 CI `48049795807`에서 verify·Discord typecheck/test 통과. 실제 토큰·login·AI/provider·외부 Discord 발행은 하지 않는다.
- [다음] CI 통과 시 owner slash interaction adapter(등록은 실행하지 않음), per-role turn publication/outbox를 진행한다.

### 2026-12-08 · BOT-01 mention 입력을 agent run으로 전달

- [구현] `DualBotDebateRunner.runUntilOwnerDecision`가 optional ownerPrompt를 받아 각 agent context에 최대 6000자까지 전달한다. 선택 가능한 `createDebateRunnerMentionProcessor`는 mention body를 해당 인자로 넘기고 완료된 토론의 마지막 양측 의견·남은 위험·오너 결정 대기를 한 응답으로 요약한다.
- [경계/한계] 실제 Discord 앱은 이 processor를 사용하지 않는다. runner가 실제 provider를 보유하고 실행될 때만 모델 호출이 일어나므로 여기서 runner를 생성·시작·호출하지 않았다. 표시 메시지는 현 단계에서 mention 수신 bot 이름으로 한 번 답하며, 각 bot role의 개별 turn 발행은 후속이다.
- [검증] 구조·JSON·feature-list·diff 검사만 수행하고 앱 typecheck/테스트는 PR CI에 맡긴다.
- [다음] PR CI 확인 후 idempotent per-turn publication/outbox 계약과 owner가 session을 여는 명령 흐름을 구현한다. real AI/token/login remains disabled.

### 2026-12-08 · BOT-01 durable mention runtime + session resolver 통합

- [확인] PR #10 CI `48046052467` 성공, merge `4c203caf5ceb9f08f30f6319cf3c20863e371e6e`; PR #11 CI `48046815627` 성공, merge `e2e03df2204040fbefd939efe4e499237db46c7c`. 두 run 모두 Career On verify, Discord typecheck/test, progress tracker 성공.
- [구현] 주입식 durable inbox + 두 Discord client bridge composition 및 정확히 하나인 active guild/channel/root session resolver를 통합했다. `start()` 전에는 listener가 없으며 기본 resolver는 모호한 세션을 거부한다.
- [한계/금지] 앱 `index.ts`에서 composition factory를 호출하지 않으며 client login, 실토큰, command registration, 실제 GPT/Codex/provider 연결, 휴대폰/실기기 검수는 안 했다. BOT-01은 `in_progress`다.
- [다음] owner가 토론 session을 만드는 interaction과 injected processor의 경계, 역할별 turn publication 계약을 추가하고 합성 transport로 검증한다. 그다음 실계정·실환경 활성화는 별도 승인 대기.

### 2026-12-08 · BOT-01 활성 토론 session binding resolver

- [구현] DebateStore에 활성 session의 guild·channel·root message 조회를 추가했다. SQLite는 저장 payload의 세 key를 bound parameter로 비교하고, in-memory store도 동일 조건으로 조회한다. runtime composition에서 custom resolver가 없으면 이를 이용한다.
- [보안 경계] resolver가 일치하는 활성 session을 정확히 하나 찾을 때만 binding을 내준다. guild 누락, session 0개/복수는 거부해 오래된 root나 모호한 thread가 토론에 연결되지 않도록 한다. inbox가 task/revision/next actor까지 다시 확인한다.
- [검증] PR #11 CI `48046815627`에서 앱 typecheck·tests와 전체 verify 통과.
- [다음] CI 확인 후 mention callback이 외부 provider 없이도 event를 받아 turn 원장에 기록하는 경계와 owner 시작/승인 interaction을 만든다. 실제 AI/provider·Discord token/login은 계속 금지.

### 2026-12-08 · BOT-01 durable mention runtime composition

- [구현] `createDualBotDebateRuntime`가 전달받은 두 distinct Discord client, debate/inbox store, binding resolver, injected processor를 durable mention inbox와 Discord bridge로 묶는다. 생성 시 listener를 붙이지 않고 `start()` 호출 때만 연결하며 반복 start/stop은 멱등이다. 실제 앱 시작 경로에는 연결하지 않았다.
- [경계] 두 client 객체가 같으면 실패한다. 토큰·로그인·명령 등록·provider/AI 호출·DB 경로 생성은 이 composition 계층에서 하지 않는다. 저장소와 callback 소유권은 호출자에게 남긴다.
- [검증] PR #10 CI `48046052467`에서 앱 typecheck·tests와 전체 verify 통과.
- [다음] session binding resolver는 후속 작업으로 구현했다. PR CI에서 두 단계 변경을 검증하고, 별도 opt-in startup/config와 injected turn handler를 진행한다.

### 2026-12-08 · MRO-03/BOT-01 Career On·Jebris 반영

- [확인] Career On PR #8 (`48043763908` CI success)와 Jebris PR #1 (`48043810006` CI success)이 모두 squash merge되었다. Career On develop merge commit은 `b6976cbb5ca692b623108d2a09fbe531f69d3fcf`, Jebris develop merge commit은 `4b19a8905fe7f8b258c439dd352c6c6aed215dab`이다. Career On 선행 scope가 먼저 반영된 뒤 Jebris 읽기 명령을 병합했다.
- [구현 상태] 모바일 명령 parity와 Jebris `company.status`/`opportunity.search`, 영속 mention inbox 및 Discord bridge adapter가 통합됐다. Mention inbox는 callback 주입형으로 유지되어 실제 Discord 계정과 모델 provider에는 연결하지 않았다.
- [남음/금지] MRO-03/BOT-01은 계속 `in_progress`: 두 계정 실환경 연결, 토큰·등록, provider callback, 실기기 검수는 미완료. 실제 AI/Codex 호출과 운영 활성화는 0. Jebris의 기존 미커밋 contract fixture 3개는 건드리지 않았다.
- [다음] runtime composition은 후속 작업으로 구현을 시작했다. 합성 event 통합 검증과 실제 로그인·토큰·provider 연결은 미완료다.

### 2026-12-08 · MRO-03 모바일 계약 parity + BOT-01 영속 멘션 inbox · Career On/Jebris 로컬 검증

- [구현] Career On 모바일 ledger coverage를 공통 catalog 8개 이름과 정확히 대조하고 모든 선택 입력·타입 오류를 샘플 검증한다. Jebris owner principal에는 `company.status`/`opportunity.search` 읽기 scopes만 추가했으며 `command:approve`는 없다. Jebris는 빈 payload로 두 읽기 명령을 공통 원장에 제출하고, 기존 gateway는 집계 현황 및 최대 5개 공개 공고 요약만 제공한다. 멤버 ID는 payload에 넣지 않는다.
- [토론 경계] SQLite mention inbox가 session/task/revision/root/guild/channel/actor/recipient를 확인하고 Discord event ID를 중복 제거한다. 처리 실패는 claim을 풀어 재시도하고 120초 넘은 processing claim을 회수한다. 완료된 중복 메시지는 재전송하지 않는 at-most-once 응답 정책이다. 모델/Discord client는 주입 경계로 유지한다.
- [검증] Career On Discord 집중 22/22 및 typecheck; Jebris 전체 96소스 컴파일·49/49 테스트 클래스. Jebris의 세 미커밋 contract fixture는 이번 변경에서 수정·stage하지 않았다.
- [남음/금지] MRO-03/BOT-01은 `in_progress`. 실제 봇 계정·토큰·Discord 등록, 실제 모델/AI/Codex 호출, worker/proxy/운영 활성화는 없고 실제 기기 검수와 runtime composition 연결도 남아 있다. 두 변경은 후속 기록에서 PR #8과 #1로 병합되었다.

### 2026-12-08 · MRO-03 포털·CLI·MCP 공통 모바일 입구 · Career On 작업 브랜치

- [구현] 포털에 창업자 인증 뒤 별도 서버 자격 증명으로 공통 entry 요청/상태 확인 UI를 추가했다. 브라우저로 토큰을 보내지 않고 명령 allowlist, JSON 객체, 재사용 idempotency key를 적용한다. CLI와 MCP도 각각 별도 opt-in·별도 bearer로 동일 `/v1/mobile/entry`·status 경로만 호출한다. 기존 CLI/MCP GET-only client는 그대로 유지했고 MCP 요청 도구는 owner 확인 대기 원장에만 접수한다.
- [경계] 공유 entry client는 `src/` zero-dependency 규칙 안에 둔다. CLI/MCP adapter 명령은 domain catalog 밖의 명시적 transport utility로 제한하고, 넘기는 실제 명령 이름/입력 검증은 기존 모바일 API/catalog가 담당한다. 모든 새 ingress token은 비어 있고 모든 adapter 기본 비활성이다.
- [검증] 루트 `npm run verify` 성공: 구문·코어 경계·architecture 검사, 39개 command catalog parity, core 전체 테스트, mobile client, MCP, CLI, browser extension을 통과했다. Discord 모바일 집중 회귀 21/21·typecheck, CLI 35/35, MCP 26/26, Chromium 포털 흐름과 mobile entry 결합 검수, portal/client 13개 테스트도 통과했다. 브라우저/API는 합성 토큰·localhost/fake transport만 사용.
- [검증/남음] PR #7 CI run `48032959586` success(verify, Discord typecheck/test, progress tracker). MRO-03은 `in_progress`. 두 실제 Discord 계정과 포털/제브리스/CLI/MCP 실환경 설정, 실제 토큰·owner ID·worker/proxy 활성화, 실제 휴대폰 검수는 남았다. AI/model 호출·Codex 실행·운영 활성화·외부 효과·merge/deploy는 0.

### 2026-12-08 · MRO-03 Jebris 공통 모바일 입구 · `jebris:6aa2005`

- Discord mobile API에 `POST /v1/mobile/entry`를 연결하고 source를 bearer principal에서만 결정하게 했다. Jebris token은 별도 owner approval 경로 및 최소 scope가 필요하며 `command:approve`는 받지 않는다. API 재시도는 동일 owner subject와 idempotency key로 하나의 원장 항목을 재사용한다.
- Jebris에 disabled-by-default HTTPS client와 member allowlist 기반 규칙 라우터를 연결했다. 공장 상태/정지, 팀 업무 목록, 검수 결과, 버전 지정 작업 재개/중지, 요청 상태 조회를 지원하며 승인 효과는 Discord/portal에서 확인하도록 안내한다. 외부 입력, 대화 기록, 개인 일정 전송 및 AI 호출 없음. 새로운 라이브러리는 추가하지 않았다.
- 검증: Discord typecheck 0, 406/406 tests; `program:check` 123; catalog 39 parity. Jebris full compile 96 source, 49/49 tests를 공유 contracts 지정/standalone 두 모드에서 통과했고 CI run `48026846117`도 성공. pinned standalone projection 18개 명령/input schema의 shared-source drift 검사 포함. 합성 API는 127.0.0.1 임시 서버, Java client transport는 주입 fake.
- 남음: W-3/mobile catalog 전체 payload parity, `opportunity.search` contract mismatch, portal/CLI/MCP adapters, external owner/token/proxy setup, live/phone testing. 계속 기본 비활성이고 MRO-03=in_progress. Jebris commit `6aa2005` PR #1, Career On commit `05c03e8` PR #7; 둘 다 open. merge/deploy 없음. 다음은 공통 entry를 portal/CLI/MCP에서 호출하는 일이다.

### 2026-12-08 · MRO/BOT 로컬 기반 구현 · `career-on-CONTEST-AUTO-14`

- [구현] 공모전 포털 액션 버튼 문구를 기획 시작/개발 시작으로 바꾸고, 응답에서 생성 task ID 또는 pending intent ID를 표시한다. 기존 proposal.decide 계약을 유지한다.
- [구현] 두 봇 토론 상태 엔진: 이설·구인윤 Discord ID 분리, 발언 차례, 작업/길드/채널/기획 revision/루트 답글/발행 event ID 검증, 중복 이벤트 멱등, 반복 주장·회차 상한, 공동 보고서와 창업자 승인 대기, 수정 재개. SQLite 저장은 `BEGIN IMMEDIATE`로 직렬화한다. 독립 agent adapter port와 local role-entry CLI demo 포함.
- [구현] 공통 명령 카탈로그에 `factory.status`, `factory.pause`, `task.resume`, `task.stop`, `review.results` 계획 항목을 추가해 surfaces를 재생성했다. Discord mobile command ledger는 기존 catalog scope/confirmation을 테스트로 대조하고, 다중 입구 멱등 키·오너 승인·명령 만료·target version·worker lease/재배차·heartbeat를 합성 SQLite로 검증한다. 로컬 worker는 허용 handler만 호출하고 실행 직전 최신 작업 버전을 다시 읽어 stale 작업은 차단한다.
- [검증] `apps/discord`에서 `npm run typecheck` 종료0, `npm test` 353/353, 토론+원격 ledger 집중 검사 16/16. 백엔드 `npm run verify` 종료0: 본체 1184/1171 pass/0 fail/13 skip, MCP24/24, CLI34/34, browser-extension34/34. `node scripts/check-command-catalog.mjs` 종료0, 39개 명령/surfaces parity. 로컬 CLI 시뮬레이션 제안→반박→수정→검토→승인 완료. 실제 모델·Discord·네트워크·Codex 호출은 0.
- [한계] Discord slash/message handler, 두 실계정 등록, OpenAI/GPT API와 Codex 실행 어댑터, `/v1` 원격 ledger endpoint, PC 인증 outbound relay, Discord/Jebris/portal/CLI/MCP 연결, 모바일 UI/E2E는 미완. 계획 명령은 카탈로그에서 `planned`로 유지한다. localhost:7790·9333 공개/운영 활성화 없음.
- [기록] 창업자 핵심 기준 MRO-001~012와 기능 MRO-01~03/BOT-01~02를 문서에 추가했다. MRO-01과 BOT-01은 부분 구현으로 `in_progress`, 나머지는 `todo`. 로컬 후보를 PR #7에 연속 push했으며 merge/deploy하지 않았다. 현재 HEAD `f349ca5`.
- [다음] 실제 환경 없이 가능한 후속 코드: queue API projection과 shared contract fixture, `/회의`·`/공장`·`/작업` Discord adapters, fake transport 기반 outbound worker protocol, mobile card/action version envelope, fake GPT provider adapter/model override/Codex executor allowlist. 각 단계 테스트 후 소규모 커밋으로 이어간다.

---

### 2026-12-05 · W-2 승인 통합 / PS-M4·M5 집계 승인

- 창업자가W-2후보446f54c·M4/M5집계b39cae0 develop push를명시승인했다. W-2는승인메타만더한c6a34b0으로develop push·기준ff-only동기화. W-2done은로컬코드/합성수용범위, founderConfirmed2026-12-05. CI47499847957 completed/success를직접확인했다.
- M4/M5 evidence.founderConfirmed=2026-12-05를기록했다. blocked는실규정/실제공개·제출/URL이력/배포금지·실제독해/개방결정대기때문이며,집계push승인이이를해소하지않는다. 실제게시·제출·배포·운영연결·token/설정/principal/actorgrant·학교서버/학생공개0·금지유지.
- 최신develop에rebase하며충돌은진행기록2곳만정리하고W-2와M4/M5의승인/검증/대기기록을모두보존했다. 제품코드/계약/lock변경0·집계3문서뿐. 공개경계/독립문서검토·전체재검증후단일승인집계커밋push·기준ff-only·CI확인결과를Studio재개기록에도남긴다.
- Documents상위lock은사용자지시대로그대로두고접근/수정/복원하지않는다. 모든npm실행전Get-Location의절대경로와npm prefix가해당projectroot인지확인한다. Studio원본/기존backup/upstream·개인runtime/Studio원격은변경하지않는다.
- [승인후 재검증] 최신develop(c6a34b0) 위 전체verify종료0:1162/1149통과/실패0/skip13·MCP24/CLI34. feature-list118/diff0·독립승인메타/rebase문서Important0·개인PR/credential/private본문패턴0·제품/계약/lock변경0·집계3문서. 로그TEMP/ps-m4-m5-approved-verify.log. 승인후단일집계커밋push·기준동기화하고CI관측결과는Studio재개기록에남긴다.


### 2026-12-05 · PS-M4 게이트·PS-M5 로컬 검증 / 창업자 실검수 대기

- [인계] Studio에서 M4/M5 PROGRESS를먼저만들고기능별작은커밋/현재단계갱신을유지해로컬main d1e5ebe로ff-only인계했다. M4구현631192b/인계844cd1a, M5제품27e897d/문서seal9e179f9. Studio원격0·보호원본/기존backup/upstream/개인runtime보존. 공개저장소에는Studio코드/DB/manifest/원본/개인프로젝트명/PR링크/경험내용을복사하지않고집계3문서만남긴다.
- [M4 범위] 정확snapshot/대상/가시성로컬승인의사·내용변경무효·DRAFT PDF/정적HTML/문항body-only text·관련block/근거검수·이력복원사본/로컬철회. 실제게시/제출/외부배포는422차단만,실행0. M4=7PASS/3REVIEW/1BLOCKED이며실제공고전체정책/공개snapshot·제출/URL이력·배포금지때문에전체milestone blocked. 승인게이트검증을실제공개권한/실제제출검수로승격하지않는다.
- [M5 범위] 네폭390/768/1024/1440핵심편집/검수·Puck모바일메뉴재사용·본문skip/focus/모션·범위한정본문대비15.01:1·권한/입력·hash/version/전체파생DB새파일복원·기존네트워크/재시작복구. M5=7PASS/1REVIEW,실제외부독해0/학생·다중사용자개방결정대기로blocked. 전체55조건47PASS/6REVIEW/2BLOCKED/0NOT_RUN. fullWCAG/모든기기/실운영장애복구인증은아니다.
- [최신 검증] Studio제품27e897d 최종2 build→test→drag→M4browser→M5browser→실규모성능→hash/복원종료0:core72/72·backup7·M1browser8·M2browser11·M3browser7·smoke7·M4browser9·M5browser6. 합성PDF4page A4/한글선택text/임베딩font/각page DRAFT·문항본문정확비교. 보호/backup1864 SHA256일치·60/12/47/13/85·공개0. 독립Important1(sidecar검사)보완후0/직접집중4/4·최종문서Important0. 로그TEMP/ps-m5-final2-*.log·ps-m4-final2-*.log.
- [관측/실패] 현재장비의실제자료규모60/12에서검색50표본median0.45/p950.69ms·편집피드백62.72ms/저장382.57ms·60blockPDF761.60ms. 단일로컬관측이며성능향상/보장주장0. 기존포커스타이머경합을실제Tab RED→GREEN으로보완했고초기검증실패도보존했다. 별도dependency명령의작업위치오류로범위밖lock메타갱신가능성/이전내용미대조를사용자에게고지하고Studio기록에남겼다. 보호대상쓰기는0이며이부수효과를숨기지않는다. 새dependencyversion변경0·Nodefloor22.16/lock이름·engine메타만·Studioaudit0.
- [승인/재개] W-2 446f54c는별도privacy push확인대기이며아직develop에없다. 이M4/M5집계후보도risk최종확인전미push·founderConfirmed미기입. 상태blocked는실제검수/결정대기일뿐로컬코드개발을되풀이하지않는다. M2 in_progress/Figma입력대기는그대로이며중복owns검사를약화하지않았다. 실제token/설정/운영연결/principal/actorgrant·AI/PR쓰기/학교서버/학생공개/게시·제출·외부배포/Studio원격0·계속금지. 승인후정확후보만재검증/통합하고actualreader/실공고·공개권한은창업자입력대기로남긴다.
- [집계 후보 검증] 구인윤 npm.cmd run verify 종료0:본체1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff0·독립집계문서Important0·추가줄개인PR/credential/private본문패턴0. delta집계3문서뿐이며제품/계약/package/lock변경0,기존설치5moderate는수정하지않음. 로그TEMP/ps-m4-m5-careeron-verify.log.

### 2026-12-05 · W-2 develop push 승인 · 후보446f54c

- 창업자가 W-2 후보446f54c와 별도 M4/M5 집계b39cae0의 develop push를 명시승인했다. W-2 evidence.founderConfirmed=2026-12-05·done(코드/합성 로컬진입 수용) 기록. 원본후보archive보존, 제품변경0·실제토큰/설정/운영연결/게시·제출·배포권한확대0.
- Documents 상위 lock은 사용자의 지시에 따라 그대로 두고 읽기/복원/수정하지 않는다. 향후 npm 명령은 현재절대경로/Get-Location 및 npm prefix가 해당 프로젝트 루트와 일치하는지 확인한 후에만 실행한다. 이 절차는 실제운영설정을 바꾸지 않는다.
- 승인후재검증/독립문서확인→단일승인커밋push→기준ff-only·CI확인. M4/M5집계는 W-2 통합 후 최신develop에rebase하며 기존기록/금지/대기상태를보존한다. Studio원격/원본·backup·upstream은변경하지않는다.
- [승인후검증] 전체verify 종료0:1162/1149통과/실패0/skip13·MCP24/CLI34, feature-list118/diff0·독립승인문서Important0. 로그TEMP/w2-approved-verify.log. 제품/설정변경0이며승인후단일커밋으로push한다.


### 2026-12-05 · W-2 로컬 후보 / PS-I5 승인 CI 완료

- [PS-I5 통합] 구인윤d3486ea·제브리스ff19038 develop push/기준ff-only 완료. founderConfirmed2026-12-05·기본disabled·배치미확인/in_progress. 구인윤CI47495195540success를직접확인. 실제토큰/설정/운영연결금지는유지한다.
- [W-2] 창립자포털의로컬Studio별도탭메뉴. 정확한127.0.0.1:port 루트만, 주소메모리/로그아웃초기화,noopener/noreferrer/no-referrer. token/데이터proxy/postMessage/자동실행/자동점검0. Studio자체same-origin세션. 실제브라우저에서발견한루트탐색403은사용자클릭정적첫화면에만한정해보완했고API/세션/Origin/Host검사는유지한다.
- [검증] 구인윤verify1162/1149통과/실패0/skip13·MCP24·CLI34, 단위2 RED→GREEN. Studio새순차build→test→drag→실제포털/Studio합성browser6→hash/복원종료0: core62/62·backup7·M1browser8·M2browser11·M3browser7·smoke7·원본/backup1864/hash일치·60/12/47/13/85·공개0. 보안집중HTTP2·독립코드/수정검토Important0. 로그TEMP/w2-final-*.log·w2-careeron-verify.log. 초기harness실패/루트거부는Studio재개기록에보존.
- [경계/재개] Studio W-2 PROGRESS먼저/단계별커밋. 개인프로젝트명/PR링크/경험내용/Studio코드/DB/manifest는공개저장소에복사하지않고집계만남긴다. W-2 in_progress·privacy/develop push 최종확인대기·founderConfirmed미기입. 실제token/설정/principal/actorgrant/운영연결·AI/PR쓰기/게시/제출/외부배포·원본/backup/upstream·Studio원격0. 다음M4는승인게이트까지만,그다음M5. 각Studio PROGRESS/작은커밋유지.


### 2026-12-05 · PS-I5 privacy 후보 승인

- 창업자가 제브리스08b8f9c·구인윤집계a3761c2의 develop push를 명시승인했다. evidence.founderConfirmed=2026-12-05 기록. 후보 archive 보존 후 승인메타만 추가, 재검증/독립검토 후 push한다.
- 기본 비활성·실제 token/설정/운영연결/principal/actorgrant 금지는 유지한다. 운영배치 미확인으로 PS-I5 in_progress. W-2 → PS-M4(승인 게이트만) → PS-M5를 Studio PROGRESS/작은 단계별커밋으로 이어간다. 실제 게시·제출·외부배포/Studio원격/원본·backup·upstream 수정0 유지.
- [승인후 재검증/통합] 제브리스46 classes/실패0·Servlet94·배포가드30/30 종료0, ff19038 develop push·기준ff-only 동기화. 구인윤 전체verify1160/1147통과/실패0/skip13·MCP24·CLI34 종료0. 독립 승인문서 Important0, 제품변경0. 로그 TEMP/ps-i5-approved-{careeron,jebris}-verify.log. 실제 토큰/설정/운영 연결은 계속금지.


### 2026-12-05 · PS-M3 승인 push 완료 / PS-I5 로컬 후보 · 08b8f9c

- [승인 통합] 창업자가 개인자료 미포함을 확인한 집계 f7f7855를 develop push/기준 ff-only 동기화했고 CI47493194883 completed/success를 직접 확인했다. 기존 집계3문서만, Studio 코드/DB/원본/개인 프로젝트명/PR 링크/경험내용 복사0.
- [PS-I5] 별도 Studio manifest/공유 catalog 검사·기본 disabled·정확한 loopback127.0.0.1 HTTP·별도 명시 회원/Studio scoped token·redirect금지/3초/64KiB. 기존 검색/비공개 빈 draft/preview 계약 재사용. 내용과 기업별 패키지 편집은 Studio에서 한다. 응답은 건수/상태뿐이며 본문/URL/서버오류를 버린다. AI/대화저장/외부 음성 전에 규칙 라우팅, 생성 전 세션 확인·결과 불명은 같은 멱등키 명시 재확인만 제공한다.
- [검증] 제브리스46 classes/실패0·Servlet94소스 컴파일·배포가드30/30·집중59·실제 합성 HTTP search/redirect/body-limit. 독립 Important1(공유 입력 경계) 수정 후0. Studio 새 순차 build→test→drag→실제 Java/Studio 합성SQLite7검사→원본hash/복원 종료0: core61/61·backup7·M1browser8·M2browser11·M3browser7·smoke7·원본/기존backup1864 일치·60/12/47/13/85·공개0. 새 패키지/lock변경0·audit0. 로그 TEMP/ps-i5-jebris-{baseline,test1,test2}.log·ps-i5-studio-{build,test,drag,roundtrip,private}.log.
- [인계/제한] Studio PROGRESS 먼저/작은 단계별 커밋을 로컬main1cf5a58로 ff-only 인계했다. 제브리스 체크포인트 archive 후 단일후보08b8f9c. 학교서버↔개인PC 배치/실제연결 미확인·catalog planned·PS-I5 in_progress. privacy/develop push 창업자 확인 대기, founderConfirmed 미기입. 원본/백업/upstream/개인runtime·실제token/principal/actorgrant/운영설정·AI/PR쓰기/게시·제출/외부배포/Studio원격 변경0.
- [재개] 창업자 지정 W-2 → PS-M4(승인 게이트까지만) → PS-M5. 각각 Studio PROGRESS를 먼저 커밋한다. 현재 제브리스/구인윤 후보2개이며 대기 포함 브랜치 제한을 지킨다. 승인 후에만 push/통합하고 다음 작업 브랜치를 만든다. 실제 운영 배치는 별도 결정이며 이 후보 승인으로 활성화하지 않는다.
- [집계 후보 최종검사] 구인윤 npm.cmd run verify 종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff0·독립 집계문서 Important0·추가줄 개인PR/credential/합성private본문 패턴0. delta는집계3문서뿐이며제품/계약/package/lock변경0. 로그 TEMP/ps-i5-careeron-verify.log. 설치기존5moderate는수정하지않았다.


### 2026-12-05 · PS-M3 로컬 수용 검증 · Studio b4e6e5c

- [구현/범위] 기존I3공고사본·owner/records/history/workspace·claim을재사용해불변공고버전/원문앵커·직무적용확인·자격근거/조건범위·공식/추론/미확인·제한된어휘매칭/미완료계획·기업별독립패키지/문항·비공개동결/새공고차이를구현했다. AI/외부제출/개인기여자동검증없음. 공개저장소에는Studio코드/원본/개인프로젝트명/PR링크/경험내용/DB/manifest를복사하지않고집계만남긴다.
- [최신 검증] 제품b4e6e5c에서Studio build→test→drag→실제공개참조→기존양쪽연동→원본hash/복원순차종료0:core61/61·backup7·M1browser8·M2browser11·M3browser7·smoke7·실제공개참조4·기존연동4. 보호1864/기존backup1864 SHA256일치·60/12/47/13/85·공개0. 최신독립코드/문서22/22·Important0(첨부순서회귀포함). 로그TEMP/ps-m3-final3-{build,test,drag,reference,roundtrip,private}.log.
- [판정] PS-M3의JOB8은실제마감공개공고+합성개인자료기능수용범위PASS·done. DOC-09는실제명시공백/문자제한을적용하고미명시줄바꿈/바이트를REVIEW로남기는수용범위PASS. 실제개인적격/의미적기여/현접수/지원서제출/기관계수기대조완료는아니다. 전체55조건33PASS/2REVIEW/1BLOCKED/19NOT_RUN.
- [M2/창업자 대기] TPL-01~03실제Figma양식/토큰입력대기·M2in_progress유지(12PASS/2REVIEW/1BLOCKED). 테스트async조건조기종료를수정해M2/M3를새로검증했고이결과가이전M2비동기대기주장보다우선한다. 실제데이터유실없음. 승인M2집계42f5eae·CI47488243516success,메타05f4f8a·CI47488734629success/기준동기화완료.
- [금지/인계] 원본/기존backup/upstream/개인runtime·실제principal발급/actorgrant설정/토큰/운영활성화·AI/PR쓰기/게시/제출/Figma원본쓰기/Studio원격변경0·계속금지. Studio docs/PS-M3-PROGRESS.md에작은커밋/재개·실제수용범위를기록했다. 새M3집계후보는로컬만,이번M2승인으로push하지않는다. 다음마일스톤은시작하지않는다.

- [집계 후보 검증] 구인윤 작업worktree에서 npm.cmd run verify 최종종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118·diff종료0·독립코드/문서22/22/Important0·공개delta집계3파일만확인. 제품/계약/테스트변경0·개인PRURL/credential/원본내용패턴0. 로그TEMP/ps-m3-careeron-final-verify.log. 설치기존5moderate·package/lock변경0.
- [검증 한계 기록] 첫구인윤전체실행에서기존합성이벤트테스트1건이개인정보가드에거부됐다. 동일파일집중11/11·최종전체재실행은통과했다. 생성UUID형합성ID에서도전화패턴오탐가능경로를별도합성값으로확인했으며보호규칙/제품/테스트를완화·변경하지않았다. 실패로그TEMP/ps-m3-careeron-verify.log·집중ps-m3-careeron-events-recheck.log보존,기존ID/가드안정화는별도후속제안으로남긴다.

### 2026-12-05 · PS-M2 집계 승인 통합·CI 완료 · 42f5eae

- [승인/개인자료 검사] 창업자가42f5eae집계기록의개인자료미포함확인후develop push를명시승인했다. 추가delta3집계문서만·개인PRURL/credential/원본내용패턴0·Studio코드/DB/manifest복사0. 후보는기존독립문서Important0확인본이며제품코드변경0이다.
- [검증/통합] 승인후 npm.cmd run verify종료0:1160/1147통과/실패0/skip13·MCP24·CLI34. feature-list118·diff종료0. 최신origin재확인/rebase무변경후42f5eae를develop push·기준ff-only동기화했고CI47488243516success를직접확인했다. 승인원본archive보존.
- [창업자 대기/다음] TPL-01~03실제Figma양식/토큰대기·DOC-09는PS-M3실제공고정책으로해결,PS-M2in_progress유지. PS-M3개발은새재개기록과작은커밋으로진행하되이push승인을새후보에확장하지않는다. 실제principal발급/actorgrant설정/운영활성화·Studio원격·AI/실제토큰·PR쓰기/게시·제출은계속금지다.

### 2026-12-05 · PS-M2 내부 편집기 로컬 검증 · Studio83a6226
- core49/49·backup7·M1browser8·M2browser11·smoke7·순차build/test/drag/hash복원 종료0. 보호1864/backup1864일치, 공개승인0·실제Figma/AI호출0·Studio원격0. 독립집중25/25·Important0.
- M2=11PASS(내부/합성)/3REVIEW/1BLOCKED, in_progress 유지. 실제 Figma 파일/권한/캐시/시각매핑과 공고 텍스트 정책은 미검증. 코드/개인 데이터는 Studio에만 두며 집계 문서만 로컬 후보로 기록한다.
- 실제Studio principal 발급·actor grant 설정·운영활성화 금지 유지. 원본/기존backup/upstream은 보존하며 구인윤 새 develop push 승인은 추정하지 않는다.


### 2026-12-05 · PS-I2~I4 승인 통합·CI 완료 · e828ce4

- [통합] 승인원본3719ec5에서제품코드변경없이확인일/완료/금지/재검증문서만더해e828ce4를origin/develop push·기준ff-only동기화했다. I2~I4done·founderConfirmed2026-12-05·CI47462603635success(verify·Discord typecheck/test·프로그램검사). source/검증/통합tip은refs/archive/codex/2026-12-05에보존했다.
- [경계/인계] 실제Studioprincipal발급·actorgrant실제설정·운영활성화는계속금지다. 실제token/grant/개인runtime·원본/백업/upstream·AI/PR쓰기·게시/제출·Studio원격변경0. 공개기록은코드/계약/합성검사/집계뿐이며개인자료는Studio에만둔다. Studio PS-I-PROGRESS에CI/재개결과를기록한다. 후속기능/운영연결에는착수하지않는다.

### 2026-12-05 · PS-I2~I4 privacy 최종 확인·develop push 승인 · 후보3719ec5

- [승인] 창업자가3719ec5 묶음의privacy확인과develop push를명시승인했다. 실제clock으로KST2026-12-05확인, I2~I4 done·evidence.founderConfirmed=2026-12-05를기록했다. 제품코드/수용범위변경0이며원본후보는refs/archive/codex/2026-12-05/PS-I2-I4-approved-source에보존했다.
- [금지 유지] Studio principal 실제발급·actor grant 실제설정·운영활성화는계속금지다. connector기본disabled·실제토큰/실제grant파일/AI/PR쓰기/게시·제출/Studio원격0. 원본/백업/upstream과개인runtime을변경하지않는다. 구인윤에는코드·계약·합성fixture·집계만, 개인프로젝트명/PR링크/경험내용/Studio코드/DB/manifest는보내지않는다.
- [승인후 재검증] npm.cmd run verify종료0:1160/1147통과/실패0/skip13·MCP24/24·CLI34/34, feature-list118항목·diff검사종료0. 독립승인문서검토Important이상0. Studio읽기전용원본보존1864/backup1864일치, 승인후제품코드변경0. 로그TEMP/ps-i-approved-verify.log. 추가줄credential/개인PRURL패턴0·개인Studio파일0.
- [범위/진행] done은코드·합성수용이며실제기여/판단/성과/AI비율/공개권한미확인은유지한다. 승인후전체verify·프로그램/diff·독립문서검토후단일승인커밋으로push·기준ff-only·CI확인한다. 새로운운영연결/후속기능은시작하지않는다.

### 2026-12-05 · PS-I2~I4 로컬 수용 후보 · 코드9ce7a93 / Studio a2fa509

- [구현] I2 Studio principal의 portfolio:read와 기존프로젝트/actor grant로 활동출처·digest·AI선언을private/unreviewed로내보내고Studio에가져온다. 원장에없는성과·AI비율을생성하지않고actor귀속없는native artifact는합산하지않는다. I3 기존목록kind/since/query-boundcursor·공식source/revision/digest·MCP/CLI목록과Studio불변공고사본을연결했다. I4 기존완료transaction+work_outbox로scoped project.completed1회·Studio draft/unknown/private후보만생성한다.
- [검증] npm.cmd run verify종료0:본체1160/1147통과/실패0/skip13·MCP24/24·CLI34/34. Studio새순차build→test→drag→양쪽합성roundtrip→hash/복원모두종료0:core30/30·backup7·M1browser8·smoke7·실제양쪽합성HTTP/browser/SQLite재시작4. 보호원본/기존백업1864/1864 SHA256일치·집계60/12/47/13/85·공개승인0유지. 로그TEMP/ps-i-careeron-finalverify.log·ps-i-final2-*.log.
- [리뷰] 독립Important2(키순서에따른충돌·header멱등키무시)를RED재현후canonicaldigest·요청receipt/nestedtransaction으로보완했다. URL안전sourceId통일, 타owner/actor·중간충돌rollback·cursor보존·필수계약·private/unknown검사. 옛페이지cursor회귀추가RED→GREEN후최종독립Important이상0·별도Studio12/12·구인윤5/5·양쪽diff종료0. 공유schema8개는양쪽byte일치다. 기존M0/M1수용13PASS/나머지42NOT_RUN 유지.
- [경계] 실제토큰발급/연결·운영grant/env·개인런타임접근·원격활성화·AI·실제grant파일·PR쓰기·외부게시/발송0. connector기본disabled·주입형loopbackGET·redirect금지·10초/1MiB. 개인project명/PR링크/경험내용/Studio코드/DB/manifest는구인윤에복사하지않았다. 실제기여·판단·수치·AI비율·공개권한미확인은그대로다. 구인윤에는합성fixture·코드·계약·집계만둔다.
- [최종 확인 대기] I2privacy를포함한양쪽묶음은코드/검수/문서후보만고정했고아직push하지않았다. I2~I4=in_progress·founderConfirmed미기록. Studio재개기록docs/PS-I-PROGRESS.md를작은단계마다같은커밋에갱신했다. 독립문서검토/프로그램검사후정확SHA로최종통합확인을받는다. 승인후done/확인일·단일커밋develop push·CI/기준동기화. 실제운영연결은별도승인이다.

### 2026-12-04 · PS-M1 승인 통합·CI 완료 · 5ce35c3

- [통합] 승인원본cb82370에서 제품코드 변경 없이 승인일/완료상태/집계기록 경계를 더해 5ce35c3을 origin/develop push·기준 ff-only 동기화했다. PS-M1 done·evidence.founderConfirmed=2026-12-04, CI47352498116 success(본체 verify·Discord typecheck/test·프로그램 검사). 검증/승인원본/통합 tip은 refs/archive/codex/2026-12-04에 보존했다.
- [경계] 구인윤에는 앞으로도 Studio 집계 수치/검증 메타데이터만 기록하며 개인 프로젝트명·PR 링크·경험 내용은 넣지 않는다. 판단·성과수치·AI비율 unknown 유지. Studio 원격·원본/백업/upstream·실제토큰·실제AI·운영활성화·PR쓰기·게시/제출 변경0이다. Studio 소스/DB/manifest를 공개 저장소로 복사하지 않았다.
- [인계] Studio 로컬 진행 기록에 결과를 남기고, 개인 데이터가 있는 개발 worktree/runtime은 삭제하지 않고 보존한다. 프로그램 문서 worktree는 clean·ignored 의존성만 확인해 일반 Git 명령으로 정리한다. 이 추가 변경은 CI 성공 메타데이터뿐이며 새로운 기능에 착수하지 않는다.

### 2026-12-04 · PS-M1 privacy 최종 확인·develop push 승인 · 후보 cb82370

- [승인] 창업자가 후보cb82370의 완료 기록 develop push와 privacy 최종 확인을 명시 승인했다. KST 오늘2026-12-04를 확인해 evidence.founderConfirmed=2026-12-04·PS-M1=done으로 기록했다. Studio 제품코드/검증 범위는 그대로이며 승인 문서만 바꾼다.
- [기록 경계] 앞으로도 구인윤에는 Studio 집계 수치와 검증 메타데이터만 기록한다. 개인 프로젝트명·PR 링크·경험 내용은 넣지 않는다. 원본/초안/DB/manifest/Studio 코드도 복사하지 않는다. 대표 확인은 기록 근거 범위이며 판단·성과 수치·AI 작성 비율 unknown을 유지한다.
- [보존] 승인 원본cb82370은 refs/archive/codex/2026-12-04/PS-M1-approved-source에 보존했다. 실제 AI/운영활성화/실제grant/실제토큰/PR쓰기/게시·제출/Studio 원격은 계속0·금지다. 원본/기존백업/upstream은 변경하지 않는다. F-4=in_progress·X-4 api/record-activity 금지를 유지한다.
- [승인 후 재검증] npm.cmd run verify 종료0:1155/1142통과/실패0/skip13·MCP24/24·CLI34/34. feature-list118항목·diff검사종료0·독립 승인문서/지속규칙 리뷰 Important이상0. 로그 TEMP/ps-m1-approved-verify.log. Studio 읽기전용 보존 재검사1864/1864·60/12/47/13/85 일치. 승인 이후 제품코드변경0.
- [진행] 승인 후 문서 검사와 전체 검증을 다시 실행한 뒤 단일 승인 커밋으로 정리해 develop push·기준 ff-only·CI를 확인한다. 개인 데이터가 있는 Studio worktree/runtime은 삭제하지 않는다.

### 2026-12-04 · PS-M1 로컬 수용 완료·privacy 통합 확인 후보 · Studio 7e49abe

- [구현] 기존 코드를 유지하며 127.0.0.1 Node/SQLite·원본/파생 분리·owner/권한/Origin/Host/CSRF·revision/멱등/승인 digest·이력을 추가했다. 사건/주장/증빙/직접·팀·AI 역할·문장 파생·검수 UI와 도구 API 골격을 연결했다. 기존 편집기/localStorage는 보존하며 전체 편집기 DB 이전은 M2다. Studio docs/PS-M1-PROGRESS.md에 작은 단계별 커밋과 재개 지점을 남겼다.
- [창업자 결정] 대표 경험은 사용자가 지정한 기록 근거 수준으로 확인한다. 기존 감사 자료의 작성544/병합515를 전부 Evidence로 가져왔고 계정 작성/병합/날짜/저장소 및 구조화 규모/리뷰/명시AI표기만 기록 사실로 취급한다. 설계 판단·본문성과 수치·AI작성 비율은 unknown이며 실제 개인 기여 검증으로 승격하지 않는다. 대표1개 기록 claim3개와 최신 public snapshot1개(2 GET)를 대조했다. 이 결정에 따라 Studio EXP-07 포함 M1 8조건 PASS, M0 포함13 PASS·나머지42 NOT_RUN이다.
- [검증] 최종 코드d036544에서 build→npm test→verify-drag→읽기전용 원본/복원 검사를 새 순차실행, 모두 종료0. core22/22·backup browser7·M1 browser8·기존스모크7(실제 pointer drag 포함). 보호파일1864/기존백업1864 hash 일치·60/12/47/13/85·공개승인0 유지. 새 로컬 DB 인계 hash/quick_check 일치·public 요청 예약2 보존·인증 후 프로젝트60/사건12 조회 종료0. 로그 TEMP/ps-m1-final3-*.log.
- [리뷰/회귀] 독립 Important4(scope 경로 분류·cache완료/snapshot 원자성·invalidBearer+cookie 가드·owning draft 입력 계약)을 각각 RED→GREEN으로 수정했고 최종22/22·Important 이상0. runtime DB/저널 링크를 열기 전 거부하며 하드링크 합성 회귀 통과. posting/template 참조 유실과 owning /drafts 필수6필드/버전/추가필드 조건도 RED→GREEN으로 보완했다. 정본 입력 schema 추출본을 실제 POST에 적용하고 unknown/unreviewed 상태를 유지한다. Puck 큰chunk/use-client·SQLite experimental 경고는 남는다.
- [경계/미완] 공개GET은 수동 batch1~10·persisted rolling60/h·provider remaining/reset/retry-after·24h캐시·상세/리뷰 페이지 이어받기다. public533개 최신조회는 아직 대기이며 비공개는 기존자료만 사용한다. 토큰 env 읽기/AI/PR쓰기/운영활성화/실제grant/게시·제출/Studio원격0. Studio 코드·원본·초안·DB·manifest는 이 공개 저장소에 복사하지 않는다. F-4=in_progress·X-4 api/record-activity/실제토큰 금지는 유지한다.
- [문서 검증] career-on npm.cmd run verify 종료0:1155/1142통과/실패0/skip13·MCP24/24·CLI34/34, feature-list118항목·diff검사종료0. 독립 최종 Studio22/22·Important이상0, 집계 문서만3파일이다. 로그 TEMP/ps-m1-careeron-verify.log.
- [최종 확인 대기] 로컬 구현/검수는 구체화됐다. privacy 항목이므로 CODEX §4.6에 따른 창업자 최종 통합 확인 전 PS-M1 status=in_progress·founderConfirmed 미기록·이 후보 미push 유지. 대표 조건 확인을 다시 요구하는 것이 아니다. 승인 후 문서 상태/확인일만 기록해 develop push·CI·기준 동기화한다. PS-I1은3cf46dd·CI47344572873 success로 완료다. 다음 개발은 승인 통합 뒤 PS-I2~I4이며 현재 착수하지 않는다.

### 2026-12-04 · PS-I1 경계 계약 완료 · 20c03ea

- [확인] portfolio-evidence·portfolio-experience-candidate·portfolio-tool schema와 정상/부정 합성 fixture를 추가하고 양쪽 소비자 검증을 실행했다. source private/unreviewed·candidate draft/unknown·owner 주입 금지, /v1 schemaVersion/correlationId/error 봉투와 scope/멱등409 관례를 맞췄다. portfolio.* 33개 총 카탈로그는 planned·adapter 비활성 유지다.
- [검증] 집중93/93·Studio 소비자6/6·npm.cmd run verify 종료0. 본체1155/1142통과/실패0/skip13·MCP24/24·CLI34/34. 프로그램/diff 검사 종료0. 독립 Important2(소유 상태 기대값, 봉투 통일 시 private DRAFT projection 소실)를 실패 재현 후 보완, 재검토 Important 이상0. 로그 TEMP/ps-i1-reviewed-verify.log·focused-final.log·projection-red.log. 설치 기존5moderate·패키지/lock 변경0.
- [경계/다음] Studio 코드/개인 원본/초안/manifest 미복사. 실제AI/운영활성화/토큰/실제grant/Studio 원격/PR 쓰기0. 검증 tip archive 후 승인된 develop 통합·기준 동기화. 이어서 PS-M1을 로컬 SQLite/HTTP 작은 단계로 진행하며 Studio docs/PS-M1-PROGRESS.md에서 재개한다. 실제 대표사례는 창업자 변경 기준: PR 기록으로 증명된 항목만 record 확인, 판단·수치·AI비율 미확인 유지. 기존 감사 자료 읽기 전용이며 공개GET 캐시/시간당60한도 외의 실호출 없음.

### 2026-12-04 · PS-M0 로컬 보존·전체 초안 복원 완료 · Studio d6dea3e

- [확인] 중단 시 HEAD b31768e와 결과4개 미커밋 상태를 먼저 대조했다. 기존 결과를 증거로 사용하지 않고 build → npm test → verify-drag → 복원 검사를 순서대로 다시 실행해 모두 종료0. 단위6/6·격리 백업 브라우저7개·기존 스모크7개(실제 포인터 드래그 포함) 통과. 새 결과9598c56, 검수/README d6dea3e. 로그 TEMP/ps-m0-resume-build.log·resume-test.log·resume-drag.log.
- [보존] 로컬 main Git·원격0·비공개 원본 추적0. 보호파일1864개 SHA256이 기존 읽기 전용 백업과 전부 일치했고 60/12/47/13/85·공개승인0·제외3을 유지했다. 기존 백업의 핵심 JSON3개를 새 OS 임시 폴더에 복구해 수치/ID/제외 digest를 대조하고 생성한 복제본만 정리했다. 원본/기존 백업/upstream 쓰기0.
- [구현/검토] 전체 packs/세 문서/root/content/zones/ID/추가 JSON 메타데이터를 version1·SHA256으로 내보내고 명시 확인 후 전용 키 전체 교체 복원한다. 중복 복원 추가 쓰기0, 손상·유효checksum의 잘못된 렌더 속성·stale preview 거부, 손상 원문 보존/다운로드를 검증했다. 독립 읽기 전용 리뷰 Important 이상0·별도 단위6/6 종료0. 기존 Important1은 이전 RED→GREEN 수정 b31768e에 반영돼 있다.
- [판정/한계] PS-M0=done·IMP-01~05는 현재 로컬 M0 범위 PASS, 나머지50조건 NOT_RUN. 원본 projection 반복 읽기/초안 멱등 복원/제외 후보 경계까지이며 서버 DB importer·추천 엔진·완전한 cross-tab 트랜잭션·실제 사용자 초안은 검증하지 않았다. Puck use-client/큰 chunk 경고 유지, PDF NOT_RUN·publication BLOCKED.
- [문서 검증] career-on npm.cmd run verify 종료0: 본체1136 중1123통과·실패0·skip13, MCP24/24·CLI34/34. check-feature-list118항목·diff 검사 종료0. 독립 문서 리뷰 Important 이상0, 무관한 risk 배열 재포맷은 제외했다. 설치는 npm ci --ignore-scripts이며 기존5moderate·lock 변경0. 로그 TEMP/ps-m0-careeron-verify.log.
- [경계/다음] 이 통합은 문서와 집계 증거만 포함한다. Studio 코드·원본·초안·manifest는 복사하지 않았다. Studio 원격 생성/연결/push·실제AI·운영활성화·실제grant파일·api모드/record-activity/실제토큰 연결0·계속금지. F-4=in_progress 유지. 단계6 문서 검증·독립 리뷰 후 승인된 develop push·기준 ff-only·CI 확인과 Studio 진행 기록 최종 커밋을 한다. 다음 개발 항목은 PS-I1이며 이번 요청에서는 착수하지 않는다.

### 2026-12-04 · X-4 승인 통합·CI 완료 · aeaa1eb

- [통합] 승인원본010174d에서제품코드변경없이승인일/운영금지기록만추가한aeaa1eb를origin/develop push·기준ff-only동기화했다. evidence.founderConfirmed=2026-12-04·X-4=done은코드/합성수용범위다. CI47333909998 success·본체1136실패0·MCP/CLI/Discord/프로그램검사통과, 루트X4wrapper가하위>=14실행을assert하고통과한로그도확인했다.
- [경계] api모드·record-activity활성화·실제토큰연결은계속금지이며README/GO-LIVE에동일하게기록했다. 실제backend기록/Action설치/운영DB/배포/PR코멘트·라벨·머지/AI호출/실제grant파일생성0. 기존snapshot·record=false 기본유지·제품코드변경0. F-4=in_progress·founderConfirmed2026-12-04 유지.
- [보존/정리] refs/archive/codex/2026-12-04/X-4-approved-source·approved-tested·integrated와기존tested/candidate/before-rebase에원본/검증/통합tip을보존했다. 로컬검증로그TEMP/codex-X4-approved-verify.log·approved-focused.log·approved-ci.log/ci-watch.log. clean·ignored node_modules만확인했으며이기록push/기준동기화뒤worktree/브랜치를일반git명령으로정리한다. 다음레인재개는PS-M0이며docs/program/PORTFOLIO-STUDIO.md를읽었다. Studio원격/원본/개인데이터는이번통합에서접근·변경하지않았다.

### 2026-12-04 · X-4 develop push 승인 · 후보010174d

- [승인] 창업자가010174d의develop push를명시승인했다. KST현재일2026-12-04를확인해evidence.founderConfirmed=2026-12-04를기록했다. X-4 done은코드/합성수용범위이며운영검수나실제기록완료가아니다.
- [금지유지] api모드·record-activity활성화·실제토큰연결은계속금지다. snapshot/record=false 기본을유지하며실제workflow설치·backend기록·PR코멘트/라벨/머지·운영DB·배포·실제AI·실제grant파일생성도실행하지않는다. 승인기록/문서외제품코드변경0이다.
- [승인후 재검증] npm.cmd run verify 종료0:1136/1123통과/실패0/skip13·MCP24/24·CLI34/34. 직접집중14/14·catalog30·feature-list/diff검사종료0. 로그 TEMP/codex-X4-approved-verify.log·codex-X4-approved-focused.log. 기존독립검토후제품코드변경0이다.
- [진행] 지정worktree의clean·후보SHA일치·fetch/rebase무변경을확인했다. 필수전체검증후승인기록포함단일커밋develop push→CI확인→기준ff-only동기화→원본/통합tip archive보존·작업worktree정리를진행한다. 다음레인재개위치는PS-M0이며별도범위확인문서를따른다.

### 2026-12-04 · X-4 최종 후보 고정 · 검증ed07377

- [확인] X-5 본체476f4ef·검증연결10a8342 모두develop통합/기준동기화/원본archive/worktree정리 완료. 수정CI47332896143 success이며 이제루트검사가 실제하위>=11실행을assert한다. 최종X5build는TEMP/codex-X5-final-dist에 보존했다.
- [최종검증] X-4를10a8342위로rebase하며검증된코드와apps/src/test/scripts/contracts 차이0을확인했다. 문서충돌은양쪽기록보존, X5wrapper는origin의최종수정유지. 최종본체1136/1123통과/실패0/skip13·MCP24·CLI34, 직접14/14·rootwrapper2/2(하위X5>=11/X4>=14)·독립최종검토 Important0. feature-list/catalog30/diff검사종료0·추가줄credential패턴0·의존성/lock변경0.
- [창업자 대기] risk external-effect인X-4단일후보의develop push확인만남는다. 로컬in_progress·founderConfirmed미기록·push미실행. 실제workflow설치/API기록/AI호출/운영활성화/실제grant파일/PR코멘트·라벨·머지변경은0이며계속금지. 승인후fetch→rebase/검증필요변경확인→승인일기록→develop통합/CI/기준동기화/정리한다. 후보제품코드는읽기·점검/로컬영수증이기본이고backend기록은명시보호ref선택만허용한다.

### 2026-12-04 · X-4 점검·기록 로컬 후보 · 검증c8da1e6

- [선행 통합] 사용자 지시대로 X-5를 먼저476f4ef develop push·기준ff-only 동기화했다. CI47329985201 success. 원본90361fe·검증·통합tip을 refs/archive/codex/2026-12-04/X-5-*에 보존하고 clean/ignored node_modules·dist만 확인했다. dist4파일을 TEMP/codex-X5-dist로 보존한 뒤 worktree/브랜치 정리했다. 최종 승인소스의 재빌드는 TEMP/codex-X5-final-dist에 둔다. CODEX §3의 사용자 지정 의존규칙 한 줄도476f4ef에 포함됐다.
- [범위/구현] 지정career-on-X-4에서 기존 이설 리뷰Action 생성기를 먼저 조사했다. 제출본검사가 없어 기존F4 GET/선택제출본·F1 POST/검증기를 재사용하는 Node24 Action을 추가했다. 명시파일집합/확장자/금지경로/바이트/실제hash·정확한증빙참조/현재문맥/선언집계와 별도CI의 동일head 테스트결과를 대조한다. 테스트코드/설치명령을 자격정보와 함께 실행하지 않는다. 호출테스트결과는 독립 attestation이 아니며 형식은 확장자 검사범위다. 모든 기계검사통과도 needs_review이며 준수/진실/최신성/제출권한은 false다.
- [기본 비활성] 기본snapshot은 자격정보접근0·네트워크0·로컬보고서/CI영수증만 생성한다. API읽기와 backend기록은 각각명시선택, 모든PR은 backend자격/API/기록차단. 기록은 보호push/manual ref·scope/grant가 필요하고 POST 전 immutable보고서저장·동일timestamp/body/key재사용·자동재시도0. PR코멘트/라벨/머지실행자없음. 실행workflow설치없이 .example만 추가했다.
- [검증/리뷰] 집중14/14·실제Node진입점/합성githead·실제격리F4조회→파일대조→F1기록/재전송1건/타workspace차단·default무자격/무네트워크·PR/unsafe-event/redirect/응답상한/반환credential차단 통과. npm.cmd run verify 종료0: 본체1136/1123통과/실패0/skip13·MCP24·CLI34. 독립 최종14/14·Important0, Minor(오래된snapshot마감오해)는 source/freshness=false/declared마감근거로 보완했다. 최초 모듈미구현RED 후GREEN. 통합fixture의 허용되지않는 principal id로503을 받은 것은 plugin:ci/plugin:foreign로 바로잡았고, 실패시에도 서버닫기→임시DB정리 순서가 보장되도록fixture를수정했다. 테스트skip/검사완화없음.
- [최종검증연결] 상속 NODE_TEST_CONTEXT 때문에 하위검사0실행도0종료할수있는 문제를 루트검사수assertion RED로 재현했다. 자식환경만정리·TAP고정·X5>=11/X4>=14assert 후wrapper2/2와전체1136/1123/0/13·MCP24·CLI34를다시통과했다. 비위험X5검사수정은10a8342로별도develop통합했다. 이전CI초록을하위검사실행증거로쓰지않는다. 로그 TEMP/codex-X4-reviewed-verify.log·wrapper-red/green/final.log.
- [판정/대기] X-4=in_progress·risk external-effect 유지. 구현/합성검증은 완료했으나 최종candidate develop push는 CODEX §4.6 창업자확인대기이며 founderConfirmed미기록·push안함. 실제workflow설치/운영API·자격설정/PR쓰기/외부기록/AI호출/운영활성화/실제grant파일생성은0·계속금지다. F-4=in_progress·founderConfirmed2026-12-04 유지. 운영부정확성을 단위검사통과로 대체하지않는다.
- [인계/복구] 로그 TEMP/codex-X4-*.log·apps/github-action/README.md·PLAN.md에 범위와실행조건을남겼다. 공식 actions/javascript-action·GitHub secure-use문서를검토했으며 새패키지/복사코드/lock변경0·기존5moderate유지. 최종검증/archive·단일후보정리뒤 SHA로push확인받는다. 승인후 origin재확인→develop통합→CI/기준동기화/정리. 복구는 Action비활성/코드revert·원장/immutable보고서보존이고 자동삭제없음. 다음표작업은PS-M0지만 이번사용자지정두항목범위를먼저마친다.

### 2026-12-04 · X-5 CI 하위 검사 실행 보정 · 검증e6a8542

- [발견/시정] X-4 최종검수 중 NODE_TEST_CONTEXT 상속으로 하위 node --test가 실제 검사를 실행하지 않고0종료하는 것을 발견했다. X-5 직접집중11/11·합성Chrome검증은 실제실행했으나476f4ef의CI초록을 하위11검사실행의증거로 사용할수없다. 자식stdout검사수 assertion으로RED 재현 후 자식환경에서만NODE_TEST_CONTEXT를제거하고 TAP reporter를고정했다. 테스트skip/검사완화가 아니라 최소11개실행을assert한다.
- [검증] 독립 rootwrapper2/2·직접X5 wrapper1/1(실제하위>=11)·npm.cmd run verify 종료0:1135/1122통과/실패0/skip13·MCP24·CLI34. 제품플러그인코드변경0·독립차단0·diff/feature-list검사종료0. TEMP/codex-X5-wrapper-verify.log·codex-X4-wrapper-red/green/final.log. X-5수용상태done 유지·운영검수미실행·실제AI/Figma호출/활성화/grant생성0.
- [통합/다음] 이비위험검증수정은X-4위험push확인과분리해develop통합/기준동기화/CI확인한다. 원본/수정tip archive보존후임시worktree정리. X-4제품후보는별도로in_progress·founderConfirmed미기록을유지한다.

### 2026-12-04 · X-5 오프라인 플러그인 완료 · 검증07f42f0

- [지시/인수] 창업자가 요청한 의존 예외를 CODEX §3 막혔을 때에 한 줄 추가했다. X-5 원본90361fe를 refs/archive/codex/2026-12-04/X-5-original로 보존하고 최신develop에 rebase했다. B.md 충돌은 양쪽 이력을 모두 보존했다. 이후 순서는 사용자 지시대로 X-5→X-4이며 F-4는 in_progress 유지다.
- [구현] 누락runtime/UI/deterministic build를 완성했다. 가져온 규격·조건·심사기준·KST마감·브리프버전/digest를 문자노드로 표시하며 승인/최신성은 미확인이다. 실제파일키와 명시확인만 버전저장을 허용하고 null/실패/파일변경은 성공영수증을 만들지 않는다. 동일 메시지재전송 차단·메모리 마지막영수증복구·F1 JSON수동내보내기, network none·dynamic-page·할당ID없는 template만 기본생성. HTTP/AI/프로필/토큰/캔버스쓰기/자동activity POST 없음.
- [검증/리뷰] 기존 bridge 모듈누락 RED를 직접 재현했다. 집중11/11·합성 실제Chrome iframe1/1·UI스크린샷 직접확인·F1 메모리원장 ingest/replay/conflict 통과. 최종 npm.cmd run verify 종료0:1135/1122통과/실패0/skip13·MCP24·CLI34. 독립 Important1(전화번호형 연결값으로 저장 후F1거부)을 RED→GREEN으로 수정해 모든 연결필드 저장호출0 확인, 재검토차단0. feature-list/diff 검사 종료0. 설치lock변경0·기존5moderate 유지.
- [한계/다음] X-5 done은 코드·합성 수용범위다. 실제 Figma private설치/계정/파일/버전 smoke와 원본쓰기는 별도승인·미실행. 로그 %TEMP%/codex-X5-*.log·codex-X5-ui.png. 공식 figma/plugin-samples·manifest/API를 읽고 구조를 참고했으나 외부코드복사/패키지추가0. 실제AI0·실제grant파일0·운영활성화0·배포/게시/운영DB0. 검증tip/archive·단일커밋develop통합/기준동기화 후 X-4를 기존F4증빙API 기반 점검/기록으로 진행한다. PR코멘트/라벨/머지 쓰기는 기본 비활성이다.

### 2026-12-04 · F-3 develop 통합·CI 완료 · 구인윤c7d01de / 제브리스a9873f8

- [통합/CI] 검증 트리를 바꾸지 않고 단일 커밋으로 정리해 양쪽 origin/develop push·기준 ff-only 동기화했다. 구인윤CI47327910594 success·제브리스 포크CI47327920123 success(91소스·44클래스실패0·가드30/30). 로컬 전체/독립 검토 결과는 아래 기록과 같다. 원본 검증 tip은 각 refs/archive/codex/2026-12-04/F-3-tested, 통합 tip은 F-3-integrated에 보존했다. 추가줄 credential패턴은 양쪽0건이다.
- [정리] 제브리스 ignored build373파일을 %TEMP%/codex-F3-jebris-build에 복사·파일수 일치를 확인하고 일반 worktree remove·branch -d 완료. 합성 브라우저 검사 스크립트·카드JSON도 보존했다. 구인윤 clean·ignored node_modules만 확인했으며 이 기록 push·기준동기화 뒤 동일하게 정리한다. 실제 AI호출·운영활성화·실제 grant 파일 생성 모두0·계속 금지. F-4=in_progress·founderConfirmed=2026-12-04 유지, 실제 Tomcat/Oracle/Discord 시간 검수는 미실행이다.
- [재개] X-4 depends_on F-4가 in_progress이므로 CODEX §3 의존 규칙에 따라 착수하지 않는다. 기존 Action 파일의 위치만 읽기 확인했으며 작업 브랜치/외부효과는 만들지 않았다. 다음 재개 가능 항목은 X-5: GUINYOON/.worktrees/career-on-X-5·feat/X-5-figma-plugin·90361fe(clean·origin/develop보다14뒤인 조회 시점)이며 기존6/6 core와 bridge RED 체크포인트를 인수해야 한다. 최신 fetch/rebase 뒤 그 후보의 별도 검증부터 시작한다. F-3 구현을 X-5 완료로 주장하지 않는다.

### 2026-12-04 · F-3 스크럼 초안 표시 완료 · 구인윤6e46fb4 / 제브리스97fe480

- [범위] 기준ac94db9/3bd5c6e에서 지정 F-3 worktree만 사용했다. 기존 백엔드/Discord의 전날 KST 활동 조회·actor/project grant·모달 저장/발송 경계를 재사용하고 제브리스가 누락하던 출처일·인용·부분결과/빈기록 표시만 보완했다. 규칙 기반이며 실제 AI호출0·운영활성화0·실제 grant 파일 생성0. F-4=in_progress·founderConfirmed=2026-12-04는 유지한다.
- [구현] 짧은 음성요약과 전체근거 카드를 분리해 긴 URL을 자르지 않는다. 현재 작성일/전날 출처일·AI=false·고정문구·20건·단일인용·중복ID·URL/인코딩연락처·제어문자를 검사한다. 기존 회원 actor 매핑/고정 GET을 유지하며 불명 응답은 로컬 수동 재요청 안내다. 카드는 문자노드만 쓰고 저장/발송하지 않는다. 새 공유 응답 fixture를 실제 HTTP와 대조하고 원본6e46fb4에 고정해 단독 Java CI에도 제공했다.
- [검증] npm.cmd run verify 종료0: 본체1134/1121통과/실패0/skip13·MCP24/24·CLI34/34. Discord typecheck 종료0·최종 test297/297. 집중 HTTP/계약60/60. 제브리스 전체91소스컴파일·44/44클래스·가드30/30, strict 공유경로parity=true 및 환경변수 없는 단독검사 모두 종료0. 합성 Chrome1200/390px 카드1/1·가로넘침0·실행요소0·전체URL보존·스크린샷 직접 확인. catalog30·feature-list·양쪽 diff 검사 종료0.
- [실패/리뷰] 카드누락 Java/DOM RED 재현 후 GREEN. URI getQuery가 디코딩된 값을 주는 테스트 가정은 getRawQuery로 시정했고, Chrome clientWidth의 데스크톱 세로스크롤바15px를 viewport와 혼동한 검사는 innerWidth/실제문서넘침을 분리해 시정했다. Discord 최초 전체는 기능297통과이나 임시폴더정리 EBUSY hook1실패, 코드/검사완화 없이 전체 재실행297/297. 독립 리뷰 집중60/60·Java/DOM·parity검사 통과, Important0·Minor1(인코딩 query/fragment 개인정보)를 RED→GREEN으로 수정 후 재검토0.
- [판정/한계] F-3=done은 전날 활동 초안·Discord/제브리스 합성 표시 수용 범위다. 실제 Tomcat/Oracle/계정연결과 Discord 전체응답시간은 GO-LIVE에 남으며 운영 검수 통과로 보고하지 않는다. 기존 lock 설치5moderate·의존성/lock변경0. 실제AI·운영DB·배포·발송·main/upstream/PR/Studio 원격 변경0. 코드복구는 최종 F-3 통합커밋 revert, 원장/계정설정은 보존한다.
- [인계/다음] 로그 %TEMP%/codex-F3-*.log·스크린샷 codex-F3-desktop.png/mobile.png. 검증/원본 archive 보존·단일후보 정리·develop 통합/CI/기준동기화 뒤 worktree 정리. 다음 CODEX §3 표4-3 X-4: 기존 GitHub Action부터 조사하며 external-effect 위험후보는 최종 창업자 확인 대상. 보고 연습은 기록이 없다는 사실과 실제 일을 안 했다는 추정을 구분하는 것이다.

### 2026-12-04 · F-4 승인 통합 완료 · 구인윤fdebf06 / 제브리스3bd5c6e

- [통합] 승인원본2fc164b/3bd5c6e에서 제품 코드 변경 없이 구인윤 승인기록만 추가한fdebf06과 제브리스3bd5c6e를 origin/develop push·양쪽 기준 ff-only 동기화했다. evidence.founderConfirmed=2026-12-04·F-4=in_progress 유지. 원본/통합tip은 각 refs/archive/codex/2026-12-04/F-4-artifact-approved-source 및 F-4-artifact-integrated에 보존했다.
- [검증/CI] 이번 로컬 전체 구인윤1132/1119통과/실패0/skip13·MCP24/24·CLI34/34·집중22/22, 제브리스 strict 공유경로와 환경변수 없는 단독검사 모두90소스컴파일·43/43클래스·가드30/30·종료0. 구인윤CI47323786117 success, 제브리스 포크CI47323829438 success·90소스·43클래스실패0·가드30/30. CI는 단독fixture이며 parity=false; 로컬 strict 공유경로에서 parity=true를 별도로 확인했다. 기존 선택적 전체공유fixture skip 규칙은 유지한다.
- [정리/인계] 제브리스 ignored build574파일(합성 화면·검사 산출물)을 %TEMP%/codex-F4-approved-jebris-build에 복사하고 파일 수 일치를 확인한 뒤 일반 git worktree remove·branch -d를 완료했다. 구인윤도 clean·ignored node_modules만 확인했으며 이 기록 push·기준 동기화 뒤 같은 절차로 정리한다. X-5 체크포인트와 기존 미등록 career-on-F-4 폴더는 보존한다. 로그 %TEMP%/codex-F4-approved-*.log.
- [한계/다음] F-4 실환경 검수·불변 선언/제출본 수정 버전 API/UI·응답 논리ID 중복검사/잘못된ID조각 엄격성/공유응답fixture 보강은 남아 있다. 실제 AI호출0·운영활성화0·실제 grant 파일 생성0, 계속 금지. 운영DB·배포·발송·실제파일검사·main/upstream/PR/Studio 원격 변경0. 다음 CODEX §3 표4-2 F-3 스크럼 초안 재검토이며 F-4를 done으로 올리지 않는다. 보고 연습: 합성 증빙 조회/바인딩 통합과 운영 검수 대기를 구분해 설명하고, 실제 파일 진실이나 규정 준수를 인증했다고 말하지 않는다.

### 2026-12-04 · F-4 develop push 승인 · 후보2fc164b / 제브리스3bd5c6e

- [승인] 창업자가 두 후보의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04를 기록하고 F-4=in_progress 유지. 실제 AI 호출·운영 활성화·실제 grant 파일 생성은 계속 금지다.
- [확인] 지정 worktree의 SHA·clean 상태를 확인하고 origin fetch/rebase가 변경 없이 종료0이었다. 승인된 제품 코드는 변경하지 않는다. 기존 독립 리뷰·합성 화면 검증과 미완 항목은 아래 후보 기록을 유지한다.
- [재검증] 이번 승인 세션에서 npm.cmd run verify 종료0: 본체1132/1119통과/실패0/skip13·MCP24/24·CLI34/34, 집중22/22. 제브리스 strict 공유경로 전체90소스컴파일·43/43클래스·가드30/30·parity=true 종료0. catalog30·feature-list·양쪽 diff 검사 종료0. 로그 %TEMP%/codex-F4-approved-final-verify.log·codex-F4-approved-focused.log·codex-F4-approved-jebris.log. 실제 AI호출0·운영 활성화0·실제 grant 파일 생성0.
- [진행] 필수 전체 검증 후 승인 기록을 포함한 단일 커밋으로 구인윤 develop에 통합하고, 제브리스3bd5c6e도 develop push한다. 기준 ff-only 동기화·CI 확인·archive 보존 후 생성물만 확인해 작업 worktree를 정리한다. main/upstream/PR/Studio 원격·운영DB·배포·발송·실제파일검사는 범위 밖이다.

### 2026-12-04 · F-4 산출물·제출 증빙 로컬 후보 · 검증19594cc / 제브리스e33be75

- [범위/보존] 기준9eb1bf5/066f53f에서 GUINYOON/.worktrees/career-on-F-4-resume·jebris-F-4만 사용했다. 기존 career-on-F-4의 node_modules만 남은 미등록 폴더와 X-5 체크포인트90361fe는 보존했다. 의미 있는 단계별 체크포인트를 남겼다.
- [구현] 격리 activity SQLite에 산출물별 불변 aiAssisted 선언과 draft 제출본의 파일 식별자/사용자 선언 hash/정확한 증빙 참조를 추가했다. 네이티브 body hash·프로젝트/업무/문맥·독립 승인·현재 버전 재확인, 선언/영수증 원자적 저장·재시작 멱등을 검증했다. 과거 증빙 읽기는 유지하되 변경된 업무/닫힌 프로젝트의 새 바인딩은 차단한다. 파일 바이트는 읽지 않으며 AI 사용·파일 hash 진실이나 규정 준수를 인증하지 않는다.
- [화면/권한] W-3 카탈로그30명령·제브리스 소비9명령. 읽기 카드에 선언 hash·true/false/unknown·미확인 비율·제출파일 집계를 표시하며 규정은 사람 검토·제출권한 false다. 서비스 토큰 외에 회원/프로젝트 정확한 허용 파일을 검사하고 미설정/오류는 전부 차단한다. 실제 설정은 만들지 않았다. 쓰기 메타데이터 명령은 backend_only·확인 required이며 제브리스/CLI/MCP 쓰기 어댑터는 추가하지 않았다.
- [리뷰/회귀] 독립 리뷰 Important4건(활동만 있는 제출본의 프로젝트 상태 누락·활동 ID 동적키 충돌·submission null 직렬화·얕은 응답 타입 검증)을 RED→GREEN으로 수정했다. 추가 업무버전 변조와 연결회원의 타프로젝트 접근도 RED→GREEN. minor3건은 미신뢰 응답의 논리 ID 중복 독립검사·유효 ID 옆 잘못된 ID 조각 엄격성·공유 증빙응답 fixture가 없어 후속 보강으로 남긴다. 불변 선언/제출본 수정 버전 API/UI는 포함하지 않는다.
- [검증] npm.cmd run verify 종료0: 본체1132/1119통과/실패0/skip13·MCP24/24·CLI34/34, 집중 HTTP22/22. 제브리스 전체90소스컴파일·43/43클래스·배포가드30/30, 공유계약 strict parity=true 및 환경변수 없는 단독검사 모두 종료0. 합성 Chrome desktop·실제 CDP390px 카드 폭/scroll390·이미지주입0 확인. 실제 Tomcat/Oracle/계정 연동 검수는 아니다. 로그 %TEMP%/codex-F4-final-verify.log·codex-F4-artifacts-green.log·codex-F4-jebris-member-final.log·codex-F4-jebris-standalone.log, 화면은 ignored build/f4-preview에 둔다.
- [판정/다음] F-4=in_progress, 새 위험 후보의 양쪽 develop push 확인 대기. 과거6e5ea32 승인을 새 코드에 재사용하지 않고 현재 evidence.founderConfirmed는 기록하지 않는다. 실제 AI호출0·계속 금지. 운영활성화·운영DB·키발급·실제파일검사·배포·발송·main/upstream/PR/Studio 원격 변경0. archive 보존·단일 후보 정리 뒤 확정 SHA로 확인받는다.

### 2026-12-04 · J-2 독립동작 합성 검증 · 제브리스066f53f

- [J-1 통합] 창업자가3ef847b/5278641 develop push를 승인했다. evidence.founderConfirmed=2026-12-04·J-1=in_progress·운영활성화 금지를 기록한 구인윤dc68d87와 제브리스3ef847b를 push·기준 ff-only 동기화했다. 원본/검증/승인/통합 tip을 refs/archive/codex/2026-12-04에 보존하고 clean/ignored 생성물만 확인한 J-1 worktree·브랜치를 정리했다. 구인윤CI47301182628 success. J-1 실환경 검수·스크럼 출처일/인용/부분결과 표시는 남아 있다.
- [구현/검증 범위] GUINYOON/.worktrees/career-on-J-2·jebris-J-2에서 disabled/offline/error/slow4상황을 검증했다. 실제 AssistantService/WorkspaceCommands/ExtensionRouter/OpportunityInbox/InboxSyncScheduler/BriefingService와 합성 응답·AI/TTS·메모리DAO를 조합했다. 일정조회/등록·대화/합성음성·저장알림조회/읽음/타회원차단·브리핑/전달1회성, 최소 전송 필드·자동재시도0을 검사했다. command5500ms와 inbox3000ms가 모두 미완료인 상태로 같은세션 본체 동작이2초 안에 끝남을 확인하고 timeout후 경계future 취소를 검사했다.
- [실패/수정] 명시적 재시도 안내 누락을 RED 확인 후 같은 명령 수동 재요청 안내로 수정했다. 독립 읽기리뷰 Important2건은 실제 확장비활성 구성/연결안됨 구분과 동기화 대기 증거 부족이었다. empty-manifest비활성에서 devlog가 모델로 빠지는 RED를 재현하고 알려진 명령 인식만 분리해 로컬 안내하도록 수정했다. 최초 PR라우팅 수정이 기존 최장키워드우선 회귀를 깨뜨린 것은 인식/활성라우팅 분리로 바로잡았다. inbox timeout을100→3000ms로 늘리고 본체 실행 전후 RUNNING/미완료를 함께 검사했다. 활성 manifest 우선순위·불명 쓰기 동일키 재확인 규칙은 유지한다.
- [CI 실패/시정] J-1 제브리스CI47300664260은 계약 경로 미설정으로 PlanningKitTest와 J-1신규3클래스가 실패했다. 로컬에서 동일4실패를 재현했다. 단독체크아웃용8명령 projection·공고/D26합성fixture를 원본dc68d87b33d19010aaff462b3401ab72e4783085에 고정하고 test-only TestContracts·동기화 스크립트/출처를 추가했다. 공유 경로를 명시하면 원본을 그대로 검사하고 snapshot 소비필드/fixture와 비교한다. 잘못된 명시경로는 실패하며 조용히 fallback하지 않음을 확인했다. 테스트 skip이나 assertion 완화 없이 보완했다.
- [검증] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-J-2/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0: 전체88소스컴파일·테스트42/42·공유fixture18·배포가드30/30·shared-source parity=true. 계약환경변수 미설정 전체검사도 종료0·42/42·가드30/30·snapshot검사 통과. 기존 선택적 전체공유fixture의 단독체크아웃 skip규칙은 유지한다. npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13·MCP24/24·CLI34/34. catalog27·feature-list·전체브랜치diff검사 종료0, 추가줄credential패턴0. 기존lock설치5moderate·의존성/lock변경0.
- [통합/복구] 체크포인트47a9bef·ca6e825와 구인윤계획cbec67e를 보존한다. 제브리스066f53f는 검증ca6e825와 동일트리인 단일커밋으로 develop push·기준 ff-only 동기화했다. 깨끗한 Ubuntu CI47308195732 success·42클래스실패0·가드30/30, 신규매트릭스/fixture검사 실제실행. 기존SharedContractTest 및 OpportunityDocumentTest의 전체공유fixture는 CI에서 선택skip이며 로컬 strict경로에서18개 통과했다. 로그 %TEMP%/codex-J2-baseline-jebris.log·codex-J2-final-jebris.log·codex-J2-standalone-ci.log·codex-J2-final-verify.log·codex-J2-invalid-contract-path.log. 코드복구는066f53f revert이며 알림/원장 데이터는 보존한다.
- [판정/한계] J-2=done은 합성 서비스 조합의 독립동작/실패 안내 범위다. 실제 socket의 취소 전파·Tomcat/Oracle/브라우저·실제AI/TTS·live연동과 J-1운영준비를 검증했다고 주장하지 않는다. 사용자 지시로 J-1이실환경대기in_progress인 상태에서 J-2를 진행했으며 J-1을done으로 바꾸지 않는다. 운영활성화·DB·배포·봇등록·외부발송·유료호출·main/upstream/PR/Studio원격 변경0. 다음 §3 표4-1 F-4의 남은 산출물/제출바인딩/화면을 재검토한다.

### 2026-12-04 · J-1 develop push 승인 · 후보3ef847b / 5278641

- [승인] 창업자가 제브리스3ef847b와 구인윤5278641의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04를 기록하고 J-1=in_progress 유지. 실환경 검수·스크럼 출처일/인용/부분결과 표시가 남아 있다. 운영 활성화는 계속 금지다.
- [범위] 승인된 제품 코드는 그대로 유지하고 승인 기록만 추가한다. origin/develop 재확인·필수 검증 후 양쪽 develop push·기준 ff-only 동기화·archive 보존, 다음 §3 표3-2 J-2 워크스페이스 독립동작 검증을 진행한다. main/upstream/PR/Studio 원격·운영 설정·DB·배포·외부 발송·AI 실호출은 포함하지 않는다.

### 2026-12-04 · J-1 복구·합성 검증 및 push 확인 대기 · 제브리스 후보3ef847b

- [복구] CODEX 전체·§1 순서의 문서와 양쪽 AGENTS를 읽고 GUINYOON/.worktrees/career-on-J-1·jebris-J-1에서만 작업했다. status/diff 확인 후 구인윤 미커밋2개를67bb6c7, 제브리스 status14항목/실제15파일을244b65d로 먼저 커밋했다. §4에 의미 있는 단계마다·최소30분마다 체크포인트 규칙을6a66e9d로 추가했다. 수정 체크포인트는제브리스aa05b5a다. 원본과 수정본은 각 저장소 refs/archive/codex/2026-12-04/J-1-recovered 및 J-1-tested에 보존한다.
- [구현] W-3 카탈로그의 경로·scope·확인·인증 영역을 검사하고 공고/준비/기획안/스크럼/회사 명령을 규칙으로 고른다. 기존 PreparationClient의 실제 전송·소유자 확인·멱등 키를 재사용한다. 로그인 회원/서버세션별5분 확인·취소·동시실행 차단·결과불명 시 동일입력 수동 재확인, 전체 기획안 카드/D26 동의를 제공한다. 기존 devlog manifest는 유지, portfolio는 미제공이다. 대화/프로필/개인 일정/기록 원문을 보내지 않는다. 기본 비활성, 회사 Enterprise 토큰·회원 매핑은 v1과 분리한다.
- [리뷰/시정] 읽기 전용 독립 리뷰의 Important3건을 재현하고 수정했다: usr_ 전용 actor 검증으로 opaque:actor-a가 차단됨→활동 계약용 명시 매핑/인코딩; 한국어 보완이 본체로 빠짐→4가지 결정어 동일 처리; 결정 성공 영수증 누락→생성업무/대기intent/새업무없음 구분. 각각 실패 RED 확인 후 집중 GREEN, 전체 재실행40/40. Minor: 스크럼 출처일·인용·부분결과 표시 보강은 보류하고 README에 한계를 적었다. opportunity.get/proposal.get은 준비/비교 내부 조회로 사용하며 직접 선택 명령은 이번 범위 밖이다. 실제 자격 설정·Tomcat/Oracle·실화면·외부운영 동작은 GO-LIVE 별도 검수다.
- [검증] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-J-1/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0: 전체88소스컴파일·테스트클래스40/40·공유fixture18·배포가드30/30. npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13·MCP24/24·CLI34/34. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/.worktrees/jebris-J-1 종료0·27명령. feature-list와 전체브랜치 diff 검사 종료0, 제브리스 추가 줄 credential 패턴0건. 마지막 EOF 공백만 제거했으며 검증 트리와 공백 제외 차이0이다. npm ci --ignore-scripts는 기존lock 설치·기존5moderate이며 의존성/lock 변경0이다.
- [로그/복구] %TEMP%/codex-J1-resume-jebris.log·codex-J1-final-jebris.log·codex-J1-final-verify.log·codex-J1-npm-ci.log. 코드 복구는 최종 J-1 커밋 revert, 명령 비활성·원장/영수증 보존이다. 자동 자원 삭제는 없다.
- [창업자 대기] J-1 external-effect인 기본비활성 합성검증 후보의 양쪽 origin/develop push 확인. founderConfirmed 미기록·J-1=in_progress 유지. 제브리스 단일후보3ef847b, 구인윤은 이 기록/§4 규칙을 같은 J-1 브랜치에 포함한다. 승인 뒤 origin 재확인→승인 기록→develop push→기준 ff-only 동기화, 다음 J-2 독립동작 검증. X-5는 보존한다. 운영설정·배포·키발급·봇등록·외부발송·AI호출·main/upstream/PR/Studio 원격 변경은 하지 않았다.

### 2026-12-04 · F-12 수집 실패 연동 완료 · 검증코드4705bf1

- [확인] F-18 승인2479090에 founderConfirmed=2026-12-04·in_progress·실제 생성/운영 금지를 기록해ca21613 develop push·기준 동기화를 마쳤다. CI run47280321308 success. 승인원본/검증/통합 tip archive 보존, clean·ignored node_modules만 확인 후 F-18 worktree·브랜치를 정리했다.
- [발견/범위] 기존 CandidateLedger.record는 실패 배치와 collection.failed를 같은 트랜잭션에서 발행하고 있었다. 제품 코드를 복제하지 않고 실제 collectOpportunityCandidateBatch 함수의 합성 첫 목록503→계약배치→실제 loopback HTTP API→관리자 상태판/격리 feed→가짜 webhook까지 검증을 추가했다. 이전 성공시각 유지·기본 전송0·명시 가짜전송1·재전송/SQLite 재시작 중복0·원자적 롤백·workspace 커서차단을 검사했다. 실제 출처 장애나 Discord 발송의 증거가 아니다.
- [검증] npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13, MCP24/24·CLI34/34. npm.cmd run typecheck:discord 종료0·test:discord 종료0·297/297. node --test test/collection-failure-events.test.mjs test/collection-status.test.mjs test/webhook-discord-outbox.test.mjs 종료0·16/16. 독립 실제수집기 통합1/1·보존/재시작2/2, 차단 결함0. feature-list·diff 검사 종료0, 추가 줄 credential패턴0건. 로그 %TEMP%/codex-F12-final-verify.log·codex-F12-discord-verify.log.
- [실패/시정] 새 테스트의 재전송200 가정은 기존 라우터가 최초201 응답을 보존하는 계약과 달랐다. 실제 replay 헤더와 이벤트1개를 함께 확인하도록 바로잡았다. assertion 삭제/테스트 skip 없음. 새 worktree lockfile 설치는 기존5moderate 취약점 그대로이며 패키지/lock 변경0이다.
- [결정/다음] F-12 done은 구현/합성 연동 검증 범위다. V16 운영 migration·워크스페이스/토큰설정·스케줄·실제전송은 GO-LIVE 대기, 전체 collector process crash 별도 감시는 범위 밖이다. 단일 커밋 develop 통합/기준 동기화 후 §3 표3-1 J-1 명령 확장으로 진행한다. main/upstream/PR·운영 외부 효과 없음. X-5 체크포인트는 보존한다.

### 2026-12-04 · F-18 develop push 승인 · 후보2479090

- [승인] 창업자가2479090 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04, 실제 생성기 연결 전까지 F-18=in_progress를 유지한다. 실제 채널·저장소 생성·운영 활성화는 계속 금지다.
- [확인] git fetch origin·git rebase origin/develop 종료0, 승인 후보clean과 원격97f5550 기준을 확인했다. 검증코드05eed2a와 제품 코드 차이 없이 승인/인수 기록만 추가한다. 기존 전체1124/1111/0/13·MCP24·CLI34·Discord296·독립18 증거를 유지한다.
- [다음] 승인 기록 포함 단일 커밋을 develop push·기준 ff-only 동기화하고 원본/통합 tip을 archive 보존한다. §3 표2-4 F-12에서 실제 수집 실패 배치→collection.failed→포털/합성 outbox 경로를 확인한다. 실제 발송·운영 설정·DB·배포·main/upstream/PR·Studio 원격 변경 없음.

### 2026-12-04 · F-18 합성 생성/복구 승인 후보 · 검증코드05eed2a

- [확인] F19/F20 구인윤97f5550·제브리스17b0e85 develop push·기준 ff-only 동기화/원본·검증 archive 보존/작업 worktree 정리를 마쳤다. 구인윤CI run47274455678 success. 제브리스 ignored 파일은 생성된 class332·JAR1뿐임을 확인하고 일반 worktree remove했다. X-5 체크포인트90361fe는 보존한다.
- [구현] 고정 workspace/task와 D26 event digest의 전용 SQLite 큐, 영속 last_attempt 공정 처리·generation/lease fencing·단계별 정확한 receipt·생성 전 unknown 저장을 구현했다. lookup 대사 전 blind retry0, unknown+absent는 계속unknown. 큐 DB를 닫고 다시 열어 영수증을 유지하고 미확인/거절/조회실패 작업이 다른 업무를 독점하지 않는다. 실제 Store 권한·project/task 상태·approve 결정·배달 영수증·현재 기획안 digest/version·고정 curriculum·공고 revision을 재확인하는 read-only loader도 제공한다.
- [경계] synthetic mode만 허용, simulationEnabled 기본false. apps/discord의 zod 합성 실행기는 Map 자원뿐이고 SDK·토큰·네트워크·봇 등록·runtime runner·실제 채널/저장소 생성·삭제 없음. 실제 공급자/대사/폴링/운영설정·GO-LIVE가 남아 F-18=in_progress. 공고 본문/기한의 독립 재검토를 했다고 주장하지 않는다.
- [검증] npm.cmd run verify 종료0: 본체1124/1111통과/실패0/skip13, MCP24/24·CLI34/34. npm.cmd run typecheck:discord 종료0, npm.cmd run test:discord 종료0·296/296·skip0. node --test test/project-provision-worker.test.mjs test/planning-curriculum.test.mjs 종료0·18/18·skip0. 독립 재검토/집중 재실행18/18, 차단 결함0. node scripts/check-feature-list.mjs·git diff --check·명령 카탈로그27개 검사 종료0. 추가 줄 credential 패턴0건. 로그 %TEMP%/codex-F18-final-verify.log·codex-F18-discord-final.log.
- [실패/시정] 최초 module missing RED를 확인했다. loader가 존재하지 않는project.status열을 조회해 positive 회귀가 실패하여 기존 project.data JSON 계약으로 수정했다. 독립 리뷰의 task-ID 정렬 독점 결함을 last_attempt 순번과 두 작업 회귀로 수정했다. 첫 Discord 검사 실패는 새 worktree 의존성 부재였고 npm ci --ignore-scripts로 기존 lock을 설치했다. lockfile/의존성 추가0, 기존 audit5moderate/0high/0critical은 기록했으며 무관한 자동 업그레이드는 하지 않았다.
- [창업자 대기] risk external-effect/security 합성 전용 후보 develop push 확인. founderConfirmed 미기록·push하지 않음. 검증코드05eed2a archive 후 단일 로컬 후보로 고정한다. 복구는 worker 비활성·큐/영수증 보존이며 자원 자동 삭제는 없다. 승인 뒤 develop push·기준 동기화/정리, 다음 §3 표2-4 F-12 실제 수집 실패 이벤트 연결을 확인한다. 운영 활성화는 별도다.
- [로컬 사용 안내] 기준 C:/Users/user/Documents/GUINYOON/career-on-codex/docs/program/W-1-LOCAL-DEMO.md의 PowerShell 명령을 사용한다. 사용자 env CAREERON_DEMO_ADMIN_SECRET만 직접 설정,3개 CAREERON_PORTAL_WORKSPACE_*는 메모리fixture가 구성한다. 로그인→합성 SW 대회→예상 일정→준비안/확인→기획안 비교→개발 범위 승인/확인. 기존 운영포털/DB/토큰을 사용하지 않는다.

### 2026-12-04 · F-19/F-20 완료 · 검증코드 bb25932 / 제브리스17b0e85

- [확인] 승인된 W-1은 founderConfirmed=2026-12-04·done 기록 후4b84b66으로 develop push·기준 ff-only 동기화했다. 원격CI run47272909919 success. 미완 체크포인트414f67e·검증b0cdeab·승인원본e736b2b·통합4b84b66은 refs/archive/codex/2026-12-04에 보존하고 clean/ignored0 확인 후 W-1 worktree·브랜치 정리했다.
- [인수] F19-F20 원본05ba340→최신develop4b84b66 rebase1d54c8d, 제브리스c4864e0→최신023fa3e rebase5beae62. 기존 미커밋0, 원본 체크포인트 보존. 공개 검색·규정 보존·approval snapshot·커리큘럼 생성 코드를 인수하고, 포털 planningKit/동의 표시 누락은 실제Chromium RED 후 보완했다. 제브리스 미해결1실패는 Node 검사의 성공 출력 'logic ok'가 러너 'ok ' 계약과 달라 발생했다. assertion을 유지하고 출력만 수정한 뒤 전체 통과.
- [검증] npm.cmd run verify 종료0: 본체1110/1097통과/실패0/skip13, MCP24/24·CLI34/34. node --test test/planning-components.test.mjs test/planning-curriculum.test.mjs test/planning-contract.test.mjs 종료0,18/18. 실제Chrome GUINYOON_BROWSER_TEST=1·GUINYOON_BROWSER_EXE=<Chrome> node --test test/portal-workspace.browser.test.mjs test/manual-company-portal.browser.test.mjs 종료0,2/2·skip0, 데스크톱·모바일 캡처 확인. 독립 읽기 재검토 및 집중 재실행24/24, 차단 결함0. node scripts/check-feature-list.mjs·git diff --check 종료0, 추가 줄 credential 패턴0건.
- [제브리스] JEBRIS_REQUIRE_NODE=1·JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/.worktrees/career-on-F19-F20/contracts/v1·C:/Program Files/Git/bin/bash.exe tools/run-tests.sh --fetch-servlet-api 종료0. 85소스 전체컴파일·38/38클래스·공유fixture18·배포가드30/30. 검증1f7ac06/원본c4864e0 archive 후17b0e85로 develop push·기준 ff-only 동기화했다. main/upstream/PR·배포·Oracle/Tomcat 실화면 없음.
- [범위] 고정 기술 query·토큰 없는 공개GET·쿼터/캐시·429대기·기본 비활성, 규정 금지/미확인·라이선스 allowlist, 기획안 digest의 부품·커리큘럼 고정, 승인 후 업무에 체크리스트1회 복제와 재시작/영수증 실패 복구를 합성 검증했다. F19/F20은 명시된 표의 risk 없음 범위이며 신규 권한·자격 발급·실제 자원 생성 없음. 실제 GitHub 검색은 이번 세션0회, 라이선스 원문/하위 의존성 검수는 후속 사용 시 필요하다.
- [데모] docs/program/W-1-LOCAL-DEMO.md에 요청한 실행 명령·env 이름·클릭 순서를 저장했다. 메모리 fixture의 공고→준비→기획안→승인 HTTP 경로를 실제 실행해 종료0, 비밀값 출력0. 사용자 env CAREERON_DEMO_ADMIN_SECRET만 직접 입력하고, 내부3개 CAREERON_PORTAL_WORKSPACE_*는 fixture가 자동 구성한다. 운영DB/실제토큰/실호출/직원 가동 없음, 종료 시 데이터 소멸.
- [다음] 검증코드·원본 archive 후 구인윤 단일 커밋으로 develop push·기준 동기화/정리하고 §3 표2-3 F-18을 시작한다. F-18은 external-effect/security risk이며 기본 비활성·합성 실행기만 구현, 최종 push 전 창업자 확인이 필요하다. X-5 원본은 보존했다. 로그 %TEMP%/codex-F19-F20-final-verify.log 및 codex-F19-F20-jebris-verify.log.

### 2026-12-04 · W-1 develop push 승인 · 후보 e736b2b

- [승인] 창업자가 후보 e736b2b의 develop push를 명시 승인했다. W-1 evidence.founderConfirmed=2026-12-04, done은 로컬 합성·브라우저 수용 기준과 독립 검토 범위이며 운영 활성화 완료가 아니다.
- [확인] git fetch origin·git rebase origin/develop 종료0, 원격1732f8a·후보e736b2b clean. 기존 검증 제품 코드 변경 없이 승인 기록만 추가한다. 전체 검증·Chromium 결과는 아래 검증코드 b0cdeab 기록과 동일하다.
- [다음] 승인 기록을 포함해 develop push·기준 worktree ff-only 동기화 후 원본/통합 tip을 archive 보존한다. 합성 메모리 fixture로 직접 포털을 여는 명령을 검증해 안내하고, §3 표2-1 F-19·2-2 F-20의 두 원본 체크포인트를 인수한다. 배포·운영 자격 발급·main/upstream/PR·Studio 원격은 승인 범위 밖이다.

### 2026-12-04 · W-1 포털 통합 홈 승인 후보 · 검증코드 b0cdeab

- [확인] CODEX 전체와 §1 순서의 PLAN·최신 기록·양쪽 AGENTS·HANDOVER 결정/승인·GO-LIVE·WORKFLOW 완료/증거·PRACTICE·W-1 항목을 읽고 지정 worktree에서 재개했다. 미커밋21개를414f67e로 먼저 체크포인트했고 archive 참조로 보존했다. 원격1732f8a fetch/rebase 종료0, 최종 ls-remote도1732f8a다.
- [구현] 기존 포털 admin 로그인 뒤 공고 목록·공식 링크·마감·서류·준비 일정·기획안 비교·결정과 업무/캘린더/팀 진입을 제공한다. loopback 고정 action 서버 게이트웨이와 기존 v1 원장을 재사용한다. same Origin/JSON·no-store·고정 owner·서버 전용 서비스 토큰·명시 확인·세션 내 같은 키 수동 재시도, 기본 미설정503. 새 DB/마이그레이션/실행자 없음.
- [검증] npm.cmd run verify 종료0: 본체1097/1084통과/실패0/skip13, MCP24/24·CLI34/34. powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/verify-portal-browser.ps1 종료0, 실제 합성 Chromium2/2, skip0. 홈/데스크톱/390px 모바일 스크린샷 직접 확인. 독립 검토자 집중 재실행 node --test test/portal-workspace.test.mjs test/command-catalog.test.mjs test/command-contracts.test.mjs 종료0,38/38. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris·node scripts/check-feature-list.mjs·git diff --check origin/develop...HEAD 종료0. 추가 줄 credential 패턴0건. 로그 %TEMP%/codex-W1-final-verify.log.
- [실패/시정] 모바일 sidebar 최소 너비로 본문 가로 넘침을 수정했다. 독립 리뷰에서 발견한 저장된 요청의 이전 공고 문맥 잔존·마감 종류/접수 기본값 누락·boolean AI 표시를 실패 회귀 검사 후 수정했다. 테스트 자체의 브라우저 변수 재선언과 설명 문구까지 비교한 assertion도 바로잡았다. 재검토 차단 결함0. 일반 verify의13skip에는 기존 opt-in과 W-1 브라우저가 포함되며 포털2개는 별도로 실제 실행했다. 나머지 opt-in 실환경 검사를 실행했다고 주장하지 않는다.
- [한계/복구] 키는 메모리만 사용한다. 불명확한 쓰기 뒤 reload/logout 시 원장 대사 전 새 요청 생성 금지. 저장 요청 재열기는 연관 공고를 추측하지 않고 이전 선택을 비운다. 기존 work 바인딩이 없으면 승인 결과는 pending intent로 남는다. 운영 설정·토큰 발급·배포·AI 호출·개인 데이터·Studio 원격 변경 없음. 코드 롤백은 최종 W-1 커밋 revert이며 원장은 보존한다.
- [창업자 대기] risk:security develop push 확인. 단일 로컬 후보로 정리하고 W-1=in_progress·founderConfirmed 미기록 유지. 승인 뒤 최신 원격 재확인→승인 기록/상태 갱신→develop push→기준 ff-only 동기화·archive 정리. 다음 기능은 CODEX §3 묶음2 F-19/F-20 원본 체크포인트 재개이며 이 후보 승인 전 새 브랜치를 만들지 않았다.

### 2026-12-04 · W-3 명령 카탈로그 완료 · 검증코드 59eface

- [확인] ba25f6f의 원격 CI run47261776146 success, 기준 develop clean 확인 후 지정 worktree에서 재개했다. 25개 명령의 기존 MCP/CLI/devlog 계약 일치를 유지하고 남은 상세 I/O를7개로 완성했다. proposal.list는 본인 준비 요청의 proposalIds를 조회하고, proposal.get은 userRef·선택 version·정확한 PRP-40hex ID를 요구한다. 미제공 MCP get_proposal의 기존 입력과 available=false는 보존했다.
- [확인] team.scrum_draft는 기존 activity:read GET이다. 회사 현황은 기존 /api/company/readiness의 Enterprise work:read 인증으로 정의했고 v1 서비스 토큰과 혼용하지 않는다. Studio portfolio.build는 draft:write·확인 필수의 비공개 DRAFT 계약으로 구체화했지만 PS-I1용 제안이며 planned/adapterReady=false다. 생성 registry는 이 제안 상태와 선행 PS-I1/M1/I5를 유지한다. 운영 경로·토큰·실행자는 추가하지 않았다.
- [검증] node --test test/command-contracts.test.mjs test/command-catalog.test.mjs test/contracts-fixtures.test.mjs 종료0,73/73. 실제 합성 prep/decision 원장의 재전송·소유자·pending/delivered 결과, scrum 날짜/actor 및 회사 scope를 검증했다. node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris 종료0. npm.cmd run verify 종료0: 본체1088 중1076통과·실패0·skip12, MCP24/24·CLI34/34. node scripts/check-feature-list.mjs·git diff --check 종료0, credential 패턴0. 로그 %TEMP%/codex-W3-contracts-locked-verify.log. 검증코드는 refs/archive/codex/2026-12-04/W-3-contracts-tested에 보존했다.
- [실패/시정] 초기 전체검증은 스키마 inventory와 whole-document ref 검사2건 실패했다. command-io를 표준 valid/invalid fixture·schemaVersion1·허용된 기존 로컬 문서 참조 검사에 등록했다. 테스트를 제거하거나 건너뛰지 않았다. 독립 리뷰의 proposal.get 소유자/정확한 ID 입력 및 생성 registry 제안 표시 지적도 실패 회귀 검사 후 수정했다. 재검토에서 W-3 metadata/catalog 수용 기준의 중요한 차단 결함은 없었다. 전체 JSON Schema 표준·모든 응답 분기·운영 실환경 검증을 주장하지 않는다.
- [결정/다음] feature-list W-3=done은 명령 카탈로그·구체 계약·생성·기존 adapter 검사 범위다. W-1/J-1/Studio 제품 구현 완료가 아니다. 기존 develop 승인 절차로 통합·기준 동기화 후 §3 표1-2 W-1 창립자 포털 통합 홈을 다음 재개 지점으로 둔다. F-4는 founderConfirmed=2026-12-04, in_progress를 유지했다. F19-F20·jebris-D26·X-5 원본 체크포인트는 건드리지 않았다. 실제 AI 호출0·계속 금지, 운영 DB·발송·배포·봇 등록·Studio 원격 변경 없음.

### 2026-12-04 · W-3 초기 명령 카탈로그 · 검증코드 70c6009

- [확인] F-4 승인 후보6e5ea32에 승인 기록만 추가한01f022b를 origin/develop push 완료. 원격 SHA·기준 worktree 일치, GitHub ci run47257616142 success. founderConfirmed=2026-12-04와 in_progress 유지, 제품 코드 변경 없음. 원본/통합tip archive 보존 후 F-4 worktree·브랜치 정리 완료.
- [확인] W-3은 지정 worktree career-on-W-3에서 단독 구현했다. contracts/v1/commands에25개 명령 metadata와 MCP/CLI/devlog 생성물·검사기를 추가했다. 기존 앱/서버 실행 코드는 수정하지 않았다. 실제 제브리스 manifest를 읽기 전용 대조하고 13개 키워드를 공유 fixture/생성물에 보존했다. npm verify에 오프라인 계약 검사를 연결했다. 변경3049줄 중 대부분은 카탈로그1714줄과 생성물931줄의 계약 데이터다.
- [확인] 독립 읽기 전용 리뷰에서 입력 옵션·출력 envelope/CSV·write 확인·조건부 scope·CLI 생성물 overwrite를 발견했다. 실패 회귀 테스트를 먼저 기록하고 수정했다. 재검토에서 초기 체크포인트 차단 결함0. 집중17/17, node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris 종료0. npm.cmd run verify 종료0: 본체1073 중1061통과·실패0·skip12, MCP24/24·CLI34/34. node scripts/check-feature-list.mjs·git diff --check 종료0, credential 패턴0건(값 미출력). 로그 %TEMP%/codex-W3-final-verify.log. 검증코드는 refs/archive/codex/2026-12-04/W-3-tested에 보존했다.
- [미완/재개] W-3는 in_progress다. proposal.list·team.scrum_draft·company.status·portfolio.build 입력/결과/scope/transport와 prep.request·proposal.decide 결과 계약을 구체화해야 한다. 아직 W-1로 넘어가지 않는다. 출력 검사는 required-key/adapter projection 검증이며 전면 JSON Schema 검증이 아니다. devlog 조건부 scope는 현행 분기와 대조한 수동 compatibility mapping이다. 초기 구현은 독립 검토를 거쳤으며 기존 develop push 절차로 통합한다. 새 운영 명령·연결·활성화는 추가하지 않는다.
- [경계] 실제 AI 호출0·계속 금지. 운영 DB·개인 데이터·배포·발송·봇 등록·Studio 원격을 변경하지 않았다. F19-F20·jebris-D26·X-5 체크포인트는 보존했다. 개발/증빙 작업의 단독 작성 원칙을 유지했고 별도 검토자는 읽기 전용으로만 검토했다.

### 2026-12-04 · 0-3 F-4 develop push 승인 · 후보 6e5ea32

- [확인] 창업자가 이 대화에서 후보6e5ea32의 develop push를 명시 승인했다. evidence.founderConfirmed=2026-12-04. 산출물·제출 바인딩·화면 연결이 남아 F-4는 in_progress 유지. 실제 AI 호출은 계속 금지하며 이번 호출0회.
- [확인] git fetch origin 종료0, 원격 기준52302e2와 후보6e5ea32 clean 확인. npm.cmd run verify 종료0: 본체1056/1044통과/실패0/skip12, MCP24/24, CLI34/34. 로그 %TEMP%/codex-F4-approved-verify.log. 기존 독립 리뷰 이후 제품 코드는 변경하지 않았다. 승인 날짜와 인계 문서만 덧붙인다.
- [다음] 문서 검사 후 승인된 develop으로 push하고 기준 worktree를 ff-only 동기화한다. 원본 후보는 refs/archive/codex/2026-12-04/F-4-approved-source에 보존했다. 이후 §3 표1-1 W-3 명령 카탈로그를 이어간다. 운영 활성화·배포·외부 발송 없음.

## 2026-12-04 · Codex · F-4 최종 승인 후보

- [검증] 최신 develop 52302e2 위 제품 코드7c82bf4에서 npm.cmd run verify 종료0: 본체1056/1044/0/12(tests/pass/fail/skip), MCP24/24·CLI34/34. node scripts/check-feature-list.mjs·git diff --check 종료0, 추가 줄 credential 패턴0건. 독립 읽기 전용 코드 리뷰 차단 결함0. 로그 %TEMP%/codex-F4-final-verify.log.
- [범위] 읽기 전용 commit/design_version 선언·승인 규정 증빙표, needs_review·제출 허용 false. 입력1000행/128KiB·응답64KiB 상한. 원장·업무·승인 변조/회수는 실패로 처리한다. 복구는 경로 비활성 또는 코드 revert이며 원장은 보존한다. 실제 환경 성능·공급자·UI는 미검증. 네이티브 artifact 선언·제출 바인딩·화면이 남아 in_progress다.
- [창업자 대기] risk ai-call 후보 origin/develop push 확인. founderConfirmed 미기록·미push. 실제 AI 호출·외부 제출·운영 활성화는 포함하지 않는다. 원본/검증 tip은 refs/archive에 보존하고 단일 로컬 후보 커밋으로 정리한다. 다음은 W-3이며 미완 체크포인트는 해당 묶음에서 재개한다.

## 2026-12-04 · Codex · 단일 레인 인수와 PM 문서 검증

- [확인] CODEX §1과 PLAN을 기준으로 §3 0-1부터 인수했다. F19/F20 05ba340·제브리스 c4864e0 및 X-5 90361fe는 미완 체크포인트로 보존한다. 제브리스 기존 1실패·X-5 bridge RED는 아직 수정하지 않았다.
- [검증] PM 문서: npm.cmd run verify 종료0, 본체1042/1030/0/12(tests/pass/fail/skip), MCP24/24·CLI34/34. node scripts/check-feature-list.mjs 종료0, git diff --check origin/develop...HEAD 종료0. 독립 읽기 전용 문서 리뷰에서 차단 결함 없음.
- [확인] 제브리스 AGENTS 문서는 023fa3e로 origin/develop push. JEBRIS_REQUIRE_NODE=1 JEBRIS_CONTRACTS_DIR=C:/Users/user/Documents/GUINYOON/career-on-codex/contracts/v1 Git Bash tools/run-tests.sh --fetch-servlet-api 종료0(84소스·37/37클래스·배포가드30/30). 미push develop 커밋은0개였다.
- [확인] F-4 재검증 후보 e3448c0: npm.cmd run verify 종료0, 본체1056/1044/0/12, MCP24/24·CLI34/34, 독립 리뷰 차단 결함 없음. risk ai-call push 승인 미수신·미push이며 일부 범위만 구현되어 완료 처리하지 않는다.
- [다음] PM 문서 단일 커밋 push/기준 동기화·archive 정리 후 F-4 후보 최종 확인. 이후 W-3. 자세한 경로·남은 검증·로그는 lanes/CODEX.md §8에 기록했다. 운영 접근·배포·외부 발송·AI Hub 실호출 없음.
## 2026-12-03 · Codex · 세 제품 통합 구현과 P3-B 입력 연결

- [범위] 제브리스·구인윤·이설의 기능 구현을 먼저 완료하고 사용자가 통합본을 직접 사용한 뒤 불편을 수정한다. 제브리스 체험 조작, 구인윤 승인·심사 기준, 이설 공고 피드 작업을 격리해 병렬로 이어갔다.
- [제브리스] `feat/P3-B-proposal-comparison` `a1968be`. 비교에서 카메라나 마이크를 명시적으로 켰을 때만 제스처·음성으로 단계 이동을 할 수 있다. 비교 종료나 공고 갱신에서 입력을 해제한다. 사용자 조작은 기존 단계 보기와 같은 경계를 사용한다.
- [검증] `node --check src/main/webapp/js/comparison-input.js`와 `node --check src/main/webapp/js/inbox.js`, 합성 DOM에서 버튼 단계 이동·제스처·음성·입력 해제 확인. `powershell -NoProfile -File tools/run-tests.ps1` 종료 0, 72개 컴파일·테스트 클래스 33/33·공유 fixture 18건. 실제 카메라·마이크와 Tomcat 연결은 검증 대기다.

---

## 2026-12-03 · Codex · 제품 방향 확인과 P3-B 단계별 보기

- [방향] 제브리스가 평소 요청을 유연하게 처리하는 개인 비서여야 한다는 사용자 의도를 로드맵에 반영했다. 현재 백로그 완성 및 통합 검수를 우선하고, 이설의 공모 품질·제품 완료 기준은 그 뒤에 재검토한다. 이설 전용 2/2를 제품 완료로 해석하지 않는다. 일상 기능이 AI 한도나 입력 방식에 막히는 경우를 통합 검수에서 확인한다.
- [구현] 제브리스 `feat/P3-B-proposal-comparison` `f8d2f17`. 전체 비교와 단계별 보기를 전환한다. 이전·다음 버튼을 키보드로 조작할 수 있다. 대안마다 단계 수가 다르면 먼저 끝난 대안의 상태를 표시한다.
- [검증] 합성 DOM에서 모드 전환·단계 경계·단계 수 차이·조회 전용 동작 확인. `node --check src/main/webapp/js/inbox.js` 종료 0. `powershell -NoProfile -File tools/run-tests.ps1` 종료 0, 소스 72개 컴파일·클래스 33개 통과·공유 fixture 18건.
- [남음] 제스처·음성 조작, 실제 Tomcat 연동, P3-C 승인, WorkStore 연결 및 통합 검수.

---

## 2026-12-03 · Codex · P3-B 저장된 기획안 다시 열기

- [구현] 제브리스 `feat/P3-B-proposal-comparison` `b4af3b6`. 기획안 버튼 첫 클릭 시 같은 회원·공고·revision으로 준비 요청 ID를 서버에서 다시 계산해 `GET /api/preparation?view=lookup`으로 조회한다. 저장된 요청은 GET으로 비교 화면을 열고, 해당 키의 요청이 없을 때만 기존 CSRF 보호 POST로 준비한다. 서비스 오류나 조회 중 최신 알림이 달라진 경우에는 POST하지 않는다.
- [검증] `powershell -NoProfile -File tools/run-tests.ps1` 종료 0. Servlet 소스 72개·테스트 클래스 33/33·공유 예시 18건. 합성 DOM에서 기존 요청은 GET 두 번, 최초 요청은 404 뒤 POST 한 번, 서비스 503 및 조회 중 버전 갱신은 POST 없음, 연속 클릭 중복 방지를 확인했다. `node --check src/main/webapp/js/inbox.js` 종료 0.
- [상태] 단계별 체험·제스처·음성 및 실제 Tomcat·서비스 연동은 남아 있다. 집계는 구현 커밋 수가 아니라 feature-list의 done 기준이다. 구인윤 30/66, 제브리스 15/21, 이설 전용 2/2, 공통 5/9로 전체 52/98이다.

---

## 2026-12-03 · Codex · P3-B 알림함 기획안 비교

- [구현] 제브리스 `feat/P3-B-proposal-comparison` `f423d8c`를 P2-H `9a9ae7d` 위에 커밋. 준비 성공 후 같은 버튼에서 현재 방식과 각 대안의 단계·트레이드오프·근거·가정을 비교한다. 알림 갱신으로 공고 버전이 바뀌면 열려 있는 결과를 숨긴다.
- [권한] `GET /api/preparation?view=compare&requestId=…`가 세션 회원의 준비 원장 영수증을 확인한 뒤 영수증에 있는 기획안 ID만 조회한다. 서버 텍스트는 브라우저의 textContent로 표시한다. 구인윤의 기획안별 첫 대안을 해당 초안의 주 대안으로 사용한다. 제브리스 서비스 자격에 `prep:write`와 `proposal:read`가 필요하다. 버전 확인 기준은 최근 알림함 스냅샷이며 구인윤 원장의 최신 revision을 별도로 조회하지는 않는다.
- [검증] `powershell -NoProfile -File tools/run-tests.ps1` 종료 0, Servlet 포함 소스 72개 컴파일, 공유 계약 예시 18건, 테스트 클래스 33/33. 합성 테스트에서 타 회원 404 시 추가 조회 없음과 섞인 revision 거부. `node --check src/main/webapp/js/inbox.js` 및 합성 DOM에서 텍스트 표시, 포커스 이동, 오래된 응답과 알림 갱신 시 결과 숨김 확인.
- [리뷰·남음] 독립 검토에서 회원·작업 공간 귀속을 확인했다. 새로고침 때 페이지 상태가 사라져 기획안 버튼을 다시 열려면 멱등 준비 요청을 재실행해야 한다. 읽기 전용 재개, 단계별 체험·제스처·음성, 실제 Tomcat·백엔드 연결이 남았다. 승인 흐름은 P3-C다.

---

## 2026-12-03 · Codex · P2-H 충돌 해결과 후속 준비 작업

- [구인윤] `feat/P2-H-preparation-api` `fd05c1a`(develop `3620817`). `router.mjs`의 준비 요청·AI 사용량·캘린더 라우트를 모두 유지했고, `server.mjs`에서 준비 원장 닫기와 AI 게이트를 함께 보존했다. 기본 캘린더 공급원은 이전 구성대로 유지했다. 루트 package 파일 변경 없음.
- [검증] 구인윤 `node --test test/api-v1-preparation.test.mjs test/ai-usage.test.mjs test/notify-ics.test.mjs test/proposal-drafts.test.mjs` 36/36. `npm run verify` 종료 0, 본체 932개 중 920 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `git diff --check develop...HEAD` 종료 0.
- [제브리스] `feat/P2-H-preparation-client` `9a9ae7d`(develop `f52453c`)로 rebase. Servlet API 6.0과 공유 계약으로 `powershell -NoProfile -File tools/run-tests.ps1` 종료 0, 전체 소스 72개 컴파일·테스트 클래스 33/33·공유 fixture 18건. Tomcat 화면과 실제 두 서버의 연동은 미실행.
- [후속] 이전 세션의 네 작업을 검토하고 각 브랜치에서 커밋한 뒤 최신 develop 위로 rebase했다. P1-F `28173d6` (`node --test test/intake-candidates-ledger.test.mjs`, 19/19), F-7 `bd19989` (`node --test test/prep-plan.test.mjs test/schedule-analysis.test.mjs`, 8/8), F-9 `39373e8` (`node --test test/prep-checklist.test.mjs test/opportunity-revision.test.mjs`, 16/16), X-1 `1d655f4` (`node --test test/webhook-discord-outbox.test.mjs`, 5/5). 집중 검증은 rebase 전 작업 범위에서 실행했다.
- [리뷰·수정] 독립 리뷰에서 상속된 일반 준비 환경 변수로 스테이징이 준비 원장을 열 수 있음을 확인했다. 합성 회귀가 임시 외부 경로의 파일 생성으로 실패한 것을 확인한 뒤, 스테이징에서 준비 원장을 명시적으로 비활성화했다. `node --test test/v1-staging.test.mjs test/api-v1-preparation.test.mjs` 11/11. `8378563`의 독립 재검토 완료. API 명세에 도메인 원장의 재전송 기간 예외를 기록했다.
- [조합 검증] 분리 worktree `.worktrees/career-on-prep-integration-check`의 `6e01782`에서 구인윤 P2-H 및 후속 4개를 함께 적용했다. `npm run verify` 종료 0, 본체 955개 중 943 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `git diff --check develop...HEAD` 종료 0.
- [경계] 제품 코드는 로컬 기능 브랜치에 저장했다. P2-H의 운영 공고 공급, 실제 WorkStore 업무, P3-B 비교 화면과 D20 통합 승인 필요. 운영 데이터·AI Hub·Discord 송신 미실행.

---

## 2026-12-03 · Codex · P4-A 구인윤 develop 통합

- [승인] 창업자가 D24·HANDOVER §4.1에 따라 P4-A 통합과 구인윤 `develop` push를 지시했다. 확인일 2026-12-03.
- [기준] `git fetch origin develop` 종료 0. 원격 `2f629a1`, 로컬 `2f24344` (원격 전용 0, 로컬 전용 35커밋). P4-A 3개 커밋을 이 기준 위로 충돌 없이 rebase했다(`4aa2156`).
- [검증] `npm run verify` 종료 0. 본체 921개 중 909 통과·0 실패·12 건너뜀, MCP 24/24, CLI 34/34. `npm run typecheck:discord` 및 `npm run test:discord` 종료 0, 199/199. `node src/eval/run-opportunity-eval.mjs --dataset src/eval/fixtures/synthetic-opportunities.json` 종료 0, 합성 공고 5건, 모델 호출 0.
- [통합] `git merge --squash feat/P4-A-aihub-adapter`, `git diff --cached --check` 종료 0. squash tree가 테스트한 브랜치와 동일함을 대조한 뒤 `8bab2ba` 커밋. 서버는 실제 공급자를 기본 활성화하지 않는다. 실제 30건 평가와 크레딧 산식 검증은 별도 승인·키가 필요하다. CLI 사용량을 서버가 재시작 전 반영하지 못하는 제한이 있다. 코드 롤백은 `8bab2ba` revert.
- [재개] P1-F 후보 그룹, F-7 준비 일정, F-9 서류 체크리스트, X-1 outbox의 코드는 격리 작업 공간에 미커밋으로 보존했다. X-1은 합성 전송 집중 5/5, 이전 기준의 전체 815개 중 803 통과·0 실패·12 건너뜀. 429는 정해진 간격으로 재시도하고 응답 유실·5xx는 수신 측 중복 방지가 없으므로 대사 대기로 둔다. 실제 전송 설정과 독립 리뷰가 남았다.

---

## 2026-12-03 · Claude · P1-I 장학금·학생 지원 출처 통합

- develop `f6c8ba8` (squash, 브랜치 `feat/P1-I-scholarship-sources` ed949e4). `npm run verify` 합계 943/931/0/12 (npm test 885/873/0/12 + mcp 24 + cli 34) [확인].
- `src/intake/sources/`: 한국장학재단 학자금지원정보, 온통청년 청년정책, 복지로 중앙부처복지서비스 파서. 저장된 응답 한 페이지 → 후보 계약 + 상태(complete/partial/failed). 규칙 기반, 네트워크·AI 호출 없음. 합성 fixture 3개, 테스트 15건.
- 이용 조건은 `src/intake/sources/README.md`에 출처별로 기록 (세 곳 모두 data.go.kr "이용허락범위 제한 없음"). 응답 필드명 일부와 호출 한도는 [미확인]. 실제 응답으로 확인하려면 data.go.kr 키가 필요하고 창업자 승인 대상이다. 형태가 다르면 `unexpected_shape`로 실패 처리.
- 출처 목록은 `SCHOLARSHIP_SOURCES`(별도, `expected:false`, producer `careeron.intake.*`). `SOURCE_REGISTRY`는 Discord 수집기와 1:1 고정 테스트가 있어 손대지 않았다. 그래서 출처 상태 화면에는 한글 이름 대신 원 id로 보인다.
- 남은 일: 수집 전송(페이지 순회·키 보관·한도·원장 기록 연결), 신청 기간 필드(후보 계약에 칸 없음), KOSAF CSV 파일 파싱.

---

## 2026-12-03 · Claude · X-8 명령줄 도구 통합

- develop `e49354f` (squash, 브랜치 `feat/X-8-cli` 5cbbaa3). `npm run verify` 합계 928/916/0/12 (npm test 870/858/0/12 + test:mcp 24 + test:cli 34) [확인].
- `apps/cli` 작업공간, 실행 이름 `careeron`, 외부 라이브러리 없음. 조회: health, whoami, opportunity, deadlines, events, candidates. 내보내기: json, csv(이벤트·마감일).
- 보안: 토큰은 `CAREERON_API_TOKEN` 환경변수만, 명령 인자로 받지 않음. GET만 허용(가드 제거 시 테스트 2건 실패 확인), loopback 외 https 필수, 리다이렉트 거부, 크기 제한·시간 제한. 기존 파일은 `--force` 없이는 덮어쓰지 않음. 표·CSV에서 제어·양방향 문자 제거, CSV 수식 주입 방지.
- 없음: 공고 목록·기획안·업무 조회(백엔드 경로 없음). ICS 피드는 경로 자체가 자격이라 제외. `ai-usage`는 jebris 전용이라 제외.
- 주의: `http-client.mjs`·`config.mjs`는 `apps/mcp`에서 복사했다. 한쪽을 고치면 다른 쪽도 고쳐야 한다. 루트 `package.json`·`package-lock.json`이 또 바뀌었다 (workspace `apps/cli`, `test:cli`, verify 연결). 실제 백엔드 대상 실행은 안 함.

---

## 2026-12-03 · Claude · X-3 읽기 전용 MCP 서버 (단건, 통합)

- [확인] `feat/X-3-mcp-readonly` → develop squash `af231df`. 새 워크스페이스 `apps/mcp`(외부 의존성 0, MCP JSON-RPC stdio 직접 구현). HTTP는 GET만 허용, https 또는 루프백 http, 리다이렉트 거부, 크기·시간 제한, 토큰 비노출. 루트 `package.json` workspaces·`test:mcp`·`verify`와 `package-lock.json` 변경(직렬 파일, 다른 작업 rebase 시 주의).
- [확인] 통합 후 `npm run verify` exit 0, 합계 894/882/0/12 (npm test + test:mcp, 전체/통과/실패/건너뜀).
- [미충족] 기획안(승인 범위)·업무 조회 도구는 백엔드 `/v1` 경로가 아직 없어 "미제공"으로 표시. 실제 MCP 클라이언트·백엔드 대상 실행은 안 함.
- [승인 필요] 운영 백엔드 `CAREERON_V1_PRINCIPALS`에 읽기 범위만 가진 `plugin:mcp` 주체 추가.
- [다음·Codex] `/v1/opportunities` 목록·proposals·tasks 경로가 생기면 해당 도구 활성화. `scripts/verify-project.mjs` 문법 검사 대상에 `apps/mcp` 추가 검토.

---

## 2026-12-03 · Claude · F-11 결과 발표 추적 (단건, 통합)

- [확인] `feat/F-11-result-tracking` → develop squash `13d73f8`. 새 파일 2개(`src/result-tracking.mjs`, `test/result-tracking.test.mjs`), 공유 파일 변경 없음, AI 호출 0.
- 마감 유형 `announcement`를 결과 발표로 본다. 상태: 결과 대기 → 임박(3일) → 발표 → 미기록(3일 경과) → 기록. 결과는 사람이 입력하고, 후속은 후보 데이터만 만든다(재무 금액 `null`, 기록하지 않음). 저장은 `<dataRoot>/result-tracking/records.json`.
- [확인] 통합 후 `npm run verify` exit 0, 870/858/0/12 (전체/통과/실패/건너뜀). 집중 10/10.
- [다음·Codex] `/v1` 경로와 범위, 재무 초안 입력 흐름, 포트폴리오 저장소, 실제 지원 기록 연결, 수상 Discord 알림(REQ-NOTI-025), 마감 유형 어휘 계약화.

---

## 2026-12-03 · Claude · P1-G2 공고 원장 목록 읽기 연결 (단건, 통합)

- [확인] `feat/P1-G2-opportunity-list` → develop squash `56a3a8b`. `OpportunityRevisionStore.list()`·`revisions()`(상한 100, 스키마·인덱스 변경 없음), X-2 피드가 실제 원장을 읽고 사라지거나 미정이 된 마감을 30일간 CANCELLED로 표시, F-6용 `recurrenceAlertsFromStore()`. 공유 파일은 `src/server.mjs` 2줄.
- [확인] 통합 후 `npm run verify` exit 0, 860개 중 848 통과·0 실패·12 건너뜀. 집중 45/45.
- [승인 필요] 운영 피드는 `CAREERON_V1_OPPORTUNITY_WORKSPACE`를 설정해야 실제 공고를 보여준다(설정 시 기존 P1-G 원장 테이블 `CREATE TABLE IF NOT EXISTS` 실행).
- [다음·Codex] `GET /v1/opportunities`는 아직 빈 소스. X-1에서 `recurrenceAlertsFromStore` 발송 연결.

---

## 2026-12-03 · Claude · F-6 정기 대회 예상 알림 (단건, 통합)

- [확인] `feat/F-6-recurrence-alert` → develop squash `c92b696`. 새 파일 2개(`src/intake/recurrence.mjs`, `test/intake-recurrence.test.mjs`)만 추가, 공유 파일 변경 없음. AI 호출 0.
- 묶는 규칙: 분류|공식 출처 호스트|연도·회차를 뺀 제목이 정확히 같을 때. 예상 결과는 항상 `estimated: true`·`official: false`·`예상`, 근거 회차와 신뢰도(high/medium/low) 포함. 올해 공식 공고가 진행 중이면 `superseded`.
- [확인] 통합 후 `npm run verify` exit 0, 851개 중 839 통과·0 실패·12 건너뜀. 집중 12/12.
- [다음] X-2와 같은 공백: P1-G 공고 원장(`OpportunityRevisionStore`)에 전체 목록 읽기가 없어 실데이터 연결 불가. 발송은 X-1(Codex)에서 `dedupeKey`로 중복 제거.

---

## 2026-12-03 · Claude · X-2 ICS 마감 캘린더 구독 (단건, 통합)

- [확인] `feat/X-2-ics-feed` → develop squash `959b6e1`. RFC 5545 직렬화(`src/notify/ics.mjs`), 피드 토큰 저장·경로(`src/notify/ics-feeds.mjs`, `.enterprise-data/calendar-feeds/feeds.json`, 다이제스트만 저장). 공유 파일 변경은 `router.mjs`(경로별 Content-Type, `replayBody`)·`routes.mjs`·`server.mjs` 몇 줄. DB 스키마 변경 없음.
- [확인] 통합 후 `npm run verify` exit 0, 839개 중 827 통과·0 실패·12 건너뜀. 집중 15/15. 작업자가 `router.mjs` 두 변경을 빼면 테스트 2·4개가 실패함을 확인.
- [주의] 운영 공고 원장(P1-G `OpportunityRevisionStore`)에 `list()`가 없어 지금은 빈 캘린더를 준다. 차이점은 API.md §2.2.11 [결정 필요]. P2-H 통합 때 `router.mjs`·`server.mjs` 충돌 정리 필요.

---

## 2026-12-02 · Claude · API.md에 AI 사용량 보고 추가 (단건)

- [확인] API.md §2.1.3 범위 목록에 `ai-usage:report`, §2.2.13에 `POST/GET /v1/ai-usage`(요청·응답·검증·예산·설정·503 조건)를 `src/ai-usage-routes.mjs`·`src/ai-usage.mjs` 코드 기준으로 적었다. 코드 변경 없음.

---

## 2026-12-02 · Claude · P4-A 예산 게이트 연결과 Codex 인계

- [확인] P4-A `f6584e8`: develop 위 rebase(충돌 없음), `aiUsageGate` 연결, D23 값 고정 테스트. 조율자 재실행 `npm run verify` exit 0, 860개 중 848 통과·0 실패·12 건너뜀. 실제 네트워크·키·AI Hub 호출 0.
- [결정] D24: Claude 토큰 부족으로 Codex가 모든 작업의 주 담당·조율자·push 담당. AGENTS.md(구인윤·제브리스)의 세션 분담 절 갱신.
- [다음·Codex] P4-A 통합 창업자 확인 → squash. 로컬 develop(구인윤 `fd4ae22` 이후 Claude 커밋 포함, 제브리스 `ab5ecbc`·`c29f298`)이 원격보다 앞서 있어 push 승인 필요.

---

## 2026-12-02 · Claude · P4-C 통합과 조율 분담 결정

- [결정] 창업자 "진행해": P4-C 통합(risk:ai-call, `founderConfirmed`), 조율 분담 D22, 재시도 해석 D23.
- [확인] 구인윤 P4-C를 develop `8162266` 위로 rebase 후 squash 통합 `4cb6488`. `npm run verify` exit 0, 824개 중 812 통과·0 실패·12 건너뜀.
- [확인] 제브리스 P4-C squash 통합 `ab5ecbc`. `bash tools/run-tests.sh --fetch-servlet-api` exit 0, 테스트 클래스 32 통과·0 실패, 배포 가드 30/30.
- push하지 않았다 (D22: push 담당 미정). 운영 토큰 발급과 전송 활성화는 하지 않았다.
- [다음] P4-A를 develop 위로 rebase하고 `aiUsageGate`(`canSpend`·`onUsage`)에 연결한다. 실제 AI Hub 호출은 여전히 승인 대기.

---

## 2026-12-02 · Claude · P4-C AI 사용량 실제 연결

- [확인] 구인윤 `feat/P4-C-ai-usage` `462b092` (`4bc2738`·`ed0abcd`·`462b092`): `principals.mjs`에 `ai-usage:report` 추가(미등록 범위와 ext 주체는 거부), `routes.mjs`·`router.mjs`의 실제 조립에 `/v1/ai-usage` 연결(원장 없으면 503), `Finance.report()`에 `aiUsage` 요약(숫자만, `creditsEstimated: true`), `aiUsageGate` 제공(원장 없으면 모두 거부). 문자열 예상값을 0으로 보던 `canSpend` 결함 수정. 조율자 재실행 `npm run verify` exit 0, 824개 중 812 통과·0 실패·12 건너뜀, `git diff --check develop...HEAD` 깨끗함.
- [확인] 제브리스 `feat/P4-C-ai-usage` `1158098` (`c86fd56`·`1158098`): `AiUsageHttpSender`, 기본 꺼짐(`JEBRIS_AI_USAGE_REPORT_ENABLED`·`CAREERON_API`·`JEBRIS_EXTENSION_TOKEN_AI_USAGE` 모두 있어야 동작). 전송은 대화 경로 밖, 408·429·5xx만 재시도, 그 외 상태는 폐기. 조율자 재실행 `JEBRIS_REQUIRE_NODE=1 JEBRIS_CONTRACTS_DIR=<career-on-codex>/contracts/v1 bash tools/run-tests.sh --fetch-servlet-api` exit 0, 배포 가드 30/30 (작업자 보고: 클래스 32/32, 전체 컴파일 70). `JEBRIS_CONTRACTS_DIR`는 `contracts/v1`을 가리켜야 한다.
- [확인] `git merge-tree`: P4-C와 P2-H는 `src/api-v1/router.mjs`·`src/server.mjs` 충돌, P4-C와 P4-A는 충돌 없음.
- [결정 대기] risk:ai-call이라 통합은 창업자 확인 뒤. 운영 토큰 발급과 범위 부여도 별도 승인.
- [리뷰 메모] X-9: 생성 직후 전체 채널 보수 호출을 없애면서 새 프로젝트에 `📢・공지` 채널이 봇 재시작 전까지 생기지 않는다(`project-setup.ts`는 `💬・토론`만 만든다). 생성 성공 경로에서 공지 채널을 만들거나 해당 프로젝트만 보수할 것.

---

## 2026-12-02 · Codex · P2-H 알림함 준비 요청

- [착수] 제브리스 알림함에서 공고별 준비 요청 버튼을 연결한다. 세션 회원·공고·revision으로 안정된 요청 ID를 만들고, 준비 상태를 화면에 표시한다.
- [구현] 서버 렌더링과 동기화 뒤 다시 그린 알림 모두 같은 버튼을 사용한다. 알림 본문은 당시 기록을 표시하고, 버튼은 해당 회원의 최신 공고 revision을 사용한다. 최신 상태가 OPEN인 경우에만 준비할 수 있다. 제브리스 서버에서 세션의 익명 참조·공고·revision을 묶어 요청 ID를 만들고 기존 CSRF 보호를 거쳐 요청한다.
- [확인] Node에서 알림함 스크립트와 테스트 대역으로 같은 공고의 버튼 두 개를 연달아 눌러 POST 1개, CSRF 헤더, 공고 ID와 revision만 전송하는 것을 확인했다. 완료 상태와 실패 뒤 재시도 동작도 검증했다.
- [검증] `powershell -NoProfile -File tools/run-tests.ps1` 종료 0. Jakarta Servlet API 6.0으로 전체 소스 68개를 컴파일했고, 공유 계약 예시 18개와 테스트 클래스 29개가 통과했다(실패 0). 이전 알림에서 최신 공고를 요청하고, 최신 상태가 취소·확인 중이거나 스냅샷이 다른 회원 소유일 때 버튼을 숨기는 회귀 테스트를 통과했다. `node --check src/main/webapp/js/inbox.js` 및 `git diff --cached --check` 종료 0.
- [상태] 제브리스 `feat/P2-H-preparation-client`의 로컬 커밋 `b6515a4`. 확인 범위는 합성 데이터와 로컬 테스트다. 실제 Tomcat에서의 JSP 화면, 승인된 공고 공급, 기획안 비교 화면, WorkStore 업무 생성이 남아 있다. 롤백은 해당 커밋을 되돌리면 된다.

---

## 2026-12-02 · Codex · P2-H 기본 서버 연결

- [착수] 구인윤 기본 서버에 명시적으로 설정한 별도 준비 원장을 연결한다. Enterprise V15 검증과 격리를 유지하며 임시 DB로만 테스트한다.
- [구현] `CAREERON_V1_PREPARATION_DIR`와 `CAREERON_V1_PREPARATION_WORKSPACE`가 함께 설정될 때 지정 디렉터리의 `preparation.sqlite`를 연결한다. 기회와 준비 요청은 같은 파일과 작업 공간을 사용한다. 서버 종료 시 파일 연결을 닫는다.
- [확인] 기본 서버를 임시 DB에서 열어 설정 없음 503과 파일 미생성, 다른 작업 공간 공고 404, 성공 후 재시작과 같은 결과 재전송을 확인했다. 하드링크를 거부하고 Enterprise DB에 준비 요청 테이블을 추가하지 않는다. 집중 6/6.
- [리뷰] 새 파일에는 SQLite application ID를 설정하고 기존 파일은 읽기 전용으로 먼저 확인한다. 다른 DB 또는 Enterprise DB로 연결된 파일을 열지 않는다. 공고 GET과 준비 POST를 다른 원장에 묶는 설정은 파일 생성 전에 거부한다. 중단된 초기화로 남은 빈 파일은 자동 채택하지 않는다.
- [검증] `cd67599`에서 `node --test test/api-v1-preparation.test.mjs` 6/6, exit 0. `git diff --check ff4904b...HEAD` exit 0. `npm run verify` 821개 중 809 통과·0 실패·12 건너뜀, exit 0. 확정 공고 공급과 WorkStore, 제브리스 화면은 다음 작업이다.

---

## 2026-12-02 · Codex · P2-H 제브리스 로그인 기반 호출

- [구현] 제브리스 `feat/P2-H-preparation-client`에 `/api/preparation` GET·POST를 연결했다. 기존 로그인·CSRF 필터를 적용하고, 세션 회원 ID로 기존 계정 연결에서 익명 `userRef`를 가져온다. 브라우저 입력은 요청 ID·공고 ID·revision이며, 개인 조건은 비어 있는 객체로 보낸다.
- [구현] 제브리스 서비스 자격 증명은 `JEBRIS_CAREERON_SERVICE_TOKEN`을 사용한다. 기존 HTTPS·응답 용량 제한·리다이렉트 차단을 재사용한다. 호출 대역에서 요청 헤더·본문과 타인 응답 거부를 검증했다.
- [확인] 제브리스 `f95713e`에서 Servlet API JAR, 공유 계약 경로, `JEBRIS_REQUIRE_NODE=1`을 설정하고 `powershell -NoProfile -File tools/run-tests.ps1` 실행, exit 0. 전체 소스 68개 컴파일, 클래스 29/29, 공유 fixture 18/18. 독립 코드 리뷰 뒤 토큰 길이와 응답 상태, 연락처 형태 식별자 전송 차단을 검증했다.
- [남음] 브라우저 버튼과 기획안 비교 화면, 운영 서버 연결 및 WorkStore 업무 생성이 남았다.

---

## 2026-12-02 · Codex · P2-H 로컬 API 및 요청 원장

- [착수] P3-A `0573a16` 위에 준비 요청 전용 worktree를 만들었다. 요청자 범위와 멱등 테스트부터 작성한다. 임시·메모리 SQLite만 사용한다.

- [확인] 초기 통합 실패는 기존 라우터 테스트의 가짜 POST 경로가 실제 준비 요청 경로와 겹친 데서 발생했다. 가짜 경로를 별도 이름으로 옮겨 기존 검증을 유지했다.
- [구현] 재전송은 workspace 범위의 준비 요청 원장에서 판정한다. 요청과 기획안 2개, 공고 revision, 준비 단계는 한 트랜잭션에서 저장한다. 저장 담당자를 설정한 로컬 서버에만 활성화된다.
- [리뷰] 준비 요청 원장과 공고 원장을 같은 SQLite 연결과 workspace로 묶었다. 작업 공간 A에만 공고가 있을 때 B의 준비 요청이 거부되는 회귀 테스트를 추가했다.
- [검증] `ff4904b`에서 `node --test test/api-v1-preparation.test.mjs test/proposal-drafts.test.mjs test/api-v1.test.mjs` 38/38, exit 0. 새 집중 테스트는 5개다. `npm run verify` 820개 중 808 통과·0 실패·12 건너뜀, exit 0. `git diff --check feat/P3-A-proposal-drafts...HEAD` exit 0.
- [남음] 운영 저장 연결과 제브리스 로그인 사용자 기반 호출, WorkStore 업무 생성이 남았다. 로컬 API 응답 형식과 상태를 API.md에 명시했다.

---

## 2026-12-02 · Codex · P3-A 기획안 초안 생성

- [확인] 격리 브랜치 `0573a16`에 `draftOpportunityProposals`를 구현했다. 장학금은 자격·증빙 우선과 접수 마감 역산을 비교하고 개발 단계가 없다. SW 대회는 사용자 시나리오와 기술 의존성 검토를 비교한다. 각 경로는 조사·기획·검토 단계와 v1 계약에 맞는 초안 2개를 반환한다.
- [확인] 현재 공고 revision, 공식 출처, 접수 가능 상태, 마감 상태를 검사한다. 확인된 구조화 자격·마감은 출처 참조와 함께 담고, 누락·불명확한 조건은 가정에 기록한다. 타입이 자유로운 자격 값은 복사하지 않는다. 재시도는 요청에 기록한 동일한 생성 시각이 필요하다. 비용 숫자 0은 계약상 미산정 표시이며 부담은 `unknown`이다.
- [확인] `node --test test/proposal-drafts.test.mjs` 5/5, exit 0. 메모리 SQLite 원장 개정 뒤 이전 요청을 거부하고 날짜·시각 마감 경계를 검증했다. `git diff --check develop...HEAD` exit 0. 변경 도중 전체 실행 한 번은 801 통과·1 실패·12 건너뜀이고 상세는 보존하지 않았다. 최종 커밋의 `npm run verify`는 815개 중 803 통과·0 실패·12 건너뜀, exit 0.
- [다음] P3-A는 진행 중이다. 호출자는 P2-H에서 요청자 권한·멱등과 저장 시각을 보장해야 한다. 생성 결과를 기획안·업무 원장과 비교 화면에 연결한다. 사용자 승인과 개발 실행은 후속 작업이다.

---

## 2026-12-02 · Codex · 전체 백로그와 공고 수집·AI 어댑터 검증

- [확인] P0-06 완료. 독립 이설 `f2faf21`과 통합 Discord `d7aa23f`의 후보 테스트 파일 blob이 일치한다. 두 앱에서 각각 `node --import tsx --test tests/opportunity-candidates.test.ts` exit 0, 7/7. 부분 수집 보존, GPT 리드와 공식 원문 링크, 동명 공고 분리와 가능한 중복 표시, 토큰 없는 내보내기 확인.
- [확인] P4-A `4e47db2`에 AI Hub 어댑터 작업본과 회귀 테스트를 저장했다. 규칙 경로에서 모델 호출 0, 미승인 호출 차단, 응답 대기·재시도 상한, 할당량 차단 중 이전 요청의 성공과 지연 재시도 차단, 복구 요청 1개를 검증했다. 합성 공고 5건과 잘린 인용·모호한 마감·근거 없는 값으로 검증했다. 근거가 부족한 응답은 캐시에 넣지 않는다.
- [확인] P4-A에서 가짜 fetch 기반 `node --test test/ai-hub.test.mjs test/eval-opportunity-extraction.test.mjs` 12/12, exit 0. `npm run verify` 822개 중 810 통과·0 실패·12 건너뜀, exit 0. develop 기준에서는 810개 중 798 통과·0 실패·12 건너뜀, exit 0.
- [확인] P4-C 구인윤 작업본에서 `node --test test/ai-usage.test.mjs` 11/11, exit 0. 구인윤 실 서버·제브리스 연결은 미구현 상태다. 제브리스 develop은 `44d1789`에서 깨끗하다.
- [결정·다음] 백로그 97개 중 43개 완료, 54개 남음. 단계별 범위는 ROADMAP을 확인한다. P3-A → P3-B → P3-C와 X-1이 P5-A의 선행 작업이다. P4-A는 로컬 브랜치 단계이고, 실제 모델의 정확도와 공개 공고 평가·예산 통합은 별도 검증이 필요하다.

---

## 2026-12-02 · Codex · Discord 독립 리뷰 보완과 API 문서 현행화

- [확인] X-9 독립 리뷰에서 생성 시 권한 재확인 누락, 명시한 이름을 통한 삭제 확인 누락과 대상 카테고리 권한 부족을 확인했다. 회귀 테스트 3개가 실패하는 것을 확인한 뒤 생성·기존 모달 권한 확인, 양쪽 삭제 경로의 비공개 확인, 실제 대상 카테고리 권한 확인을 추가했다. 삭제 버튼의 취소·거부 뒤 채널 생성 호출도 제거했다. `76e0bde`에서 타입 검사·diff 검사 exit 0, Discord 234/234.
- [남은 X-9] 봇 토큰에 보이는 비공개 저장소를 Discord 서버에 노출할 범위를 창업자에게 확인 요청했다. 그 정책이 없으면 picker·수동 경로와 로그 메시지의 수신 범위를 확정할 수 없다. 이름 기본 제안, 커밋 작성자 기반 후보, 토큰 없는 fallback 안내, 저장소 중복 매핑, 연동 중간 실패 시 보상과 삭제 재시도도 남았다. 자세한 경로는 `project-create-flow.ts`, `github-account-discord.ts`, `project-setup.ts`, `webhook-server.ts`.
- [확인] X-10 독립 리뷰 지적을 반영했다. 시간 수정은 시작·종료만 PATCH하고, 변경하지 않은 기간은 선호에 덮어쓰지 않는다. 스크럼은 기존의 혼합 구분자 입력을 유지하고, TODO 없이 명령 옵션에 넣은 DID는 입력 방법을 안내한다. 자동완성에서 볼 수 없는 카테고리를 제외하고, 메뉴·이력·게시에서 대상 스크럼 채널 권한을 확인한다. `b595979`에서 타입 검사·diff 검사 exit 0, Discord 237/237. 앞선 집중 실행에서 Windows 임시 디렉터리 정리 `EBUSY` 1회 발생 후 해당 테스트의 삭제를 비동기 재시도로 전환했다.
- [확인] 2차 리뷰 뒤 X-9는 `9359e74`에서 생성 시 서버 단위 권한을 검사하고, 거부나 만료된 상호작용에서 전체 프로젝트 채널 보수 호출을 제거했다. 삭제 직전에는 사용자와 봇의 카테고리·하위 채널 권한을 외부 정리보다 먼저 확인한다. 비공개 저장소 범위와 카테고리가 사라진 경우의 복구 절차는 남았다.
- [확인] X-10 독립 2차 리뷰에서 시작만 바꿔도 기본 길이가 바뀌는 사례를 재현했다(60분 저장, 기대 90분). 새 일정 또는 이슈 연결 일정을 등록할 때 종료 시각을 직접 입력한 경우만 기본 길이를 학습한다(`7c0006d`, 독립 재검토 확인).
- [확인] Windows 임시 폴더 정리에서 `EBUSY`가 발생했다. 테스트 대역만 쓰는 연동 테스트는 작업 디렉터리를 바꾸지 않도록 했고, 파일 fixture가 필요한 입력 테스트는 임시 경로 이동 전에 TS 로더를 준비한다. 최종 `9359e74`와 `1822398` 각각 `git diff --check develop...HEAD`, `npm run typecheck:discord`, `npm run test:discord` exit 0. Discord 234/234, 237/237. 앞선 `76e0bde`와 `7c0006d`의 `npm run verify`는 각각 798 통과·0 실패·12 건너뜀.
- [확인] API.md의 누락된 V15 오류 표, 본문 크기, 원격 접근 조건, 후보 원장 페이지, 이벤트 커서 규칙을 코드와 맞췄다. 기존 계약은 `contracts/v1`의 스키마를 참조한다. `node --test test/api-v1.test.mjs test/api-v1-candidates.test.mjs test/api-v1-events.test.mjs` 47/47, exit 0.
- [다음] X-10은 X-9와 별도로 리뷰·통합 승인을 받을 수 있다. 순차 통합 시 양쪽 테스트 등록과 interaction 라우팅을 확인한다.

---

## 2026-12-02 · Codex · Discord 입력 개선과 AI 작업본 점검

- [확인] X-9를 `4ddfc99` 위로 rebase하고 끝 빈 줄을 정리해 `96f8f63`으로 저장했다. 토큰 없이 `npm run typecheck:discord` exit 0, `npm run test:discord` 첫 실행 exit 1(231 통과·1 실패, 상세 원인 미확정), 로그를 보존한 재실행 exit 0(231/231), `npm run verify` exit 0(810개, 798 통과·0 실패·12 건너뜀). `git diff --check develop...HEAD` exit 0.
- [확인] X-10에서 기존 날짜·시간 변경을 보존하고 스크럼 다중 선택, 카테고리·스레드의 프로젝트 자동 인식, 줄바꿈·쉼표 입력을 연결했다. 모달과 직접 입력은 같은 저장 함수를 사용하며, 대상 스크럼 채널을 볼 수 없는 사용자의 게시를 차단한다. 구현 `82b1be4`, 사용 안내 `9fb5c65`.
- [확인] X-10 집중 실행 `node --import tsx --test --test-reporter=spec tests/ux-scrum.test.ts tests/ux-time-flows.test.ts tests/ux-time-picker.test.ts`에서 기존 세 파일 기준 24 통과·10 실패를 재현했다. 구현과 접근 차단 회귀 테스트를 넣은 뒤 35/35, exit 0. rebase 뒤 `npm run typecheck:discord` exit 0, `npm run test:discord` 234/234, `npm run verify` 798 통과·0 실패·12 건너뜀, `git diff --check develop...HEAD` exit 0.
- [확인] `git merge-tree --write-tree --name-only feat/X-9-discord-project-ux feat/X-10-discord-input-ux` exit 1. 양쪽 테스트 목록이 `apps/discord/package.json`에서 충돌한다. `index.ts`와 README는 자동 병합 후보이며 합친 상태의 실행은 미검증이다.
- [확인] P4-A에서 `node --input-type=module -`로 합성 fixture 5건 구조 검증, 주입한 가짜 fetch를 통한 응답 및 캐시, 개인정보 입력의 호출 전 차단을 확인했다. P4-C `node --test test/ai-usage.test.mjs` 11/11, exit 0. 루프백 테스트에서만 테스트용 스코프를 주입하며, 실제 서버 조립점과 제브리스 보고는 연결되지 않았다.
- [다음] X-9·X-10에 권한과 외부 효과 관련 변경을 기록했다. 로컬 `develop` 통합은 독립 리뷰와 D20 창업자 확인 뒤 진행한다. 기능 브랜치에서 문제가 나오면 해당 작업 커밋을 되돌릴 수 있다. 원격·운영 변경과 AI Hub 실제 호출은 없었다.

---

## 2026-12-02 · Codex · 인수인계·브랜치 현행화

- [확인] `git status --short --branch`, `git worktree list --porcelain`, `git ls-remote --symref` 결과 구인윤 `2f629a1`, 이설 `f2faf21`, 제브리스 `44d1789`의 로컬·원격 develop SHA가 조회 시 일치했다. 3개 기준 worktree는 깨끗했다. 구인윤과 제브리스 main의 SHA는 각각 `88482c3`, `3197f9c`였다.
- [확인] `gh run view` 로그에서 현재 develop의 CI 3건 성공을 확인했다. 구인윤 [CI](https://github.com/guinyoon/career-on/actions/runs/46815941126)는 796 통과·0 실패·14 건너뜀, Discord 199/199, 타입 검사 성공. 이설 [CI](https://github.com/sunwoo162/iseol-bot/actions/runs/46773583292)는 148/148. 제브리스 [CI](https://github.com/sunwoo162/jebris/actions/runs/46812605689)는 전체 컴파일 66개, 러너 28·0 실패, 배포 가드 30/30. 제브리스 독립 CI는 공유 fixture를 건너뛴다.
- [확인] 제브리스 로컬에서 `JEBRIS_REQUIRE_NODE=1`, `JEBRIS_CONTRACTS_DIR` 및 Servlet API 6.0.0 JAR 경로를 지정한 뒤 Git Bash `tools/run-tests.sh --fetch-servlet-api` exit 0. 공유 fixture 18건과 클래스 28/28, 전체 컴파일 66개, 배포 가드 30/30.
- [확인] X-9의 현재 HEAD는 `db59331`이다. `db73415`·`db59331` 두 커밋과 깨끗한 worktree를 확인했다. 토큰 없이 `npm run typecheck:discord` exit 0, `npm run test:discord` 두 번 모두 exit 0 및 231/231, `npm run verify` exit 0 및 798 통과·0 실패·12 건너뜀. 이전 EBUSY는 이번 두 실행에서 재현되지 않았다. `git diff --check develop...HEAD` exit 1로 `project-hub.ts:293` 끝 빈 줄을 확인했고, 이번 문서 점검에서 기능 브랜치는 건드리지 않았다.
- [확인] X-10, 구인윤 P4-A·P4-C는 기존 worktree에 미커밋 또는 미추적 파일이 남았다. 제브리스 P4-C는 develop과 같고 변경이 없다. 네 작업을 통합 완료로 표시하지 않았다.
- [확인] 열린 PR은 구인윤 #1, 이설 #506·#507이었다. 제브리스 원본·포크는 0개였다. 이슈가 활성인 세 원본 저장소의 GitHub 마일스톤은 0개였다.
- [확인] ADR-015 본문이 D15에 따라 accepted임을 확인하고 아키텍처 색인을 맞췄다. 로드맵에서 이미 통합된 작업을 빼고 재개 순서를 현행화했다. 운영 실행과 원격 변경은 수행하지 않았다.

---

## 2026-12-02 · Claude (조율자) · 4차 묶음 통합과 5차 묶음 착수

**창업자 확인 2026-12-02:** "진행해" → P1-D2·P1-K·P2-C2·P2-D 통합, P2-D 기본값 2건 수용(D17·D18), 5차 묶음 착수.

| 저장소 | 통합 (squash) | 재검증 [확인] |
|---|---|---|
| 제브리스 | P2-C2 `ffaf04c` → P2-D `1627968` | `JEBRIS_REQUIRE_NODE=1 bash tools/run-tests.sh --fetch-servlet-api` exit 0, 테스트 클래스 25/25, 전체 컴파일 61, 배포 가드 30/30. PowerShell 러너 25/25 |
| 구인윤 | P1-D2 `fde989c` → P1-K `794afa2` (P1-K는 rebase 충돌 없음) | `npm ci --ignore-scripts` 후 `npm run verify` exit 0, 769/757/0/12, 핵심 import 659개. `typecheck:discord` 0, `test:discord` 193/193(=169+24, 토큰·키 없이). `node scripts/generate-erd.mjs`로 ERD를 스키마 V14 기준으로 재생성 |

- HANDOVER를 전면 갱신했다: 결정 D17–D20, 저장소 현황, 통합된 기능 목록, **실행하지 않은 운영 작업 표**(운영 DB V14 이전, Oracle SQL 03·04, 이설 봇 전환, 학교 서버 배포), 5차 묶음 표.
- 5차 묶음 설계: 새 DB 테이블이 필요한 작업이 다시 겹치므로 스키마 V15는 P0-12(+P0-11) 한 작업자만 소유한다. X-1·F-1·P1-K2는 V15 통합 뒤로. P1-D3는 원장 조회 보강만(저장 필드 추가는 계약 제안 승인 뒤). P2-F2는 AI Hub 실호출 허가(B4)가 필요해 보류.
- 착수: P0-12+P0-11, P1-D3, P0-08+P0-09(구인윤) / F-17, S0-14(제브리스). `npm run program:check`로 소유 경로 겹침 0.
- [확인] S0-14 완료 → 조율자 재검증 후 통합 (제브리스 `934fc4c`, risk 없음). 바뀐 파일은 `.claude/skills/`뿐, `bash -n create-pr.sh` 통과, 러너 25/25. README가 실제 스킬 6개만 안내하고(없는 7개 제거), Kotlin/Spring 규칙을 Java Servlet·JSP·JDBC 실정으로 바꿨다. push·PR·GitHub 답글 단계는 창업자 승인 전에는 멈추고 초안만 남긴다. `setup_db.bat`·`02_schema.sql`이 테이블을 DROP한다는 경고를 디버깅 스킬에 넣었다.
- [확인] P1-D3 완료 → 조율자 재검증 (`574dc83`, develop `00c3913` 위, 스키마 변경 0). `npm run verify` 780/768/0/12, `test:discord` 193/193. 원장이 출처별 마지막 시도·완료·부분·실패 시각, 연속 미완료 실행 수, 최신 실행 신규 수를 직접 내놓고 출처 상태는 그것을 읽는다. 예상 출처 목록은 백엔드 등록부로 옮겼고 수집기 목록과 일치를 테스트로 고정. `/v1/candidates/ledger`는 키셋 페이지를 지원하고(파라미터 없으면 Discord용 전체 보기 그대로), 검증 전 후보 읽기는 `discord`·`jebris` 주체만 허용. **남은 연결:** 후보 배치 1MiB 본문 제한은 `router.mjs`(P0-12 소유) 변경이 필요해 P0-12 작업자에게 요청했다. 합친 뒤 P1-D3 테스트의 413 단언을 201로 바꾼다. API.md §2.2.1(페이지 응답 모양·주체 제한)은 통합 때 조율자가 갱신. 창업자 확인 대기 (security).
- [확인] F-17 완료 → 조율자 재검증 후 통합 (제브리스 `44d1789`, risk 없음). 두 러너 28/28, 전체 컴파일 66. 브리핑 문구는 규칙 템플릿만 쓰고, 브리핑 경로 파일 9개에 채팅 모델 호출이 있으면 실패하는 검사(변이 확인). 음성 변환은 회원이 켰고 방해 금지 시간이 아닐 때만, 버튼을 눌렀을 때만(자동 재생 없음). 생성 시점은 화면·API를 열 때(스케줄러 없음, DB 키로 중복 없음). 미검증: JSP 컴파일(Tomcat), 실제 supertonic, 음성 명령 "브리핑 읽어 줘" 연결.
- [확인] P0-08·P0-09 완료 → 조율자 재검증 후 통합 (구인윤 `664ad6f`, risk 없음). `@types/node` ^22.13.0, 루트·앱 lockfile 모두 갱신(`apps/discord` `npm ci --dry-run` 통과). Figma·Notion 토큰이 없어도 `/project delete`의 나머지 정리와 다른 연동 폴링이 계속된다. `verify` 769/757/0/12, `test:discord` 199/199. 작업자 첫 실행의 780 수치는 다른 worktree 결과로 보이며 조율자 재실행은 기준선과 일치. `npm ci`가 보고한 보안 경고 12건은 새 태스크 S0-19로 등록.
- 창업자 확인 2026-12-02: P1-D3 통합 (`64e410a`, verify 780/768/0/12, discord 199/199).
- 창업자 요청: "디코봇도 사용자가 일일이 값 넣지 않게". 조율자 조사 결과 직접 입력 지점: `/project create` 모달(이름·GitHub 주소 2개 필수, 저장소 2개 강제), `/scrum`의 프로젝트 옵션(프로젝트 채널 안에서도 다시 선택)과 쉼표 구분 TODO, 일정·작업 모달의 날짜 자유 입력(해석 결과 미표시), `/github connect` 사용자명 입력. 새 태스크 X-9(프로젝트·맥락·GitHub)와 X-10(날짜 빠른 선택·스크럼·작업 입력)으로 나눠 착수. 슬래시 명령 정의가 바뀌면 운영 반영 때 명령 재등록(`register:prod`)이 필요하다(창업자 승인).
- [확인] P0-12+P0-11 완료 → 조율자 재검증. develop 위 rebase 뒤 P1-D3과의 통합 실패 2건(ext 주체에 manifest 필요, 1MiB 본문 제한이 실제로 켜짐)을 조율자 커밋 1개로 맞췄다. `npm run verify` 810/798/0/12, `typecheck:discord` 0, `test:discord` 199/199. 회사 DB **스키마 V15**: 멱등 키를 SQLite에 30일 보관(재시작 뒤 재생), 잘못된 토큰 60초 5회 → 429, 원격 접근은 허용 호스트·신뢰 프록시·https 전달 헤더가 모두 있을 때만(기본은 이 PC만), 확장 범위를 manifest 권한 안으로 제한, `GET /v1/events?cursor=` 이벤트 피드. 새 환경 변수 3개(`CAREERON_V1_ALLOWED_HOSTS`, `CAREERON_V1_TRUSTED_PROXIES`, `CAREERON_V1_EXTENSION_MANIFESTS`). **운영 영향:** 운영 DB는 V15 스크립트(`db:migrate:v15*`)로 이전, V14 스크립트는 거부된다. API.md 갱신 목록(오류 코드 7개, 본문 제한, 이벤트 cursor 규칙, 원격 접근)과 계약 제안(`candidate.batch_recorded`)은 통합 때 조율자가 반영. 창업자 확인 대기.
- 창업자 확인 2026-12-02: P0-12+P0-11 통합 (`7ecbcb6`, verify 810/798/0/12, discord 199/199). 스키마 V15 기준으로 ERD 재생성.
- X-9 1차 완료(`1ee0892`): `/project create`는 이름만 입력하고 저장소를 목록에서 선택(1–2개), `/github connect`는 후보 목록 선택 또는 즉시 확인되는 직접 입력, 프로젝트 채널 안의 `/project delete`는 프로젝트 자동 인식. 작업자 보고 test:discord 227/227. **조율자 리뷰에서 반려:** 저장소 1개 프로젝트는 frontend·backend 필드가 같은 저장소를 가리켜 커밋 피드·자동화 폴링이 알림을 두 번 올릴 수 있다. 저장소 중복 제거와 테스트를 추가하도록 작업자에게 돌려보냄(범위 확장 승인: github-commit-feed·github-automation-polling·review-workflow-install). 슬래시 명령 옵션 2개가 선택형으로 바뀌어 운영 반영에 명령 재등록 필요.
- 창업자 질의 "제브리스·구인윤이 AI Hub·GPT·Codex 다 쓰는 기획 맞지?"에 코드 기준으로 답했다: 제브리스는 AI Hub flash-next·supertonic 사용 중(embeddinggemma 미사용), 구인윤은 AI Hub 미연결(P4-A)·로컬 Qwen 파일럿, GPT는 수동 전달만(ADR-010), Codex 자동 실행은 차단(P4-B). 창업자: "사이트에서 키 만들면 됨" → D21 기록, B4 부분 해소, P4-A(blocked→in_progress)와 P4-C 착수. 개발·테스트는 가짜 AI Hub 서버로만 하고 실제 호출·평가 실행은 키 설정 뒤 승인.
- X-9 보완 완료 보고(`601d64a`, 저장소 1개 프로젝트의 폴링·설치 1회). 조율자 재검증은 창업자가 토큰 부족으로 중단하고 인수인계 저장을 요청해 미실행. 열린 작업과 다음 행동은 HANDOVER §4.1.

## 2026-12-02 · Claude (조율자) · 3차 묶음 통합과 4차 묶음 착수

**창업자 확인 2026-12-02:** "진행하고 다음 개발도" → 3차 묶음 5개 통합, 4차 묶음 착수.

| 저장소 | 통합 (squash) | 재검증 [확인] |
|---|---|---|
| 제브리스 | P2-G `3a26d31` → P2-C `1aca443` | `JEBRIS_CONTRACTS_DIR=… bash tools/run-tests.sh --fetch-servlet-api` exit 0, 테스트 클래스 16/16(8 + P2-G 4 + P2-C 4), 전체 컴파일 47, 배포 가드 30/30. PowerShell 러너 16/16 |
| 구인윤 | P1-A2 `ecc4249` → P0-10 `cc68ae3` → P1-D `d4be6a6` | `npm ci --ignore-scripts` 후 `npm run verify` exit 0, 737개 중 725 통과·0 실패·12 skip(678+18+19+10 일치), 핵심 import 647개 node:/src만. `typecheck:discord` exit 0, `test:discord` 토큰 없이 162/162 |

- squash 커밋 제목은 각 브랜치 첫 커밋 제목을 썼고 본문에 브랜치 커밋 목록을 넣었다. 9개 worktree 대신 이번 5개 worktree를 정리했다.
- 운영 실행 없음: 운영 DB v13 이전, Oracle SQL 03 실행, 이설 운영 봇 전환은 각각 별도 승인.

**4차 묶음 설계 (병목 정리)**

- 새 영속 데이터가 필요한 작업(P0-12, P0-11, X-1, F-1, P1-K의 WorkStore 이전)은 모두 회사 DB 스키마(`store.mjs`, digest 고정)를 바꿔야 한다. 동시에 고치면 충돌하므로 **이번 묶음에서는 P1-D2만 스키마를 소유**하고 v14로 후보 원장을 편입한다. 나머지는 v14 통합 뒤 묶음으로 미뤘다.
- P1-K는 범위를 나눴다: 이번에는 Google 토큰 평문 제거·OAuth state·상태 파일 원자적 쓰기, WorkStore 이전은 새 태스크 P1-K2.
- 새 태스크 P2-C2(알림함 화면·실제 전송 연결·동기화 시점)를 만들었다. P2-D는 관심 저장을 위해 Oracle SQL 04와 DAO를 소유한다.
- 착수: P1-D2, P1-E, P1-K(구인윤) / P2-D, P2-C2, F-16(제브리스). `npm run program:check`로 소유 경로 겹침 0.
- [확인] P1-E 완료 → 조율자 재검증 후 통합 (`e7e8ad5`, risk 없음이라 §5.1에 따라 조율자 통합). 작업자가 손대지 못한 `apps/discord/package.json` 테스트 목록에 새 테스트 1줄을 조율자가 추가. `npm run verify` 747/735/0/12, `test:discord` 165/165, `typecheck:discord` 0. `summarizeSourceHealth`는 모든 출처 완료일 때만 "새 공고 없음"을 쓰고, 생성한 실패 조합 112건에서 금지 문구 0. 수집기는 출처별 `sourceStats`(페이지 수 등)를 추가로 돌려준다. 원장 API 요청 5건(페이지 수 저장, 출처별 마지막 시도·부분·실패 시각과 연속 실패 수, 최신 실행 신규 수, 저장 위치를 감춘 열기 함수, 예상 출처 목록)을 P1-D2 작업자에게 전달.
- [확인] F-16 완료 → 조율자 재검증 후 통합 (제브리스 `1d338b9`, risk 없음). `JEBRIS_REQUIRE_NODE=1 bash tools/run-tests.sh --fetch-servlet-api` 17/17, GestureCommandsTest가 Node vm으로 명령 규칙 41개 확인. 박수 두 번 → 호출(되돌리기 4초), 손 흔들기·Esc → 취소, 손바닥 1초 → 말 멈춤, 🙌/☝️/👍 → 카드 다음·이전·선택 이벤트, ✌️ → 카드 닫기(한 번 더 해야 실행). 제스처로 승인하는 명령은 없다. 기존 기능(홀로그램, 제스처 10종, 박수 감지)은 그대로. 미검증: 실제 브라우저·카메라(작업자 보고의 수동 시험 8단계 필요).
- [확인] P1-K 완료 → 조율자 재검증. develop 위로 rebase하며 `apps/discord/package.json` 테스트 목록 충돌 2회를 양쪽 테스트를 모두 남기는 방식으로 해결(`e7a6aec`). `typecheck:discord` 0, `test:discord` 189/189(토큰·키 없이), `verify` 747/735/0/12. Google 토큰은 `data/google-oauth.enc`에 AES-256-GCM으로 저장, 키는 `GOOGLE_TOKEN_KEY`. 키가 없으면 캘린더만 꺼지고 봇은 동작. OAuth state(1회용·5분), 루프백 리다이렉트만. 상태 파일 9곳 원자적 쓰기. 운영 이전 절차·되돌리기는 `apps/discord/docs/operations/google-token-encryption.md`. **운영 영향:** 키 없이 새 버전으로 바꾸면 캘린더가 꺼진다. 창업자 확인 대기.
- [확인] P2-C2 완료 → 조율자 재검증 (F-16 포함 develop 위 rebase, 21/21, 전체 컴파일 53). 창업자 확인 대기 (external-effect, 실제 전송은 기본 꺼짐).
- [확인] P2-D 완료 → 조율자 재검증 (`ad4cb04`, 21/21, 전체 컴파일 55, SQL 04 CREATE만). P2-C2+P2-D 임시 결합 25/25·전체 컴파일 61. 창업자 확인 대기 (data-migration). 결정 필요 2건: 방해 금지 시간에 긴급 알림 기본 보류, 조건 일치 판단은 아직 '추천 켜짐'만.
- P1-D2 작업자가 사용량 한도(5시간)로 중단됐다가 재개. 중단 시점: 커밋 3개(`e5f4414` V14 편입, `aab8162` /v1 후보 엔드포인트, `16ac90f` 출처 상태 읽기 경로), 미커밋 v14 이전 스크립트·테스트. 작업 손실 없음.
- [확인] P1-D2 완료 → 조율자 재검증 (브랜치 `feat/P1-D2-ledger-v14` `6b0d989`, develop `baee7ef` 위, 커밋 7개). `npm run verify` 769/757/0/12, 핵심 import 659개 node:/src만, `typecheck:discord` 0, `test:discord` 169/169. 후보 원장을 회사 DB 스키마 **V14**에 편입해 백업·복구가 원장을 포함한다. `scripts/migrate-enterprise-data-v14.mjs`(`--plan`·`--apply`·`--import-ledger`·`--list-legacy-receipts`)는 V12·V13 DB 모두 받는다. `/v1/candidates/batches`(candidate:ingest, Idempotency-Key = batchId, 재시작 뒤에도 재생)와 `/v1/candidates/ledger`(opportunity:read). Discord 원장 모드는 HTTP로 읽고(루프백만), 수집→기록→내보내기 주기 실행은 잠금이 있는 `npm run candidates:cycle`(OS 스케줄러용, 설치 안 함). **운영 영향:** 이 브랜치를 합친 코드는 V13 DB에서 후보 경로를 열지 않는다(503·exit 1). 운영 DB에는 P1-A2의 V13 스크립트 대신 V14 스크립트를 쓴다. 남은 일은 새 태스크 P1-D3. 창업자 확인 대기 (data-migration).

## 2026-12-02 · Claude (조율자) · 3차 병렬 묶음 착수

- 창업자 승인: P0-10, P1-D, P1-A2, P2-C 착수 (P2-G는 앞서 착수). 기준: 구인윤 `develop` `7237a94` 이후, 제브리스 `develop` `a2ccc24`.
- 소유 경로 분리: P0-10은 `src/api-v1/`·`src/server.mjs`, P1-D는 `src/intake/`와 이설 수집 서비스 2개, P1-A2는 v13 이전 스크립트·`package.json`, P2-C는 `extension/opportunity/`·`sql/`·알림함 DAO/DTO, P2-G는 컨트롤러·필터·webapp. `npm run program:check`로 겹침 0 확인.
- 같은 이유로 P1-K는 P1-D 뒤로 미뤘다 (`apps/discord/src/services/` 겹침). P0-08·P0-09의 소유 경로를 P1-C 이후 위치(`apps/discord/...`)로 바꿨다.
- 구인윤 GitHub Actions: push 후 워크플로 0개, 실행 0회 [미확인: 조직 Actions 정책]. 창업자 확인 요청.
- [확인] P2-G 완료 보고 → 조율자 재검증 (브랜치 `fix/P2-G-web-security` `399239b`, develop `a2ccc24` 위). `JEBRIS_CONTRACTS_DIR=… bash tools/run-tests.sh --fetch-servlet-api` exit 0: 테스트 클래스 12/12, 전체 컴파일 37개, 배포 가드 30/30. 리뷰한 핵심: `CsrfFilter`(GET·HEAD·OPTIONS·TRACE 외 전부 토큰, 상수 시간 비교, `/api` 미로그인 401·토큰 오류 403), 로그아웃 GET 405, 로그인 제한(아이디 5회·IP 20회/15분, 429, 존재 여부 비노출, 최대 1만 항목), `/api/chat` `X-Request-Id`(회원별 16개·전체 256개·10분, 처리 중 중복은 한 번만 실행, 성공만 저장). 미검증: Tomcat·브라우저 실제 동작, 리버스 프록시 뒤 IP 제한. 창업자 확인 대기 (risk:security).
- [확인] P1-A2 완료 보고 → 조율자 재검증 (브랜치 `feat/P1-A2-v13-migration` `dd9365e`, develop `c2ca119` 위로 rebase, 4파일 +408, `src/` 변경 0). `node --test test/migrate-enterprise-data-v13.test.mjs` exit 0 18/18, `npm run verify` exit 0 708/696/0/12 (기준 690/678 + 18). 스크립트는 `--plan`(읽기 전용)·`--apply`(백업 후 한 트랜잭션, COMMIT 전 행 단위 SHA 대조)·`--list-legacy-receipts`. 레거시 receipt에는 digest를 만들지 않고 수동 대사 절차를 `docs/DEV-v1-staging-schema-v13-migration-2026-12-02.md`에 적었다. `npm run import:intake`는 이전 뒤 초기 intake 재전송에 409를 받는다(의도). 미검증: 실제 운영 DB, exit 1(롤백)·exit 3 경로. 창업자 확인 대기 (risk:data-migration). 브랜치는 원격에 백업.
- [확인] P0-10 완료 보고 → 조율자 재검증 (브랜치 `feat/P0-10-v1-api-auth` `10461af`, develop `041331b` 위로 rebase, 8파일 +937, `src/server.mjs`는 5줄). `node --test test/api-v1.test.mjs` exit 0 19/19, `npm run verify` exit 0 709/697/0/12, 핵심 import 637개 node:/src만. 리뷰: 설정에는 토큰 SHA-256만 둔다(`CAREERON_V1_PRINCIPALS`), 모든 digest를 `timingSafeEqual`로 끝까지 비교, 설정 없음 401·설정 오류 503, 개인 필드 422(값 미노출), `Idempotency-Key` 같은 본문 재생·다른 본문 409·메모리 1000개/24시간, 루프백 Host만 허용, 실제 쓰기 엔드포인트는 아직 없음. 미구현 항목은 새 태스크 P0-12로 등록. 창업자 확인 대기 (risk:security). 브랜치 원격 백업.
- [확인] P2-C 완료 보고 → 조율자 재검증 (브랜치 `feat/P2-C-opportunity-inbox` `0b5959c`, 제브리스 develop `a2ccc24` 위, 새 파일 17개 +2108, 기존 파일 변경 0). `JEBRIS_CONTRACTS_DIR=… bash tools/run-tests.sh --fetch-servlet-api` exit 0: 테스트 클래스 12/12(기준 8 + 새 4), 전체 컴파일 43개, 배포 가드 30/30. `sql/03_notification_inbox.sql`에 DROP·ALTER·DML 없음, DAO의 조회·수정 9곳 모두 `member_id = ?`. 회원별 고유 키(member, notice_key)로 재전송·반복 알림 중복 0, 다른 회원 접근 차단 테스트. 미검증: Oracle 실행, 실제 `/v1/ext/opportunity` 응답 형식(`data.items` 가정), Tomcat. 후속: P2-B의 전송 생성 함수 공개, 관심·조건 저장, `sync` 호출 주기, 알림함 화면. P2-G와 파일이 겹치지 않아 순서대로 통합 가능(합치면 테스트 클래스 16개 예상). 창업자 확인 대기 (risk:data-migration). 브랜치 원격 백업.
- [확인] P1-D 완료 보고 → 조율자 재검증 (브랜치 `feat/P1-D-collector-ledger` `1946355`, develop `dd99d33` 위로 rebase, 8파일 +1167). `npm run verify` exit 0 700/688/0/12, 핵심 import 633개 node:/src만, `typecheck:discord` exit 0, `test:discord` 토큰 없이 162/162(기준 151). 수집기가 출처별 v1 candidate 배치(출처 상태 포함, 실패 출처도 빈 배치)를 만들고 `src/intake/cli.mjs record`가 계약 검사 후 원장에 기록, 같은 batchId·같은 내용은 재생·다른 내용은 409. Discord 피드는 `CONTEST_FEED_SOURCE=ledger`일 때만 원장 내보내기 파일을 읽고(기본값은 기존 동작 그대로), 파일이 없거나 오래되면 빈 목록이 아니라 오류. "새 공고 없음"은 모든 출처 완료일 때만. **설계 이탈:** 원장을 회사 DB 대신 별도 SQLite `candidate-ledger.db`에 둔다(회사 DB v13 스키마가 digest로 고정되어 v14 이전 필요). 백업 대상에 아직 없음. 소유 밖 수정 2곳은 조율자가 승인. 새 데이터 저장소라 risk:data-migration으로 분류, 창업자 확인 대기. 남은 일은 새 태스크 P1-D2. 브랜치 원격 백업.
- **3차 묶음 5개 모두 완료·재검증.** 통합은 창업자 확인 대기.

## 2026-12-02 · Claude (조율자) · 대기 브랜치 9개 통합과 원격 백업

**창업자 승인 (2026-12-02):** 원격 백업 push, 대기 브랜치 9개 통합(P0-07·P1-C 포함), 문서 현행화와 P2-G 착수.

**통합 (조율자 리뷰·재검증 후, 작성자는 Codex 세션)**

| 저장소 | 순서 · develop 커밋 | 재검증 증거 [확인] |
|---|---|---|
| 제브리스 | P0-05 `124e2f7` → P0-07 `e3eb392` → P2-A2 `636941e` → P0-03 `e9458bc` → P2-B `df0a176` (squash) | 단계마다 `bash tools/run-tests.sh --fetch-servlet-api` exit 0. 최종 Bash·PowerShell 러너 각 exit 0, 테스트 클래스 8개(공유 fixture 18건, 확장 일치 20건·모델 호출 0건), 전체 컴파일 33개, 배포 가드 30/30·ssh/scp 호출 0 |
| 구인윤 | P0-02 `f486fe5` → P1-B2 `2122ce9` → P1-G `df05924` (squash) → P1-C `027b14b` (`--no-ff`) | 세 squash 후 `npm run verify` exit 0, 690개 중 678 통과·0 실패·12 skip (636+30+3+9와 일치). P1-C 후 `npm ci --ignore-scripts` → verify 678/0/12, 핵심 import 623개 node:/src만, `typecheck:discord` exit 0, `test:discord` 토큰 없이 151/151. `f2faf21`이 develop의 조상(이설 커밋 510개 도달) |

- 리뷰 메모: P0-05는 Maven Central에서 받은 jar를 SHA-256으로 확인하고 https만 허용한다. P2-B는 기본 비활성이며, https·`/v1` 고정·리다이렉트 금지·응답 64KB 제한·확장별 토큰을 쓰고, 확장 답변은 음성 합성과 LLM 기록으로 보내지 않는다. P2-A2는 `LocalDate` 호출을 서울 자정 기준 `Instant`로 위임한다.
- 흠: P0-07 squash 커밋 제목이 마지막 커밋(`test(deploy)…`)에서 왔다. 내용은 가드 본체 포함. 로컬 이력이라 그대로 두었다.

**원격 백업**

- [확인] `sunwoo162/iseol-bot` `develop` `9b2bdab..f2faf21`, 포크 `sunwoo162/jebris`에 `develop`(`a2ccc24`)과 작업 브랜치 5개. 두 저장소 main은 변경 없음.
- push 전 미반영 커밋 전체에서 토큰·키 패턴 검사 0건.
- **구인윤:** 창업자 결정("나중에 비공개로 바꾼다, 그대로 사용")으로 `develop`을 `guinyoon/career-on`에 push했다 (B8). 처음에는 보류했다. 공개 저장소이고, 기준선 커밋 `fe579eb`에 `research/` 238개(외부 기관 공고 원문 HTML, 기관 연락처가 담긴 추출문, `__pycache__`)가 들어 있다. S0-09(첫 push 전 공개 검토)를 먼저 한다.
- [확인] 포크 GitHub Actions 첫 실행 성공: run 46774528460 (`a2ccc24`, 20초). Servlet API 다운로드·SHA 확인, 전체 컴파일 33개, 테스트 클래스 8개, 배포 가드 30/30. 공유 fixture가 없는 단독 체크아웃이라 SharedContractTest는 건너뜀(P0-03 후속).

**작업 관리 개선**

- `feature-list.json`에 `risk` 칸을 추가했다 (26개 항목, labels.yml의 5종). `check-feature-list.mjs`가 값 검사와 "2026-12-02 이후 done이 된 risk 항목은 `evidence.founderConfirmed` 필수"를 검사한다. 음성 프로브: 잘못된 값과 확인 날짜 누락 2건 → exit 1.
- 현행화: AGENTS.md·SETUP·WORKFLOW §1 기준선(678, 151, 8클래스), WORKFLOW §5.1(risk 칸, `--no-ff` 예외), FLOWS §4(P1-A·P1-B 결함을 수정 완료로), 제브리스 AGENTS(배포 가드), HANDOVER §3·§4·§5 B8.
- worktree 9개와 `.worktrees/*.log` 10개를 정리했다.

**다음:** S0-09 공개 검토 → 구인윤 push. P2-G 착수. 이어서 P1-D, P2-C, P1-K, P1-A2.

## 2026-12-02 · Codex · 실무 훈련과 세션 인수인계 적용

- 창업자가 제공한 프로젝트 관리, 개발·코드, GitHub·코드 리뷰, 제품 기획, 설계·의사결정, 배포·운영, 전산직·IT 행정 용어 84개를 [용어집](GLOSSARY.md)에 반영했다.
- [실무 연습](PRACTICE.md)에 인증 블로커 회의 예시와 제브리스의 알림 통합 회의 질문을 넣었다. 업무 보고, 코드 리뷰, 기술 영어와 발표, 전산직 실무 등 12개 능력마다 연습 과제와 확인할 결과를 연결했다.
- [로드맵](ROADMAP.md)에 에픽별 달성 증거와 다음 스프린트 초안을 추가했다. 일정·담당은 합의 대기다. GitHub 마일스톤은 이전 조회 기준 등록되지 않았다.
- [인수인계](HANDOVER.md)에 실제 다음 검토 커밋을 남겼다. [워크플로우](WORKFLOW.md)와 저장소 `AGENTS.md`에 토큰 3% 전 저장 기준을 추가했다. 잔량 표시가 있으면 10% 부근에 먼저 저장하고, 표시가 없으면 작업 단위마다 저장한다.
- [확인] `node scripts/check-feature-list.mjs` exit 0, 기존 89개 태스크 유효. Python 문서 검사에서 로컬 링크 37건, 분야별 용어 84개, 연습 항목 12개와 재개 태스크 의존성을 확인했다. `git diff --check` exit 0. 코드 변경과 제품 테스트 실행은 없었다.

---

## 2026-12-02 · Codex · 컴파일·스냅샷·마감 시각 병렬 묶음

| 작업 · 로컬 커밋 | 검증 증거 |
|---|---|
| P0-05 · `86813e7` | `powershell -NoProfile -File tools/run-tests.ps1 -FetchServletApi`와 Git Bash `tools/run-tests.sh --fetch-servlet-api` 각 exit 0. Java 17 대상 소스 29개 컴파일, 테스트 클래스 2/2. 별도 작업자 검증에서 다운로드·캐시 재사용·잘못된 SHA 차단을 확인했다. GitHub Actions의 실제 실행은 미확인이다. |
| P1-B2 · `c3f4dcc` | `node --test test/official-opportunity-discovery.test.mjs` 수정 전 exit 1(14 통과·3 실패), 수정 후 exit 0(17 통과). `npm run verify` exit 0, 639 통과·0 실패·12 skip. 합성 응답과 임시 저장소만 사용했다. |
| P2-A2 · `7e31da4` | 서울 마감 직후에도 추천되던 문제를 회귀 테스트로 재현했다. 수정 후 PowerShell(UTC)과 Git Bash(America/Los_Angeles) 러너가 각각 exit 0, 2/2와 Servlet 전체 컴파일을 통과했다. |

- [확인] `63c48af`의 임시 체크아웃에 P0-07, P0-05, P2-A2 패치를 적용했다. PowerShell `-FetchServletApi`와 Bash `--fetch-servlet-api` 각 exit 0, 전체 컴파일 29개. 이 실행은 검증된 캐시를 썼다. Bash의 P0-07 배포 가드는 30/30이었고 SSH·SCP 호출 0건이었다. P0-05와 이미 준비된 P0-07의 Bash 러너 변경이 함께 적용되는 것을 확인했다.
- P0-05는 러너·CI·체크섬 파일만 수정했다. P1-B2는 문서 URL별로 HTML과 메타데이터를 분리한다. 구 형식 읽기를 지원하지만 이전에 이미 덮어쓴 기록은 복원되지 않는다. 롤백 시 새 파일을 보관한다. P2-A2는 `Instant` 호출에서 서울 마감 시각을 적용한다. `LocalDate` 호출은 그날 시작 시각을 뜻하며 실제 알림 연동은 후속이다.
- [확인] GitHub API는 구인윤·이설·제브리스 원본의 마일스톤을 각각 0개로 반환했다. 제브리스 포크 이슈는 비활성이다. 로컬 단계와 의존성은 `feature-list.json`에서 확인했다.
- 세 브랜치는 로컬 검토용이며 작업별 커밋이 롤백 단위다. 운영 배포와 운영 DB 접속은 없었다.

---

## 2026-12-02 · Codex · 복수 마감·확장·계약 병렬 묶음

- [확인] P1-G는 구인윤 `af6f60e`, P2-B와 P0-03은 제브리스 `63c48af`에서 각각 분리했다. 수정 경로를 나눴고 P2-B는 정상 채팅 경로 연결에 필요한 `AssistantService.java`를 범위에 포함했다. 세 작업 브랜치의 상태는 로컬 통합 전이다.

| 작업 · 로컬 커밋 | 변경 및 검증 증거 |
|---|---|
| P1-G · `92e6b37` | 워크스페이스별 원장이 복수 마감, 날짜·시각 정밀도, 상태와 근거를 보존한다. 내용 변경의 revision과 이벤트를 같은 SQLite 트랜잭션에 기록하고 D-day 변화와 재전송은 제외한다. `$env:TZ='UTC'; node --test test/opportunity-revision.test.mjs` exit 0, 9개 통과. `npm run verify` exit 0, 645 통과·0 실패·12 skip. 작업자 합성 검사에서 snapshot과 event 각 4개가 v1 스키마를 통과했다. |
| P2-B · `feba77b` | 검증된 manifest에 따라 본체가 먼저 규칙으로 확장을 선택한다. 일치한 질의 20건의 flash-next 호출은 0건이었다. 합성 transport에서 응답 오류·제한 시간이 본체 오류로 전파되지 않음을 확인했다. `powershell -NoProfile -File tools/run-tests.ps1`, Git Bash `tools/run-tests.sh` 개별 exit 0, 각 7개 클래스 통과. |
| P0-03 · `5314768` | 공유 v1 fixture 18건으로 제브리스의 응답 필드 투영, 날짜→DATE, 시각→DATETIME, Seoul 날짜 일치, 미확인 마감과 revision 판단을 확인했다. 같은 PowerShell·Git Bash 명령을 `JEBRIS_CONTRACTS_DIR`과 Servlet API 6.0.0 JAR를 설정해 재실행했다. 각 exit 0, 클래스 3개 통과. |
| 제브리스 결합 | `git archive`로 기준선 임시 체크아웃을 만들고 두 커밋의 패치를 `git apply --check` 후 적용했다. `powershell -NoProfile -File tools/run-tests.ps1`와 Git Bash `tools/run-tests.sh`를 같은 환경에서 실행해 각각 exit 0, 8개 클래스·공유 fixture 18건과 Servlet 전체 컴파일을 확인했다. |

- P1-G는 검증된 데이터를 받는 내부 원장이다. 실제 수집기와 `/v1` 연결은 미구현이다. 같은 관측 시각에 이미 본 내용을 다시 받으면 재전송으로 취급한다. 새 관측 시각의 A→B→A는 revision을 남긴다.
- P2-B는 기본 비활성이다. 확장을 활성화하려면 신뢰한 HTTPS 백엔드, 승인된 계정 참조와 확장별 토큰이 필요하다. 응답 음성 문구를 화면에 표시하며 카드·오디오 어댑터와 운영 지표는 후속 범위다. 기능을 끄고 재시작하면 기존 경로를 쓴다. 실제 백엔드와 모델은 호출하지 않았다.
- P0-03은 독립 테스트 파일이다. 단독 Jebris 체크아웃에는 `JEBRIS_CONTRACTS_DIR`로 공유 fixture를 제공해야 한다. 잘못 지정한 경로는 실패하고, 경로가 없는 단독 체크아웃은 명시적으로 건너뛴다. Jebris만 체크아웃하는 현재 GitHub CI에는 계약 fixture가 없다.
- 롤백 단위는 각 작업 커밋이다. 기존 운영 DB 변경이나 배포는 없었다.

---

## 2026-12-02 · Codex · 최신 develop 인계와 P0-02

- [확인] 구인윤 로컬 `develop` `0650611`에서 P0-01(`665f6a2`), 제브리스 로컬 `develop` `63c48af`에서 P2-A 반영을 확인했다. P1-C와 P0-07의 현재 브랜치는 각각 `d0e2baa`, `78bde24`다. 제브리스 포크와 원본 원격 main은 `3197f9c`로 일치한다.
- [창업자 보고] 팀원에게 포크 개발과 PR 계획을 이미 공유했다. 공지 채널 확인 대기를 해제했다.
- [확인] P0-02는 `0650611`에서 격리 worktree를 만들고 구조 테스트에 v1 스키마 검증을 붙였다. Node 기본 모듈로 정상 fixture 13건과 비정상 fixture 16건을 검증한다. 사용하지 않는 스키마 키워드와 지원하지 않는 참조는 오류를 내도록 했다. API나 응답 소비자는 아직 연결하지 않았다.
- [확인] 기준 `npm run verify` exit 0, 636 통과·0 실패·12 skip. 수정 전 `node --test test/contracts-fixtures.test.mjs`는 모듈 미존재로 exit 1. 변경 후 같은 명령 exit 0, 37 통과. 최종 `npm run verify` exit 0, 666 통과·0 실패·12 skip. P0-02 로컬 커밋은 `94b5490`이고 통합 전이다. 롤백 범위는 해당 커밋이다.

---

## 2026-12-02 · Codex · 두 번째 기능 묶음 로컬 검증

**범위와 기준선**

- [확인] Claude의 네 worktree에 미커밋 변경이나 작업 커밋이 없었다. 구인윤 작업은 `6f74fc4`, 제브리스 작업은 `b348e27`에서 이어받았다. 구인윤 원본 작업 사본의 미커밋 파일과 기존 DEV-01 / CAL-01 원격 PR #1은 보존했다.
- [확인] `git ls-remote --symref`로 구인윤 원격 main `88482c3`, 이설 원격 develop `9b2bdab`, 제브리스 포크와 원본의 main `3197f9c` 일치를 확인했다. `sunwoo162/chwippo`는 원격 HEAD 메타데이터만 확인했다. 이설 이동은 소유자 승인 D10 범위에서 수행했다. 제브리스 팀 라이선스 합의는 B2에 남는다.
- [확인] 수정 전 구인윤 `npm run verify` exit 0, 629 통과·0 실패·12 skip. 이설 `npx --no-install tsc --noEmit` exit 0, Discord 토큰 없이 `npm test` exit 0, 148 통과. 제브리스 `powershell -NoProfile -File tools/run-tests.ps1` exit 0, 테스트 클래스 2 통과. 격리된 worktree와 합성 fixture를 사용했다.
- [결정] 통합 개발은 D9 범위다. 별도 회사 플랫폼 G0/G1 완결과 운영 승인에는 기존 게이트를 적용한다.

| 작업 · 로컬 커밋 | 변경 및 검증 증거 |
|---|---|
| P0-01 · `4d76792` | 계약 8종과 공유 정의를 추가했다. `python "$env:TEMP/codex-validate-career-contracts.py"` exit 0. Draft 2020-12 문서 9개, 정상 12건·비정상 10건, 개정·재전송·충돌 시나리오 3건. `npm run verify` exit 0, 629 통과·0 실패·12 skip. |
| P1-C · `b8bac8b` | 이설 `f2faf2199643bd9969cdb6445e2c3d03dbe96a5f`의 510개 이력을 통합 커밋의 두 번째 부모에 보존했다. 음악·음성 관련 경로만 기능에서 제거했다. `npm ci --ignore-scripts --no-audit --no-fund` exit 0. `npm run build --workspace apps/discord` exit 0. 운영 토큰 없이 `npm test --workspace apps/discord` exit 0, 150 통과·0 실패. `npm run verify` exit 0, 629 통과·0 실패·12 skip. `node scripts/verify-project.mjs`는 합성 외부·워크스페이스·동적·CommonJS import 프로브 4개를 각각 exit 1로 거절했다. `git diff --name-only HEAD^1 HEAD -- src` 출력 없음. |
| P2-A · `41b608c` | 안정적인 마감 ID, 학교 추천·학생 접수·본선, 마지막 OPEN revision 비교와 D12를 반영했다. `powershell -NoProfile -File tools/run-tests.ps1` 수정 전 새 테스트 컴파일 exit 1, 수정 후 exit 0, 테스트 클래스 2 통과. A→B→A, 재전송 키, 만료, 관심 없음과 저장·지원 예외를 합성 데이터로 확인했다. |
| P0-07 · `3208354` | Git 태그 아카이브, 미커밋 변경 중단, 릴리스 기록과 복원 절차를 추가했다. `powershell -NoProfile -File tools/test-prepare-deployment.ps1` exit 0, 임시 Git 저장소 8건. Git Bash `-n tools/server_deploy.sh` exit 0. Git Bash `"$env:TEMP/codex-jebris-mock-deploy.sh"` exit 0, 성공 배포와 헬스 실패 후 복원 2건. 후자는 시스템 명령과 헬스 응답을 대체한 임시 저장소 시뮬레이션이다. |

**독립 검토와 인계**

- P0-01 · 엄격한 발행·쓰기 요청 검사와 수신 응답의 알려진 필드 추출 방식을 문서화했다. 충돌 마감은 두 개 이상의 증빙 참조와 함께 제공한다. KST 날짜·시각 일치와 실제 409 응답은 서비스 경계에서 확인할 부분이다. 소비자 검증은 P0-02/P0-03에 남는다. 롤백은 계약 브랜치 반영을 보류하거나 도입 커밋을 되돌린다.
- P1-C · GitHub·Google Calendar SDK는 `apps/discord`에 둔다. 로컬 HTTP는 기본 loopback이며 Compose는 호스트 loopback에만 포트를 게시한다. 서명 확인 뒤 delivery ID를 원장에 기록한다. 처리 결과가 불명확한 웹훅은 운영자가 외부 효과를 대사할 때까지 보존한다. 자동 재실행은 중복 알림·리뷰를 만들 수 있다. 새 Google OAuth 연결은 비밀 저장소에서 주입한 키가 필요하다. 기존 봇과 원본 이설은 운영 전환 전까지 유지한다.
- P2-A · 다음 연결 작업은 버전이 있는 마감 구성과 마지막 OPEN 스냅샷을 전달해야 한다. 단일 마감 호환 생성자는 변경 이력 없이 임박 알림의 이전 발생을 판별할 수 없다. 현재 변경 범위는 판단과 알림 키이며 실제 알림함·발송 연결은 후속 작업이다. 웹앱 Servlet 전체 컴파일, Tomcat·Oracle 실행은 미검증이다. 롤백은 판단 코드 커밋을 되돌린다.
- P0-07 · 승인된 배포 전에 운영자의 JDBC 경로 `/etc/jebris/lib/ojdbc6.jar`와 첫 전환의 복원 절차를 확인해야 한다. `tools/deployment.md`에 태그·SHA 기록과 이전 애플리케이션 복원 방법을 남겼다. 학교 서버 SSH·배포와 실제 Tomcat·Oracle 검증은 미실행이다.
- 네 로컬 브랜치는 검토 결과를 반영한 상태로 보존했다. `develop` 반영과 원격 작업은 별도 승인 대기다. 제브리스 팀 공지는 공개 GitHub 이슈와 팀 비공개 채널 중 공유 위치 확인 대기다.

---

## 2026-12-01 (밤) · Claude (조율자) · 첫 병렬 묶음 통합

**한 일**
- 병렬 작업 4개를 각자 worktree에서 진행했다 (작업자: 별도 에이전트). 조율자가 rebase 후 직접 재검증하고 squash로 develop에 통합했다.
  - 구인윤: P1-B `383f637`, P1-A `546983a`
  - 이설: P0-04 `311d8a7`
  - 제브리스: P2-F `b348e27`
- 창업자 확인: P1-A(risk:data-migration), P2-F(risk:privacy), ADR-015 승인(D15), 통합 승인(D16).
- 독립 리뷰(`reviews/2026-12-01-handbook-review.md`) 29건을 반영했다. 로컬 통합 절차(WORKFLOW §5.1), depends_on 기반 착수, SETUP.md, 누락 작업 5개를 추가했다.
- `.gitattributes`로 LF를 고정했다 (S0-17). 새 worktree가 CRLF로 풀려 결정성 테스트가 실패하던 문제다.
- 제브리스 포크 `sunwoo162/jebris`를 만들었다 (D14). remote는 origin=포크, upstream=원본(push 차단)이고 원본 main과 동기화 상태다.

**확인한 증거 [확인]** (모두 조율자가 develop에서 다시 실행)
- 구인윤 `npm run verify`: 641개 중 629 통과, 0 실패, 12 skip. 기준선 633 + P1-B 3 + P1-A 5.
- 이설: `npx tsc --noEmit` exit 0. 토큰을 모두 지우고 `npm test` 실행: 148개 중 148 통과.
- 제브리스: `bash tools/run-tests.sh` passed=2 failed=0.
- 각 작업 모두 수정 전 red 테스트 실패를 기록했다 (P1-B 14개 중 3 실패, P1-A 12개 중 3 실패).

**발견 → 후속 작업:** P1-A2(v13 운영 마이그레이션), P1-B2(동일 바이트 스냅샷 덮어쓰기), P0-09(Figma·Notion 사용 지점), P2-F2(대화 기록 속 일정, {{NAME}} 실호출).

**다음 묶음:** P0-01 계약, P1-C 이설 → apps/discord, P2-A 알림 판단, P0-07 배포 안전화.

---

## 2026-12-01 · Claude (Claude Code) · S0 개발 전 세팅

**한 일**
- 인수인계 문서 5종(GUINYOON/README, HANDOVER, ROADMAP, VERIFICATION, SNAPSHOT-MANIFEST)을 읽고 세 저장소의 상태를 대조했다.
- 작업본을 결정했다: `career-on-codex`(원본 `career-on`의 상위집합, 미커밋 303 대 298). 원본은 보존한다.
- 창업자와 결정 D1~D10을 정했다 (이후 D11~D13 추가, 총 D1~D13) (HANDOVER §2). 이설과 구인윤을 통합하고, 구인윤 조직 구조는 그대로 두고, 모든 기능을 활용하고, 제브리스를 확장 구조로 만든다.
- 하네스를 세팅했다.
  - 핸드북 `docs/program/` (README, HANDOVER, ARCHITECTURE, WORKFLOW, feature-list.json 69항목, PROGRESS, TECH-STACK, FLOWS, SCREENS)
  - ADR-012~015
  - 스크립트 `scripts/generate-erd.mjs`, `scripts/check-feature-list.mjs`
  - 제브리스 `tools/run-tests.{sh,ps1}`
  - 세 저장소의 AGENTS.md / CLAUDE.md / `.github`(PR 템플릿, 이슈 템플릿, labels.yml, CI)
- 참고 자료로 읽은 것:
  - 하네스: AGENTS.md 관행, Anthropic "effective harnesses for long-running agents" (JSON 작업 목록, 진행 기록, 세션 시작 루틴)
  - 실무 초기 세팅 (요구사항 명세서, 워크플로우, 화면, ERD, 개발 환경)
  - 기술 선택 근거 작성 방식

**확인한 증거 [확인]**
- `career-on-codex`: `npm run verify` → 633개 중 621 통과, 0 실패, 12 skip, exit 0. 세팅 전과 세팅 후 모두 같다.
- `iseol-bot`: `npx tsc --noEmit -p .` exit 0. `npm test` → 86개 중 77 통과, 9 실패 (`DISCORD_TOKEN 환경변수가 필요합니다`), exit 1.
- `jebris`:
  - `bash tools/run-tests.sh` exit 0 (passed=1).
  - `tools/run-tests.ps1` exit 0.
  - 실패 프로브 테스트를 넣으면 exit 1 (프로브는 삭제했다).
- `node scripts/generate-erd.mjs` → 105 tables, 114 foreign keys (임시 DB에서 생성, 운영 DB 미접근).
- `node scripts/check-feature-list.mjs` → 일관성 통과. 증거 없는 done을 넣으면 exit 1.
- `.github` YAML 12개 파싱 정상.
- 비밀값 패턴 스캔: 스테이지된 파일에서 0건.

**결정·발견**
- 결함을 코드로 확인했다.
  - `src/work.mjs:172`: 같은 배치의 다른 payload를 무시한다.
  - `src/official-opportunity-discovery.mjs:289`: sourceId 단위로 비교한다.
  - `OpportunityBrief.java`:
    - 32행: NEW_MATCH가 만료 여부를 보지 않는다.
    - 41~43행: NEEDS_REVIEW→OPEN이면 마감이 같아도 DEADLINE_CHANGED다.
    - 57행: 마감 임박 리마인더 키에 revision이 없어 A→B→A 때 두 번째 A 리마인더가 빠진다.
    - 43행: 마감 변경 알림 키는 revision을 포함하므로 정상이다.
- 기술 스택 조사로 추가 발견한 것:
  - 제브리스 `deploy_server.bat`이 커밋하지 않은 변경까지 배포한다 → P0-07
  - 이설 `config.ts:32-33`이 선택 기능 토큰을 필수로 요구한다 → P0-04
  - 이설 `@types/node ^24`와 런타임 Node 22가 어긋난다 → P0-08
  - workspace 도입 시 `src/`가 외부 패키지를 import하지 않도록 막는 검사가 필요하다 → P1-C
- 이설 `/job`은 `index.ts:180`에서 처리되지만 명령으로 등록되어 있지 않다. 투표는 구 `contest.ts:279`에 있다 [에이전트 보고, 미재확인].

**명세 산출물 (병렬 에이전트 작성, 핵심 주장은 직접 재확인)**
- REQUIREMENTS.md: 298개 요구사항 (Must 190). GLOSSARY.md: 약 90개 용어.
- API.md: 현재 엔드포인트 전수 조사.
  - 구인윤 server 195개 + 포털 63개
  - 제브리스 15개
  - 이설 HTTP 3개 + 슬래시 명령 6개
  - 목표 /v1 설계
- erd/jebris.md, erd/iseol.md.
- 프로젝트 키트 17개 파일과 기존 단계 코드 대비 불일치 10개 (→ P3-D, P3-E, F-7b, F-10b, S0-16).
- 재확인한 발견 [확인]:
  - 제브리스 AI Hub 프롬프트에 이름·일정·메모가 들어간다 (`AssistantService.java:136-149`) → P2-F
  - `GET /logout`이 상태를 바꾸고 CSRF 방어가 없다 → P2-G
  - 이설 HTTP 서버가 전체 인터페이스에 바인딩되고(`webhook-server.ts:381`), Google refresh token을 평문 파일에 저장하며, 웹훅 재전송 중복 제거가 없다 → P1-C
  - 동시 작업 상한: 연구 데스크 10, 본체 2
- 문서 35개의 상대 링크 141개를 검사했고 깨진 링크 0개.

**남은 것 / 다음**
- B1: git 작성자 정보 → 기준선 커밋(S0-01) → develop 생성(S0-10).
- 명세 문서들의 독립 리뷰. Mermaid 렌더링은 미검증이다.
- S0 완료 후 P0 시작: P0-04 이설 테스트, P0-01 계약, P1-A·P1-B 결함 수정을 병렬로 진행한다.
## 2026-12-11 · BOT-04 GitHub project context (read-only first)

**구현**
- 프로젝트 GitHub 조회 전용 Octokit 어댑터를 추가했다. 읽는 저장소는 환경변수 allowlist에 정확히 등록된 것만 허용하고, 별도 `GITHUB_READONLY_TOKEN`만 사용한다. 토큰이 없어도 공개 저장소 GET만 가능하다.
- 저장소별 20분 SQLite cache와 시간당 55 request-unit durable budget을 둬서 rate limit을 보수적으로 관리한다. issue/PR/check/Dependabot/code-scanning 조회는 개수와 문자열 길이를 제한하고, 선택 보안 endpoint 권한 실패는 독립적으로 `unavailable` 처리한다.
- `/project github-review`는 서버·창업자·workflow 소유권을 확인한 뒤 workflow와 저장소를 불변 바인딩한다. 이슈/PR 원문을 공개하지 않고 제한된 제목·상태만 ephemeral 응답으로 보여주며 mention parsing을 끈다.
- 기능은 `PROJECT_GITHUB_REVIEW_ENABLED=false` 기본이며, live GET/Discord 등록/쓰기 API를 호출하지 않았다.
- `issue-draft`는 별도 `PROJECT_GITHUB_WRITES_ENABLED=false` 기본이다. workflow/repo/action/버전/전체 payload SHA-256을 고정해 창업자 전용 확인 버튼을 내고, 실행권을 DB에서 단 한 번 claim한다. GitHub 응답이 불확실하면 POST를 재시도하지 않고 수동 확인 상태로 둔다. 같은 payload 초안은 중복 생성하지 않는다.
- 보안 경고와 실패 CI를 workflow-scoped finding으로 durable upsert한다. alert/PR head SHA로 중복 키를 만들고 심각도, provider evidence, GitHub source link, 고정된 다음 조치를 남긴다. upstream 경고 해제/CI 회복만으로 finding을 자동 종료하지 않는다.

**검증**
- `apps/discord`: read/config/finding/issue/PR draft 집중 테스트 31/31 통과.
- 앱 경로에서 직렬 `npm test -- --test-concurrency=1` 결과 485/485 통과, `npm run typecheck`, `npm run build` 통과.

**남음**
- Discord 검수 UX/UI 등록은 코드상 연결했고 issue/PR draft는 초안·현재 버전/digest/owner 확인·1회 claim·불확실 응답 무재시도까지 구현했다. live command registration 및 실제 승인 흐름은 미검증이다.
- BOT-04는 여전히 `in_progress`; 실제 API/등록/서버 검수는 미실행이다.

## 2026-12-11 · BOT-03 provisioning race guard

- worker가 workflow DB에 category, overview channel, control message ID가 기록되기 전에는 claim하지 않도록 했다. Discord 공간 생성 도중 research가 먼저 끝나 결과 메시지가 빠지는 순서 경쟁을 막는다.
- 앱 경로의 workflow store/Discord controls/provisioning 집중 테스트 20/20, typecheck 통과. 채널/카드 준비 전에 중단된 workflow는 자동 실행하지 않고 owner가 복구해야 한다.

### 2026-12-14 · Iseol standalone release 의존성 보안 감사

- `apps/discord/package-lock.json`의 독립 배포용 resolved versions가 전체 workspace lock과 달라 high 취약점 4건을 설치하는 것을 확인했다. 이설 live release는 아직 교체하지 않았다.
- standalone app lockfile만 semver 범위 내 업데이트 후 `npm ci --workspaces=false --ignore-scripts`, `npm audit --workspaces=false --audit-level=moderate` 0 vulnerabilities, typecheck/build와 `npm test --workspaces=false` 533/533 통과.
- PR/CI와 develop 반영 후 새 Iseol release에 보안 lock 적용·기존 DB 재개 검증이 남았다. 외부 제출·게시·실제 개발 없음. BOT-03 `in_progress`.
### 2026-12-14 · BOT-03 피드백 수렴 규칙 분리 · 후보 브랜치

- 이설 운영 workflow는 v686, `running/debate`, revise 반복 137회까지 진행 중이며 SQLite read-only `quick_check=ok`다. 저장 데이터 변경 없이 확인했다.
- 앱은 중간 검토를 필수 수정·선택 개선·차단 사유로 분리한다. 선택 개선만 남으면 최종 평가와 승인 대기안으로 이동하고, 필수 차단은 최종 게이트에서 실패 상태를 유지한다. 구버전 저장 피드백은 승계한다.
- Discord 테스트 533/533, TypeScript build 통과. PR/CI, develop 반영, Iseol 배포 및 기존 작업 재개 검증은 남았다. 실제 개발·제출·외부 게시하지 않으며 BOT-03 `in_progress`.

### 2026-12-14 · BOT-03 공식 심사기준별 대응 절 보강 · 로컬 후보

- [수정] 계획 수정 프롬프트가 공식 심사기준 네 항목(`창의성·독창성`, `시민 체감도·필요성`, `실현가능성`, `국가시범도시 적용성`)을 각각 제목으로 둔 `공식 심사기준별 대응` 절을 작성하도록 한다. 각 항목은 설계/사용 흐름, 본문 근거, 검증되지 않은 사실·효과를 연결하며 점수는 넣지 않는다.
- [검증] 테스트 우선으로 회귀 assertion을 추가해 수정 전 실패를 확인한 뒤 프롬프트를 보강했다. `apps/discord` 전체 테스트 537/537, typecheck/build, `git diff --check` 통과. 독립 읽기 전용 리뷰에서 문제 없음.
- [다음/경계] PR·CI·Iseol 배포와 기존 workflow 이어서 실행 후 실제 양쪽 계획안 및 최종 평가를 검수한다. 현재 최종 점수·결과물은 아직 확인되지 않았다. BOT-03=`in_progress`; 승인 대기까지만 진행하며 승인 버튼, 개발, 외부 게시·제출은 실행하지 않는다.
### 2026-12-14 · GUINYOON contest automation integration

- 최신 `origin/develop`의 BOT-03 planning 변경 위에 공모전 intake/status, 일정 추적, dual-consensus, 최종안 Gmail 전달 기능을 이식했다. 점수 threshold는 완료 조건에서 제거했다. 완료는 검증된 동일 planVersion/digest에 대한 이설·구인윤의 명시적 approve, 양쪽 blocker 없음, rubric 검증으로 판정한다. 구형 score-only `passed=true`는 consensus가 없는 한 유효하지 않으며 Discord 버튼·저장소·Gmail 경로 모두 fail-closed다.
- 최종 문서는 두 독립안과 교차 검토를 단일 통합 기획안으로 합성한다. 양 봇은 같은 package를 digest와 함께 각각 검토한다. 통합안을 Discord에서 양 역할에 보일 때도 같은 본문을 전달한다. 의견이 남으면 `plan_approval`에서 승인 버튼을 숨기고 추가 작성만 제공한다.
- 검증: Discord 전체 548/548, 공모전·workflow·상호승인·Gmail 집중 테스트 통과, typecheck/build, `program:check`, `git diff --check` 통과.
- 공식 공고 재확인: 2026 국가시범도시 공모전은 2026-12-14 18:00 KST 마감이며 공식 사이트 온라인 접수만 허용한다. 실제 접수·메일 발송은 실행하지 않았다.
- 초판 통합은 아래 release d946fe8로 양 서버에 배포했다. status slash 명령 API 등록은 성공했으나 실제 Discord UI 검수 및 stale feed의 원인 확인은 남았다.

### 2026-12-14 · 공모전 자동화 live release d946fe8 · 피드 오류 상태 보강 진행

- PR #117 (`d946fe8`) CI 성공 후 양 서버를 격리된 새 release로 교체했다. Iseol·GUINYOON PM2 모두 정확한 release 경로에서 `online`, 데이터·환경 파일은 각 외부 영속 디렉터리 symlink로 유지했다. 두 서버 원격 `npm ci`, moderate 이상 audit(0 vulnerabilities), typecheck/build 통과.
- Iseol global `/contest` 명령만 기존 명령을 보관하고 부분 수정했다. 개인 서버의 `/contest`는 없어서 테스트 guild용으로 새 등록했다. 전체 slash command 목록을 PUT 교체하지 않았다. `/contest status`를 실제 클라이언트 화면에서 확인하려 했으나 앱 창 핸들 오류가 두 차례 나서 UI 검수는 미완료.
- Iseol `.env`를 비밀 출력 없이 백업하고 `CONTEST_GMAIL_FINAL_DELIVERY_ENABLED=true`를 설정했다. OAuth 설정 키 존재와 암호화 토큰 파일 존재만 확인했다. 운영 workflow 3건 중 동일 버전 상호 승인 0건, 이메일 적격 0건이라 지금 보낼 후보는 없었다. Gmail 발송은 이후 current-digest 양 봇 승인 때만 가능하다.
- 실수집 상태는 feed 설정 2개 중 최근 성공 1개(약 1분 전), 오래된 기록 1개(약 115일)였다. 오너 설정 길드에 등록된 공고 채널을 Discord API에서 확인해 보니 삭제된 channel(Unknown Channel)이었다. 예전 polling catch가 오류를 로그에만 쓰고 상태 파일에 저장하지 않아 오류 상태가 비어 있었다. `contestFeedSyncFailure`로 오류 종류만 저장하고, 삭제가 확인된 채널은 카테고리 하위 새 텍스트 채널로 복구한 뒤 그 채널에 현재 공고를 다시 수집하도록 보강 중이다. 권한 오류는 자동으로 새 채널을 만들지 않고 상태에 안전한 코드만 남긴다.
- 공식 공고는 2026-12-14 18:00 KST 마감, 온라인 홈페이지 접수만 허용. 포털 제출·메일 발송은 하지 않았다. 기존 두 공모전 workflow는 `awaiting_owner/plan_approval`이며 하나는 score-only legacy 기록, 다른 하나는 품질 자료 없음으로 둘 다 미승인 상태다. Discord 창에서 이어하기 검증은 UI 핸들 실패로 대기 중이며 workflow DB에 직접 쓰지 않았다.


### 2026-12-14 · GUINYOON 자동화 live 확인 · PR #118 배포

- [배포] PR #118 (`2b17306`) CI 성공 및 develop 병합 후 양 서버의 PM2 프로세스를 새 격리 release 경로로 전환했다. 두 봇 모두 `online`, 재시작 0회이며 PM2 저장 상태를 갱신했다. Iseol과 GUINYOON은 각자의 `.env`·`data` 영속 경로를 symlink로 공유한다.
- [수집] Iseol이 관리하는 두 피드의 길드·채널 API 응답이 모두 200이고 채널은 텍스트 유형이다. 점검 시 마지막 동기화는 4분 이내, `lastSyncError` 없음이었다. 기존 삭제 채널 복구가 새 채널을 만들고 현재 공고를 다시 수집했다. Discord 사용자 화면 자체는 별도 확인하지 않았다.
- [워크플로] 영속 SQLite 3건을 read-only로 확인했다. `awaiting_owner/plan_approval` 2건, `paused/research` 1건이다. 구형 건의 `passed` 표시는 양쪽 동일 digest 승인 증거가 없어 승인 완료로 취급하지 않는다. 현재 유효한 상호 승인 기록 0건이며 Gmail 적격 후보도 없다. 미승인 건을 임의로 재개하거나 DB를 수정하지 않았다.
- [전달 경계] 자동 수집·계획·검토 및 동일 버전 상호 승인 코드는 운영 중이다. 실제 양측 승인과 최종 Gmail 전송은 아직 발생하지 않았다. 공식 사이트 제출은 별도 수동 접수이며 실행하지 않았다. 2026-12-14 공모전의 마감 전 포털 접수 여부는 확인할 수 없고, 현재 시스템은 접수를 완료로 표시하지 않는다.
### 2026-12-14 · BOT-03 final-synthesis retry-loop 원인·수정 후보

- [관찰] 운영 Iseol workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 v836 `running/debate`, planning run 8 / `final_evaluation`에 머물고 있었다. workflow `updated_at`은 그대로인데 role-task 요청만 재생성됐다. PM2 로그에는 반복적인 worker `ZodError`가 있었다. 운영 SQLite·로그·Discord에는 쓰기 작업을 하지 않았다.
- [원인] 최종 합성 문서의 필수 항목 누락을 `planning_final_synthesis_incomplete:<한국어 항목,쉼표...>` 오류 코드로 던졌다. 저장소 스키마는 ASCII `[a-z0-9_:-]`만 허용해, 정상적인 실패 기록까지 ZodError로 실패하고 workflow가 멈춘 채 lease 만료 후 같은 작업이 재실행됐다.
- [수정 후보/독립 리뷰] worker 오류 코드를 영속화 전에 검증해 비정상 코드는 고정 코드로 저장한다. 합성안 구조 누락은 workflow를 실패시키는 대신 누락 항목을 해당 합성 역할의 필수 수정으로 돌려 `revise` 단계에서 보완하게 한다. 독립 리뷰가 이 경로의 무한 재작성 가능성을 추가 지적해, 반복 동일 fingerprint 즉시 정지와 총 3회 보정 상한을 더했다. 반복 누락 회귀 테스트 포함.
- [검증] `apps/discord` 전체 테스트 553/553, typecheck/build 통과. workflow 집중 테스트 50/50, feature-list consistency 및 `git diff --check` 통과. 운영 적용·워크플로 재개 전이라 실동작 복구는 아직 미확인이다.
- [경계] 공모전 마감 시각(2026-12-14 18:00 KST)은 현재 지났을 수 있어 재확인 필요. 이 수정만으로 완료·양측 승인·제출을 주장하지 않는다. 이메일·포털 제출·공개 게시 없음.
### 2026-12-14 · GUINYOON V1 범위 재정의 · 자동화 단계 합의

- [창업자 지시] 현행 V1은 GUINYOON 한 시스템(백엔드·웹 포털 + 이설 Discord 봇 + 별도 구인윤 Discord 봇)이다. 제브리스와 Portfolio Studio는 범위에서 제외하고 저장소·개인 자료를 이동/삭제하지 않는다.
- [단계] 자동화 방향은 하나로 유지하며 기능을 누적한다: 1) 공모전 접수부터 제출 준비·결과관리, 2) 승인된 업무의 개발·테스트·보안/코드 검수, 3) 외주 회사 소개/마케팅·문의/CRM·고객 전용 채팅부터 요구사항·견적/승인·개발·검수·납품, 4) 추후 다른 업무 자동화.
- [공모전 경계] 국가시범도시 공모전 한 건의 제출 작업은 중단하지만, 일반 공모전 자동화가 V1의 첫 목표라는 결정은 유지한다. 공식 포털 접수는 실제 접수증 확인 전까지 자동 완료로 처리하지 않는다.
- [관찰/갭] 현재 `web/messenger.*`는 내부 직원 작업대이며 고객 전용 채팅이 아니다. `web/index.html`은 로컬 프로젝트 미리보기이며 회사 소개/마케팅 공개 사이트가 아니다. 외주 고객 인증·프로젝트별 격리·대화→요구사항→개발→납품 연결은 아직 V1 목표/미구현 갭이다.
- [상태] 제브리스 J-1, Portfolio Studio PS-M2는 창업자 범위 변경에 따라 `blocked`로 표시했다. 최신 범위와 단계별 수락 기준은 `docs/GUINYOON-MAP.md`; 과거 D29 문서는 이 범위를 대체하지 않는다.
- [시간/완료 주장] 현재 시각 18:13 KST 기준 19:00까지 공모전 자동화 전체의 실환경 완성은 현실적으로 불가하다. 설계·코드 검증·CI 대기와 실운영 end-to-end 완료를 구분한다. 제출·외부 고객 연락·운영 배포는 수행하지 않았다.
- [실테스트 범위] 공고 feed→Discord 카드/D-6 알림과 공식 원문 대조, `기획 시작`→분리 프로젝트/6개 채널 생성→조사 단계 진입까지 확인했다. 중복 방지, 자료·두 안의 실제 도착, 상호 검토, 같은 digest 승인, 최종 산출물과 결과관리는 아직 확인하지 않아 자동화 E2E PASS가 아니다. 공식 자격과 필수 결과물의 수집 카드 오류는 재현됐으며, 이를 막는 코드 수정·운영 배포는 아직 이뤄지지 않았다. 포털 접수·약관 동의·공개 게시·Gmail 발송은 수행하지 않았다.
- [실환경 관찰 18:35 KST 정정] Discord UI에서 앞서 시작 버튼 시도가 실패했다고 적었으나, 재관찰 결과 BAGELJAM 테스트 workflow가 실제 생성되어 있었다. 이설이 “프로젝트 작업공간을 열고 조사·이설/구인윤 검토를 시작했습니다”라고 공지했고, 해당 공모전 전용 category와 `📌・프로젝트`, `📄・기획안`, `🔎・자료`, `💬・토론`, `🛠・개발`, `🛡️・검수` 6개 채널이 생성됐다. 프로젝트 채널 상태는 자료 조사 / 자동 진행 중 / 버전 4이며 두 봇이 공고 원문과 사용자 문제를 조사한 뒤 각각 독립 기획안을 작성한다고 표시한다. 현재 검증 범위는 버튼→공간 생성→조사 단계 진입까지다. 아직 자료·두 안의 실제 도착, 교차 검토, 같은 버전 승인, 최종 산출물 및 결과관리까지 확인하지 않았다. 앞의 실패 호출은 stale UI handle로 실행되지 않은 시도였고, 별도의 유효한 클릭 이후 성공한 것으로 정정한다. 외부 접수·게시·메일 발송은 하지 않았다.
- [실환경 관찰 18:38 KST] Iseol SSH의 workflow SQLite를 read-only로 조회했다. BAGELJAM workflow는 `running`, `debate`, version 5이며 두 개의 `research` artifact가 기록되어 있다. Discord `🔎・자료`에는 이설과 구인윤의 독립 조사 메모가 각각 게시됐다. 둘 다 주최 측 URL/공식 신청 화면을 확인하지 못했다고 명시하고, 평가표·지원서 문항·권리/AI 사용 조건을 UNKNOWN 또는 HOLD로 두었다. 구인윤 메모는 제3자 공고의 상단 자격 요약과 상세 설명이 불일치함을 기록했다. `📄・기획안`에는 아직 봇의 기획안이 없다. stage 이름은 토론/반박이고 제어 메시지는 두 봇이 서로 다른 관점의 기획안을 작성하고 교차 검토한다고 표시한다. 이 단계에서 한쪽 조사 메모는 467자, 다른 쪽은 8,561자여서 조사 산출물의 균형도 확인이 필요하다. 앞서 직접 확인한 공식 사이트는 열렸으나 두 봇은 도달하지 못했으므로, 조사/공식 출처 연결 기능은 실테스트에서 실패한 상태다. 공식 근거가 확보되기 전에 계획을 계속하는 것이 안전한지와 그 가드 동작도 확인한다. 공모전 양측 최종 승인·같은 digest, 최종본, 제출/결과 기능은 미검증이다.
- [실환경 관찰 18:52 KST 정정] workflow는 `running/debate/v5`에서 `paused/debate/v6`으로 전환됐다. 원장 오류 코드는 `planning_draft_failed:planning_rubric_source_missing`, lease는 해제됐고 조사 artifact 2개만 남았다. 전용 `📄・기획안` 채널은 비어 있다. 원장에 저장된 시작 컨텍스트의 `official_notice`와 `application_page`는 둘 다 `linkareer.com/activity/370690`이다. Iseol 운영 서버에서 이 공모전의 주최 측 도메인을 직접 GET하자 HTTP 200, 56,783 bytes, `/snu-2027` 경로로 이동했다. 따라서 서버 egress가 막힌 것은 아니며, 수집 카드/기획 시작 payload에 원문 주소가 전달되지 않은 점과 봇의 원문 발견·인용 경로를 추가 조사해야 한다. 이 실테스트는 안전하게 확인 필요 오류로 멈췄고, 공식 요건 확정·독립안·상호검토·동일본 승인·최종안·결과 등록까지는 도달하지 못했다. 같은 로그 구간에서 `Project workflow worker iteration failed ZodError` 4건을 읽었으나 BAGELJAM 원장 오류와 연결할 증거는 없어 별도 미분류 상태로 둔다. PR head `35de9b9`의 CI verify는 통과했으며 PR에는 독립 코드리뷰가 아직 없다. 운영 배포 및 외부 접수·게시·메일은 수행하지 않았다.
 [코드 수정 후보/검증 19:07 KST] 실테스트에서 재현된 collector 오분류를 수정했다. 수집 detail 페이지와 같은 origin의 링크는 organizer/homepage 필드로 저장하지 않고, 서로 다른 신청 페이지는 유지한다. Discord 카드에는 aggregator-only인 경우 공식 원문 여부가 아직 확인되지 않았다는 상태와 실제 수집 출처를 표시한다. RED 재현(기존 코드: 1 실패/2 통과), 수정 후 전체 `apps/discord` 테스트 556/556, `npm run typecheck`, `npm run build`, `git diff --check`, `node scripts/check-feature-list.mjs` 통과. 새 테스트를 `npm test`의 명시적 목록에 넣었다. 이 수정은 이미 만들어진 BAGELJAM workflow/context를 바꾸지 않으며, 운영 반영 전 재수집과 동일 공고 재시험이 남아 있다.
- [실테스트 결과] 공고 feed→Discord 카드 및 D-6 알림은 실환경 관찰 PASS. 공식 원문을 읽기 전용으로 대조해 카드 요약과 불일치도 재현했다. 공고 중복 방지, `기획 시작`→분리 프로젝트/채널 생성, 양 봇의 독립안·상호검토·같은 digest 승인, 최종 산출물·결과 관리까지는 미검증/미완료라 자동화 E2E PASS가 아니다. 후속으로 수집 시 출처 URL과 상태를 보존하고 공식 원문/양식 확인이 끝나기 전에는 자격·분량·제출물을 확인 필요로 표시하게 고친 뒤, `기획 시작` 실패를 실행 로그로 확인한다. 포털 접수·약관 동의·공개 게시·Gmail 발송은 수행하지 않았다.
- [실환경 이어하기 결과 2026-12-14] 승인된 릴리스 `16244c2`를 이설과 구인윤 서버에 올리고 기존 데이터·환경 파일 symlink를 유지했다. 기존 BAGELJAM workflow를 새로 만들지 않고 이어하기로 재개했다. 실제 원장은 version 40 `paused/debate`, `planning_peer_review_failed:planning_peer_review_invalid`; 두 봇 독립 자료는 남아 있으나 기획안 채널과 최종 통합 artifact는 비어 있고 동일 digest 승인도 없다. 원인 분석에서 이전 finding ID를 가진 검토 항목이 `findingId`까지 포함된 채 strict 저장 schema에 전달되어 Zod 검증에서 거절됨을 재현했다. 이를 식별용 필드와 저장 필드로 분리하고, 오류 사유를 고정 코드로만 보정 요청에 전달하며 acceptance evidence 계약을 명시하는 로컬 후보를 만들었다. 회귀 테스트로 재현과 보정 경로를 검증했다. 전체 Discord 테스트 569/569, typecheck/build, feature-list 검사, `git diff --check` 통과. 독립 재검토 완료; 커밋/통합·양 서버 재배포 후 같은 workflow 이어하기가 남았다. 외부 제출·메일·공개 게시 없음; BOT-03은 여전히 `in_progress`이며 이 기록은 실환경 E2E 통과를 뜻하지 않는다.

- [공모전 수집 범위 회귀 2026-12-14] 사용자 기준을 반영해 게임·게임잼·음악 제외, 결과물 없는 기획형(분야 무관)과 소프트웨어 결과물형만 피드 대상으로 구현했다. 제출요건 불명확 후보는 원장에 needs_review로 남기고 피드 게시에서 보류한다. 분야/제출 세부사항/판정 계약을 추가하고 collector와 ledger 공통 경계에서 필터링한다. 집중 회귀 22/22 통과; 전체 테스트·통합 배포·실수집 적합성 검증은 아직 진행 중이며 BOT-03은 in_progress.

- [전체 분야 공고 수집 실험 2026-12-14] live read-only collector 실행에서 플랫폼 목록 1,209건(위비티 844, 링커리어 327, 콘테스트코리아 40, 기타 0)이 관찰됐으나, 당시 발견기 redirect:error 정책 때문에 위비티 상세 844건과 링커리어 257건이 TypeError로 실패했다. 같은 사이트 내 canonical redirect 302를 직접 확인해 수동 same-origin HTTPS redirect(최대 5회) 처리로 수정하고, cross-origin 차단 회귀를 추가했다. 이 상세 수집 수정은 합성 테스트 통과 상태이며 live 전체 재실행 전이므로 운영 성공으로 간주하지 않는다. 페이지 상한·출처 누락·실제 적합 공고 빈도는 추가 확인 필요.

- [공모전 범위·Codex 조사 연결 재검증 2026-12-14] 게임/게임잼·음악 제외, 제출요건이 확인된 분야 무관 아이디어형/소프트웨어 결과물형만 피드 허용하도록 fail-closed 보강. 제목에 아이디어가 있어도 제출요건 세부내용이 없으면 보류하고, 출처간 소프트웨어/실물 제작 상충도 보류한다. 수집 페이지 파라미터를 전 분야로 넓히고 같은 원천 도메인 HTTPS canonical redirect만 따라간다. collector/ledger 통합 필터와 후보 스키마 pairing 회귀 포함; pps/discord 578/578, typecheck/build, feature-list, diff check 통과. 독립 재리뷰 blocker 없음. Discord research path는 역할별 Codex worker의 live web search를 연결하지만 현재 SSH 서버의 Codex 인증 상태와 운영 배포 뒤 실제 양측 조사 실행은 아직 미검증; BOT-03은 in_progress.
### 2026-12-15 · BOT-03 마감 공고 재현과 피드 게시 차단 · 로컬 후보

- [실제 확인] Discord 공고 채널의 최신 가평군 「우리 동네 무명(無名) 공간」 카드가 2026-12-14 23:54 KST에 게시된 것을 UI에서 확인했다. 카드에는 12/14 날짜만 보였지만 [가평군 공식 공고](https://www.gp.go.kr/portal/selectGosiData.do?key=2148&not_ancmt_mgt_no=57702&not_ancmt_se_code=04)는 같은 날 18:00까지였다. 집계사이트 날짜만 사용해 공식 마감보다 5시간 54분 늦은 게시가 발생했다. 같은 피드에 게임/음악 공고도 있었으며 Gmail intake가 공통 scope gate를 우회할 수 있었다.
- [수정] 게시 경계에서 마감일이 없거나 파싱 불가한 후보, 이미 마감된 후보, 24시간 미만 남은 후보를 보류한다. cutoff 시각을 포함해 만료로 판단하고, date-only는 KST 일자 끝으로 계산한다. collector/ledger, 수동 Gmail 인입, repost가 동일 범위·마감 차단을 통과해야 한다.
- [회귀] 마감 date/time/KST 경계, date-only deadlineAt, 숫자·한국어 날짜와 정확 시각, D-day 저장형식, 24시간 보류창, 미확인 날짜, 게임 범위, 중복·계약 피드 경로를 추가했다. 투표·기획·일정 버튼도 서버 측에서 만료/미확인 상태를 다시 확인하며, 과거 공고 버튼으로 부작용이 일어나지 않는 handler 회귀를 넣었다.
- [검증] 집중 회귀 28/28, Discord 전체 테스트 직렬 실행 581/581 통과, `npm run typecheck`, `npm run build`, feature-list 및 diff 검사를 진행했다. 병렬 테스트 첫 실행은 기존 `ux-scrum` 임시 폴더 정리의 EBUSY로 580개 중 1개가 실패했으나, 직렬 재실행은 통과했다.
- [미완료] 수집 폴링→Iseol 공식 조사→revision-bound shared dossier→기획 workflow 내 양 역할 독립 research prompt 참고 연결은 opt-in 코드로 추가했으나 운영 flag/worker 계정·쿼터 상태와 실제 실행은 미검증이다. dossier는 verified candidate fields로 자동 승격되지 않는다. 토론/합의·Gmail·제출/공개 게시 경로와 연결하지 않았으며 실제 사례를 자동 차단한 것은 24시간 여유 규칙이다. 매 수집 주기 공식 정정/원문을 확인했다는 뜻은 아니다. Discord 서버는 아직 이 로컬 변경을 실행하지 않으며 기존 마감 카드 편집/삭제도 수행하지 않았다.
2026-12-15: Expanded the opt-in collector research outbox into a shared, revision-bound source dossier path. Iseol performs the bounded intake lookup; successful task results are durably retained for seven days, failures/expiry/uncertainty are visible, one explicit retry is permitted only for known failed/expired work, and uncertain work is never replayed. The latest current dossier is passed as untrusted source evidence to both roles' independent project research prompts; both still verify the original sources and independently create full plans. Tests cover stale revision suppression, bounded freshness, failed status, retry fencing, and identical dossier consumption by both roles. Intake does not automatically start projects, approve plans, deliver Gmail, publish, or submit. Runtime account/quota and production behavior remain unverified; local only, no model calls or deployment.
