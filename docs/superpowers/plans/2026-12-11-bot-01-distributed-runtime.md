# BOT-01 distributed runtime implementation plan

## Objective

Support the intended two-server deployment: Iseol and GUINYOON keep separate Discord identities and GPT profiles while a durable coordinator routes bounded work by role. No role worker opens an inbound socket. The coordinator remains loopback-bound unless an owner later configures an authenticated TLS reverse proxy.

## Safety boundaries

- Coordinator and worker runtimes remain opt-in and default off.
- Never put Discord/GPT/Codex credentials into a queued task or result.
- Tasks are role-bound, version-bound, idempotent, size-limited, and expire.
- A worker can claim only its own role; completion requires the current fenced lease.
- Discord sends, provider inference, command registration, server changes, and GitHub writes remain outside local implementation verification.

## Ordered tasks

1. [x] Add a SQLite role task ledger with role isolation, TTL, idempotent enqueue, lease fencing, and terminal/uncertain states. Automated tests remain to be added/run when requested.
2. [x] Add a bounded authenticated coordinator HTTP handler. It creates no listener and is injected into the existing HTTP host.
3. [x] Add an outbound HTTPS-only role worker client with polling, cancellation monitoring, and lease renewal. Automated fake-transport tests remain.
4. [x] Add role-local GPT handlers and route project workflow research/planning/review through the appropriate server. Development/review tasks are GUINYOON-only, workspace allowlisted, plan-digest/version bound, and dispatched through the existing Codex job service.
5. [x] Document coordinator/worker env contracts and split-server setup without live secrets or enabling a host.
6. [ ] Run synthetic end-to-end tests plus the package suite, typecheck/build, feature-list checks, diff checks, independent review, and local commit. Typecheck/build/feature-list/diff checks passed; tests and independent review are still pending.

## Review gates

Before any live use, configure approved TLS URL and separate role tokens on the coordinator and each server, then explicitly approve Discord registration, profile inference, Codex execution, and server activation. Validate restart recovery, duplicate polling, stale approvals, and uncertain Discord sends on real devices.
