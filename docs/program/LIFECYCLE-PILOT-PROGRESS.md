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
- 작업 브랜치 `feat/LIFECYCLE-01`, worktree `GUINYOON/.worktrees/career-on-LIFECYCLE-01`, 기준 `origin/develop` `3459aab`.
- 제품 코드 전용 새 영역 `experiments/lifecycle-pilot/`을 사용한다. 기존 원본·백업·운영 데이터·`orca`/`harlequin`은 읽기/수정 대상에서 제외한다.
- 금지: 공모전 실제 제출, 프로젝트의 실제 공개 배포, 운영 데이터 삭제, 비밀키 노출. 창업자가 요청한 테스트 서버 Discord 상에서 실제 두 봇 실행 및 Codex 사용은 허용됨. 봇 산출물은 봇이 직접 생성하며 Codex는 감독·수정·독립 검수 역할만 한다.
- 현재 단계: 3 진행 중. 테스트 서버에서 기존 작업 ID `0a4c67c1-6727-42b2-a9d5-905aba922756`를 오너 전용 `이어하기` 버튼으로 재개했고, 자동 진행 중(version 139) 상태를 확인했다. 직전 실패는 초안 길이/구조 불일치였고, 이전 코드는 citation 보정만 처리해 토론 전에 멈췄다. 초안 스키마 보정 요청을 추가했으며 공개 출처 URL을 사용한 회귀 테스트, Discord 앱 타입 검사 및 전체 테스트 515개가 통과했다. 다음은 테스트 서버의 작업 상태와 두 봇 산출물을 다시 확인하는 것이다.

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
