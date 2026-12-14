# Contest automation reliability plan

## Goal
Make contest discovery failures visible, avoid overlapping polling, and make the existing project workflow easy to resume without treating separate drafts as a finished agreement.

## Steps
1. Persist per-feed collection success/error and expose it through `/contest status`; distinguish disabled/unconfigured Gmail intake without exposing credentials.
2. Guard portal polling against overlap and ensure startup/scheduled failures are caught and recorded.
3. Verify contest-plan button idempotency and workflow resume/approval behavior; correct defects only where current code/tests demonstrate them.
4. Run focused and repository verification; document live runtime limitations separately.

## Boundaries
No production restart, Discord posting, Gmail send, portal submission, or public posting. Keep existing uncommitted changes. Do not access `orca/harlequin`.
