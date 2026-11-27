# DEV-v1: Integrated offline relay/worker isolation
Baseline 77d959c. NO-GO remains unchanged.

## Scope
Standalone credential-free integrated fixture using the existing bundled bubblewrap, with separate host Linux UIDs for worker and relay, minimal mount namespace, read-only /usr and script inputs, private PID/IPC/UTS namespaces and an isolated network inherited from systemd. A shared Unix socket directory is the only intended IPC channel. The actual account-observation module is loaded only to exercise its SNI parser with synthetic TLS ClientHello data; no provider connection, native model invocation, or credential access occurs.

## Actual verification
Command: wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-integrated-relay-fixture.py
Initial runs failed because bundled bubblewrap requires a user namespace when --uid is supplied. Replaced that combination with a minimal privileged setup followed by setpriv inside the mount namespace, retaining distinct host UIDs and dropping capabilities and setting no_new_privs before fixture execution.
Final run: exit 0, 11.20 seconds. All four scenarios (normal, worker_failure, relay_failure, timeout) passed. Each observed seven service-cgroup processes; checked process start identities and verified an empty or removed cgroup after service exit. Unauthorized peer rejected, mismatching SNI rejected, valid synthetic hello accepted, both role boundary checks passed.

## Limits and release gates
This is not the live relay integration. The fixture has no outbound route, no real provider session, no account credentials, and no model tools. Selected host paths absent in the namespace, but /usr remains readable and executable; complete Windows interop denial is not established. cgroup cleanup is verified for the tested scenarios only. All seven readiness gates remain unresolved. No production configuration, installed launcher, billing settings or live data changed. No model called; no spending; no execution authorized.

## Rollback
Revert this commit or remove the standalone fixture. No persistent service installed.
