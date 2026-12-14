# career-on 공고 후보 접수 확장 (X-7)

Chrome·Edge용 Manifest V3 확장이다. 보고 있는 공고 페이지를 career-on 후보 원장에 **후보 1건**으로 접수한다. 접수 결과는 항상 **검증 대기**(공식 원문 검증 전)이다. 이 확장은 무엇도 "검증됨"으로 표시하지 않는다. 공고(opportunity) revision은 백엔드 검증 뒤에 따로 생긴다.

## 동작

1. 툴바 버튼을 누르면 팝업이 현재 탭의 **주소·제목**과, 사용자가 선택한 텍스트가 있으면 그 **선택 텍스트**만 읽는다. 페이지 본문과 폼 값을 자동으로 읽지 않는다.
2. `양식 항목 구조 확인`을 별도로 누르면 현재 탭의 신청 폼 구조를 로컬 팝업에 보여준다. 폼 개수, 입력 항목의 연결 라벨·종류·필수 여부·최대 길이, select 선택지 텍스트, 제출 대상 호스트만 읽는다. 파일 항목에서는 `accept`와 `multiple`만 표시하며, 파일 크기·개수 제한을 추정하지 않는다. 비밀번호 필드가 포함된 폼은 통째로 제외한다. 입력된 값·필드 name/id·비밀번호·쿠키·URL 경로/query·파일 내용은 읽지 않는다. 결과는 저장·전송하지 않는다.
3. 확인 화면에서 제목을 고치거나 선택 텍스트를 제목으로 쓸 수 있다. 주최 기관 주소는 선택 입력이다.
4. "후보로 접수"를 누를 때만 `POST /v1/candidates/batches`로 보낸다(명령 카탈로그 `candidate.ingest`, scope `candidate:ingest`).
   - 배치 1개에 후보 1건, `producer` = `careeron.browser-extension@0.1.0`, `sourceHealth` = `partial`(한 페이지 수동 접수는 출처 전체를 본 것이 아니므로 "새 공고 없음" 판단에 쓰이지 않는다).
   - `listingId` = `url:sha256:<정규화한 주소의 SHA-256>`. 같은 페이지를 다시 접수하면 원장에서 같은 후보의 관측으로 쌓인다.
   - `Idempotency-Key` = `batchId`. 시간 초과·503 뒤 다시 누르면 **같은 배치를 그대로** 다시 보내므로 중복 기록 없이 첫 응답이 재생된다.
5. 응답이 201(처음)·200(재생)이면 "검증 대기"로 표시한다.

## 설치 (개발용, 압축 해제 확장)

1. `chrome://extensions` 또는 `edge://extensions`에서 개발자 모드를 켠다.
2. "압축해제된 확장 프로그램 로드"로 `apps/browser-extension/extension/` 폴더를 고른다. 빌드 단계는 없다.
3. 확장 옵션에서 백엔드 주소와 토큰을 저장한다. 저장할 때 그 주소 하나에 대한 접근 권한을 묻는다.

## 백엔드 설정

- 이 확장 전용 principal을 둔다. 쓰기 scope는 `ext:` principal에 줄 수 없으므로 `plugin:` 종류를 쓴다. 예: `CAREERON_V1_PRINCIPALS`에 `{"id":"plugin:browser-extension","scopes":["candidate:ingest"],"tokenSha256":"<토큰 SHA-256>"}`.
- 후보 원장 workspace(`CAREERON_V1_CANDIDATE_WORKSPACE`)가 설정돼 있어야 한다. 없으면 503이다.
- 토큰 발급과 운영 principal 설정은 창업자 승인 사항이다.
- **브라우저 Origin.** 브라우저는 확장의 POST에 `Origin: chrome-extension://<id>`를 붙인다. `/v1` 라우터는 Origin이 있는 요청을 403으로 거부하고, 예외는 `CAREERON_V1_EXTENSION_ORIGINS`에 이 확장 ID(`chrome://extensions`에 보이는 32자 `[a-p]`)가 있고, 주체가 `plugin:browser-extension`이며, `POST /v1/candidates/batches`일 때뿐이다(API.md §2.1.3). 기본값은 비어 있어 아무것도 허용하지 않는다. **이 예외는 창업자 결정 대기 중인 제안**이며 운영 값 설정도 승인 사항이다(GO-LIVE §5). 압축 해제 로드의 확장 ID는 폴더 경로에 따라 달라지므로 운영에서는 고정 ID(manifest `key` 또는 스토어 배포) 결정이 함께 필요하다.

## 보안

- 권한: `activeTab`, `scripting`(사용자가 팝업에서 요청한 현재 탭에서 선택 텍스트 또는 신청 폼 구조를 읽는 고정 함수만 실행), `storage`. 호스트 권한은 `optional_host_permissions`로만 두고 옵션 저장 때 설정한 백엔드 호스트 하나만 요청한다. 백엔드를 바꾸면 예전 권한을 반납한다.
- 모든 사이트 content script, 백그라운드 서비스 워커, 원격 코드가 없다. 확장 페이지 CSP는 `default-src 'none'; script-src 'self'; object-src 'none'` 등으로 제한한다.
- 기준 주소는 `https`만 허용하고, 개발용으로 `http://127.0.0.1`, `http://localhost`만 허용한다. 사용자 정보·query·fragment가 든 주소는 거부한다. 리다이렉트는 따라가지 않는다. 응답 64 KiB 상한, 요청 64 KiB 상한, 10초 시간 제한. 쿠키와 referrer를 보내지 않는다.
- 토큰은 옵션에서 사용자가 입력하고 `chrome.storage.local`(동기화 안 함)에만 저장한다. 화면에 다시 표시하지 않고, 오류 메시지·로그에 넣지 않는다. 코드에 `console` 호출이 없다.
- 페이지 내용은 신뢰하지 않는 데이터다. 제어 문자·양방향 제어·폭 0 문자를 지우고 제목 300자, 선택 텍스트 2000자로 자른다. 양식 구조는 최대 폼 20개·입력 항목 40개·선택지 텍스트 60개·라벨 100자로 제한한다. 제출 대상은 호스트만 남기고 경로와 query는 버린다. 주소는 http(s)만, 사용자 정보가 든 주소는 거부, fragment와 토큰류 query(`access_token`, `code`, `session` 등)는 지운다. 화면에는 `textContent`로만 넣는다.
- 오류 메시지는 오류 코드별 고정 한국어 문장이다. 서버가 보낸 문구는 표시하지 않는다.

## 테스트

```sh
npm run test:browser-extension   # 저장소 루트에서. 루트 npm run verify에도 포함된다
```

실제 네트워크·토큰·브라우저를 쓰지 않는다. 가짜 `chrome.*`와 127.0.0.1 임시 서버, 실제 `/v1` 라우터+후보 원장(메모리 SQLite, 실행마다 새 합성 토큰)으로 검사한다.

## 오픈소스 검토 (D30)

- WXT(`https://github.com/wxt-dev/wxt`, MIT)를 검토했다. Vite 기반 빌드와 의존성 트리가 함께 들어오는데, 이 확장은 페이지 2개와 요청 1종뿐이라 빌드 없는 순수 MV3가 더 작고 오프라인으로 검증하기 쉽다. 그래서 채택하지 않았다. 외부 패키지는 0개다.

## 남은 일

- 실제 Chrome·Edge에서 로드·접수 화면 확인(미실시).
- Origin 예외 승인과 운영 `CAREERON_V1_EXTENSION_ORIGINS` 설정 전에는 실제 브라우저 접수가 백엔드에서 403이 된다. 확장 ID 고정 방식도 결정이 필요하다.
