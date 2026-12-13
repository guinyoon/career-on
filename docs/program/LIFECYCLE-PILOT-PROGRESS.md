# Lifecycle pilot — 재개 기록

목표: 이설·구인윤 두 봇이 공모전 기획부터 상호 검토, 개발, 검증, 유지보수까지 이어갈 수 있는 흐름을 실제 샘플로 점검한다. 샘플 산출물은 로그인 없는 명함 교환·보관 PWA와 제출 양식에 맞춘 공모전 제안서다.

## 단계

1. [x] 재개 기록 및 범위 설정
2. [x] 현행 두 봇 workflow·공식 공모전 요건·OSS 후보 조사
3. [ ] 이설·구인윤 봇이 공모전 제안서를 생성·상호검토·완료하도록 운영, 결과 독립 검수
4. [ ] 두 봇이 명함 교환 PWA를 실제 구현·검수하도록 작업공간 연결
5. [ ] 기획→개발→유지보수 연결 및 재개 동작 실증
6. [ ] 봇 생성물에 대한 단위·브라우저·접근성·오프라인·보안·회귀 검증
7. [ ] 운영 기록, 남은 검수와 재개 절차 정리

## 현재

- 시작: 2026-12-13 KST. 창업자가 검증 가능 시간을 11시간 45분으로 지정함.
- 최초 수정 브랜치 `feat/LIFECYCLE-01-citation-slug`, 현재 수정 브랜치 `feat/LIFECYCLE-02-repeated-feedback`, worktree `GUINYOON/career-on-codex`, 기준 `origin/develop` `437e057`.
- 제품 코드 전용 새 영역 `experiments/lifecycle-pilot/`을 사용한다. 기존 원본·백업·운영 데이터·`orca`/`harlequin`은 읽기/수정 대상에서 제외한다.
- 금지: 공모전 실제 제출, 프로젝트의 실제 공개 배포, 운영 데이터 삭제, 비밀키 노출. 창업자가 요청한 테스트 서버 Discord 상에서 실제 두 봇 실행 및 Codex 사용은 허용됨. 봇 산출물은 봇이 직접 생성하며 Codex는 감독·수정·독립 검수 역할만 한다.
- 현재 단계: 3 진행 중. PR #81의 schema 복구와 PR #82의 라이브 관찰·paraphrase 진단, PR #84의 출처 보정 재시도는 모두 CI 통과 후 `develop`에 병합됐다. `2026-12-13` 이설 release `iseol-bot-release-ab46208`을 별도 디렉터리에 배포했으며 기존 `.env`·공유 데이터 링크는 유지했다. PM2는 새 `dist/index.js` 경로에서 online이다. 새 release에서 전체 테스트 517개, typecheck, build를 통과했다.
- 라이브 관찰(해결된 첫 장애): 작업 `0a4c67c1-6727-42b2-a9d5-905aba922756`가 `debate` version 332에서 `planning_revision_failed:planning_rubric_source_missing`로 정지했었다. 이설의 공식 심사 근거에 포함된 정상 공개 논문 URL `https://publications.ri.cmu.edu/person-transfers-between-multiple-service-robots`를 URL 안전 필터가 자격증명으로 오인한 결함이었다. 회귀 테스트를 추가해 PR #85로 `437e057`에 병합·배포했고, 이어하기 후 workflow가 다시 진행되는 것을 확인했다. 별도 PWA 코드 작업공간과 `ROLE_TASK_CODEX_WORKSPACE_ID`/`CODEX_WORKSPACES` 구성은 아직 없어, 기획 통과·오너 승인 후 단일 프로젝트로 제한한 작업공간 구성이 필요하다.
- 반복 차단 진단: 같은 근거 공백 지적이 표현만 달라질 때 문자열 완전 일치 비교로는 반복으로 감지하지 못해 핵심 원리를 바꾸라는 지시가 누락될 수 있었다. `a0aa057`에서 한국어 형태소/핵심어 겹침 기반 판별과 회귀 테스트를 추가했고, 실제 관찰된 두 가지 차단 문구의 재현 테스트도 `2b9ed66`에 포함했다. 타입 검사, 빌드, 전체 테스트 516개, 최신 커밋 CI가 통과했다. 이설 코디네이터 릴리스 `e5b3a9e`를 유휴 lease 구간에 배포했고 PM2 online/재시작 0회를 확인했으며 공유 DB·`.env` 경로는 보존됐다. 새 빌드가 기존 workflow를 version 186에서 187로 이어가는 것도 확인했다. 배포 후 새 출처 보정 실패가 관찰되어 `repairPlanCitations`에서 최대 3개의 고유 요청 키로 재시도하되 전부 실패하면 계속 안전하게 멈추는 회귀 방지와 성공 재시도 테스트를 추가했다. 단순히 점수 검증을 완화하지 않는다.
- 재개 후 최신 상태(2026-12-13): 정상 공개 논문 슬러그를 자격증명으로 오인하던 검증 오류는 PR #85에서 수정되어 `437e057`로 병합·이설 서버에 배포했다. 이어하기 클릭 후 workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 332→337까지 자동 진행했고, 양쪽 Codex 작업 lease와 완료·재생성을 확인했다. 현재 상호 수정 140회, phase `revise`, 최근 점수는 이설 자체 60/상대 52, 구인윤 자체 59/상대 65로 90점 기준 미달이다. 산출물 구조는 제안서 형태이나 핵심 아이디어의 AI 기능이 보조 수준이고 실제 부산 여정 근거가 부족하다는 피드백이 반복된다. 차단 지적이 아닌 개선 피드백의 반복을 기존 로직이 감지하지 않아 문구·측정 계획만 반복 보완하는 정체 현상을 재현했다. `feat/LIFECYCLE-02-repeated-feedback`에서 반복 피드백 감지와 핵심 해결 원리 재설계를 요구하는 수정 및 회귀 테스트를 추가했다. `apps/discord`에서 전체 테스트 518/518, typecheck, build 통과. 이 수정은 현재 PR/배포 전이며, 병합·배포 후 이어서 결과를 검증해야 한다. 초안은 아직 PASS/완료/승인 상태가 아니며 실제 제출하지 않는다.

