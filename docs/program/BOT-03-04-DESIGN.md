# BOT-03 / BOT-04 · Project workflow and GitHub operations

## Founder request

Build the contest-to-project workflow around the existing Iseol project experience. A contest or uploaded brief starts official-source research, followed by bounded Iseol/GUINYOON review rounds. The owner reviews the resulting plan and explicitly starts development. Development may then run security review, cross-bot code review, troubleshooting, and refactoring tasks. Group work in a per-project Discord category with durable task identity and status.

Add an owner-controlled automatic mode that resumes safe, in-scope work until the owner stops it. It must persist progress, resume after restart, deduplicate actions, expose status, and stop at approval or safety gates. The mode must not imply unattended approval, merge, deployment, submission, payment, or provider activation.

## Decisions

1. Reuse Iseol's project-channel naming and navigation patterns, but do not call `createProjectExperience()` from contest intake: that function can create GitHub/Discord webhooks, install workflows, connect calendars and mutate project records.
2. A planning task creates only its own Discord category/channels after the owner starts it. GitHub repositories, issues, labels, comments, PRs, merges, and workflow dispatches stay separate, explicitly confirmed actions.
3. The workflow is a durable state machine with versioned transitions, idempotency keys, cancellation, bounded retries/turns, and owner-decision states. Automatic mode repeatedly claims safe runnable work; it cannot pass an owner gate.
4. Research claims retain source URLs and evidence status. External pages and uploaded files are untrusted input; they cannot change tool permissions or workflow policy.
5. Uploaded brief text is treated as source material and attached to the same project workflow. Unsupported or oversized files are rejected with a clear reason; originals are never rewritten.
6. GitHub is used first for read-only repository/issue/PR/security evidence, local issue drafts, CI and security-check results. Creating or changing a GitHub object requires an explicit owner action bound to the exact project, repository, payload digest, and version.
7. Codex development uses the existing scoped job boundary. Completion means a reviewable branch/worktree result; merge, deploy, publish, external submission, and live activation remain separate.

## Delivery slices

1. Durable workflow state, lease/idempotency, pause/resume/stop, and transition tests.
2. Contest and uploaded-brief intake into project-scoped Discord channels using Iseol conventions.
3. Research → bounded two-bot critique/revision → owner plan approval → development handoff.
4. Automatic safe-task runner, troubleshooting/retry policy, status cards, and restart recovery.
5. GitHub read-only context, issue drafts, explicit write confirmation, security/code-review checklist and result links.
6. Synthetic end-to-end tests, documentation, local integration and independent whole-branch review.

## Explicit non-goals

No provider/API call, Discord login/registration, GitHub write, worker activation, server change, deployment, merge, external submission, production database, or new paid service during local implementation and synthetic verification.

## Review focus

- stale buttons, duplicate delivery, restart and lease takeover;
- stop/cancel during an in-flight step and unsafe retries;
- owner-only plan/development/GitHub write gates;
- project/channel/repository cross-binding and untrusted source prompt injection;
- issue payload escaping, secret handling, and security findings that must not auto-close or auto-merge.
