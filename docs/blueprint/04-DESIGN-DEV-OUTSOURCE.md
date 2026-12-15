# 04. 디자인·개발·외주 사업 상세 설계

> 실제 Figma 쓰기/캡처의 차이, 자체 bridge, 디자인 시스템과 코드 검증은 [10 상세 수용 기준](10-DESIGN-ENGINE-ACCEPTANCE.md)을 따른다. 기술 도입은 [09](09-TOOL-ADOPTION.md)와 [11](11-INTEGRATION-PROOFS.md)의 실제 PoC 후에만 확정한다.

## 통합 수직 흐름
고객 문의 → 상담 → 요구사항/대안/견적 초안 → 창립자 및 고객 범위 합의 → Notion PRD → Figma 디자인 시스템/화면 → 디자인 승인 → GitHub Issue/격리 개발 → 테스트/독립 검수 → preview → 고객 수락 → 승인 배포/납품 → 유지보수/회고. 자체 사이트 및 공모전의 개발도 같은 디자인/개발 흐름 재사용. 외주 고객이 내부 봇·직원 원장 또는 개인 경력에 접근하지 않게 한다.

## Notion 업무 공간
회사/프로젝트/고객별 페이지와 DB. Notion API/MCP는 문서 읽기뿐 아니라 승인된 생성·수정·링크 동기화에 사용한다. 
| DB/페이지 | 속성/본문 | 데이터 원본 |
|---|---|---|
| 프로젝트 | projectId, owner, stage, deadline, requirementsRevision, Figma/GitHub links | GUINYOON project ledger |
| 요구사항 | requirementId, actor, userStory, acceptance, priority, scopeRevision, status | 승인된 version |
| 회의/상담 요약 | meetingId, sourceRef, decisions, questions, actionItems, sensitivity | 승인·원본 채팅 별도 |
| ADR/기술 조사 | problem, alternatives, evidence, decision, tradeoff, revisitCondition | versioned Markdown |
| 검수/납품 | artifactDigest, findingRefs, checks, acceptance, customerDecision | 원장 projection |
충돌 규칙: Notion 편집은 change proposal로 저장, 현재 승인본 자동 덮어쓰기 금지. pageId/revision/lastEditedTime, contentDigest, sync cursor, mapping, 권한 범위, 재시도 기록. 고객용 요약만 공유. 고객의 원본 상담/비밀을 공개 문서에 복사하지 않음. 공식 [Notion API](https://developers.notion.com/), [MCP](https://developers.notion.com/docs/mcp), webhook 사용 가능 여부와 요금·rate limit PoC.

## Design Engine
### 입력 및 흐름
- 신규: PRD, user flow, brand brief, competitor observations, approved copy, accessibility goals.
- 기존 페이지: 승인된 URL/소스, Playwright로 desktop/mobile 화면 및 DOM/computed CSS/accessible structure, 기존 code components, 페이지 route/states 수집. 사용자 개인정보가 있는 화면은 synthetic fixture로 대체. 페이지 접근 권한이 없으면 실패 처리.
- 디자인 문제 진단(정보 위계/레이아웃/대비/가독성/반응형/상태/사용성), 이설·구인윤 대안 비교, 개선 방향 승인.
- 디자인 시스템부터 만들고 실제 화면을 편집 가능한 Figma 레이어로 생성. 단순 이미지 붙여넣기나 모든 노드를 absolute positioning으로 두는 것 금지. 기본 스타일에 만족하지 말고 제품 특성·콘텐츠·시각적 일관성 검수.
- Figma pages: Cover, Research, Flow, Foundations, Components, Patterns, Wireframes, Screens, Responsive, Prototype, Handoff, Archive. 프로젝트 규모에 맞게 조정.
- 토큰: primitive/semantic color, typography, spacing, sizing, radius, shadow, grid, motion, modes. 예시 tokens.json:
```json
{"color":{"surface":{"$type":"color","$value":"#FFFFFF"},"text":{"primary":{"$type":"color","$value":"#172B4D"}}},"space":{"4":{"$type":"dimension","$value":{"value":16,"unit":"px"}}}}
```
토큰 표준 호환성은 실제 DTCG/Style Dictionary 지원 버전 검증 후 확정. 토큰/컴포넌트 이름 안정화, default/hover/focus/disabled/loading/error variants, content overflow, empty/error/loading screens, 390/768/1440 등 대표 viewport에서 responsive 설계. 실제 값은 제품별 디자인 결정.
- DesignSpec JSON: projectId, requirementRevision, tokenVersion, pageSpecs, componentSpecs, flowEdges, layout rules, copyRefs, responsive constraints, accessibility acceptance, artifact refs. DesignBinding: figma fileKey/nodeId/version, componentId/tokenId, codePath/storyId, lastSyncedDigest, syncStatus. 승인된 디자인 버전과 구현을 연결; 자동 덮어쓰기 금지.
### 실제 Figma 쓰기
우선 공식 remote MCP write-to-canvas + code-to-canvas, 편집 권한 확인. [Write to canvas](https://developers.figma.com/docs/figma-mcp-server/write-to-canvas/)는 frames/components/variables/auto layout 등 native 콘텐츠 생성 가능. 지원되지 않으면 [Plugin API](https://developers.figma.com/docs/plugins/) 기반 사내 bridge를 별도 PoC. 읽기 REST API를 범용 디자인 쓰기 API로 오인하지 않는다. 생성 파일/노드 ID, 버전, export screenshot, editable layer tree, component/variable 연결 검증 저장. 고객 원본에 쓰기 전에 복제/승인된 sandbox.
### 구현 및 QA
공식 Figma skills, Tokens Studio, Style Dictionary, Storybook, Playwright 비교. 디자인 추출/토큰 정규화/DesignSpec 변환/동기화 preview/린터/visual diff는 부족한 경우에만 자체 프로그램. 오픈소스는 repo SHA/license/maintenance/cost/보안 확인, 승인된 라이선스 정책 및 dependency boundary 준수.
QA: 키보드·focus·대비·레이아웃·텍스트 overflow·반응형·브랜드·컴포넌트 재사용·상태 누락; code screenshot ↔ 승인된 Figma export 비교(같은 viewport/font/fixture, dynamic mask 제한, 차이 원인 리뷰). 시각적 유사성이 사용성/기능을 증명하지 않음. 실제 Figma 편집/노드 재열기/개발 연계 실증 후 완료.

## Development Engine
기존 P4-B, BOT-04, F-18 및 GitHub 어댑터와 scoped workspace/review를 먼저 조사. 새 명세는 요구사항 ID와 acceptance를 가진 versioned task로 분해. GitHub App 최소 권한, project-repo allowlist. PR/Issue/CI/Webhook은 공식 API. GitHub repo별 sandbox, worktree/task branch, OS sandbox(단순 worktree는 보안 경계 아님), egress/secret 제한, budget/timeout, lease fencing.
각 task: 입력 PRD/design version, owns, dependsOn, implementation plan, 테스트 계획, patch/diff, actual command/exit/log, reviewer findings, security/dependency report. 독립 리뷰는 요구사항 충족·오류·권한·개인정보·성능·UX·유지보수·회귀. 구현자는 자기 승인 금지. 테스트 실패는 수정 후 해당 테스트+전체 CI. 변경된 diff/commit은 승인 무효. GitHub check, PR 승인, 병합, 배포 권한 분리.
배포: preview 환경→smoke/UAT→승인된 SHA/환경→health check→rollback plan. DB migration/secret/customer production은 별도 승인. 실제 고객의 결제/예약 등은 synthetic 테스트. 외부 라이브 효과 테스트 금지 unless explicitly approved.

## 고객 웹 및 상담
공개 웹: 홈, 서비스/실제 공개 포트폴리오, 문의, FAQ, 연락/개인정보 안내. 공개 허용 사례만 사용. 고객 포털: 대화, 범위/시안/상태/납품/지원 티켓. 내부 운영 UI와 분리.
초기 기존 Discord.js 기반 전용 고객 상담 + 웹 문의. 카카오톡은 공식 채널 챗봇/스킬 서버/콜백 지원 검증(개인 계정 자동조작 금지). [Kakao 공식](https://business.kakao.com/info/chatbot/), [Discord interactions](https://discord.com/developers/docs/interactions/receiving-and-responding). Chatwoot은 웹 상담 inbox 후보, 라이선스/공식 채널 adapter/운영비 검증 후 선택. 채널별 user identity를 verified binding으로 연결, 다른 채널 ID를 임의 병합 금지.
상담 흐름: AI임 표시→요청 유형/목표/대상/기능/예산/희망일/자료→요구사항 초안→확인 질문→두 봇 scope/risk/estimate 검토→창립자 승인→고객 합의. 임의 가격·일정·계약 확정 금지. 상담 응답과 장기 작업 큐 분리. 첨부파일 크기/타입/악성 content 격리. 사람이 필요한 민원/갈등/계약 문의는 이관.
데이터: Customer(id,tenantId,verifiedChannelRefs,consentRefs), Conversation(id,customerId,channel,externalThreadId), Message(id,conversationId,providerMsgId,authorKind,bodyRef,receivedAt), Lead(id,customerId,status,source), ScopeRevision(id,projectId,requirements,assumptions,exclusions,acceptance,digest), Quote(id,scopeRevision,amountMinor,currency,estimatedHours,validUntil,status), ChangeRequest(id,scopeRevision,impact,approvalRefs), Delivery(id,artifactRefs,releaseSha,acceptedAt,receiptRef), SupportTicket(...). 가격/금액은 근거/추정 표시. 계약/결제/고객 자료 보존·세무·사업자 자격 등은 실운영 전 확인.
## 실증
첫 자체 홈페이지를 내부 고객 시나리오로 사용: synthetic 문의→Notion PRD→Figma 편집 가능 파일→GitHub PR→preview→고객 역할 수락→납품 bundle. 실계약/결제 없이 전체 경로 검증. 실제 외주 1건은 승인 후 별도 pilot. 성공 증거와 사람 개입 횟수를 기록한다.
