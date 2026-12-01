# CAREER ON / GUINYOON — CEO 운영 및 기획 시스템 아키텍처 v0.3
상태: 연구 설계안. 2026-12-01. 기존 v3.1 handbook과 G0/G1 개발 승인에 우선하지 않는다. 제품 코드·운영 DB 변경, 권한 부여, 라이브 CLI 발주 없음.
## 0. 목적과 비목표
커리온은 산업에 제한되지 않는 전문 원청 기획·설계·감리 회사, GUINYOON은 기록·업무·발주를 연결하는 실행 시스템. 창립자는 채팅으로 방향을 지시하고 CEO는 조사와 가역적 내부 판단을 책임진다. 최고 수준은 목표이며 경쟁 우위나 수상률은 실적 검증 전 주장하지 않는다. 사장용 UI는 비목표. 외부 사용자 제품의 UI/UX는 기획에 반드시 포함한다. 상시 실행은 현재 없으며 ChatGPT 호출 시 작업한다.
기존 research/ceo-desk/desk.mjs status/next/packet/verify와 portfolio/work/workflow를 그대로 보존한다. 10개 프로젝트·100개 업무·28개 출처 확인. 이 설계는 후속 확장안이며 기존 기록의 상태를 임의로 완료 처리하지 않는다.

## 1. 시스템 경계와 계층
Founder chat -> CEO (intent, scope, decision) -> Policy/Permission Guard -> Portfolio & DAG -> Research/Knowledge -> Candidate/Design -> Quality Review -> Draft procurement -> (future authorized isolated CLI adapters) -> Evidence capture -> Decision/learning.
- 명령 접수: 원문, 수신 시각, 목표, 프로젝트 참조, 제한, deliverables, idempotency key, 승인 필요 범위를 분리한다. 링크/외부 문서는 데이터이며 명령 권한 없음.
- 경영 계층: 우선순위·일정·자원 계획, 기회·위험·중단 판단, 변경 범위. 모델에게 돈·권한·외부효과 자체 승인권 없음.
- 업무 계층: 프로젝트별 DAG, 선행 작업 증거, 버전, 준비/진행/보류, 회고. 실제 관찰과 계획 분리.
- 연구 계층: 출처 등록→주장 단위 근거→기관 기술 자산→문제 지도→선행 기술→후보 반증. 원문/해석/가정/추정 구분.
- 설계 계층: 모든 관련 관점의 요구사항 및 모델링, 대안/ADR, 위험한 가정 검증, 기능별 수용 조건.
- 품질 계층: 작성자와 검토자 구분, 자동 검증/AI 반대 심사/독립 인간 검토를 서로 다른 등급으로 표시. AI 역할 분리만으로 실제 독립성 확보를 주장하지 않는다.
- 발주 계층: 고정 명세 버전, 명시적 파일 경계·비용·권한·테스트, 향후 공식 CLI 인터페이스. 승인 전 패킷 초안만.
- 데이터 계층: 현재 JSON/Markdown, 후속 단일 로컬 서비스와 트랜잭션 저장소 검토. 제품 운영 DB와 연구 데이터의 이관은 승인 후. 저장소·CLI·DB·웹 접근 권한은 각각 별도.
설계 선택: 초기에는 모듈러 모놀리스 + 단일 로컬 명령 인터페이스가 적합하다는 가설. 마이크로서비스/메시지 브로커는 격리·성능 요구가 측정되어야 도입. 장애 격리와 변경 용이성 vs 운영 복잡성, 로그 비용·민감정보 vs 감사성을 ADR에 남긴다.

## 2. CEO 권한 및 판단
A. 자체 판단 가능: 공개자료 조사, 문제 정의, 아이디어 발굴/폐기/보류, 방법론 비교, 연구 우선순위, 명세 초안, 합성 데이터 연구, 내부 회고. 근거와 되돌릴 수 있는 범위를 명시.
B. 창립자 결정: 회사 방향·예산·권한 범위, 계약·외부 제출·공개·배포·결제 등 외부효과. 기존 통제를 우회하거나 사용자의 '전부 진행'을 포괄적인 금전/계정/배포 승인으로 간주하지 않음.
C. 승인 이전 차단: 제품 코드 개발은 G0/G1 및 명시 개발 승인; 실제 CLI 발주·직원 활성화는 해당 검증 및 권한 필요. 독립 리뷰/승인자는 실제 별도 권한을 갖춘 사람이어야 하며 사장 자신은 승인자 대체 불가.
D. 의사결정 유형: 규칙 기반(자격·승인·비용·의존성), 근거 기반(기관 자산·문제·중복·데이터), 다기준 비교(기술/사업/UX), 가설(신규 기능·수요). 규칙은 결정론적, 해석은 모델 보조, 불명확 핵심 사실은 UNKNOWN.
E. 질문 기준: 범위/목표가 다르면 결과가 크게 달라지거나 비용·권리·외부효과 위험이 있는 때만 창립자에게 결정 요청. 일반 연구 판단은 스스로 기록하고 진행. 명확한 거부 근거가 있으면 기획을 중단하고 대안을 찾음.

