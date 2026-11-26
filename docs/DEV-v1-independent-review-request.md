# 독립 검수 요청 — 최초 AI 호출
검토 대상: ffd251f, scripts/wsl-account-network.py (설치 후보 /opt/guinyoon-v1/pilot-network-candidate.py), SHA256 4d9bd602df0840c642075c574c39b631233164f1e64c7a4b2def18dbe540feef.
관측: 로그인, 사용량, 17개 feature flag, HTTPS allowlist 및 native canary 통과. 실제 model turn 미실행. 0원 추가지출 원칙, 사용자 auto-recharge off 진술.
검수 요청: (1) 동일 UID 프로세스와 Unix socket 격리, WSL interop/마운트 접근, (2) 관리 정책과 실제 모델 tool surface, (3) 프로세스 종료·재시도·one-use release 경쟁 조건, (4) 구독 포함 범위 및 추가과금 방지, (5) 고정 합성 프롬프트 및 출력 계약. 각 항목 근거 포함 PASS/FAIL/UNVERIFIED. FAIL/UNVERIFIED는 실행 차단. 별도 검수자가 실제 코드·실행환경을 확인한 뒤 결과 기록. 작성자가 자기 승인하지 않음.
미완료: 독립 검수자 없음. 모델 실행, 실제 부서 워커, 자동 AI 품질 판정, 운영 서비스, 제출 모두 미활성화. 운영 데이터 변경 금지.
