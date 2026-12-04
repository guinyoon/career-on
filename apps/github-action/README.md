# X-4 · 제출 규정과 AI 선언 점검 Action

F-4의 기존 `GET /v1/projects/{projectId}/ai-usage-evidence?submissionId=…` 응답과 실제 제출 디렉터리를 대조한다. F-1 `POST /v1/activity`로 CI 메타데이터를 기록할 수 있으나 기본은 **네트워크 없는 snapshot 점검과 로컬 보고서/활동 영수증**이다. AI·제출·PR 코멘트·라벨·머지 코드는 없다. 새 실행 workflow를 설치하거나 운영 설정·토큰·grant 파일을 만들지 않는다.

2026-12-04 창업자 승인은 후보 `010174d`의 develop push에 한정한다. **api 모드·record-activity 활성화·실제 토큰 연결은 계속 금지**다. 아래 opt-in 설명은 구현 계약이며 운영 실행 승인이 아니다.

## 점검하는 것

- 정책의 정확한 파일 목록, 확장자, 금지 파일/디렉터리·확장자와 `.env` 계열, 파일/총 바이트 상한. 경로 이탈·심볼릭 링크·중복 파일 식별자를 거부한다. 형식 검사는 확장자 기준이며 PDF 내부 규격·페이지 수·실제 렌더는 검증하지 않는다.
- 파일 바이트의 실제 SHA256과 F-4 제출본의 **선언된 파일 hash**, 정확한 fileId/증빙 참조·선언 집계·현재 네이티브 문맥/프로젝트 버전. 선언의 진실을 측정했다고 주장하지 않는다.
- 별도 CI 작업이 제공한 테스트 결과 `success`와 테스트 SHA = 실제 checkout SHA = 이벤트 head SHA. 이 Action은 자격정보가 있는 상태에서 테스트·설치 스크립트·임의 명령을 실행하지 않는다. 제공한 job 결과의 독립적 GitHub attestation은 아니며 호출 workflow 자체가 검토된 신뢰 경계다.
- 기계 정책 `prohibited`는 모든 연결 AI 선언 false, `disclose`는 unknown 없음, `manual_review`는 사람 검토다. 현재 승인된 규정/프로젝트 버전·마감을 확인하되 자유 서술 AI 규정을 자동 해석하지 않는다. F-4 규정 scope는 application_assistance이므로 산출물의 제출 허가로 확장하지 않는다.

모든 기계 검사가 통과해도 결과는 `needs_review`다. `complianceVerified`, `declarationVerifiedBySystem`, `submissionAuthorized`, `freshnessVerifiedBySystem`은 항상 false이며 `humanReviewRequired`는 true다. 보고서에 `evidenceSource`와 `ruleDeadlineBasis`를 명시하고 `declared_rule_deadline`은 F-4 복사본의 마감 플래그만 검사한다. 오래된 snapshot의 현재 마감 여부를 독립 검증했다고 주장하지 않는다. 기계 검사 실패는 `failed`와 exit1, 잘못된 입력/응답은 일반 오류와 exit1이다.

## 입력과 최소 예시

```json
{
  "schemaVersion": 1,
  "projectId": "PRJ-example",
  "submissionId": "SUB-example1",
  "submissionDir": "submission",
  "allowedExtensions": [".pdf"],
  "forbiddenPaths": ["submission/private"],
  "forbiddenExtensions": [".key", ".pem"],
  "maxFileBytes": 1048576,
  "aiPolicy": "disclose",
  "files": [{"fileId": "FILE-example1", "path": "submission/entry.pdf"}]
}
```

`submissionDir`의 모든 파일을 검사하며 목록 밖 파일도 실패한다. 정책은 브리프에서 자동 생성하지 않으므로 검토자가 공식 규정과 대조해야 한다. 정책·snapshot 입력은 workspace 내부의 JSON(각64KiB 이하)이다. snapshot은 승인·최신성 미확인 복사본이며 보고서는 정책/evidence digest와 head SHA를 남긴다. API mode도 조회 시점의 snapshot이며 이후 변경·출품 시 재검토가 필요하다.

