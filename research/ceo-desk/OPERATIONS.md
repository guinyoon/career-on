# CEO Desk research operations — 2026-12-01

## Execution boundary
This is a local, research-only console. It does not start model providers, apply product changes, grant credentials, modify the production DB, submit entries, spend money or install a scheduler. The actual product's security and independent human qualification gates are unchanged. A draft packet is not an assignment to a qualified employee.

## Entry points
- node research/ceo-desk/desk.mjs status
- node research/ceo-desk/desk.mjs triage
- node research/ceo-desk/operate.mjs batch
- node research/ceo-desk/operate.mjs verify
- node research/ceo-desk/operate.mjs history

The remaining commands accept a single JSON object through argv. For example, in PowerShell 7: `node research/ceo-desk/operate.mjs batch '{"limit":4}'`. The ChatGPT operator can invoke them directly; manual use is optional.

## Workflow
1. Read portfolio, work, workflow and source references. Fail closed on desk validation failure.
2. Generate at most 10 parallel research drafts (default 4), one per project in each batch. Select root work based on deadline lane and dependency unlock. Unverified deadline permits only rules work; blocked roots are reported, not bypassed.
3. The intake command decomposes an explicitly categorized special instruction into draft steps. Text is never interpreted as a shell command. Category selection is the operator's responsibility; no autonomous language-model classification is claimed.
4. Each work packet states the research objective, deliverable, evidence, role, dependencies, acceptance criteria and zero-cost boundary.
5. Result check binds structured findings to a draft packet and task digest. It does not establish truth, verify a source, perform an independent review or promote any gate.
6. Record explicit research hold/reject/replan/note decisions in a separate local journal; identical request IDs are idempotent, conflicting reuse is rejected. No task or portfolio transition is applied.
7. Review findings, resolve uncertainty and preserve human approval boundaries.

## Parallel safety and recovery
- No concurrent writes to the same project in a batch. A batch is a proposal, not a lease or live queue; repeated batches can produce the same draft. A live dispatcher requires separate authorization and transactional claims.
- The research journal uses an exclusive lock, temporary file, flush and rename. Lock collision fails closed. Do not delete a stale lock until the owner and journal state are checked. It is a locally hash-linked history, not signed or independently anchored evidence; truncation or complete replacement is not independently detectable.
- Never store secrets, credentials, personal data or unpublished participant materials in research decisions or prompts.
- This console is not a substitute for the existing product employee authorization, independent reviewer, approved provider adapter or operating security review.

## Remaining release blockers
G0/G1 and independent security review, actual eight-employee competence checks, distinct reviewer/approver activation, real authorized GPT handoff, real contest workflow, recovery drill. No live authorization is inferred from tests.

## Tests
Run all CEO Desk tests recursively. The product suite uses npm run verify. Synthetic fixtures are not real employee competence or independent security certification.

## Targeted role pilot (2026-12-01)
- `handoff-cli.mjs prepare` now supports an explicit `taskId` in its JSON options. The planner still requires an eligible unresolved root and applicable deadline lane. It refuses missing or mismatched tasks, blocked prerequisites and concurrent prepared work for the same project (checked inside SQLite transaction).
- CP06-R0 was manually performed by the current GPT conversation against the official competition notice and organizer announcement. Seven findings were received into the research queue; the separate reviewer checklist is `artifacts/CP06-R0-independent-review-2026-12-01.md`. This is a candidate work sample, not a qualified employee execution or independent sign-off.
- Local Qwen preflight was blocked by unknown CPU temperature and insufficient resource capacity. No inference, account activation, paid call, or production DB change was made.
