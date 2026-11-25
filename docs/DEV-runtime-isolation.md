# Runtime isolation pilot — stacked feature branch

Branch feat/runtime-isolation starts at bf99945 (feat/provider-admission); predecessor remains unmerged.

## Implemented
- Fixed adapter catalog: synthetic offline execution only; Codex, Claude Code, OpenCode and Orca descriptors remain disabled. No generic shell execution or provider credential transmission.
- Dedicated synthetic claim endpoint excludes unrelated tasks. Reservations and task grants remain required. Worker heartbeat defaults to 10s and execution deadline to 35s; adapter receives AbortSignal. Timeout or uncertain outcome is blocked, never automatically retried after reservation. Lease loss requires reconciliation.
- Docker subprocess uses the pinned local official Node 22 image, --pull never, no network, read-only root filesystem, no mounts, non-root user, no capabilities, no-new-privileges, 32 PIDs, 128 MiB memory and 0.5 CPU. Node permission mode denies filesystem/child-process access. Fixed payload receives only the synthetic task fields via stdin, not worker credentials. Output and subprocess execution are bounded; best-effort cleanup targets only the unique pilot container.
- Pulled official docker.io/library/node:22-bookworm-slim for the pilot; local immutable ID and reported digest sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb. This is a pinned observed image, not a signed provenance or supply-chain audit.

## Verification
- Windows Node v22.23.2, Docker Linux engine 29.8.0. Ran npm test with GUINYOON_DOCKER_TEST=1: 47/47 passed, no skipped tests.
- Actual container execution demonstrated non-root identity, denied filesystem read/write, denied child process, unreachable reserved TEST-NET address and absence of secret-like environment keys. Full temporary DB/HTTP pipeline: claim, reserve, container execution, capture, independent test principals review and accept.
- Normal npm test skips Docker-specific integration unless opted in. No external model inference, actual provider quota, real employee activation, actual contest work, operational DB or remote repository modified. This sandbox is for fixed offline synthetic code, not arbitrary untrusted workloads. A separate authenticated network-enabled provider design, quota authorization and independent review are still required.

## Rollback
- bf99945 is the rollback baseline. No schema additions in this slice. Remove only pilot containers if needed; do not touch other projects or shared Docker images.
