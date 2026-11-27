# GUINYOON 3차 — 인증된 계정 관측 후보 (NO-GO)
기준 8b117e6. 실제 추론·승인·결제·배포 금지. scripts/wsl-contained-account-observation.py는 status 및 고정 account/rateLimits/read RPC만 호출하는 별도 사전 검사 후보. 실행 가능한 inference mode 없음. 기존 설치본과 운영 스케줄/DB 변경 없음.
설계: 이전에 검증한 systemd KillMode=control-group/RuntimeMaxSec=90s, PID/IPC/net/mount 및 no_new_privs/capability 제거를 계정 관측 경로로 적용. 기존 회사 config SHA256과 native binary 관측 SHA256 대조; 실제 auth 파일의 소유·링크·mode 확인 후 임시 profile에 read-only bind, 원래 profile/home 및 /mnt /run /tmp /home /root를 tmpfs로 가림. 새 auth 복사 및 토큰 출력 없음. 실제 provider app-server 내부 동작 및 읽기 전용 bind 호환성 미검증.
relay는 전용 잠긴 비로그인 UID guinyoon-v1-relay를 요구. SO_PEERCRED로 작업자 UID 확인, CONNECT authority 2개, 공개 IPv4, bounded TLS ClientHello 검사(SNI가 authority와 정확히 일치, 중복 extension/ECH 거부). TLS 종단 및 인증서 검증 변경 없음. 암호화된 HTTP Host/경로와 후속 핸드셰이크, 공급자 내부 재시도/도구 목록, 서버 결제 정책은 검증하지 못함. relay의 전체 호스트 FS/Windows interop 격리는 추가 필요. 현재 relay는 비특권이지만 외부 네트워크 namespace에 있으며 기존 auth 읽기 거부만 확인하도록 설계.
실제 실행: WSL Python -I -B scripts/wsl-contained-account-test.py, SSL MemoryBIO 생성 ClientHello 정상/불일치/잘린 입력/평문 4/4 통과. 실제 계정 관측 실행은 시도 전 차단: 원격 도구가 useradd 명령을 blockedCommands 정책으로 거부. 별도 getent passwd guinyoon-v1-relay exit 2, 계정 없음. 차단 정책을 우회하지 않음. 따라서 read-only auth, 실제 TLS/usage, 통합 cgroup 종료는 설계 상태이며 PASS 아님. 사용자에게 전용 relay 시스템 계정 생성 1회 요청. 기존 계정과 자료는 변경되지 않음.
현재 독립 검수 FAIL 상태 유지. 재검수 자료는 1차/2차 기록 및 이번 소스를 합쳐 실제 계정 관측 결과가 확보된 뒤 만들 것.
## 실제 인증 계정 관측 — 사용자 계정 생성 후
2026-11-27 KST, 기준 97846ae. 사용자 생성한 guinyoon-v1-relay UID 997/GID 988, 별도 단일 그룹, /nonexistent, /usr/sbin/nologin 확인. passwd -S는 원격 정책 차단으로 실행되지 않았으므로 암호 잠김 상태를 독립 확인했다고 주장하지 않는다.
임시 root 소유 0444 스크립트 복사본 해시 대조 후 실행:
- wsl-contained-account-observation.py: 1d84281db9a57da711b5a97bd8e26a637c2b78fef91765cce3f3e05bad7da25f
- wsl-native-contained-preflight.py: f791b4b5e7cac186be35d152004530174c761cd2882d675519172ee227a31a47
- wsl-account-network.py: fcfc38131655b2e7e8b1f22090d928142bea8cc3321272581d5124f1ce37900f
명령: WSL root Python -I -B, 임시 복사본 wsl-contained-account-observation.py. 종료 코드 0, 약 5.01초. 실제 로그인 및 account/rateLimits/read 성공, 인증 파일 읽기 전용 관측, 별도 relay UID, SNI 불일치 거부, 허용 도메인 TLS 검증, 17개 feature 제한, 임시 MCP 0개, systemd 서비스 정상 종료.
사용량 관측값 (시점 한정, 예약 아님): observedAt=1795748401159, 300분 0%, 10080분 7%, ordinaryUsageAllowed=true, zeroCreditVerified=true, exhausted=false, usageEligible=true. 추가 지출 승인 0원, modelCalled=false, executionAuthorized=false, billingVerified=false, httpRouteVerified=false, noGo=true. 원본 인증 파일을 복사하거나 출력하지 않음.
이 결과는 계정 조회 경로의 성공 관측이다. 실제 모델 도구 목록, 암호화 HTTP 목적지/경로, relay 전체 호스트 격리, WSL interop 전체 차단, 공급자 내부 재시도, 자동 충전 및 서버측 결제 차단을 증명하지 않는다. 새 모델 실행 모드 없음. 기존 설치본 변경 없음. 독립 기술 검수 FAIL 유지.
