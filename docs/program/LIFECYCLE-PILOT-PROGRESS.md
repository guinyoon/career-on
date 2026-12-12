# Lifecycle pilot — 재개 기록

목표: 이설·구인윤 두 봇이 공모전 기획부터 상호 검토, 개발, 검증, 유지보수까지 이어갈 수 있는 흐름을 실제 샘플로 점검한다. 샘플 산출물은 로그인 없는 명함 교환·보관 PWA와 제출 양식에 맞춘 공모전 제안서다.

## 단계

1. [x] 재개 기록, 작업 범위, 시간 제한과 외부 효과 경계 확정
2. [x] 현행 두 봇/공모전 workflow 및 OSS 구성 조사
3. [ ] 공모전 공식 공고·평가기준 확인, 한 건 제안서 완성·독립 자체검토
4. [ ] 명함 교환 PWA 기능 구현(개인정보 로컬 보관, QR/vCard, 검색·백업·오프라인)
5. [ ] 기획→개발→유지보수 lifecycle 연결 명세·자동 검증 시나리오 작성
6. [ ] 단위·브라우저·접근성·오프라인·보안 검사와 회귀 검증
7. [ ] 결과·남은 실환경 검수·재개 명령 갱신

## 현재

- 시작: 2026-12-13 KST. 창업자가 약 12시간 4분을 부여했고 전체 검증을 요구함.
- 작업 브랜치 `feat/LIFECYCLE-01`, worktree `GUINYOON/.worktrees/career-on-LIFECYCLE-01`, 기준 `develop` `e2f9fbc`.
- 제품 코드 전용 새 영역 `experiments/lifecycle-pilot/`을 사용한다. 기존 원본·백업·운영 데이터·`orca`/`harlequin`은 읽기/수정 대상에서 제외한다.
- 금지: 실제 공모전 제출, 공개 게시/배포, 실봇 로그인/명령 등록/활성화, provider API 호출/비용, 운영 토큰·DB 사용. 모든 검증은 합성 데이터와 로컬 테스트로 한다.
- 현재 단계: 3 진행 중. `research/ceo-desk/workflow.json`의 R0~Q1 단계를 살려 공식 공고→문제·사용자→대안 반증→실행 검증→반대 심사로 간다. bot runtime은 명령 등록과 실제 provider 호출이 기본 비활성인 상태임을 확인했다.

## 결정 및 트레이드오프

- 무거운 프레임워크 없이 정적 PWA를 선택한다. 명함 연락처는 브라우저 IndexedDB에만 저장하고 서버 동기화는 구현하지 않는다. QR에는 공개용 vCard 필드만 포함한다.
- 공모전은 공식 Track 01 양식을 따른다. 공고 접수 마감이 지난 상태이므로 제출물은 학습/검수용 완성 초안이며 실제 제출 가능하다고 표시하지 않는다.
- 통과 점수만을 위한 반복·임의 최대 라운드 금지. 기능을 막는 절차는 줄이되 개인정보, 권한, 외부 부작용, 출처·정확성 보호는 유지한다.

## 조사 기록

- 공모전 공식 공고 `https://smartcity-ai.kr/notice`: 접수 2026-12-14 18:00 KST 종료, 온라인만, Track 01 개인, 항목별 직접입력 6개, AI 활용내역 공개, 개인 식별정보 입력 금지. Track 01 배점: 창의성 30, 시민체감도·필요성 30, 실현가능성 20, 시범도시 적용성 20.
- 정확한 6개 입력 묶음: 기본 정보 / 도시문제 / AI 아이디어(개요·시나리오) / 실현 가능성(참고사례·차별성) / 기대효과 / 참고자료(이미지·원본 링크·AI 활용 내역). 공식 양식상 표는 행 추가형이며 글자 제한은 입력 UI에서 최종 대조 필요.
- 공식 적용 서비스 후보: 공고 분야의 “교통약자 맞춤형 로봇-모빌리티 연계 심리스 이동 서비스” (홈페이지 6분야 17서비스). 초안에서 서비스명은 바꾸지 않고 정확히 인용한다.
- 연구 workflow source: `research/ceo-desk/workflow.json` (R0-R3, P1-P4, D1, Q1). sample dual-bot workflow is synthetic until operator tokens and production activation are explicitly enabled.
- PWA QR component candidate: `kazuhikoarase/qrcode-generator` JS 2.0.4, MIT. Browser module (~50 KB) avoids server library dependency. Source: https://github.com/kazuhikoarase/qrcode-generator/tree/js2.0.4/js; license MIT. Pin and record immutable commit/package digest before vendoring.
