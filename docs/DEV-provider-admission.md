# Provider admission pilot (dependent on DEV-04)

Branch feat/provider-admission starts from 90e9351 on feat/dev04-staff-review; this is a stacked local feature branch, not a merge of the predecessor into main.

- Provider catalog exposes synthetic, Codex, Claude, OpenCode and Orca. All live providers remain blocked; no paid budget.
- The synthetic worker client must reserve a slot before execution. Reservations are atomic, bound to the authorized run generation and the worker lease, counted per workspace and KST date, and limited to 10 synthetic attempts/day (a chosen pilot limit, not a vendor quota).
- Duplicate reservation rejected. Finish settles reservation; lease expiry after reservation or explicit retry with reservation blocks unknown instead of automatically repeating it.
- Only the existing synthetic internal packet is accepted by this adapter. Existing legacy queue APIs still handle internal non-provider drafts; this is not an enforcement boundary for arbitrary external executables.
- Tests: npm test 43/43, including provider blocking, duplicate reservation, expiry, retry, limit and original worker subprocess integration.
- No provider call, vendor quota retrieval, real OS sandbox, provider authorization, real staff activation, production DB migration, remote push or merge performed. Next: provider-specific permission and quota evidence, isolation, cancellation/heartbeat and independent review before actual execution.
- Git and internal work routing recorded in docs/work-routing-policy.md. No repositories or contest branches created without actual need.
- Rollback baseline 90e9351; only additive schema. Unknown reservations require reconciliation; no reset or automatic retry.
