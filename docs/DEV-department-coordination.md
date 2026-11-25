# Department coordination pilot (A/B/M/J and all department issue inboxes)

Branch feat/department-coordination starts at 1c1af9c (management-automation). Existing handbook authorization boundaries remain in force. Founder direction: everyday operations handled inside the organization; no routine founder involvement.

## Implemented
- Dedicated management:delegate principal may assign an existing open issue to an active qualified employee in its owning department for at most 24h. No task grants, broad tool scopes, transfers of authority, budget approval, external action, or self-assignment. Exact issue occurrence (first_at) binds the delegation; closure, reopening, expiry, revocation, inactive employee/issuer prevent further decisions.
- Dedicated worker can read only its assigned issues and record acknowledge/progress/escalate, with immutable evidence, actor and idempotency key. No self-certified resolution: existing management observation closes the issue. This is an issue coordination interface, not general-purpose delegated business approval.
- Handoffs carry only issue metadata to active designated B-R001 operations head or A-R001 CEO. Internal escalation after 24h stalled, and after a further 24h following a B handoff escalates to A if still open; one per level per occurrence. B-owned issues go directly to A after 24h. Timings are proposed pilot defaults, not emergency SLA. Manual escalation available through scoped issue decision. Acknowledgment never resolves underlying issue.
- Daily KST report is derived from persisted cycles/decisions and current open issues across A–N, with outstanding unacknowledged handoffs. CHI and autonomy rate remain null until required measured denominators exist. Founder alerts sent by this component are zero; no notification service.
- Endpoints: GET /api/coordination/inbox, POST /api/coordination/delegate, POST /api/coordination/decision, POST /api/coordination/handoff/ack, POST /api/coordination/delegation/:id/revoke, GET /api/management/report.
- The grantor and reviewer identities here are controlled test or designated service principals, not evidence of independent reasoning. Actual model integration, autonomous role-specific assignment, staffing and training, evidence-based internal approval, high severity incident policy and production service installation remain pending. No founder-reserved authority changed.

## Verification and rollback
- New tests verify scope isolation, same-department grant, exact issue epoch, duplicate decisions, issuer and grant revocation, metadata inbox and acknowledgment, automatic two-level escalation, actual-state resolution and reopening.
- No operational database migration, real employees, provider calls, founder notification, paid operation, remote push or merge. Rollback baseline 1c1af9c; additive coordination schema. Independent review still required.

- Full regression: GUINYOON_DOCKER_TEST=1 npm test, 66/66 passed, no skips. Four new tests including HTTP scope checks.
