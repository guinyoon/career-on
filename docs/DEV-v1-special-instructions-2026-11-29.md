# GUINYOON special instruction command desk — 2026-11-29

## Implemented local feature

Primary route: http://127.0.0.1:5190 (authenticated founder portal, Special Instruction section)  
Portal API: `POST /api/portal/instructions`, `GET /api/portal/instructions`, `GET /api/portal/instructions/:id`, `GET /api/portal/instructions/:id/audit`  
Development-only route: http://127.0.0.1:5186/command (separate `.enterprise-data` workspace; do not use for the V1 rehearsal queue)  
Schema: V12. The main `.enterprise-data` DB was migrated V11→V12; the portal's `.enterprise-staging/db/enterprise.sqlite` was separately migrated V9→V12 after a verified snapshot.

The founder can submit one natural-language instruction and paste up to ten HTTPS links in the same text box. The service preserves the original text, extracts and canonicalizes links, classifies the request using deterministic rules, creates a work-order number, creates or links a project, and generates a role-slot-based task plan.

Supported deterministic request classes:
- Contest / hackathon / promptathon: official notice, eligibility and deadline checks, organizer and evaluation research, strategy, deliverable production plan (including video/presentation when the official notice requires it), schedule and independent review.
- Development: requirements, architecture, implementation, testing and security review.
- Research: primary-source research, comparison and fact-checking, independent review.
- Business: market/problem research, concept and business model, roadmap and review.
- Internal: scope, administration and completion review.

## Safety and correctness behavior

- HTTPS only; URLs with credentials, non-HTTPS links, more than ten links and malformed input are rejected.
- The request key is idempotent. Reuse with identical content returns the same work order; changed content conflicts.
- If the primary URL is already registered as a project source, the request is linked to that project in `duplicate_review`; no duplicate project/tasks are created.
- New projects are created in `intake`, not activated. Tasks are created with no invented deadline.
- Role slots are selected from the official 163-position roster. An actual employee is shown only when the existing qualification and current task-grant checks return a valid assignee. The service never creates employees, task grants, provider connections or approvals.
- The project plan stores proposed task dependencies; it does not silently approve or activate a dependency plan.
- External submissions, organizer contact, email, publishing, payment, contracts and permission elevation remain founder-approval actions.
- No source URL is fetched by the intake endpoint. Source retrieval must use the separately reviewed research pipeline and its safe-source admission.
- No model is called, no provider credentials are used, no task is executed, and additional spend remains 0 KRW. This is a command intake and deterministic work decomposition slice, not yet full autonomous AI execution.

## Verification

Dedicated tests cover contest link intake, role-slot plan generation, idempotency, duplicate source handling, HTTPS validation, workspace isolation, permission checks, audit history, the development HTTP command desk and the admin-authenticated founder portal endpoints.

The schema migration from V11 to V12 is explicit and additive. `scripts/migrate-enterprise-data-v12.mjs --apply` creates a verified online snapshot, checks the exact V11 baseline and four expected schema objects, preserves existing row counts, verifies SQLite integrity and foreign keys, and confirms that no instructions or audit rows are created by migration.

## Remaining work toward full automation

1. Official source capture and attachment parsing for founder-supplied links, using allowlisted and SSRF-safe research workers.
2. LLM-backed intent extraction and plan refinement after provider isolation, billing, tool inventory and independent review gates pass.
3. Eligible AI employee selection and actual assignment only when identity, training, provider connection and task grant are all valid.
4. Automatic project/department channels, handoffs, dependency approval, execution, artifact collection, independent review, rework and final report.
5. Calendar milestones from official evidence; uncertain dates remain tentative and unconfirmed.

The official founder portal now hosts this intake service using a short-lived internal work principal that is never sent to the browser; the HTTP API remains protected by the separate admin secret. The official portal writes into V1 rehearsal staging, where 10 existing open tasks currently block autonomous task promotion. The development `/command` route still writes into `.enterprise-data` and is intentionally separate. The current release remains local-only. Intake does not fetch founder URLs, call a model, execute tasks or clear any production release gate.
