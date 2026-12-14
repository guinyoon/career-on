# 공모전 브라우저 자동화: 비교와 PoC

## 선택한 방향

폼 제출 엔진은 TypeScript `Playwright`를 기준으로 하고, 일반 코드가 양식 구조 확인·필드 입력·되읽기·digest 검증을 결정적으로 수행한다. 의미가 불명확한 새 화면은 AI가 필드 후보를 제안할 수 있지만, 처음부터 AI가 클릭을 자유 실행하게 하지는 않는다. 현재 PoC는 로컬 파일 모의 양식만 허용하며 제출 기능이 없다.

기존 `apps/browser-extension`은 공고 후보를 GUINYOON에 전달하는 MV3 확장이다. 2026-12-15부터 별도의 사용자가 누르는 버튼으로 현재 탭 양식 구조를 bounded read-only로 표시한다. 입력값·name/id·비밀번호·쿠키·URL path/query·파일 내용을 읽거나 저장·전송하지 않고, 파일 accept/multiple만 보며 크기/개수 제한은 추정하지 않는다. 이는 신청 입력 기능이 아니다. 실제 제출에서 로그인 세션이 필요한 경우는 나중에 별도 로컬 브라우저 연결/승인 표면을 PoC하고, 제한된 origin·탭·필드 mapping 및 human gate가 검증된 뒤에만 연결한다.

## 구현 비교

