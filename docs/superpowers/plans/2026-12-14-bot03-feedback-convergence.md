# BOT-03 Feedback Convergence Plan

> **Execution:** Inline in the isolated worktree. No subagents.

**Goal:** One contest-planning button run reaches two final evaluated plans and waits for the founder without an arbitrary revision-count limit.

**Architecture:** Keep research, independent drafts, cross-review, revision, and final evaluation. Split review output into required revisions, optional notes, and blockers. Only required revisions, blockers, or deterministic artifact gaps return to revision; optional notes remain visible in the final document. Existing persisted sessions must resume safely.

**Tech Stack:** TypeScript, Zod, Node test runner, existing Discord workflow and SQLite persistence.

**Spec:** `docs/program/lanes/CODEX.md` §8 BOT-03 and founder decisions recorded there.

## Global Constraints

- No fixed three-round cap or replacement arbitrary cap.
- Scorecards remain at baseline and final evaluation only; minimum remains 50/100.
- Unsupported claims, missing mandatory contest fields, safety/legal blockers, and missing verified rubric cannot pass.
- Submission, external publication, real development, and workflow database edits are out of scope.
- Existing persisted workflow data remains readable and resumable.

## Review Focus

- Reviewers label a genuine must-fix as optional: must keep final quality gates fail-closed.
- Reviewers produce only optional advice: must reach final evaluation and retain advice in the plan.
- Legacy feedback in an in-progress session: must be treated as required once, not silently discarded.
- Malformed/legacy review JSON: must repair or fail safely without looping.
- Both roles must independently complete and appear in the founder approval artifact.

## Tasks

### Task 1: Review contract and final gate

**Files:** `apps/discord/src/services/project-workflow-planning.ts`, `apps/discord/src/services/project-workflow.ts`, `apps/discord/tests/project-workflow-planning.test.ts`.

- [x] Add failing tests showing optional notes do not trigger another revision, required revisions do, blockers remain fail-closed, and legacy sessions map prior feedback to required revisions.
- [x] Run the focused planning test and verify the new expectations fail before implementation.
- [x] Add a compatible structured review contract and persist/migrate required revisions and optional notes.
- [x] Use only required revisions, blockers, and deterministic gaps to select `revise`; preserve optional notes in both final plans.
- [x] Run focused tests and build. Full Discord tests pass 533/533. Typecheck is included in `npm run build`. Feature-list validation and diff check remain before commit.
- [ ] Commit the verified implementation.

### Task 2: Review, merge, and deploy

- [ ] Review complete diff, run all checks on the final commit, and push branch/PR.
- [ ] Wait for CI and independent review; fix material findings test-first.
- [ ] Merge to develop and deploy the exact merge to the Iseol server with its existing data/config preserved.
- [ ] Restart only the application process as needed; do not alter workflow rows or role-task rows.
- [ ] Verify the current workflow resumes from persisted state, reaches final evaluation, posts both plans, and is awaiting founder decision. Confirm no development/submission stage began.
- [ ] Record evidence and remaining gaps in the program handover.
