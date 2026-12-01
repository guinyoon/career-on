# ADR-002: Founder-controlled manual operation

Status: founder portal remains implemented as manual control; the blanket manual-only restriction for deterministic internal cycles is superseded by ADR-007 (2026-11-29). No unattended AI or production operation.
Date: 2026-11-28

## Context

The founder requested that company work not continue unattended while the founder is asleep or the computer is suspended. The previous Windows scheduled tasks conflicted with that operating preference. Their disabled state is intentional, not an unexplained runtime failure.

## Options considered

1. Always-on scheduled management and resource-watch tasks.
2. A local founder portal with explicit Start and Stop, a bounded session, Windows unbiased interrupt-time comparison, a five-second authenticated founder-browser lease, and manual restart after any detected gap.
3. Direct OS power-event subscriptions and conditional scheduling, which remain outside the current implementation.

## Decision

Use option 2 for the current V1 rehearsal. The founder starts and stops operation explicitly from the local loopback portal. Management cycles are spaced five minutes apart and sessions expire after eight hours. The portal compares wall-clock elapsed time with kernel32 QueryUnbiasedInterruptTime, which excludes sleep/hibernation; a divergence greater than 750ms, event-loop gap greater than five seconds, founder-browser heartbeat gap greater than five seconds, clock rollback, or missing/stale helper sample stops the session without catch-up. Logout/pagehide sends a best-effort Stop. The real Windows API helper and simulated gap logic are tested; a physical suspend/resume cycle was not forced.

Keep GUINYOON-V1-CompanyManagement and GUINYOON-V1-ResourceWatch disabled. Do not re-enable them as part of routine maintenance. The management task is a staging-only deterministic cycle; it does not call a model, spend money or submit contests. The resource watcher only observes host resources and writes a local status snapshot; it does not tune or delete resources. It still performs background work and is therefore covered by the manual-only decision.

## Consequences

- No company work is expected while the founder has not explicitly started a session.
- Missed scheduled cycles are not replayed automatically.
- The founder must inspect status and explicitly restart after any sleep/clock/heartbeat stop.
- Closing a browser or logging out sends Stop; if the request is lost, the five-second authenticated browser lease expires and stops the session.
- The current local portal and company web remain separate listeners. This ADR does not claim a public deployment or OS-level suspend guarantee.

## Evidence and verification

- docs/DEV-v1-founder-portal.md records the manual-operation requirement and prior task disablement.
- src/manual-company-portal.mjs enforces explicit start/stop, a five-minute interval, an eight-hour session limit, unbiased-awake-time comparison and the authenticated founder heartbeat lease. scripts/v1-awake-clock.ps1 samples QueryUnbiasedInterruptTime.
- test/manual-company-portal.test.mjs tests manual start/stop, sleep-gap stop, founder-heartbeat loss, session expiry and no catch-up with synthetic clocks. test/windows-awake-clock.test.mjs exercises the actual Windows API helper; test/manual-company-portal.browser.test.mjs verifies logout stops a synthetic running operation.
- Read-only Task Scheduler inspection on 2026-11-28 confirmed both tasks have Enabled=false. The management task's last result was 0x00000000; the resource watcher last result was 0xC000013A (process interrupted/terminated). The Task Scheduler Operational event log was disabled, so the exact actor/time of the disable action is unavailable.

## Rollback

Do not silently enable background tasks. A future change requires a new founder decision, a documented sleep/power policy, verified OS event handling, revised task definitions, and tests showing that no work is performed during a prohibited period.
