# 13. 화면·UX 상세 교본 (기획안)
사용자가 원하는 것은 AI 채팅 창이 아니라 실제 업무 결과, 기록, 제출 증거, 다음 할 일을 한눈에 보고 필요할 때만 개입하는 작업대다. 아래는 사용자 요구와 전문 자료를 바탕으로 제안한 화면이며 실제 Figma나 운영 웹이 아니다. 기존 web/ 내부 화면을 조사 후 재사용. 개인/회사/고객 route와 권한을 분리하고 URL은 제안 경로(기존 라우팅과 충돌 시 매핑).

## 1. 정보 구조와 디자인 원칙
내부: 홈, 업무, 공모전, 디자인, 개발, 외주, 운영, 지식. 개인: 홈, 채용, 지원 관리, 경험, 문서, 면접, 공모전 기록, 설정. 고객: 공개 홈페이지/문의, 고객 로그인, 프로젝트/채팅/시안/납품. company switch와 personal switch는 명확한 경계; 공유 검색 금지.
제안 기본 시각 방향: 흰색 또는 밝은 중성 배경, 단정한 청회색/연파랑 accent, 강조 색상은 실제 상태/주요 행동에만. 다크 모드 선택 사항. 반복 카드/장식/그라데이션/과도한 그림자 대신 표·목록·여백·명확한 위계. 고객 홈페이지 브랜드는 별도 brief로 확정. 기본 서체는 한글 지원 system font/승인된 라이선스 font. 디자인 tokens는 10에 따라 작성. 모바일 390/tablet 768/desktop 1440에서 검증. 8pt 기반 간격(4px 보조), 읽기 쉬운 텍스트, AA contrast 검증, focus visible, keyboard, reduced motion. 실제 token 값은 디자인 PoC에서 확정.
Desktop workbench: 220~240px navigation, 상단 56~64px header, 중앙 responsive data table/workspace, 필요시 320~400px inspector. Mobile: bottom nav 또는 drawer, 표는 핵심 필드 요약/상세 sheet, 우선 행동을 한 화면에. 사이즈 수치는 제안, 실제 viewport 측정 후 조정.
모든 화면에 loading/empty/error/partial/stale/permission denied/blocked/offline 상태. 비어 있음과 실패 구분. destructive action undo 가능한 경우 제공; 실제 제출/외부 효과는 명시 confirm. 사용자에게 내부 state enum 대신 자연어 표시, debug 정보는 상세에서.

