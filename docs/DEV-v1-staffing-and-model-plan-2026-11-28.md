# GUINYOON V1 — staffing, review evidence and model routing (2026-11-28)

Task: continue founder-authorized V1 system development; prioritize operational control plane over model connection.

## Implemented
- src/v1-staffing-plan.mjs: exact role matching, recorded active eligibility (academy/revalidation/dedicated identity), current task/project-version grant and expiry, project hold, grouped role vacancies, scoped review-capacity counts. Read-only projection; no new credentials, recruitment or assignments.
- src/release-attestation.mjs: canonical Ed25519 review payload; binds workspace, provider, artifact/environment/evidence SHA-256, request ID, reviewer, fixed scope and <=15-minute lifetime. Requires externally supplied trusted reviewer public-key fingerprint and exclusion list. Verifier returns NO-GO even for a valid signature. No trusted-key provisioning, proof of real reviewer independence, revocation registry, release consumption, or runtime authorization implemented.
- src/v1-model-plan.mjs: preserve GPT primary/Codex development; optional Claude cross-review planning using existing protocol contract; separate session IDs required. Qwen auxiliary only. No credentials, inference, automatic fallback or paid API. Session IDs are assertions, not proof of isolation.
- company-next-actions report now includes staffing and modelPlan. Existing execution gates remain unchanged.
- src/v1-founder-technical-view.mjs and scripts/v1-founder-portal.mjs expose the complete read-only staffing gap, assessor capacity, model plan and contest intake evidence list to the authenticated founder-only technical panel. The projection excludes credentials, personal account tokens and employee IDs; it exposes role-slot education progress, invalidated stages, next stage, vacancies and review capacity while preserving all NO-GO flags.
- docs/architecture/ADR-002-manual-operation.md records the founder's manual-only/no-work-while-asleep decision. docs/architecture/BLOG-002-fail-closed-ai-admission.md is an internal, unpublished technical article draft. ADR-003 records the evidence-layer refactor and BLOG-003 drafts its technical explanation. All are available through the authenticated architecture document index, alongside ADR, system-design and technical-blog templates and the V1 release-gate action plan.

## Observed staging (read-only)
- 8 candidate records, 8 unreviewed stage-1 development drafts generated from GPT-6.2 role prompts. These are not human submissions or live model sessions. Zero active assessor, task-grant approver, artifact reviewer and final-approval identities. Eight drafts without a scope-eligible independent assessor identity.
- D-R004 (contest eligibility role) missing for eight non-held intake tasks; one duplicate intake on hold; H-R002 candidate not active for one development intake.
- Management cycle is not recent. Windows task GUINYOON-V1-CompanyManagement observed Disabled, 332 missed runs, last result 0. Disabled intentionally under the founder's manual-operation/no-work-while-asleep policy in docs/DEV-v1-founder-portal.md; do not re-enable without a new decision. Read-only inspection confirmed CompanyManagement repeats every five minutes with a two-minute execution limit and last result 0; ResourceWatch last result 0xC000013A (interrupted). Task Scheduler Operational event logging is disabled, so the exact disable actor/time is unavailable. No scheduler configuration changed.
- Ten unresolved model release gates remain. A separate Claude Code CLI synthetic one-token smoke succeeded, and the Qwen 0.5B local synthetic smoke suite had previously completed; neither is a production company-provider connection or employee dispatch. A separate Claude structured-output probe reported total_cost_usd=0.025028, with Team billing coverage unverified, so no further Claude calls are authorized by this record. Codex had no model turn. No external submission occurred. The latest local resource sample has 1,806 MiB free RAM and unknown CPU temperature; both Qwen development profiles remain blocked.

## Verification
- node --test test/v1-model-plan.test.mjs test/v1-staffing-plan.test.mjs test/release-attestation.test.mjs test/company-next-actions.test.mjs test/model-routing-review.test.mjs: 6 passed.
- Baseline npm test before optional integrations: 307 total, 302 passed, 0 failed, 5 environment-dependent skips; exit 0.
- Added repeatable npm run verify and scripts/verify-all.ps1. The latter checks local browser, Python, FFmpeg and pinned Docker prerequisites without pulling images, then enables all synthetic integration gates.
- Optional environment-gated integration tests were enabled individually and then together through scripts/verify-all.ps1. Final result: 319 total, 319 passed, 0 failed, 0 skipped; all gates enabled, including real Windows QueryUnbiasedInterruptTime helper. Full evidence: docs/DEV-v1-verification-2026-11-28.md.
- WSL hardening fixtures: 11 passed.
- Architecture inventory: 145 source modules, 313 static import edges, no missing imports and zero static cycles after extracting academy-evidence.mjs and revalidation-evidence.mjs. This is a static scan, not a runtime proof.
- Portal authentication tests: 5/5; structured founder-view and XSS-safe text rendering: 2/2; idle-session lifecycle: 3/3. Actual Chrome founder/employee portal test passed.
- git diff --check: passed.
- Actual staging report read successfully using readV1CompanyNextActions. The separate immutable reviewer-packet exporter wrote 14 files under .enterprise-staging/reviewer-packets; the staging SQLite database was not mutated.

## Next / limitations
Separate authorized reviewer/key enrollment and one-use durable release consumption require independent design review. A signed receipt is not billing verification or model isolation. Model planning is a non-executing interface, not a Claude integration. Independently review actual staffing and scheduler before changing permissions or restarting automation. Existing unrelated uncommitted changes preserved; no push, merge, deployment or commit of mixed worktree. Rollback these new modules/tests and their two imports/report fields only.


## Department operating model - 2026-11-28

Added a deterministic generator and test-backed handbook for all 14 planned departments and 163 role slots. The charter defines each department's mission, expected outputs, proposed (unmeasured) KPIs, authority boundaries, collaborators and every role's exercise. The RACI-style matrix is explicitly a proposal, not an implemented permission grant. The staffing pack describes D-R004 and the independent assessor/approver onboarding process without creating synthetic human identities.

## Founder session safeguards - 2026-11-28

The Windows portal now requires a live QueryUnbiasedInterruptTime helper, compares wall-clock and unbiased-awake time (750ms divergence stop), and requires an authenticated founder browser heartbeat every five seconds. Logout/pagehide sends a best-effort Stop. Unit, actual Windows API helper and real Chrome tests cover these paths; no physical suspend/resume event was forced.

## Independent academy review packet - 2026-11-28

The eight development-generated stage-one drafts were exported to .enterprise-staging/reviewer-packets/stage1-2026-11-28-v2. The 14-file packet includes the exact eight candidate texts, rubric, blank reviewer worksheet, manifest and SHA-256 checksums. The exporter verifies source digests and omits employee/principal IDs and credentials. The independent verifier passed all 13 checksum entries. The packet remains written-draft review only; no human assessor has been enrolled and no live model session is authorized.
