# 09. 실사용 기술 선정·검증·자체 개발 기준 (2026-12-15)
상태: 문서 조사 및 기존 코드 확인. 새 도구의 설치/실행/실계정 쓰기/라이브 모델 호출은 미실시. 후보를 채택 완료 또는 운영 가능으로 표시하지 않는다. 기존 [04](04-DESIGN-DEV-OUTSOURCE.md), [06](06-BROWSER.md), [07](07-TEST-RELEASE.md), [08](08-DELIVERY-ROADMAP.md)의 구체화이며 현행 승인 정책을 변경하지 않는다.

## 1. Build vs Buy vs Reuse
1. 실제 업무 실패/요구사항과 재현 자료를 확보한다. 기존 코드 및 테스트부터 조사한다.
2. 공식 SDK/API, 현재 의존성, 작고 검증 가능한 오픈소스 중 기능을 충족하는 최소 조합을 고른다. 한 역할에 범용 프레임워크 여러 개 설치하지 않는다.
3. 후보별 실제 고정 버전/tag/commit SHA, license 및 전이 의존성/NOTICE, 취약점, 유지보수, 실행 환경, 인증 범위/비용, 데이터 전송 및 회수/백업을 조사한다. D30 허용 라이선스 MIT/Apache-2.0/BSD 정책을 준수하고 예외는 명시 승인. GitHub star 수는 보조 지표.
4. 합성 데이터로 실제 실행 PoC. 정상 경로, 실패/권한/취소/재시작, 기존 엔진 통합, 산출물 품질을 측정. 외부 실환경은 승인된 sandbox 계정/파일/도메인 한정. 07의 층위별 증거 저장.
5. 기존 기능으로 충분하면 유지. 부족하면 좁은 adapter/plugin/validator를 자체 개발. 도구 전체 fork는 작은 adapter로 불가능하고 유지보수 책임 및 라이선스가 확보된 경우만.
6. 독립 리뷰 및 회귀 후 승인된 버전만 운영 설치; kill switch, migration/rollback, 대체 경로. 도구 변경이 업무 데이터 형식을 깨지 않도록 계약을 먼저 고정.

상태: DISCOVERED → DOC_VERIFIED → POC_PASS / POC_FAIL / BLOCKED → APPROVED → INTEGRATED → LIVE_VERIFIED → RETIRED. 현재 아래 후보는 DOC_VERIFIED 또는 기존 코드 확인 수준; 아직 신규 POC_PASS 아님. 기존 코드가 있다고 LIVE_VERIFIED는 아니다.
등록 포맷: capabilityId, candidate, canonicalUrl, version, commitSha, license, transitiveLicenseReview, runtime, scopes, dataBoundary, costs, alternatives, evidenceRefs, testCaseIds, state, blocker, fallback, owner, reviewDate. 미확인 필드는 null. 비용은 실측과 추정 구분. API 제공자와 오픈소스 라이선스 별도. 개인 원문/토큰은 등록하지 않는다.

## 2. 우선 기술 조합 (작업별 한 가지 기본 경로)
| 업무 | 우선 경로 | 조건/제외 | 자체 개발 범위 |
|---|---|---|---|
| 기획·작업·상호검수 | 기존 두 봇/Codex, SQLite, contracts/v1 | 새 agent framework 도입 보류, BOT-03 실완주 우선 | evidence/finding/quality gates, 중단·재개, 품질 평가 |
| 브라우저 실행 | 기존 Playwright 1.66.0 (package.json 확인), Apache-2.0 | 실제 버전 lockfile/브라우저 확인; Playwright MCP는 의미 해석/개발 보조, 보안 경계 아님 | FormSpec, local agent, scoped action policy, readback/receipt |
| Figma 제작 | 공식 remote MCP + skills, Figma Plugin API | 계정/파일 권한/클라이언트/비용 검증. desktop MCP만으로 쓰기 불가 | DesignSpec validator/compiler, Figma bridge, sync map, QA |
| 디자인 토큰 | Style Dictionary (Apache-2.0) 후보 | DTCG 버전·실제 타입 변환 검증 | semantic naming, token change approval, Figma↔code mapping |
| 웹 컴포넌트 | 기존 web 코드 보존, 신규 React 프로젝트에서 Radix 또는 shadcn/ui(MIT) 선택 검토 | 고객 스택에 맞게; 기본 UI 복제 금지. 프레임워크 전환 필요성부터 입증 | 브랜드별 토큰/패턴, 제품 화면·실제 기능 |
| UI 검증 | Storybook(MIT) + 기존 Playwright | Storybook은 컴포넌트 필요 시, 모든 repo에 강제하지 않음 | state fixture, visual diff, 실제 UX/디자인 리뷰 |
| 접근성 | 키보드/대비/semantic test 및 Playwright | axe-core는 MPL-2.0이라 현행 D30 allowlist 외; 예외 승인 전 의존성 추가 금지 | 수동/결정적 검사 및 한계 명시; WCAG 적합 자동 보장 금지 |
| GitHub | 기존 Octokit, GitHub App/REST/Actions | 공식 MCP는 보조. 운영 코드 API에 최소 권한; PR/배포 승인 분리 | requirement→task→worktree→review→delivery mapping |
| Notion | 공식 API + 기존 integration | 페이지/데이터 소스별 권한, webhook/cursor 검증 | PRD/ADR 템플릿, 승인 revision sync |
| DOCX | docx(MIT), 기존 원본 템플릿 편집 adapter 비교 | docx 생성이 기존 양식 왕복 보존을 보장하지 않음 | OOXML 제한 patch, render/readback QA |
| HWPX/HWP | kordoc(Node, MIT package; 포함/선택 모델 및 third-party 별도 검토) 우선 비교; python-hwpx(Apache-2.0) 대안 | HWP 바이너리와 HWPX XML 구분, 실제 한컴 렌더 확인. 포맷 변환만으로 완료 아님 | 원본 section/style/table/field mapping, 필요한 최소 수정, 변환 실패 수동 처리 |
| PPTX | PptxGenJS(MIT) | 기존 양식은 레이아웃 보존 별도 확인 | slide layout, 차트/도식, overflow QA |
| PDF | 기존 Playwright print/PDF, 필요시 포맷별 renderer | 한글 폰트/텍스트/페이지 검수. 실제 Office와 다르면 차단 | 원본 파일/미리보기/출력 manifest, 텍스트·수치 검사 |
| 커리어 문서 | 기존 개인 Studio 먼저 inventory, Reactive Resume(MIT) API/템플릿 및 JSON Resume 비교 | 개인 vault 분리; 공식 한국 지원 양식/블라인드/근거 연결은 자체; 앱 전체 중복 구축 금지 | claim/evidence/본인 기여, 기업별 매칭, 문항 단위 검증 |
| 상담 | 기존 Discord.js 및 자체 웹 inbox + 카카오 공식 채널 스킬 | Chatwoot은 추가 요구/라이선스/운영비 검증 전 보류, 개인 계정 자동조작 금지 | 상담 상태/권한/견적/요건/고객 격리 |
| 채용·일반 신청 | 공식 채용 API/공식 웹사이트, 기존 공고/브라우저 엔진 | 전 사이트 수집·신청을 약속하지 않음. 이용 규정/자격 확인 | source별 adapter, application mapping, receipt |