| 선택지 | 실제 성격 | GUINYOON 적합성 | 판단 |
|---|---|---|---|
| Playwright | Node/TypeScript 브라우저 제어·locator·assertion 라이브러리, Apache-2.0. 조사일 기준 안정판 1.66.0(2026-12-10). 로컬 브라우저 실행은 별도 모델 호출 비용 없음; 브라우저 바이너리 용량/업데이트 비용은 있음. | 기존 TypeScript workspace와 직접 맞고, 필드 mapping/검증을 결정론적으로 만들 수 있음. | **PoC 및 첫 실행 엔진으로 채택.** [릴리스](https://github.com/microsoft/playwright/releases), [라이선스](https://github.com/microsoft/playwright/blob/main/LICENSE) |
| Playwright MCP | Playwright 브라우저 기능을 MCP 도구로 제공. Apache-2.0, 2026-12-10에 `v0.0.87` 표시. MCP/LLM 연결과 브라우저 작업 실행은 분리해 배치 가능. | 낯선 폼의 의미를 탐색하는 연구 보조는 가능하지만, `run_code` 같은 임의 코드 도구가 노출될 수 있어 제출 경로에 그대로 연결하면 권한이 넓음. | production 입력 실행기에 직접 채택하지 않음. 읽기 전용 도구 집합과 승인 가능한 wrapper가 먼저 필요. [릴리스](https://github.com/microsoft/playwright-mcp/releases), [기능](https://playwright.dev/mcp/capabilities), [보안/설정](https://github.com/microsoft/playwright-mcp) |
| Playwright 공식 브라우저 확장 | 사용자가 고른 열린 탭에 Playwright를 붙이는 공식 확장 경로. 브라우저 debugger 권한과 탭 선택/연결 승인이 필요. | 로그인 세션을 유지하는 사용자 브라우저 연결의 기술 후보. 로컬 사용자 프로필/쿠키는 서버로 복사하지 않는 설계가 필요. debugger 권한 범위가 커서 현재 기본 엔진으로 켜지 않음. | 별도 제한 PoC 후 판단. [확장 안내](https://github.com/microsoft/playwright/tree/main/packages/extension) |
| Nanobrowser | Chrome side panel 방식의 LLM 브라우저 에이전트. v0.3.0(2026-10-15), 공개 LICENSE 확인. Chrome `debugger` API 기반. | side panel 사용 경험을 참고할 수 있다. 임의 사이트에 대한 에이전트 작업과 모델 제공자 연결은 신청서의 결정론적 입력/검증 목적에 비해 넓고 API 비용도 별도다. | UX 참고만. [릴리스](https://github.com/nanobrowser/nanobrowser/releases), [라이선스](https://github.com/nanobrowser/nanobrowser/blob/master/LICENSE) |
| Stagehand | TypeScript `act/observe/extract` 기반 브라우저 에이전트, MIT. 3.7.5(2026-12-11); 로컬 브라우저와 hosted Browserbase 실행 경로를 지원. | DOM 의미가 복잡한 예외에서 fallback 후보. hosted browser 및 model inference는 사용량 비용·외부 데이터 경계를 추가함. | 현재 추가하지 않음. 기본 Playwright에서 실패하는 실제 화면 사례가 생기면 비교 재개. [릴리스](https://github.com/browserbase/stagehand/releases), [라이선스](https://github.com/browserbase/stagehand/blob/main/LICENSE), [browser 설정](https://github.com/browserbase/stagehand/blob/main/packages/docs/v4/configuration/browser.mdx) |
| Browser Use | Python 기반 에이전트/브라우저 제어, MIT. 로컬 Chrome/CDP와 hosted 경로가 있음. Python 환경 및 별도 모델 API가 필요할 수 있음. | 의미 기반 에이전트 실험은 쉽지만 기존 Node/TypeScript workflow와 두 번째 runtime/계약을 유지해야 한다. | 선택하지 않음. Playwright + 최소 의미 해석으로 못 푸는 실제 요구가 확인될 때 재평가. [프로젝트/릴리스](https://github.com/browser-use/browser-use), [라이선스](https://github.com/browser-use/browser-use/blob/main/LICENSE) |

비용은 라이선스 가격과 운영 비용을 구분한다. Playwright/Nanobrowser/Stagehand/Browser Use를 쓴다고 LLM 사용료, hosted browser, 실행 인프라·저장 공간이 무료가 되는 것은 아니다. 현재 PoC는 로컬 Playwright/Chromium만 쓰고 외부 모델·Browserbase 호출은 0건이다.

## PoC 범위와 관찰 결과

`apps/contest-browser-agent`는 제공된 모의 HTML·합성 JSON에 한정한다.

- 지정된 mock disclosure와 `file://` origin을 확인한다.
- 폼의 control id/type/required/maxlength/select option 및 파일 accept 조건을 읽고 fixture의 기대값과 비교한다.
- UTF-16 글자수, 필수값, 도시 선택지, 참조 사례 개수·중복 설명을 검증한다.
- 승인 전 입력값을 채우고 화면에서 다시 읽어 원본과 비교한 뒤 SHA-256 preview digest를 만든다.
- 확인 체크, 첨부 동의, 제출 버튼은 누르지 않는다. 필수 파일이 생기면 사람에게 넘긴다.
- Playwright route에서 `file:` 이외 요청을 막는다. 사용자 제공 fixture에서 관찰된 외부 요청은 0건이다.
- 승인 digest가 달라졌으면 거부한다. 실제 제출 옵션은 `mock_submission_disabled`로 막힌다.

2026-12-15 로컬 실행 결과: 사용자 제공 `mock_form.html` + `city_forecast.json`에서 19개 텍스트/선택/사례값을 입력하고 되읽기 통과, 로컬 파일 origin, 외부 네트워크 차단 0회, 제출 0회, 결과 `ready_for_human_review`. 파일 input은 `.pdf,.png,.jpg`를 허용하고 optional로 보였으나, HTML에는 byte limit이 없어 JSON의 25 MB 설정과 맞는지 검증되지 않았다. 실제 화면 규칙·자격·법정 동의 완료로 간주하지 않는다. 제공된 `validate_fixture.py`도 6/6 통과했다. 브라우저 실행기 테스트는 4/4 통과했고 조건부 필수 파일은 사람에게 넘겼다.

재현 명령(사용자 Downloads의 private/local fixture가 있어야 함):

```powershell
npx playwright install chromium
npm test --workspace apps/contest-browser-agent
npm run poc:mock --workspace apps/contest-browser-agent -- "C:\Users\user\Downloads\mock_form.html" "C:\Users\user\Downloads\city_forecast.json"
```

## production 전에 남은 구현 조건

1. 공고별 공식 URL/domain, 공모전/project ID, 원문 revision, form signature를 폼 mapping과 preview digest에 묶는다.
2. 접근성 tree/label을 이용해 mapping을 추출하되 unknown/duplicate/changed 필드는 자동입력을 멈추고 사람이 검토하도록 한다. 저장된 mapping은 source hash와 관찰 날짜가 같을 때만 재사용한다.
3. 첨부 개수·크기·확장자, 동의서/보호자·AI 활용 체크, 자동완성/서버측 길이 제한과 입력 뒤 preview를 별도 검증한다. 제한이 DOM에 없으면 확인 필요로 남긴다.
4. 사용자 브라우저 extension/native messaging은 탭·도메인 allowlist, one-shot authorization, 임의 JS 비활성, 세션/쿠키 미전송, 포트 비노출을 구현하고 threat-model review를 통과해야 한다.
5. 두 봇이 승인한 최종 package digest와 입력 원본 digest가 동일한지 확인하고 창업자 UI에서 전체 입력 preview를 확인한다. 승인 직후 필드/첨부 변경은 승인을 무효화한다.
6. 최종 제출은 승인된 실사이트 form map을 적용한 후 별도 명시 승인을 받은 때만 설계한다. 로그인/MFA/CAPTCHA/법적 진술·약관 동의는 사람에게 넘긴다. 제출 후 receipt 증거를 가져오기 전에는 미제출/unknown을 유지하고 timeout 후 자동 재제출하지 않는다.

따라서 이번 PoC는 자동입력·로컬 검증이 가능한지 확인한 것이고, 공식 사이트 로그인 연동·제출·접수증 확보나 공모전 자동화 전체 완료를 입증하지 않는다.

## 오픈소스 보안·운영 재검토 (2026-12-15)

- **Playwright MCP는 보안 경계가 아니다.** `--allowed-origins` 같은 MCP 제한만으로 redirect·페이지 유도·도구 권한을 차단한다고 간주하지 않는다. MCP는 화면 탐색/의미 해석 보조로만 검토하고, 실제 값 입력·첨부·되읽기는 별도 allowlist와 digest 검증을 갖춘 결정적 로컬 Playwright 코드가 맡는다. 서버를 쓸 때는 loopback 바인딩을 유지한다. [Playwright MCP 보안 및 옵션](https://github.com/microsoft/playwright-mcp), [설정](https://playwright.dev/mcp/configuration/options)
- **Playwright 공식 브라우저 확장은 개인 로그인 프로필의 기본 연결 방식으로 채택하지 않는다.** 공식 안내는 브라우저 단위 cookie 접근 등 브라우저-wide 데이터를 읽을 수 있음을 설명한다. 사용자가 탭을 지정했다는 점만으로 이 권한이 줄지 않으므로, 기존 GUINYOON `activeTab` 확장을 제한된 폼 구조 관찰자로 유지한다. [공식 확장 README](https://github.com/microsoft/playwright/blob/main/packages/extension/README.md)
- **비용·실행환경:** Playwright 자체는 Apache-2.0이고 로컬 사용료가 없지만, 브라우저 바이너리·저장·업데이트 비용은 남는다. Stagehand는 MIT·TypeScript이며 호출당 모델 비용과 선택적인 Browserbase 호스팅 비용이 추가될 수 있다. Browser Use는 MIT·Python 기반이며 저장소가 기재한 hosted browser 가격은 browser-hour 기준이고 모델 비용과 분리된다. Nanobrowser는 Apache-2.0 확장으로 UX 참고에 한정한다. 이 가격·버전은 2026-12-15 확인값이므로 운영 전 공급자 요금과 저장소 릴리스를 재확인한다. [Stagehand 가격](https://www.browserbase.com/pricing), [Browser Use 저장소/Cloud 가격](https://github.com/browser-use/browser-use), [Nanobrowser v0.3.0](https://github.com/nanobrowser/nanobrowser/releases/tag/v0.3.0)
- **현재 증거의 경계:** Playwright 로컬 mock 실행은 실브라우저 엔진의 입력·readback을 입증하지만, Chrome/Edge에 MV3 확장을 설치해 실제 UI를 누르는 검증은 하지 않았다. 확장 UI PoC는 fake-Chrome 테스트만 통과했다. 실제 공모전 포털 입력, 로그인 세션, 사람 승인 화면, 첨부 크기/개수 해석, 접수증 수집은 미구현/미검증이다.
