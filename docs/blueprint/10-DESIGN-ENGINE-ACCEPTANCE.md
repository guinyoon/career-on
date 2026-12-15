# 10. 실제 Figma ↔ 웹 디자인 제작 엔진 및 수용 테스트
목표: 기존 GUINYOON 페이지를 읽고 복사하는 데 그치지 않고, 실제 편집 가능한 디자인 시스템·반응형 화면·기능 웹까지 만든다. 첫 대상은 합성 데이터로 실행 가능한 자체 프로젝트 화면 1개(프로젝트 목록/상세/문의 등 중 하나), 이후 사이트 전체와 외주에 확대. 기존 디자인/코드 원본은 보존. 현재는 설계/검증 기준이며 실제 Figma 파일 생성은 미실시.

## A. 실제 디자인 제작 방식
공식 Figma remote MCP가 Codex 및 native write를 지원한다고 문서에서 확인했다. 단, drafts 밖 쓰기는 Full seat 등 권한 조건이 있으며 계정/실행 환경은 실증이 필요하다. Desktop MCP는 canvas write/code-to-canvas 미지원. Code to canvas는 실행 화면을 편집 가능한 flat layers로 캡처하지만 기존 라이브러리와 연결하지 않는다. 따라서 capture = reference, native reconstruction = 최종 디자인. 두 기능을 별개로 검증.
- 1차: 승인된 자체 웹/합성 데이터에서 Playwright screenshot, DOM/a11y tree, CSS computed style, route/state, 실제 컴포넌트 경로를 수집한다. login/개인정보/고객 화면은 수집 대상에서 제외하거나 마스킹.
- 2차: 공식 code-to-canvas/HTML import로 reference frame을 만들 수 있으면 사용. localhost capture script 또는 브라우저 실행/사용자 조작 요구와 외부 데이터 전송 여부 확인. 불가하면 로컬 캡처 + DesignSpec으로 참조. 원본 캡처는 Archive/Reference에 두고 최종 디자인으로 표시하지 않음.
- 3차: 두 역할이 현재 UI의 문제/사용자 목표/시각적 위계를 분석하고 두 가지 이상 서로 다른 개선 방향을 비교. 제품 목적, 콘텐츠, 사용자 작업에 맞는 디자인 원칙을 고정. 색상/글꼴/여백 임의 적용 금지.
- 4차: 토큰 → 변수/스타일 → 컴포넌트 세트/Variants → Auto Layout → 화면 instances → responsive → prototype/handoff 순서로 native Figma 생성. 반복 요소는 같은 컴포넌트/변수 연결. 텍스트/아이콘은 실제 편집 가능. 예외적인 absolute positioning은 이유 기록.
- 5차: 두 봇의 디자인/사용성 독립 검수와 기계적 검사. 수정 사항은 실제 nodeId/스펙 변경과 연결. 승인 revision 고정.
- 6차: 승인된 디자인의 토큰/컴포넌트 기반 코드 제작. 기존 UI 컴포넌트 재사용, 필요시 Radix/shadcn UI primitives 검토. 템플릿 기본 look 그대로 복사 금지. Storybook 필요시 도입, Playwright 기능/시각적 QA.
- 7차: 코드 변경이 디자인 기준을 벗어나면 sync preview에서 차이를 확인하고 승인된 방향으로 한쪽을 갱신. 자동 양방향 덮어쓰기 금지.

## B. 자체 프로그램 경계와 데이터 계약
| 모듈 | 책임 | 입력 → 출력 | 구현 방법 |
|---|---|---|---|
| Web Scanner | 실제 페이지/컴포넌트 구조 분석 | allowed URL/routes, viewports, fixture → observations | 기존 Playwright + 제한 DOM/CSS parser |
| Design Planner | 개선안/흐름/컴포넌트 계약 | PRD + observations → DesignSpec | 두 봇 + schema validator |
| Token Compiler | 토큰/변수/코드 변환 | tokens.json → CSS vars/TS/variable spec | Style Dictionary 후보 및 자체 semantic mapping |
| Figma Writer | native objects 생성/수정 | approved DesignSpec → node binding manifest | remote MCP skills 먼저, 불가 시 Plugin API bridge |
| Design Linter | 규칙/레이어/변수/컴포넌트 상태 검증 | spec + Figma node tree → findings | deterministic checks |
| Component Mapper | 디자인과 실제 코드 연결 | figma node/version + repo commit + component/stories → binding | 공식 Code Connect 지원 확인, 불가하면 자체 mapping manifest |
| Visual QA | 동일 fixture 화면 비교/기능 검사 | Figma export + browser screenshot/test → report | Playwright, human/independent visual review |
모듈별 adapter interface로 분리, 기존 node:sqlite/contract/queue와 합친다. 처음부터 모두 별도 서비스로 만들지 않는다. 디자인 자동화가 부족할 때만 구현. 예시 저장 형식:
```json
{"schemaVersion":1,"projectId":"demo-project","revision":1,"requirementRefs":["REQ-DEMO-01"],"tokensRef":"tokens-demo-v1","components":[{"id":"button-primary","kind":"button","variants":{"state":["default","hover","focus","disabled","loading"]},"tokenRefs":["color.action.primary","space.4"],"layout":{"direction":"horizontal","paddingToken":"space.4","gapToken":"space.2"}}],"screens":[{"id":"project-list","route":"/projects","viewports":[390,768,1440],"states":["default","empty","loading","error"],"componentRefs":["button-primary"]}],"visibility":"private"}
```
예시는 축약; 실제 schema는 ID 참조, token type, variant/state completeness, layout sizing, text/image asset refs, responsive rules, accessibility acceptance, version/digest를 검증한다. Token semantic 원본은 승인된 Git version, Figma variable ID와 code CSS name을 binding한다. 외부 동기화 결과는 node별 성공/실패/unknown을 기록한다. 파일/노드 누락은 재생성 전 확인.
## C. Figma bridge fallback
- 공식 MCP native write가 실제 계정에서 동작하면 별도 범용 플러그인 불필요. 먼저 기능별 capability probe.
- 실패 원인이 단순 권한/요금/미지원 client면 지원 환경/승인 범위를 먼저 확인. 접근 제한을 우회하지 않는다.
- Plugin API fallback은 사용자가 승인된 Figma 파일에서 플러그인을 실행해야 할 수 있으므로 완전 무인 headless 보장 금지. 허용된 workspace·file에만 bounded operations(createFrame/createComponent/setLayout/setVariable/bindInstance 등)를 받는 플러그인을 설계. 임의 JS/모델이 전송한 실행 코드/무제한 네트워크 금지. 파일 변경 전 preview/dry run, 안정 external ID/pluginData namespace, idempotent upsert, 사용자 승인된 삭제만, 부분 실패 manifest 및 retry/reconcile.
- 플러그인으로도 지원 불가한 작업은 명시 BLOCKED/사용자 작업 인계. 실제 Figma 파일 대신 screenshot/SVG/HTML을 생성한 것을 Figma 성공으로 기록하지 않는다. 고객 디자인을 공개하거나 복제하지 않는다.

