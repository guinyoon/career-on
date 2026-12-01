# V1 operation persistence and automatic dependency reconciliation

Date: 2026-11-30
Scope: local V1 rehearsal, deterministic management and planning only.

## Implemented
- One active founder-portal host per staging workspace, guarded by an OS-backed SQLite write lock in a separate local journal directory. It is acquired before revoking prior command principals.
- Atomic bounded journal: last 200 events on disk; last 20 in the authenticated operation status. Records start, cycle start, reported stage, cycle completion, stop and previous host interruption. Credentials, raw output and result bodies are not included.
- A reopened journal records a prior running host as interrupted. It does not resume execution or replay an unknown outcome. A new explicit founder Start is required.
- Journal write failure stops the controller; no subsequent cycle starts until a fresh portal process can initialize the journal. Already committed domain work is not rolled back by a journal error.
- Autonomous opportunity project, tasks, work history and outbox are written in a single transaction. Recheck founder priority, WIP and duplicate candidate inside the transaction; preserve dependency metadata when notes are long.
- Research planning records are admitted in V1 workspaces so subsequent management cycles do not reject their own outputs. The execution eligibility policy is unchanged; business/V2 and model calls remain blocked.
- Each authorized operation cycle scans up to 20 ready special-instruction orders. Only completed predecessors and original dependency blockers can release a task. Manual blockers, held projects, missing reviews and workspace boundaries remain enforced. This is not a grant, execution or approval.
- Fix incorrect queued-count display in the operation progress message.

## Tests
- Journal history, duplicate host lock, interruption classification, fail-closed write failure.
- Atomic rollback with an injected SQLite trigger failure.
- Second management cycle after automatic research creation.
- Dependency scanner: pending review, independent approval, manual blockers, wrong workspace, no task grants or runs.
- Concentrated regression: 34/34 passed. Existing role order assertion was corrected to use the stored dependency plan instead of incidental UUID ordering.

## Boundaries and remaining work
- No production staging service started or live model invoked. No DB schema migration, credential rotation, automatic boot, paid work or external submission.
- The journal is a bounded operational history, not a complete tamper-proof audit log or a power-loss certified storage system.
- A running portal must be restarted to load these code changes. Hidden PowerShell launcher and physical suspend/resume remain separately unverified.
- Employee activation and real provider execution still require independent qualification and release gates.
- Existing V1 prohibition on business/V2 project kinds remains; their planning and execution lifecycle requires a separate decision.
- Synchronous work already in progress cannot be interrupted mid-call. Unknown outcomes remain subject to the existing reconciliation gate.
