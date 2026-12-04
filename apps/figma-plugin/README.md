# Career On Figma plugin (X-5)

브리프 JSON을 직접 가져와 제출 규격·필수 조건·심사 기준·KST 마감을 보고, 명시 확인 뒤 현재 파일의 버전을 저장하는 private/dev 플러그인이다. AI·HTTP·프로필·토큰·캔버스 변경·자동 활동 등록은 없다. 가져온 `approved`와 digest는 사용자가 제공한 주장이다. 현재 승인·공식 원문·최신성을 이 플러그인이 검증하지 않는다.

## 오프라인 빌드와 검증

저장소 루트에서 `node apps/figma-plugin/build.mjs`를 실행하면 `dist/code.js`, `ui.html`, `manifest.template.json`을 만든다. 의존성 다운로드는 없고 입력이 같으면 결과도 같다. 실제 설치는 Figma가 할당한 plugin ID를 담당자가 확보한 후 `node apps/figma-plugin/build.mjs --id <할당된 숫자 ID>`로 생성한 manifest.json을 사용한다. 템플릿에는 가짜 ID를 넣지 않는다. 설치·게시·실제 버전 저장은 별도 승인 대상이며 이번 구현에서 실행하지 않았다.

검사: `node --test apps/figma-plugin/test/*.test.mjs`. 합성 Figma API·UI 메시지·오프라인 번들 부팅·실제 F-1 메모리 원장 ingest/재전송/선언 충돌을 확인한다. 루트 `npm run verify`도 이 검사를 실행한다.

## 사용 흐름과 제한

1. 브리프는 `{projectId, projectVersion, digest, approved:true, body:{deadlineKst,submissionFormat,requirements,judgingCriteria}}`다. digest는 64자리 소문자 hex, 날짜는 `YYYY-MM-DDTHH:mm+09:00`. 심사 기준은 `{criterion,scoring,sourceRevision:{sourceId,digest}}`이며 원문 근거가 없으면 `scoring:"unknown",sourceRevision:null`이다.
2. 연결은 `{projectId,fileKey,taskId:null,actorRef,aiAssisted:"unknown"}`다. fileKey는 실제 현재 파일과 정확히 같아야 한다. actorRef는 기존 활동 actor의 불투명 식별자이며 이름·이메일·토큰을 넣지 않는다.
3. 가져온 정보·미확인 표시를 검토한 뒤 체크박스와 저장 버튼으로 버전 저장을 확인한다. 반환된 실제 version ID로만 F-1 활동 영수증을 만든다. JSON을 직접 복사해 보존하고 승인된 별도 경로에서 등록한다. UI 메시지 재전송은 새 버전을 만들지 않는다.
4. 파일키 미제공/불일치·저장 실패/null·저장 중 파일 변경은 성공 영수증을 만들지 않는다. 결과 불명일 때는 Figma의 버전 기록을 먼저 확인한다. 마지막 성공 영수증만 메모리에서 복구하며 플러그인 종료 시 사라진다.

[공식 API](https://developers.figma.com/docs/plugins/api/properties/figma-saveversionhistoryasync/)는 저장 버전에 모든 최신 변경이 포함된다고 보장하지 않으므로 실제 Figma 검수가 필요하다. [파일키 API](https://developers.figma.com/docs/plugins/api/figma/)는 private plugin 권한을 요구하며 `enablePrivatePluginApi`만 적는다고 접근이 보장되는 것은 아니다. 네트워크는 [공식 manifest](https://developers.figma.com/docs/plugins/manifest/)의 `allowedDomains:["none"]`, 문서 접근은 `dynamic-page`다.

실제 private plugin 설치·Figma 계정/파일·버전 API 결과 smoke는 미검증이다. 코드 수용과 실환경 승인을 구분한다. 복구는 플러그인 비활성/제거와 코드 revert이며 기존 파일·원장은 자동 삭제하지 않는다. 공식 `figma/plugin-samples` 구조와 문서를 확인했으나 외부 코드를 복사하거나 패키지를 추가하지 않았다.
