# 데이터 계약 및 아키텍처 검수
이 파일은 설계 체크리스트이며 DB 스키마 적용이 아니다. architecture.md §7의 모든 레코드는 고유 ID·schemaVersion·revision·createdAt/updatedAt·provenance를 가진다. 시각은 offset 포함 ISO-8601; 날짜만 있는 경우 precision=date와 timezone을 저장하고 가짜 시각 생성 금지. 원문 URL/해시/근거 위치를 보존하고 파생 주장과 분리한다.
## 인터페이스 계약 초안
Read: status(), next(limit,track), projectPacket(projectId), trace(requirementId), decisionHistory(projectId), verify(). Write(향후 승인): submitCommand(key,body), appendSource(project,source), appendClaim(source,claim), proposeCandidate(project,version), recordReview(subjectVersion,review), transition(task,expectedRevision,target,evidence), createDraftPacket(planVersion), authorizeDispatch(authorizedPrincipal,gateEvidence,packetDigest), collectResult(attemptId,artifactDigest). 현재 실제 구현은 desk.mjs의 읽기 4개뿐.
모든 write는 인증·인가, expectedRevision, schema validate, idempotency, event, transaction, error code 필요. 오류: INVALID_INPUT, UNAUTHORIZED, DUPLICATE_CONFLICT, STALE_REVISION, DEPENDENCY_NOT_PASSED, EVIDENCE_MISSING, GATE_UNKNOWN, AUTHORIZATION_REQUIRED, COST_LIMIT, ACCESS_DENIED, EXTERNAL_EFFECT_UNKNOWN. 오류에 비밀·토큰·개인 데이터 포함 금지. 읽기 결과는 최신 검증 시각과 범위 표시.
## 품질 요구 예시(목표, 측정 전 미확정)
QR-01 증거 없이 완료 불가; QR-02 모든 필수 주장에 출처/불확실성; QR-03 중복 명령에 동일 ID; QR-04 구버전 결과 격리; QR-05 외부효과 승인 전 차단; QR-06 모든 필수 기능에 검증 방법; QR-07 비용 0원 정책; QR-08 장애 시 원본 보존 및 복구 검증; QR-09 개인정보 최소화; QR-10 사용 편의성은 CEO 채팅 명령과 재개 정확도로 측정. 응답 지연, 데이터 규모, 복구 목표는 실제 부하·위험 측정 후 설정.
## 후보별 근거 기록 예시 (합성 예시, 실제 판정 아님)
candidateVersion: CPXX-C01-v1, mechanism: 특정 업무 병목 제거, comparison: 기존 자산 A와 사용자/문제/원리/결과/운영 5축 비교, finding: 미확인, sourceRefs: [], gate: UNKNOWN, score: null, decision: HOLD. 원문 확인 전 숫자·새로움·사업 가치 단정 금지.