## 결정 및 트레이드오프

- 무거운 프레임워크 없이 정적 PWA를 선택한다. 명함 연락처는 브라우저 IndexedDB에만 저장하고 서버 동기화는 구현하지 않는다. QR에는 공개용 vCard 필드만 포함한다.
- 공모전은 공식 Track 01 양식을 따른다. 기준일은 2026-12-13 KST, 공식 접수 마감은 2026-12-14 18:00 KST로 아직 종료되지 않았다. 제출 가능성은 공식 양식과 항목을 대조한 후에만 판단하며 실제 제출은 하지 않는다.
- 통과 점수만을 위한 반복·임의 최대 라운드 금지. 기능을 막는 절차는 줄이되 개인정보, 권한, 외부 부작용, 출처·정확성 보호는 유지한다.

## 조사 기록

- 공모전 공식 공고 `https://smartcity-ai.kr/notice`: 접수 2026-12-14 18:00 KST 종료, 온라인만, Track 01 개인, 항목별 직접입력 6개, AI 활용내역 공개, 개인 식별정보 입력 금지. Track 01 배점: 창의성 30, 시민체감도·필요성 30, 실현가능성 20, 시범도시 적용성 20.
- 정확한 6개 입력 묶음: 기본 정보 / 도시문제 / AI 아이디어(개요·시나리오) / 실현 가능성(참고사례·차별성) / 기대효과 / 참고자료(이미지·원본 링크·AI 활용 내역). 공식 양식상 표는 행 추가형이며 글자 제한은 입력 UI에서 최종 대조 필요.
- 공식 적용 서비스 후보: 공고 분야의 “교통약자 맞춤형 로봇-모빌리티 연계 심리스 이동 서비스” (홈페이지 6분야 17서비스). 초안에서 서비스명은 바꾸지 않고 정확히 인용한다.
- 연구 workflow source: `research/ceo-desk/workflow.json` (R0-R3, P1-P4, D1, Q1). sample dual-bot workflow is synthetic until operator tokens and production activation are explicitly enabled.
- PWA QR component candidate: `kazuhikoarase/qrcode-generator` JS 2.0.4, MIT. Browser module (~50 KB) avoids server library dependency. Source: https://github.com/kazuhikoarase/qrcode-generator/tree/js2.0.4/js; license MIT. Pin and record immutable commit/package digest before vendoring.

### 2026-12-13 · BOT-03 기준표 2단계 적용 및 중간 검토 복구

- [창업자 결정] 기준표는 각 안의 초기 약점을 찾을 때 1회, 개선이 끝난 뒤 최종 최소 품질을 판정할 때 1회만 적용한다. 중간 토론·반박·수정은 점수·등급·평가표 없이 내용 피드백으로 이어간다. 50/100은 최소선이지 목표점수가 아니다.
- [라이브 확인] 테스트 서버 workflow `0a4c67c1-6727-42b2-a9d5-905aba922756`는 version 402, reviewRound 1, revisionRounds 1에서 `planning_peer_review_failed:planning_result_json_invalid`로 멈췄다. 이설·구인윤 Codex 작업은 모두 완료됐고, JSON 파싱 단계에서 정지했다. 원장 조회는 SQLite 읽기 전용으로 했다.
- [수정] 중간 검토 JSON 문법/형식이 잘못된 경우 제한된 형식 복구를 거치고, criteria/score가 들어오면 제거한 점수 없는 feedback/blockingIssues만 저장한다. 이 분기의 복구 요청에도 기준표를 주지 않는다.
- [검증] `apps/discord`에서 `node --import tsx --test tests/project-workflow-planning.test.ts` 14/14, `npm test` 529/529, `npm run typecheck`, `npm run build`, `git diff --check` 통과. 실제 서버 반영과 version 402 재개는 아직 안 했다. 계획 승인·개발·제출 게이트는 그대로다.
- [다음] 수정 PR/CI → Iseol 서버에만 새 release 적용 → owner-bound 이어하기로 실제 두 안의 초기/최종 점수표와 score-free 중간 피드백을 확인한다. BOT-03은 계속 `in_progress`다.
