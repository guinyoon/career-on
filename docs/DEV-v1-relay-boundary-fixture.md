# DEV-v1: Offline relay boundary and cleanup fixture
Baseline cda4d9f. NO-GO unchanged. New standalone synthetic fixture, not installed into the production launcher.

## Controls
Dedicated existing guinyoon-v1-relay UID; NoNewPrivileges, zero capabilities, ProtectSystem=strict, ProtectHome, PrivateTmp, PrivateDevices, explicit InaccessiblePaths, PrivateNetwork and AF_UNIX-only address family. The positive controls establish that the same UID can read the synthetic hidden canary and write the synthetic public file outside the service; inside it the public read succeeds and both restricted operations fail. Real credential content is not read. No Windows executable is launched.

## Actual WSL result
Command: wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-relay-boundary-fixture.py
First run failed: the normal-mode detached child ignored SIGTERM, causing systemd to report timeout instead of success. Corrected the mode-specific child behavior and verified systemd result strings rather than treating arbitrary nonzero exits as success.
Second run exit 0 (7.98s): normal success/0, failure exit-code/17, timeout timeout/1. All three verified UID, zero capabilities/NNP, synthetic read/write denial, protected path non-readability and offline AF_INET socket denial. Detached child PID and start time checked after service exit; absent, replaced or zombie counts as no longer live, not necessarily reaped. Timeout child deliberately ignores SIGTERM. Temporary fixtures and transient units only.

## Limitations
AF_UNIX-only and PrivateNetwork are for offline testing and cannot directly implement the live outbound relay. Selected paths are inaccessible, not proof of complete filesystem allowlisting. Windows interop is not proven blocked by path checks alone. No real provider relay, authenticated HTTP routing, effective tools, billing, integrated worker/relay failure or release approval tested. All seven readiness gates remain unresolved. No model called, no spending, no live launcher or data changes. Independent review remains required.

## Rollback
Revert feature commit or remove standalone fixture. No persistent service installed.