## 2. 화면 계약
| Screen ID / route | 주요 UI | 행동 및 상태 | 데이터/검증 |
|---|---|---|---|
| UI-01 /ops | 오늘 할 일, 마감, 진행중, 승인 대기, 출처 장애, 최근 결과; 단순 표+타임라인 | 상세 이동, pause/stop, 권한 있는 승인 | project/run/outbox, heartbeat; pending과 completed 혼동 금지 |
| UI-02 /contests | 검색/필터(분야/마감/상태/자격), 공고 리스트 | 상세, 기획 시작, 새로고침 | opportunity revision, source health; 중복 카드 0 |
| UI-03 /contests/:id | 상단 요건/마감, 탭 조사·후보·기획·피드백·산출물·접수·결과 | 독립안 비교, 근거, 수정 요청, 승인 | 같은 final digest, stale 버튼 거부, unknown 표시 |
| UI-04 /design/:id | 파일/화면 tree, canvas preview, token/component inspector, 검수 패널 | Figma 열기, 비교, 변경 제안, 승인 | file/node/version, binding, 실제 editable evidence |
| UI-05 /dev/:id | 요구사항/Issue/PR/CI, diff 및 테스트, preview 링크 | 작업 생성, 수정, 승인, 배포 요청 | repo allowlist, commit/diff digest, approvals 분리 |
| UI-06 /customers | lead inbox, 고객·대화·scope, followup | 상담 이관, 견적 초안 검토 | tenant/identity/consent, 고객별 격리 |
| UI-07 /knowledge | 기획 방법, 사례·반증, ADR, 도구 채택 | 검색, 개선 proposal | 원본/파생·승인·revision, private source 미노출 |
| UI-08 /operations | worker 버전, queue/lease, source health, Notion sync, 비용 | retry eligible, stop, runbook, evidence | latency/traffic/errors/saturation; secret redaction |
| UI-09 /personal | 신규 경험 후보, 오늘 지원, 제출 기록, 다가오는 면접/공모전 | 개인 검수함, 다음 행동 | personal vault only |
| UI-10 /personal/jobs | 공고 검색, 기업·직무·자격·마감·적합 근거 | 관심, 지원 준비, 제외 이유 | 공식 URL/revision; 고졸/인턴/공공/민간 필터 |
| UI-11 /personal/applications | 보드/표/캘린더 토글; 기업·직무·상태·제출일·다음 일정·실제 문서 버전 | 단계별 필터, 지원 상세, 결과 기록 | immutable attempt, stage history, no fabricated receipt |
| UI-12 /personal/applications/:id | 기업 요약, timeline, 탭 제출본/준비/면접/결과/메모 | 정확한 제출본 열기, 문서 버전 비교, 후속 일정 | artifact bytes/digest, official/owner_reported distinction |
| UI-13 /personal/experiences | 프로젝트 tree, 경험 목록, claim/evidence inspector | 승인/반박/수정, 기술/기간/역할 필터 | 본인·팀·AI 구분, unverified metric 차단 |
| UI-14 /personal/documents/:id | 좌측 문항/섹션, 중앙 편집·페이지 preview, 우측 근거/검사 | reorder, autosave, undo, 버전 비교, PDF/DOCX 내보내기 | block JSON, claim refs, 길이/블라인드/overflow, draft vs submitted |
| UI-15 /personal/interviews | 기업별 일정, 당시 지원서, 질문/답변·복기 | 연습, 메모, 결과 | actual vs generated, private |
| UI-16 /personal/contests | 참가/제출/수상 timeline, Notion 상태 | 당시 제안서/접수증 열기, 회고 | contest attempt vs company; 12 |
| UI-17 /personal/settings | 계정/수집 범위, Notion root, privacy, export/delete | connect/revoke, sync preview, 데이터 권한 | scope per provider, no secret values |
| UI-18 /browser-sidepanel | 대상 사이트, 필드 매핑, 파일/값 diff, 안전/승인 상태 | 대상 연결, 읽기, 미리보기, stop, 승인 요청 | origin/formSignature/approval, unknown outcome |
| UI-19 / (public) | 브랜드, 실제 공개 사례, 서비스, 작업 방식, 문의 | 서비스/사례/문의 이동 | 공개 허가 자료만, 성과 과장 금지 |
| UI-20 /contact | 서비스 유형, 목표/예산/일정/연락처, 첨부 | 입력/동의/접수 확인, 상담 전환 | 최소 정보·스팸 방지·서버 검증 |
| UI-21 /client/:project | 합의 범위, 일정, 시안, 채팅, 수정 요청, 납품 | 피드백, 변경 요청, 수락 | tenant ownership, approved scope/version |
| UI-22 /approvals/:id | 행위/대상/데이터/정확한 변경·비용·권한·만료 | 승인/거절/돌아가기 | exact version/payload digest, server authorization |
각 route는 loading/skeleton, empty CTA, error retry, keyboard order, mobile behavior, API contract, permission test를 가진다. API 이름은 실제 command catalog에 매핑 후 확정.

