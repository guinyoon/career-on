# 장학금·학생지원 출처 (P1-I)

저장된 응답(JSON·XML) 한 페이지를 `contracts/v1/candidate.schema.json` 후보 레코드로 바꾸는 규칙 기반 파서다. 수집 전송(HTTP 호출, 인증키, 페이지 반복)은 이 작업 범위가 아니다. 코드와 테스트 모두 네트워크·AI 호출이 없다.

| 파일 | 역할 |
|---|---|
| `index.mjs` | 출처 목록 `SCHOLARSHIP_SOURCES`(모두 `expected: false`), `buildCandidateBatch` |
| `untrusted.mjs` | 외부 텍스트 정리(태그·스크립트·제어문자·양방향 제어문자 제거, 길이 제한), http(s) 링크만 통과, 응답 크기 제한(4M자) |
| `candidate.mjs` | 후보 레코드·배치 생성, 같은 listingId 중복 보고(병합하지 않음) |
| `kosaf-aid.mjs`, `youthcenter-policy.mjs`, `bokjiro-central.mjs` | 출처별 파서 |

## 등록 위치

`src/intake/source-registry.mjs`의 `SOURCE_REGISTRY`는 `test/intake-source-registry.test.mjs`가 Discord 수집기의 `COLLECTOR_SOURCE_SLUGS`와 1:1로 고정한다. 이 출처들은 Discord 수집기가 없으므로 거기에 넣으면 그 테스트가 깨진다. 그래서 `index.mjs`의 별도 목록에 두고 producer 접두사도 `careeron.intake.`로 구분했다. 모두 `expected: false`라 이 출처가 실행되지 않아도 "새 공고 없음" 판정을 막지 않는다. 배치가 기록되면 source-health는 이 producer를 예상 밖 출처로, 원래 producer id로 보여준다(한국어 이름은 `scholarshipSourceLabel`).

## 파서 결과 규칙

- `health: 'complete'` — 모든 레코드가 후보가 되었고 다음 페이지가 없다고 응답이 밝힌 경우만.
- `health: 'partial'` — 거절된 레코드, 200건 상한 초과, 다음 페이지 존재, 페이지 정보 없음 중 하나라도 있으면.
- `health: 'failed'` — 응답 자체를 읽지 못함(JSON·XML 형식 오류, 제공기관 오류 코드, 모르는 구조, 크기 초과, XML DOCTYPE/ENTITY). 후보는 0건.
- 거절 사유는 `rejected[]`에 남긴다. 링크가 http(s)가 아니면 레코드는 유지하고 링크만 버린다(데이터셋 페이지로 대체).

## 출처별 이용 조건

확인 방법: 2026-12-03에 공개 페이지를 웹으로 읽었다. 인증키 신청·API 호출은 하지 않았다. 확인하지 못한 항목은 `[미확인]`이다.

### `careeron.intake.kosaf-aid` — 한국장학재단_학자금지원정보(대학생)

| 항목 | 내용 |
|---|---|
| 공식 주소 | https://www.data.go.kr/data/15028252/fileData.do (제공: 한국장학재단 장학사업점검부) |
| 내용 | 지자체·민간장학재단·대학이 운영하는 대학생·대학원생 학자금 지원 상품. 재단 자체 장학금·대출은 포함하지 않으며, 재단이 수기로 모은 자료라 전체 기관을 망라하지 않는다고 데이터셋 페이지가 밝힘 |
| 형식 | 파일데이터(CSV), 월간 갱신. 열 22개(운영기관명, 상품명, … 홈페이지 주소, 모집시작일, 모집종료일)는 데이터셋 페이지에서 확인 |
| 오픈 API | 공공데이터포털이 파일데이터를 JSON/XML 오픈 API(odcloud)로 변환 제공한다는 안내를 검색 결과에서 봤으나, 데이터셋 페이지 본문에서 이 데이터셋의 API 엔드포인트는 확인하지 못함 `[미확인]`. 파서는 odcloud 응답 형태(`page`, `perPage`, `totalCount`, `data[]`)를 가정한다 `[미확인]` |
| 이용허락범위 | "이용허락범위 제한 없음", 무료 (데이터셋 페이지). 공공누리 유형 표기 `[미확인]` |
| robots·약관 | 포털 이용정책: 제3자 권리가 포함된 데이터는 권리자 허락 필요, 운영을 방해하는 이용은 제한될 수 있음. 파일 다운로드는 로그인 불필요, API는 회원가입·활용신청 필요 |
| 호출 한도 | `[미확인]` |
| 파서 메모 | 공고별 상세 페이지가 없어 `sourceUrl`은 데이터셋 페이지, `홈페이지 주소`는 `organizerUrlHint`. `번호`는 행 번호라 listingId는 `운영기관명`+`상품명` 해시 |

