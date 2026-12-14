# Contest outcome tracking implementation plan

## Goal

Close the post-application gap in the Discord contest calendar so the owner can record waiting/award/not-selected outcomes with public evidence while keeping results private to the registering owner.

## Steps

1. Add failing tests for default outcome, durable updates, evidence requirements, HTTPS validation, owner-scoped slash-command lookup, and private rendering.
2. Add a separate SQLite outcome table (no migration of existing application rows), strict input validation, and result retrieval.
3. Extend `/schedule` with owner-only result update/read fields. Keep shared calendar output unchanged and never claim a portal receipt was verified.
4. Run focused tests, Discord typecheck/build, and repository feature-list consistency checks; record evidence and remaining limitations.

## Boundaries

- No production Discord login, command registration, Gmail, contest portal or public post.
- A status update is a user report. An award/not-selected status requires a public evidence URL; URL presence is not independent verification.
- Existing application schedule records and owner identifiers are preserved.
