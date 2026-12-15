# 06. 브라우저 실행 및 일반 웹 신청

## 목적과 채택 방향
사용자가 페이지마다 캡처/복사하지 않도록 공식 웹사이트를 탐색, 양식·제약을 분석, 준비된 자료를 입력·되읽기, 정확한 승인 뒤 제출/접수증 수집. 공모전·채용·행사·교육·근무 신청이 하나의 engine을 이용한다. 각 사이트의 약관, 자동화 허용, 접근권한, 연령/자격, 일정·비용/계약 의사 확인. CAPTCHA·접근 통제·로그인 우회 금지.
기존 apps/contest-browser-agent의 Playwright mock 및 apps/browser-extension의 MV3 activeTab read-only 구조 분석 재사용. 현재 mock 채움/되읽기만 검증된 기록이며 live 입력/첨부/접수는 미완성. [기존 PoC와 기술 비교](../CONTEST-BROWSER-AUTOMATION.md)를 유지.
일반 코드(Playwright locators, assertions, DOM/접근성 기반 extractor) 중심. AI는 불명확한 label/예외/폼 의미를 제안, 실행 명령은 schema/정책이 검증. Playwright MCP는 읽기/의미 보조, 임의 run_code/광범위 브라우저 권한은 운영 입력에 노출하지 않음. Stagehand/Browser Use는 실제 실패 사례 발생 시 비용/격리 비교. Nanobrowser는 side-panel UX 참고. 공식 Playwright 확장은 browser-wide cookie 접근 가능성 때문에 개인 기본 프로필에 무조건 사용하지 않음.

## 목표 구성
- Backend: browser.prepare job, project/opportunity/application revision, allowed origin, action list, payload digest, approval. 개인 폼/회사 고객 폼의 자료 영역 분리.
- Local Agent: 사용자 PC outbound 인증 연결, 작업 전용 브라우저 프로필 또는 최소 권한 activeTab extension. 실제 Chrome/Edge/Brave 호환 확인. extension→native messaging/loopback IPC 후보. 포트 외부 노출, 원격 JS, 전체 쿠키/세션/비밀번호 복사 금지. 접속 및 대상 탭 선택은 사용자 제어; 필요한 사이트만.
- Extension: side panel에서 대상 도메인, 작업/승인, 필드/첨부/진행, 차이, 오류, Stop. 기존 후보 접수 scope와 입력 scope 분리. 현재 tab 읽기 버튼을 보존. 고정 명령만 실행.
- Agent capability: navigate to allowed origin, observe, fill, select, attach scoped file, readback, preview, approved submit, receipt extraction. 임의 코드, 키보드/파일 시스템 전체 접근, 제3자 외부 전송 금지. 재탐색/redirect/iframe마다 origin 검증. 새 탭/redirect는 allowlist 확인, 모르는 도메인은 중지.
- 로그/전송: form 구조 및 필요한 승인된 값만, 숨김 필드/로그인 폼/OTP/쿠키 미수집. raw screenshots 개인 식별 포함 시 로컬 보호 및 마스킹. 모델에는 최소 문맥만.

## Form contract 예시 (합성)
```json
{"schemaVersion":1,"mappingId":"map-demo","target":{"origin":"https://example.invalid","pathPattern":"/apply","opportunityRevision":"opp-demo-r1","formSignature":"sha256:<computed>"},"fields":[{"fieldKey":"proposalTitle","label":"제안 제목","control":"text","locator":{"strategy":"label","value":"제안 제목"},"required":true,"limit":{"unit":"utf16","max":50,"source":"dom"},"valueRef":"package.title"},{"fieldKey":"attachment","label":"첨부파일","control":"file","required":false,"accept":[".pdf"],"maxBytes":null,"maxCount":null,"valueRef":"package.attachments"}],"consentFields":[],"observedAt":"2026-12-15T00:00:00Z"}
```
실제 필드에는 selector fallback(테스트된 안정 role/label), 선택지, placeholder/가이드, 반복 row, 단계, condition dependency, min/max, length unit, byte/count limit, validation source/precision, unknown status를 저장한다. HTML maxlength와 서버 규칙이 다를 수 있음. hidden token 값은 보존하지 않는다. 폼 필드의 의미가 일치하지 않으면 자동 매핑 금지. 매핑은 origin/path + form revision + 공식 원문 revision에 묶어 재사용. 문항 바뀌면 재분석.

## 작업 상태
requested→observed→mapped→prepared→filled→readback_verified→ready_for_human_review→submit_authorized→submitting→receipt_verified; blocked/failed/uncertain/cancelled 분기. 미리보기의 입력값/첨부 hash, 최종 기획/지원 패키지 hash, mapping hash, destination, expectedVersion을 합쳐 approval digest. 승인 전 입력은 사이트가 autosave/실시간 전송하는지 확인하고 그 행위도 권한 정책에 포함한다. 외부 전송을 단순 로컬 fill로 오인하지 않는다.
예외: login/MFA/CAPTCHA/법정대리인 서명/법적 진술/개인 동의/실제 결제는 사용자가 직접 수행. 조건부 요구사항, 업로드 확인, 실제 제출 전 readback 실패 시 stop. 승인 이후 값·첨부·도메인 변화 → 무효. submit timeout → uncertain, 공식 계정/영수증 조회 후 조정; 자동 재제출 금지. 성공 페이지 문구만으로 확정하지 않고 공식 receipt/지원 상태와 대조. 사용자 수동 접수는 owner_reported로 분리.
Receipt: sourceKind, application/project id, official destination, provider receipt id(개인 영역), capturedAt, evidenceArtifactRef, verificationStatus, payloadDigest. 민감한 접수번호는 공개 문서/로그 금지.

## 실증 순서
B0 기존 offline fixture + 동적 조건/한글 길이/중복 사례/필수 첨부/다단계/오류 폼. B1 자체 HTTPS 테스트 웹에서 승인 digest/로그인 test account/iframe·redirect·변경·autosave/receipt timeout 및 재조정. B2 사용자 브라우저 extension 설치, 탭/도메인 권한, 로컬 agent handshake, 세션 미유출, 실제 UI·Stop·취소·복구. B3 허용된 실제 공고/신청 페이지에서 read-only 관찰, 명시 승인된 미리보기 입력/첨부(자동 전송 여부 포함). B4 사용자 직접 인증/동의 및 승인된 실제 1건 제출, 공식 접수증. 이후 유형별 adapter 회귀 테스트. 전체 완료 조건을 mock 성공과 분리.
실패 사례: 기존 도시예보 입력의 참고 사례 설명 중복, 조건부 동의서 및 실제/가상 수치 구분을 합성 fixture로 재현. 종료된 실제 공모전은 다시 제출하지 않는다.
일반 신청은 사용자 일정/자격/근무 의사/조건을 확인한다. 쿠팡 등 특정 사이트는 접근 허용 및 공식 신청 채널 확인 전 adapter 구현·실행 금지. 양식 입력과 실제 계약/근무 확정은 별도 승인. 지원/접수는 명확한 동의가 있을 때만.