### `careeron.intake.youthcenter-policy` — 온통청년 청년정책 (한국고용정보원)

| 항목 | 내용 |
|---|---|
| 공식 주소 | https://www.data.go.kr/data/15143273/openapi.do (제공: 한국고용정보원 데이터기획운영팀), 온통청년 https://www.youthcenter.go.kr/ |
| 형식 | 오픈 API, JSON+XML, 실시간 갱신 (데이터셋 페이지) |
| 오픈 API | 있음. 요청 항목(정책키워드·정책명·법정시군구코드·정책대/중분류명)은 데이터셋 페이지에서 확인. 응답 필드 식별자(`plcyNo`, `plcyNm`, `lclsfNm`, `mclsfNm`, `refUrlAddr1`, `aplyUrlAddr`)와 봉투(`resultCode`, `result.pagging`, `result.youthPolicyList`)는 작성자가 기억하는 2025년 신규 API 형식이며 공개 명세에서 확인하지 못함 `[미확인]`. 온통청년 OpenAPI 안내 페이지는 구형 엔드포인트(`/opi/youthPlcyList.do`) 예시만 보였다. 다른 형식의 응답은 `unexpected_shape`로 실패 처리 |
| 이용허락범위 | "이용허락범위 제한 없음", 무료 (데이터셋 페이지) |
| robots·약관 | `https://www.youthcenter.go.kr/robots.txt`는 404. 온통청년 이용약관(`/cmnFooter/termsInfo`) 본문 `[미확인]` |
| 호출 한도 | `[미확인]` |
| 파서 메모 | 모든 청년정책이 대상이라 `categoryWords` 선택 필터(예: `['교육']`)로 학생지원만 남길 수 있다. 대분류 이름 정확한 값 `[미확인]` |

### `careeron.intake.bokjiro-central` — 한국사회보장정보원_중앙부처복지서비스 (복지로)

| 항목 | 내용 |
|---|---|
| 공식 주소 | https://www.data.go.kr/data/15090532/openapi.do (제공: 한국사회보장정보원 포털운영부) |
| 형식 | 오픈 API, XML, 실시간 갱신. 엔드포인트 `https://apis.data.go.kr/B554287/NationalWelfareInformationsV001`, 목록 응답 최상위 `wantedList`, 상세 `wantedDtl` (데이터셋 페이지) |
| 오픈 API | 있음. 항목 필드(`servId`, `servNm`, `servDtlLink`, `lifeArray`, `intrsThemaArray`)와 `totalCount`·`pageNo`·`numOfRows`·`resultCode` 위치는 활용가이드에서 확인하지 못함 `[미확인]` |
| 이용허락범위 | "이용허락범위 제한 없음" (데이터셋 페이지) |
| robots·약관 | 공공데이터포털 이용정책 적용(위와 같음). 복지로 사이트 robots `[미확인]` (API 사용이므로 사이트 크롤링은 하지 않는다) |
| 호출 한도 | `[미확인]` |
| 파서 메모 | 중앙부처 복지서비스 전체라 `themeWords` 선택 필터(예: `['교육']`, `['청년']`)로 학생지원만 남길 수 있다. DOCTYPE/ENTITY가 있는 XML은 거부 |

## fixture

`test/fixtures/intake-sources/`의 세 파일은 실제 형식을 본뜬 **합성** 응답이다. 실제 페이지를 내려받지 않았고, 개인 연락처·담당자 이름이 없다. 주소는 `example.org`, `example.go.kr`, `example.edu` 같은 예시 도메인이다.

## 남은 일

- 각 `[미확인]` 필드명을 실제 응답 한 건과 대조(인증키 신청·호출은 창업자 승인 후).
- 수집 전송(페이지 반복, 인증키 보관, 호출 한도 준수)과 `CandidateLedger#record` 연결.
- 모집 기간(`모집시작일`·`모집종료일`, `bizPrdBgngYmd`·`bizPrdEndYmd`)은 후보 계약에 필드가 없어 버린다. 기회(opportunity) 단계에서 원문 증빙으로 다시 읽어야 한다.
- 한국장학재단 CSV 파일 직접 파싱은 하지 않았다(odcloud JSON만).