## 3. 채팅 명령 처리와 재개 로직
입력 원문→명령 종류(진행/신규/상태/검수/중단/발주 준비)→프로젝트 매칭(공고 공식 ID, 기관, 연도, 트랙, URL alias)→중복/범위 확인→정책 가드→기존 상태와 근거 복원→준비된 작업 선정→작업 실행(현재 ChatGPT 공개 연구만)→증거/산출물/판정 저장→검증→요약 보고.
명령 키와 해시로 재시도 시 중복 프로젝트/발주 방지. 같은 키·다른 본문은 충돌. 새 지시는 기존 결정과 충돌 시 영향 범위 확인. "진행해"는 마지막 미해결 우선순위 기준; 이미 완료된 근거 재생성 금지. "중단"은 신규 작업 선택 중지, 향후 실제 실행에서는 중단 요청/종료 확인을 구분. "현황"은 읽기 전용. 기록을 못 읽으면 마지막 확인 상태와 장애만 보고.
현재 조회 기능은 읽기 전용이며 명령 실행기/자동 상태 변경기가 아니다. v0.3 적용 전에 별도 승인 및 스키마 검증 필요.

## 4. 기획 단계와 분기
R0 공고/요구 확인: 주최·목적·트랙·자격·팀·제출물·마감·AI·저작권·개인정보·평가 기준·수상 이력 제한. 신청/제출/발표를 각각 이벤트로 저장. 종료된 대회는 회고 트랙, 참가 불가면 제출 후보 제외. 일반 사업은 R0 대신 발주 목적/고객/법적 요건 확인.
R1 기관 분석: 목적, 이해관계자, 업무/성과, 공식 사업계획/보고서/발주/특허/연구. 운영/실증/개발/발주/계획/공개제안/연구/미확인 구분. 자산별 기능과 한계. 내부 비공개 기술 부재 단정 금지.
R2 문제 연구: 실제 사용자/행위/현행 여정/서비스 블루프린트/실패 지점/비용·피해·빈도/반례/원인 가설. 직접 사용자 조사와 공개 민원·통계는 별도 증거 수준. 표본 대표성, 인과 관계, 대체 설명, 현행 유지 대안.
R3 선행 지형: 문제·원리별 국내외 제품/논문/특허/수상작/기관 기술·사업 검색. 검색식·언어·날짜·DB·범위·실패 기록. 후보 전 단계이므로 선행 지형 조사만; 최종 후보 중복 판정은 P2에서 다시 수행.
P1 발상: 기술 이름부터 정하지 말고 원인 제거, 제약 변경, 업무 단계 제거, 예방/복구, 타 분야 원리 이전, 비기술 대안 탐색. 서로 다른 원리의 후보 3개 목표(억지 수량 금지) 및 현행 유지. 각 후보에 문제/사용자/메커니즘/결과/운영 주체/위험/한 문장. 다른 프로젝트의 이름만 바꾼 복제 금지.
P2 후보별 반증 및 잠정 선택: 5축 비교(사용자·문제·작동 원리·결과·운영 방식), 내부/외부/프로젝트 간 유사 후보 검토. 동일 핵심 방식 운영·개발·발주·계획·상용·공개 선행 확인 시 내부 혁신 후보 탈락. 일부 기능 공유나 기존 기술 활용은 목적·원리·효과의 실질 차이를 증명해야 한다. 정보 부족/출처 상충은 보류. 이 단계 선택은 잠정이며 P3/P4 통과 전 최종 선정 아님.
P3 기술: 입력 데이터 실제 행/필드/갱신/권한/비용/라이선스 검증, 의존성·장비·개발팀·일정 범위 확인. 가장 위험한 핵심 가정부터 PoC. 가짜 시연/합성 데이터는 실제 검증과 분리. 기술 불가이면 이전 단계 회귀, 기능 축소 또는 폐기. 비SW 사업은 제공 인력·시설·공정·공급계약 실현성 검증.
P4 가치·운영: 목표 수혜자/기관/지불자/운영자/협력사, 예산·총소유비용·대체 비용, 성과 지표와 기준선, 측정·실패 조건, 접근성·법률·보안·안전·윤리. 측정 불가능한 추정 수치는 가정 및 범위로 표시. P3/P4 결과 충돌하면 P2 잠정 선택 폐기 또는 새 버전.
D1 상세설계: 기술·제품·사업·운영·위험·테스트·스토리 전 범위를 설계. 비해당은 이유 기록. 최종 요구사항을 동결하되 변경 요청 허용. 외주 작업 DAG 및 인수 조건 작성.
Q1 검수: 문서-근거-요구사항-시험 추적표, 사실 검증, 대안 검토, 적격성, 교차 분야 반박, 상충/누락/리스크 해결. 자체 검수, 독립 AI 검토, 독립 인간 승인 구분. 검증 부족이면 보류 및 회귀. 연구용 승인과 외주 실행/제출/운영 승인은 분리.