보류: Stagehand/Browser Use/Nanobrowser는 Playwright+기존 AI로 재현 가능한 실패가 확인되면 제한된 비교군. 별도 workflow 엔진(n8n/Temporal)도 기존 queue의 복구/운영 지표로 필요성이 입증될 때 검토. 모든 에이전트가 임의 코드를 실행하거나 모든 브라우저 탭/고객 자료에 접근하게 하지 않는다.

## 3. PoC 필수 산출물
- 동일 합성 fixture로 후보 비교. 환경/버전/명령/exit/실행시간/메모리/실제 호출수/비용/사람 개입 횟수와 output artifact hash.
- 실제 output을 원래 목표로 재검증: Figma 노드 수정과 변수 전파, 웹 기능과 반응형, HWPX 원본 서식, 지원 문서의 claim 링크, receipt.
- 성공/실패/미실행/승인대기 상태 구분. 도구 unavailable이면 명확히 blocked, 다른 방법으로 산출물을 생성하더라도 원래 capability PASS라고 표시하지 않는다.
- 후보 버전 고정 후 라이선스/보안/데이터 경계 확인, 기존 CI/독립 검수 후 채택. 업그레이드는 별도 regression.
- 공개 자료는 합성 fixture/요약/안전 digest만. 계정 연동 증거/실제 고객/개인 산출물은 보호된 저장소.

## 4. 확인한 공식/원본 자료 (2026-12-15 조회)
- Figma remote 쓰기/클라이언트/seat: https://developers.figma.com/docs/figma-mcp-server/
- Native write vs flat capture: https://developers.figma.com/docs/figma-mcp-server/write-to-canvas/
- Code to canvas: https://developers.figma.com/docs/figma-mcp-server/code-to-canvas/
- Desktop 쓰기 제한: https://developers.figma.com/docs/figma-mcp-server/local-server-installation/
- 요금/권한: https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/
- Plugin API 범위/수동 실행 제약: https://developers.figma.com/compare-apis/
- Playwright: https://github.com/microsoft/playwright ; MCP https://github.com/microsoft/playwright-mcp ; extension https://github.com/microsoft/playwright/tree/main/packages/extension
- Tokens: https://github.com/style-dictionary/style-dictionary
- UI: https://github.com/radix-ui/primitives ; https://github.com/shadcn-ui/ui ; https://github.com/storybookjs/storybook ; https://github.com/dequelabs/axe-core (MPL-2.0)
- DOCX/PPTX: https://github.com/dolanmiu/docx ; https://github.com/gitbrent/PptxGenJS
- HWPX: https://github.com/chrisryugj/kordoc ; https://github.com/airmang/python-hwpx
- Resume: https://github.com/reactive-resume/reactive-resume ; https://jsonresume.org/schema
위 링크는 문서에 근거한 후보 조사이며 고정 release/전이 라이선스, 계정 기능, 실제 품질, 운영 비용은 아직 미검증. 구현 담당자가 PoC 결과를 07의 AcceptanceResult 및 기존 원장에 연결해야 한다.
