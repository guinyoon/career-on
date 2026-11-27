# GUINYOON 최초 실행기 재검수 자료 — 수정 1차 (NO-GO)
기준 a45176e; 사용자 제공 기술 검수 FAIL 반영. 날짜 2026-11-27 KST.
실제 모델 호출, 승인 발급, 설치 교체, 배포, 결제 없음. 새 소스의 pilot/main/inner는 명시적 NO-GO. 기존 ffd251f 설치본은 변경하지 않았으며 release 파일 부재를 확인했다. 계정 조회 기능/회사 경영 예약은 변경하지 않았다.
## 소스 개선
- scripts/wsl-account-network.py: strict JSON 중복 키 및 NaN/Infinity 리터럴 차단, 예상 이벤트·값 검사 유지; pilot 추론 본체 및 구 승인 소비 경로 제거. 전역 비차단 flock, 신뢰 디렉터리, O_NOFOLLOW, fd 메타데이터 및 원본 inode 확인, 고유 승인 ID의 O_EXCL 소비 기록 및 fsync를 지원하는 함수 작성. 현재 승인 소비 함수는 오프라인 테스트만 수행하며 실행 경로에는 연결하지 않음. 신뢰 root 작성자도 동일 잠금을 준수해야 한다. 악의적인 root나 비협조 root와의 모든 TOCTOU는 보장하지 않는다.
- scripts/wsl-pilot-schema.json: const 및 maxItems:0 추가. 실제 공급자 스키마 호환성은 미검증.
- scripts/wsl-pilot-hardening-test.py: 7개 오프라인 테스트, 실제 WSL 비루트 Python -I -B 실행 7/7 통과. 중복 JSON, 정답 JSON, 중복 ID, 파일 링크/잘못된 해시, 별도 프로세스 잠금, NO-GO 확인. 테스트의 승인 파일은 임시 합성 fixture뿐.
## 실제 WSL 합성 시험
Ubuntu-24.04 / Linux 6.6.87.1-microsoft-standard-WSL2 / cgroup2fs / systemd. 기존 배포판 설정은 변경하지 않음. 테스트 스크립트를 root 소유 임시 /var/tmp 디렉터리에 복사하고 해시 대조 후 실행, 종료 후 임시 디렉터리 제거.
- scripts/wsl-containment-review-probe.py SHA256 322ba126c3b8aa2ff6587e3baaaba3312515bd9efde6006458ad4d6aca717e3f, exit 0. 실제 별도 nobody relay / guinyoon-v1 worker UID, SO_PEERCRED, relay 합성 프로필 읽기 거부, 양쪽 NoNewPrivs=1 및 CapInh/Prm/Eff/Bnd/Amb=0, PID1 및 host PID 비가시성, IPC 분리, private mount에 /mnt /run /tmp tmpfs, /mnt/c 및 /run/WSL 비가시성, 합성 Unix 소켓 canary 성공. 이 결과는 시험 프로세스에 한정. 실제 provider, 전체 FS, Windows interop 실행, 호스트 소켓 전체 차단은 미검증. nobody는 fixture UID이며 실제 relay 전용 계정 아님.
- scripts/wsl-cgroup-review-fixture.py SHA256 2ff23de5fe8afb59db4a9a4fce5590f37d7474858c2065181a3ad0f8b2fd96c9, exit 0. systemd-run transient unit, KillMode=control-group, RuntimeMaxSec=3s, TimeoutStopSec=2s, User=nobody, PrivateNetwork, NoNewPrivileges, empty CapabilityBoundingSet. 정상 부모 종료 및 시간 초과 모두 setsid 하위 프로세스가 더 이상 live하지 않음을 PID/start time/state로 확인. 좀비는 live로 보지 않음. 실제 Codex/relay 전체 실행 그룹에 적용하거나 wrapper 강제 종료·WSL 재시작 시나리오를 검증한 것은 아님.
## 현재 설치본 관측 (읽기 전용)
- /opt/guinyoon-v1/pilot-network-candidate.py SHA256 4d9bd602df0840c642075c574c39b631233164f1e64c7a4b2def18dbe540feef (기존 검수 대상과 일치).
- /opt/guinyoon-v1/runtime/vendor/x86_64-unknown-linux-musl/bin/codex SHA256 ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d (관측값, 독립 배포원 대조 미완료).
- /opt/guinyoon-v1/work/pilot-schema.json SHA256 2f7c2f9d71eb63bf9511fcbb50fe826841257d00fbe1c04635bb352d8a216b2d (기존 스키마).
- /opt/guinyoon-v1/profile/config.toml SHA256 7e90424607b876844394f9b1f349ef2742eab2b3def24605a8dd19477f946566.
- /opt, 회사 runtime 및 vendor/bin 상위 디렉터리 0755 root:root, wrapper와 codex 0555 root:root, schema 0444 root:root, config 0440 root:989, profile 1770 root:989. 파일 링크 수 1. profile 그룹 쓰기 가능 경계는 추가 검토 필요. 전체 런타임의 서명 및 파일 교체 방지 검증 아님.
- /opt/guinyoon-v1/pilot-release.json 없음 (test -e exit 1).
## 항목별 남은 판정
P0 UID/PID/IPC/capabilities/경로 차단: 실제 합성 시험 통과, provider 통합 전. P0 cgroup: 정상/timeout 합성 시험 통과, provider 통합 전. P0 WSL interop: 경로 비가시성 관측, Windows 실행 차단 및 전용 distro 정책은 미검증. P0 네트워크: 암호화 터널 내 HTTP 목적지/경로는 검증되지 않음. TLS 검증 약화 금지. P0 도구: 기존 17 feature 관측은 전체 실제 도구 inventory가 아님. P0 비용: 자동 충전 OFF는 사용자 진술; 독립적인 계정 설정 확인 또는 서버측 강제 차단 미확인. OpenAI 공식 도움말 https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-personal-plans 에 따르면 포함 한도 소진 후 보유 credits가 자동 사용될 수 있으며 automatic reload는 신규 구매를 제어한다. 계정에서 확인해야 하며 로컬 boolean은 결제 보증이 아니다.
P1 승인 경쟁: 합성 함수 테스트 통과, 실행과의 원자적 연계는 미완료. P1 provider 내부 재시도: 미확인. P1 무결성: 설치본 해시/메타데이터 관측, 바이너리 출처 독립 대조 및 실행 시 고정 검증 미완료. P2 스키마/오프라인 테스트: 강화, 공급자 호환성 미확인.
결론: NO-GO 유지. 새 branch는 독립 검수/병합 전이며 실제 호출에 사용할 수 없다. 다음 수정은 합성 시험의 격리·cgroup을 실제 preflight 전용 실행 경로에 통합하고, 네트워크 및 도구 계약과 비용 정책의 남은 증거를 확보하는 것. 기존 설치본/개인 프로젝트/운영 DB 변경 없음.