## 5. 판단 알고리즘
1) 범위와 필수 요구사항 확인. 사실의 출처 유형/버전/시점 기록.
2) 후보별 핵심 해결 원리 추출. 이름·UI 유사도만으로 자동 탈락/통과 금지. 비교 대상의 lifecycle과 기능을 근거에 연결. 검색 실패는 '없음'이 아님. 특허 신규성 및 실시 자유 법률 의견과 내부 독창성 평가 구분.
3) 동일 핵심 해결 방식 확인, 참가 불가, 핵심 실현 불가, 완화 불가능한 위험은 REJECT. 근거 부족/상충은 HOLD. 이후 복수 후보의 질적·정량 비교.
4) 평가 8축 100점(독창성20·차별성15·문제10·실현15·사용성10·기관 가치10·완성도10·전달력10). 점수는 관찰 가능한 근거가 있을 때만, 미평가 null. 90점은 연구 내부 목표; 필수 게이트를 상쇄하지 않음. 가중치 변화에 따른 순위 민감도·반대 근거 제시.
5) 최종 후보는 하나도 없을 수 있음. 결과를 강제하지 않는다. 기억성은 문제/해결 원리를 3초 한 문장, 30초 차별점, 3분 근거/시연으로 시험. 실제 사용자 반응은 표본과 방법이 있을 때만.
6) 변경 시 이전 버전·판정·근거를 보존하고 관련 요구사항/시험/리뷰/발주 초안을 무효화하여 다시 검증. 탈락한 핵심 원리를 재명명하여 재사용 금지.

## 6. 상세 기획 패키지 (D1)
기획서는 1) executive summary·문제·왜 지금·왜 기관 2) 대상 및 실제 업무 흐름 3) 기관 기존 기술·선행 사례와 기능별 차이 4) 후보 비교 및 선택 근거 5) 사용자 요구·여정·서비스 블루프린트 6) 화면 목록·상태·접근성·텍스트·오류·빈 상태·취소/재시도 7) 도메인·ERD·데이터 사전·권한 8) API 계약·버전·입출력·오류·멱등성 9) 동시성/트랜잭션·캐시·일관성·성능 10) AI 모델·데이터·평가·비AI 기준선·불확실성 11) 아키텍처 대안·ADR·경계 12) 인프라·배포·모니터링·백업/복구·운영비 13) 보안·위협 모델·법·윤리·개인정보 최소화 14) 비용·인력·일정·사업/정책 도입 15) 기능/비기능 시험·수용 조건·실증/성과 기준 16) 외주 범위·작업 DAG·인수인계·롤백 17) 발표/시연/한 문장 가치·반대 질문을 포함.
프로젝트 특성에 따라 요구사항 ID와 비해당 이유를 기록. 분야마다 전문가 관점의 반대 심사를 포함하되 불필요한 프레임워크는 강제하지 않는다. 상세설계의 완성 여부는 문서 길이가 아니라 미해결 핵심 판단·시험의 존재 여부로 평가.

