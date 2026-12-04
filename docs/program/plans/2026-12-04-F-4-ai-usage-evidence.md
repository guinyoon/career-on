# F-4 AI 사용 증빙 구현 계획

1. F-1의 기존 ingest에서 기록한 commit/design_version별 aiAssisted true/false/unknown과 digest·URL을 읽는 증빙표를 만든다.
2. 현재 프로젝트 버전의 독립 승인·digest·활성 주체·공식 근거 검증은 ContestWorkflow의 기존 currentBrief를 재사용하는 읽기 전용 projection으로 연결한다. 승인되지 않은 prohibited/unknown 정책은 unavailable로 표시한다.
3. application AI 허용은 산출물 생성의 포괄적 허용이 아니다. 서술형 규정을 자동 해석하지 않고 제출·출력별 사용 범위를 사람이 확인하도록 표시한다. AI/공급자 호출은 없다.
4. 행 수 1000개·원장 입력 body 합계 128 KiB·JSON 응답 64 KiB 상한을 넘으면 503으로 실패한다. 현재 업무 소속·원장 계약·digest를 검증한다. actorRef는 표에 노출하지 않는다.
5. HTTP 합성 회귀의 404 실패를 확인한 뒤 구현, 집중/전체 검증과 독립 리뷰를 수행한다.
6. 실패 모드는 원장·근거 변조, 승인 회수, 프로젝트 버전 교체, 상한 초과다. 복구는 경로 비활성화·코드 revert이며 원장은 보존한다.
7. 네이티브 draft_artifact의 개별 AI 선언과 실제 제출 연결/화면은 이 구현에 없다. F-4는 in_progress를 유지한다. risk ai-call의 push는 검증된 후보를 제시하고 창업자 확인 뒤 수행한다.
