# DEV-04 continuation — final decisions and worker transport pilot

## Implemented
- Artifact capture binds the run generation to the recorded task grant and exact project version. Missing or stale execution authorization blocks capture/review/decision. Historical artifacts lacking context are not silently promoted.
- Final internal decision requires work:approve and a principal distinct from the reviewer and all execution authors. Acceptance requires all mandatory review criteria PASS and an active reviewer. The artifact digest and task/project versions must match.
- Final decision and task state/version/history/outbox update are atomic; rework creates a new executable task revision requiring a fresh grant. Identical final decision replay is idempotent; changes to a recorded decision are rejected. A queued task cannot bypass artifact approval through the legacy manual review endpoint.
- Local worker transport allows only loopback HTTP and the claim/heartbeat/finish endpoints. Worker receives a packet without database access via the API. Invalid adapter outputs or adapter exceptions result in blocked_unknown rather than a claimed success. No automatic retry on the client.
- Synthetic worker subprocess receives credentials through stdin, without command-line secrets. It accepts only the synthetic internal packet and performs a deterministic transport check, not research or AI inference. The test uses an ephemeral server and temporary enterprise DB.

## Verification
- Windows Node 22: npm test — 39 named tests, including 5 additional quality/approval tests and 3 worker tests; all passed.
- Tested exact version binding, digest mismatch, immutable/idempotent decisions, rework, revoked reviewer, legacy bypass, cross-workspace rejection, separate subprocess transport, failure handling and endpoint allowlist.
- Existing review tests now use actual task grants, not the queue-mechanics authorization stub. Test credentials, fixture artifacts and simulated assessment results are confined to temporary databases.

## Limits and next gate
- This is an internal approval decision, not founder authorization to submit, publish, spend money or call an external provider.
- No provider request, model evaluation, real employee activation, actual contest work, operating DB migration, browser UI change or external action. Separate OS-level sandbox, provider quota/authorization and independent review still required. A distinct principal is not proof of a distinct human/model identity.
- Worker client is a trusted adapter transport, not an OS sandbox. Long-running real adapters require bounded execution, heartbeat scheduling, cancellation, output validation and provider budget controls before enablement.
- Keep prior commit a074d05 as rollback reference. Only additive schema changes. Do not merge or deploy until reviewed.