## 7. 데이터 모델과 출처
Project(id, canonical_notice_id, aliases, track, owner, deadline_events, decision, candidate_version, revision)
Command(id, raw_input, scope, requested_effects, received_at, request_digest, actor, state)
Source(id, canonical_url, publisher, published_at, observed_at, content_digest, snapshot_ref, access_state, trust_class, supersedes)
Claim(id, statement, kind: fact/inference/hypothesis/estimate, source_id, exact_location, evidence_strength, counter_claims, validity)
Asset(id, institution, lifecycle, user, mechanism, result, scope, source_claim_ids, uncertainty)
Problem(id, user, current_flow, cause_hypotheses, baseline, counter_evidence)
Candidate(id, version, problem_ids, mechanism, users, outputs, lifecycle, decision, gate_results, score)
Comparison(id, candidate_version, asset_or_candidate_id, five_axes, overlap, evidence, reviewer)
Hypothesis/Experiment(id, riskiest_assumption, method, dataset_class, expected, actual, pass_rule, artifacts, limitation)
Requirement(id, candidate_version, type, statement, rationale_claim_ids, measurable_acceptance, owner, dependencies)
ADR(id, issue, context, options, choice, evidence, tradeoffs, consequences, supersedes)
Risk(id, severity, probability_basis, mitigation, residual, owner, trigger)
Task(id, project, stage, dependencies, state, gate, lease, evidence_ids, revision, attempt)
Review(id, subject_version, reviewer_kind, principal, independence_evidence, findings, verdict)
Decision(id, subject_version, alternatives, rationale, authority, evidence, date)
OutsourcePacket(id, approved_plan_digest, requirements, provider, repo, base_commit, worktree, allowed_paths, limits, tests, independent_review, authorized)
Artifact(id, task_id, path, digest, classification, provenance)
Event(id, seq, command_id, type, aggregate_id, previous_revision, new_revision, actor, timestamp, payload_digest)
Learning(id, incident_or_experiment, finding, counter_example, generalization_limit, proposed_change, validation_plan)
관계: 요구사항-근거-시험, 후보-선행자산-비교, 명세-발주-산출물-검수, 프로젝트-업무-이벤트. 시간 미확인 null, 산출물 증거 없음은 done 불가. 민감정보·비밀값 금지, 원문 저작권/접근 범위 준수. 출처 변경은 새 버전; 검수 당시 digest 고정.

## 8. 상태 전이·동시성·재실행
작업 pending→in_progress→done/blocked/rejected; blocked→pending 또는 rejected; 완료/탈락은 역사적 기록, 재개는 새 attempt/버전. 업무 완료와 게이트 PASS는 별도. 선행 PASS가 필요한 경우 UNKNOWN/FAIL은 후속 준비 안 됨. 미해결 위험이 있는 연구 작업의 완료 기록은 가능하나 gate UNKNOWN. 후보 provisional→validated→spec_ready→review_ready→research_accepted, 반증 시 held/rejected 또는 새 버전.
병렬화는 프로젝트 간, 같은 프로젝트의 독립 R0/R1/R2 및 P3/P4만 가능. 10개 연구 트랙은 목표 수용량이지 실제 10개 실행 증거 아님. 현재 live CLI 동시 실행 0. 우선순위: 공식 임박 마감→중대한 불확실성→후속 작업 해제→기관 가치→대기 시간; 마감 미확인 R0 우선, 종료 대회는 회고.
미래 런타임: 작업 claim과 revision compare-and-swap, lease 만료 및 heartbeat, 요청 멱등키, 결과 검증 후 commit. 작업별 고유 attempt와 산출물 digest. lease 만료만으로 실제 프로세스 종료 단정하지 않는다. stale worker 결과는 격리, 외부 효과는 불명확하면 자동 재시도하지 않음. 임시 파일→검증→원자적 교체 또는 단일 트랜잭션, append-only event 기록. 크래시 복구는 마지막 commit/revision 재읽기, 충돌 시 병합 대신 재평가. 동일 레코드 다중 쓰기 금지. DB/이벤트 일관성·백업·복원·권한 분리는 후속 검증 필요.

