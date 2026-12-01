# ADR-011: Background founder portal independent of browser visibility

Status: accepted for isolated V1 rehearsal only
Date: 2026-11-30
Supersedes: ADR-002 browser-heartbeat and pagehide-stop requirements only in explicit background portal mode. Explicit founder Start/Stop and all execution safety gates remain.
Related: ADR-009 local-first enterprise runtime boundary; ADR-010 employee provider routing.

## Decision

The founder portal may be launched as a hidden local Windows process using \`npm run company:portal:background\`. It is a control plane, not the company runtime's visible workspace. The founder must still authenticate in the browser and explicitly press Start before any operation cycle begins.

Once started in background mode:
- The local portal process owns the operation loop and continues when the browser tab closes, the browser logs out, or the founder is not watching.
- The browser is a read/control client. Logout and pagehide clear browser credentials and viewing state but do not send Stop.
- The explicit Stop button still stops the operation. The background status and stop commands are also available through the DPAPI-backed PowerShell wrapper.
- A maximum eight-hour operation session remains.
- Windows unbiased interrupt-time comparison remains mandatory. A sleep/hibernation gap, clock rollback, stale/unavailable awake-clock sample, or excessive event-loop gap stops the operation; missed cycles are not replayed.
- The hidden portal process is started only by an explicit command. It does not install a logon trigger, run at Windows boot, wake the machine, or auto-start company operation.
- The operation continues to use the existing isolated V1 staging workspace and existing deterministic operation session.

## Hard boundaries

This decision changes visibility/liveness only. It does not authorize autonomous AI, model inference, provider account use, paid calls, external contact, contest submission, payment, production deployment, hiring, qualification, task grants, or approvals. The existing release gates and independent review requirements remain unchanged. The current V1 rehearsal still has no active qualified employees or worker grants, so the background process must not be described as an AI workforce executing real projects.

## Commands

- \`npm run company:portal:background\`: start hidden portal host; operation remains stopped until browser Start.
- \`npm run company:portal:background:status\`: inspect current operation status.
- \`npm run company:portal:background:stop\`: authenticated graceful portal shutdown.
- \`npm run company:portal\`: retain foreground mode with browser-heartbeat fail-closed behavior.

## Verification

- Unit tests prove background operation ignores founder-browser heartbeat loss while preserving the Windows awake-clock gap and maximum-session checks.
- Foreground operation retains the existing heartbeat-loss behavior.
- Portal shutdown is admin-authenticated, same-origin, bounded, and stops the operation before closing the local server.
- Browser logout no longer sends an explicit Stop request. Foreground mode still stops after its heartbeat lease expires.
- The PowerShell hidden-host wrapper passes syntax and DPAPI credential preflight, but it has not been launched against the user's `.enterprise-staging` workspace in this change.
