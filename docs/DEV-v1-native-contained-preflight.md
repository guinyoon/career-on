# GUINYOON 최초 실행기 재검수 — 2차: native offline preflight
기준 e27f251, 2026-11-27 KST. 결론 NO-GO. 실제 모델 호출 및 승인 발급 없음.
## 구현
scripts/wsl-native-contained-preflight.py: 실제 설치된 Codex 0.172.0 바이너리와 기존 NO-GO 소스의 feature 정책을 사용하는 인증정보 없는 통합 사전 검사. root 소유 읽기 전용 임시 복사본 두 파일의 SHA256을 Windows/WSL 사이에서 대조. 바이너리 및 모든 상위 경로 root 소유/비그룹·기타 쓰기 가능 여부/심볼릭 링크, 바이너리 단일 링크 및 사전 관측 SHA256 대조. 이 해시는 독립 공급망 검증 결과가 아니라 이전 관측값임.
systemd-run transient service PrivateNetwork=yes, KillMode=control-group, RuntimeMaxSec=75s, TimeoutStopSec=3s, UMask=0077. 내부 unshare PID/IPC/net/mount/mount-proc/private propagation. /mnt /run /tmp /home /root 및 기존 회사 profile/home을 tmpfs로 가림. 실제 계정 인증정보를 읽거나 사용하지 않음. 임시 합성 HOME/CODEX_HOME과 합성 relay(nobody UID)만 사용. worker guinyoon-v1, 양쪽 no_new_privs 및 모든 capability 세트 0, Unix SO_PEERCRED UID 대조. native CLI version/features/MCP list/sandbox canary만 실행. provider API/인증/추론 호출 없음. 전체 제어 그룹에 systemd 정책 적용, 실제 강제 종료 시험은 이전 별도 fixture 결과 참조.
## 실제 시험
1차 및 2차: features list 부트스트랩 권한 오류. 3차: 임시 overlay parent 및 root 생성 시 umask를 022로 국소 적용 후 원래 umask 복구, 비밀 없는 설정의 읽기 권한만 정상화. 실제 실행 exit 0.
SHA256: wsl-native-contained-preflight.py f791b4b5e7cac186be35d152004530174c761cd2882d675519172ee227a31a47
SHA256: wsl-account-network.py fcfc38131655b2e7e8b1f22090d928142bea8cc3321272581d5124f1ce37900f
관측: nativeVersionVerified=true, binarySha256=ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d, managedFeaturesVerified=17, configuredMcpServers=0, sandboxReadVerified=true, sandboxProfileDenied=true, sandboxNetworkDenied=true, distinctRelayUID=true, noNewPrivilegesAndZeroCaps=true, pidIpcAndHostPathsIsolated=true, credentialFree=true, systemdServiceExited=true, syntheticRelayOnly=true, modelCalled=false, executionAuthorized=false, realProviderToolInventoryVerified=false, billingVerified=false, providerNetworkRestricted=false, noGo=true.
## 제한 사항 / 다음 단계
실제 인증된 provider 연결 경로는 통합하지 않았음. synthetic relay는 로컬 canary뿐이며 nobody는 전용 운영 UID가 아님. 빈 MCP 목록은 합성 설정의 관측이지 실제 profile 또는 모델 요청 도구 목록의 증명이 아님. /mnt 및 /run/WSL 비가시성은 전체 Windows interop 차단 증명이 아님. 전체 FS/소켓·SNI/암호화 HTTP 목적지·서버 재시도·자동 충전 OFF 및 추가 결제의 서버측 강제 차단 미검증. 승인 잠금과 실제 실행 연결 없음. systemd 종료 상태는 이 성공 실행의 관측; 모든 비정상 상황의 cgroup 잔존 없음은 미입증. 기존 설치 후보, 기존 운영 DB/예약 작업, 실제 계정 프로필 변경 없음. 이전 release 파일 부재/NO-GO 상태 유지. 재검수자는 이 자료를 부분 증거로만 사용하고 실행 승인하지 말 것.