## D. 디자인+웹 실증 (합성 프로젝트)
| ID | 실행 | 반드시 확인할 실제 증거 |
|---|---|---|
| DS-01 | 기존 화면 390/768/1440 capture 및 route/state 분석 | 이미지와 DOM/컴포넌트 mapping, 개인정보 미포함 |
| DS-02 | 디자인 brief/두 개선안/선택 | 사용자 목표·실제 문제·대안·선택 근거, 시각적 개선 검토 |
| DS-03 | Figma sandbox file에 native foundations | fileKey/nodeId, variables/semantic references, text styles, 실제 편집 가능한 요소 |
| DS-04 | button/input/card/list 컴포넌트 세트 | variants, instances, auto layout; 실제 main component 변경 → instances 반영 |
| DS-05 | desktop/tablet/mobile 실제 화면 및 empty/error/loading | native frames, instances, layout constraints, 한글 긴 제목 및 좁은 화면 overflow 검증 |
| DS-06 | 주요 사용자 흐름 연결 | 실제 prototype 또는 명시적인 미지원 항목; 고객 문의/프로젝트 이동 등 흐름 검증 |
| DS-07 | 토큰 하나 수정 후 sync preview | Figma 변수·CSS·컴포넌트 매핑 유지, 충돌 감지, 승인 이후만 적용 |
| DS-08 | Figma 파일 재열기/다른 worker 리뷰 | 실제 editable layers와 node refs 재확인, screenshot만으로 PASS 금지 |
| DS-09 | 승인 디자인 기반 웹 구현 | PR diff, semantic UI, 실제 동작하는 버튼/입력/오류/로딩, 테스트 |
| DS-10 | 같은 fixture/viewport/font에서 export vs browser 비교 | 이미지/차이/레이아웃 검사, 동적 마스크 범위, 독립 리뷰 |
| DS-11 | 키보드/focus/contrast/반응형/접근성 | 실제 검사 및 사람/독립 리뷰. axe 도입은 라이선스 예외 승인 후 |
| DS-12 | 권한 철회/timeout/중복 실행/partial node creation | 중복 nodes 방지, reconcile 및 stop, 실제 고객 원본 무변경 |
| DS-13 | 전체 Notion PRD→Figma→GitHub→preview→수락 | 같은 requirement/design/code revision 연결, 실제 산출물/테스트 및 검수 |
기계적 게이트: 요구 상태/화면 누락 0, 잘못된 토큰/컴포넌트 참조 0, 의도치 않은 overflow/기능 실패/중대 접근성 결함 0(지원 범위 내), 공개/권한 위반 0. 디자인 평가(정보 위계, 글꼴·공간·브랜드·일관성, task completion, 기존보다 나은 이유)는 독립 리뷰. pixel diff 임계치는 동일 렌더 환경에서 baseline 측정 후 설정, 차이 수치만으로 통과 금지.
필수 화면: normal/empty/loading/error, 적절한 focus/disabled/validation; 클릭 동작은 실제 웹에서 검증. Desktop 화면을 축소한 모바일 디자인은 불합격.
## E. 구현 순서
BP-21: Scanner + sample route + DesignSpec/fixture, DS-01/02.
BP-22: remote native writer probe → DS-03/04/05/08/12. 실패 원인 분리, bridge 필요 시 bounded prototype.
BP-23: Token compiler/mapping/Storybook 조건부/QA, DS-06/07/09/10/11.
BP-24/25 + BP-30: Notion/GitHub/preview를 통한 DS-13 후 회사 웹 및 고객 외주에 재사용.
도구 설치/권한/실계정 쓰기/실제 Figma 플랜 비용, 테스트 웹 실행, 전이 라이선스는 아직 미검증. 코드와 운영 설정은 이 문서 작성에서 변경하지 않는다.