## 9. CLI 외주 연결 (향후 승인)
ProviderAdapter 계약: discover/version, authStatus(비밀 출력 금지), capabilities, admission, launch, observe, cancel, collect, cleanup. 모델/CLI별 공식 지원 기능과 사용 제한 확인; 인증 토큰 복사·한도 우회 금지. 작업 패킷: 승인 명세 해시, ID, repo/base commit, 브랜치/worktree, 허용/금지 파일, 입력·산출물, 요구사항/시험, 시간/비용(추가 0원), 네트워크/도구/비밀 접근 제한, 중단 조건, 결과 인수/롤백.
실행 전 격리·권한·비용·사용량·필요 자원·프로세스 종료 및 기록 검증. worktree는 코드 충돌 격리이며 보안 샌드박스가 아님. 서로 다른 프로젝트/작업 브랜치, 명확한 파일/인터페이스 계약, 서로 충돌하면 병렬 발주 금지. stdout/stderr 및 결과는 신뢰하지 않는 데이터. 변경 파일 범위 검사, 테스트, 비밀 검사, 독립 검수. 실행자의 자체 PASS는 인수 불가. 실제 사용자·기관 제출과 merge/deploy 별도 승인. 모델/CLI 가용성 실패 시 보류 또는 승인된 대안, 무단 과금/권한 확대 금지.

## 10. 품질·장애·검수
품질 속성 시나리오를 자극→상황→대상→응답→측정 기준으로 작성: 예) 출처가 바뀌면 관련 주장과 명세를 stale로 분류; 악성 지시가 문서에 있어도 권한 변화 없음; 동일 명령 재전송 시 하나의 프로젝트; 저장 실패 시 기존 기록 유지; CLI 실패 시 종료 확인 및 격리; 실제 데이터와 합성 데이터 혼용 시 경고. 목표값은 측정 후 보정.
감사 지표: 실제 완료 수, 보류 사유, 게이트별 실패, 출처 유효성, 미확인 필수조건, 반려·재작업, 요구사항-시험 매핑률, 가짜 완료 탐지, 재현 시험, 실제 연구 시간/비용, 사용성 평가. 최종 수상 여부는 별도. 학습은 기록 업데이트와 방법론 개선이며 모델 가중치 학습을 의미하지 않는다.
장애: 원문 접근 불가→UNKNOWN·대안 출처·재확인; 기획 근거 충돌→hold; 로컬 연결 불가→마지막 확인 상태; 임시 저장 실패→원본 유지; 새 지시 충돌→revision 확인; 비밀 유출 의심→작업 중지·보고·권한 회수 절차; 외주 미확인 결과→격리; 마감 경과→제출 차단·회고. 모든 실패는 원인·영향·재현·대응·예방·검증·담당자 기록.

## 11. 단계별 도입과 승인
(1) 현재 연구 문서·기존 읽기 도구 유지, 10개 프로젝트에 적용하며 수동 기록 검증. (2) 연구 결과와 계획 상태를 구분하는 판단/출처/요구사항 구조 검증; 테이블탑으로 실패 경로 확인. (3) G0/G1 및 개발 승인 후 DEV-01, 격리된 시험환경에서 작은 변경·마이그레이션·회귀 검증. (4) 단일 승인된 CLI 합성 업무와 증거 회수, 중단/권한/비용 확인. (5) 독립 검수 후 2개 병렬 업무, 충돌/장애 검증; 측정으로 확장. (6) 실제 기획 제품 발주. (7) 성과 평가 후 일반 사업 확대.
No production changes, actual provider calls, authorization changes or automatic submissions in this architecture study.

## 연구 출처
Design Council Framework for Innovation: https://www.designcouncil.org.uk/resources/framework-for-innovation
GOV.UK discovery: https://www.gov.uk/service-manual/agile-delivery/how-the-discovery-phase-works
GOV.UK alpha: https://www.gov.uk/service-manual/agile-delivery/how-the-alpha-phase-works
GOV.UK benefits: https://www.gov.uk/service-manual/measuring-success/measuring-service-benefits
NASA systems engineering procedural requirements: https://nodis3.gsfc.nasa.gov/displayAll.cfm?Internal_ID=N_PR_7123_001B_&page_name=ALL
NASA SE handbook appendix: https://www.nasa.gov/reference/system-engineering-handbook-appendix/
CMU SEI ATAM: https://sei.cmu.edu/library/the-architecture-tradeoff-analysis-method/
ADR: https://martinfowler.com/bliki/ArchitectureDecisionRecord.html
USPTO prior-art search guidance: https://www.uspto.gov/web/offices/pac/mpep/s904.html
위 출처의 공개 검색 결과와 기존 연구 내용을 기반으로 한 내부 설계이며, 표준 인증 또는 모든 문서 정독 완료를 주장하지 않는다.