## 3. 핵심 화면 와이어프레임 (합성)
### 지원 관리
```text
Career Studio                         [검색] [기록 연결]
개인 홈 | 채용 | 지원 관리 | 경험 | 문서 | 면접 | 공모전
────────────────────────────────────────────────────────
지원 관리     [보드] [표] [달력]     [기업/직무 검색] [필터]
관심 5    준비 2    지원 3    면접 1    결과 2   (합성)
기업·직무       상태       지원일      제출본           다음 일정
기업 A·FE        서류대기    12/10       R3 · C2 · P2      결과 대기
기관 B·전산      준비중      —           초안               12/20 마감
기업 C·개발      면접        12/08       R1 · C1 · P1      12/18 면접
────────────────────────────────────────────────────────
선택: 기업 A / 공고 r2 / 제출 회차 1 / 확인된 접수
[제출 당시 이력서] [자소서 문항] [포트폴리오] [접수증]
[Notion 기록 열기]  마지막 동기화 / 오류 / 미연결 상태
```
숫자와 회사명은 합성. 실제 기업 정보나 지원 현황이 아니다. R/C/P는 UI에서 이력서/자소서/포폴로 명확한 label 제공.
### 공모전 상세
```text
공모전 A                   공식 원문 · 마감 · 결과일
공식검증 ─ 조사 ─ 독립기획 ─ 상호검수 ─ 산출물 ─ 접수 ─ 결과
[요건] [이설 안] [구인윤 안] [피드백] [확정안] [제출 기록] [회고]
왼쪽: 단계/문서 목록   중앙: 선택 문서·비교    오른쪽: 근거/지적/승인
제출 회차 1: 제안서 v4 / 발표자료 v2 / 접수 확인
Notion: 자동 기록됨 / sync pending / 오류 (실제 상태만)
```
### 문서 제작실
```text
기업 A - 자기소개서                 [저장됨] [비교] [미리보기]
문항 목록        문항 2 원문 / 글자 수       근거 검사
1. 지원동기      편집 가능한 본문             claim 3개
2. 문제해결      (원문 양식/페이지 보기)        본인 역할 검증
3. 협업                                      블라인드 검사
                [수정 제안 적용]              미확인 수치 0
                [승인용 버전 생성]            [근거 열기]
```
master/초안/승인본/실제 제출본 탭 분리. 실제 제출본은 편집 불가, 복제해 새 초안을 만든다.

## 4. 전문가 방식의 UI 제작 순서
UX-01 사용자 업무 시나리오(오늘 마감 확인, 이전 지원서 찾기, 승인 후 실제 제출 기록 확인, 고객 문의)→task flow 및 불편 가설. 사용자 1인용은 직접 usability test, 고객용은 합성 역할부터 pilot.
UX-02 low-fi wireframe→두 독립안 비교→정보 구조 확정. 기능별 고유 화면, 카드 도배 금지.
UX-03 Figma 실제 Foundations/Components/Patterns/Screens/Responsive/Prototype/Handoff 구성. 10의 DS 테스트 연결. 화면 상태별 실제 node/instance, 디자인 token refs.
UX-04 code: existing web UI/component inventory → 작은 단위 구현 → keyboard/contrast/responsive/function test. 기존 디자인 보존 및 개선 차이 증거.
UX-05 usability test: 지정 과제 5개(공고 찾기, 제출본 확인, 근거 없는 경력 거부, Notion sync 장애 확인, 고객 요구 변경). 완료 여부/실수/소요시간/도움 요청/사용자 의견 기록. 목표 시간·표본은 pilot 후 확정. 미감은 별도 시각 리뷰.
UX-06 수정 및 독립 review, 승인된 Figma/code version/QA 연결. 접근성 자동 검사는 수동 검증을 대체하지 않는다.
참고: GOV.UK Service Manual https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing , design patterns https://design-system.service.gov.uk/patterns/ , component criteria https://design-system.service.gov.uk/community/contribution-criteria/ ; Figma internal design system https://www.figma.com/best-practices/how-figma-uses-dev-mode/ . 해당 서비스의 디자인을 복제하지 않고 실무 방법을 적용한다.