Action 입력은 `policy-path`, `evidence-path`, `test-result`, `test-head-sha`, `actor-ref`다. `evidence-source:snapshot`과 `record-activity:false`가 기본이다. `api` mode에는 승인된 HTTPS `/v1` 주소·`activity:read`의 서버 토큰이 필요하다. `record-activity:true`에는 별도 승인·`activity:ingest`·정확한 프로젝트 grant와 **보호된 push/workflow_dispatch ref**가 모두 필요하다. 모든 PR은 backend API/토큰 사용을 거부하며 snapshot 검사만 허용한다. `pull_request_target`과 `workflow_run`은 거부한다.

로컬 파일 보고서는 RUNNER_TEMP의 `careeron-x4/`에 먼저 저장한다. 같은 정책/head/run/attempt의 재실행은 기존 보고서와 내용이 같아야 하며 최초 timestamp를 재사용한다. 기록 body와 idempotency key는 그대로 재사용한다. API 오류/시간초과는 결과 불명일 수 있으므로 자동 재시도하지 않고 보고서를 보존한다. 실제 전달 여부는 동일 영수증/키로 승인된 대사를 한 뒤 판단한다. 로컬 보고서는 자동 업로드하지 않으며 보존·업로드는 검토한 호출 workflow의 별도 정책이다.

F-1에는 CI 기록 ID·프로젝트·opaque actor·실행 URL·발생 시각만 보낸다. `aiAssisted:false`는 **이 점검기의 AI 미사용**이며 제출 산출물의 AI 미사용 선언이 아니다. 파일 바이트·원문 규정·프로필·테스트 출력·키는 보내지 않는다. 상세 결과는 로컬 보고서가 근거다.

## 설치 및 신뢰 경계

공식 [JavaScript Action 구조](https://github.com/actions/javascript-action)와 [GitHub 보안 지침](https://docs.github.com/en/actions/reference/security/secure-use)을 확인했고, 별도 SDK/패키지나 외부 코드를 가져오지 않았다. Node24와 저장소의 기존 F-1 검증기를 사용한다. 원격 사용은 `guinyoon/career-on/apps/github-action@<독립 검토한 40자리 SHA>`로 고정하며 이 폴더만 복사하면 안 된다. 상위 `src/` 검증기도 필요하다.

호출 workflow는 `permissions: {contents: read}`, checkout `persist-credentials:false`를 사용한다. **PR head에 있는 로컬 Action 코드를 backend secrets와 함께 실행하지 않는다.** 점검 Action과 정책은 검토된 SHA/보호 ref에서 가져오고 테스트 작업은 secrets 없는 별도 job으로 실행한다. PR 입력을 `run:` 문자열에 보간하지 않는다. 기본 offline 예시는 `examples/check.yml.example`이며 실행되는 workflow가 아니다. 실제 서비스 토큰/연결 활성화·외부 기록은 별도 승인이 필요하다. PR 쓰기 입력/토큰 권한을 추가해도 이 Action에는 코멘트·라벨·머지 실행자가 없다.

## 검증 및 복구

`node --test apps/github-action/test/*.test.mjs`, 루트 `npm run verify`. 실제 격리 loopback F-4 읽기→파일 대조→F-1 기록/중복 방지·타 workspace 차단을 검사한다. 기본 네트워크0·자격정보 접근0, PR/unsafe-event 차단, 잘못된 SHA/실패 테스트·변조 파일/메타데이터·링크·상한·리다이렉트/응답 유출을 검증한다. 실제 Actions 설치/사용·운영 API·실제 제출은 미검증이다.

복구는 Action 비활성 또는 코드 revert, record-activity:false 유지, immutable 보고서·F-1 원장 보존이다. 이미 기록한 활동을 자동 삭제하지 않는다. GitHub 코멘트·라벨·머지·운영 DB·권한은 변경하지 않는다.
