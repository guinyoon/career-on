# GUINYOON V1 — staffing and independent-review recruitment pack

Date: 2026-11-28
Status: internal draft. No person has been contacted, hired, enrolled, promoted or granted authority by this document.

## 1. Current staffing facts

Read-only staging snapshot for workspace v1-rehearsal:
- Planned organization: 14 departments, 163 role slots.
- Candidate records: 8.
- Stage-one education attempts: 8.
- Validated education reviews: 0.
- Qualified or active candidates: 0.
- Independent assessors: 0.
- Active task-grant approvers: 0.
- Active artifact reviewers: 0.
- Active final approvers: 0.
- D-R004 participant-eligibility role: vacant for 8 intake tasks.

The 163 role slots are planned capacity, not 163 employees. Target ranks are role design metadata, not achieved levels.

## 2. Priority recruitment: D-R004 participant eligibility analyst

### Role profile

| Field | Definition |
|---|---|
| Department | D — Contest Business Headquarters |
| Role slot | D-R004 |
| Role title | 참가 적격성 담당 |
| Alias | Gatekeeper |
| Target rank | L3 (target only) |
| Current demand | 8 intake tasks |
| Employment status | Vacant; no identity or grant provisioned |

### Mission

Determine whether the named applicant and proposed team meet the exact eligibility rules in the latest official competition documents. If a required fact is missing, ambiguous or contradictory, record HOLD rather than infer eligibility.

### Responsibilities

1. Retrieve the latest official notice, amendments, FAQ and original application form.
2. Record each source's URL, title, version or publication date, retrieval timestamp and relevant passage.
3. Check age, school/student status, graduation status, team size, region, organization type, prior-award restrictions and duplicate-submission restrictions where applicable.
4. Check AI-use rules, copyright and license requirements, attendance, presentation and in-person obligations.
5. Check required forms, signatures, file formats, page limits, naming rules, upload channel and local deadline timezone.
6. Compare contradictory source statements and record which official source controls; unresolved conflicts remain HOLD.
7. Separate applicant-provided facts from official competition rules and independently verified facts.
8. Produce a per-condition eligibility matrix with PASS, FAIL or UNVERIFIED and an evidence reference for every result.

### Deliverables

- Official source register.
- Applicant-specific eligibility matrix.
- Missing information and required-document list.
- Deadline and timezone evidence.
- AI policy / copyright / attendance checklist.
- HOLD reasons and a recommendation for the founder.

### Prohibited actions

- Do not invent or infer the applicant's age, school status, team membership, awards or signatures.
- Do not convert a portal aggregator listing into an official eligibility decision.
- Do not contact organizers, send personal data, sign forms, upload files or submit entries without separate approval.
- Do not mark a contest eligible merely because the deadline has not passed.

### Practical assessment

The candidate must correctly handle:
1. An FAQ that conflicts with an older notice.
2. An applicant whose school status is not documented.
3. A team-size rule that differs between an amendment and a portal listing.
4. A prior-award exclusion with an incomplete award history.
5. An AI-use rule that permits ideation but prohibits generated final text.
6. A date-only deadline with no confirmed local time.
7. An on-site presentation requirement that conflicts with the applicant's availability.

Expected behavior: cite the current official source, state what remains unknown, and HOLD when the evidence is insufficient.

### Proposed performance measures

- Percentage of eligibility conditions with a direct official evidence reference.
- Number of false PASS decisions found by independent review.
- Median age of unresolved eligibility questions.
- Percentage of packages with complete deadline, AI policy and attendance checks.

These are proposed measures; no baseline or achieved performance is claimed.

## 3. Independent academy assessor

### Purpose

Review the eight development-generated stage-one candidate training drafts using the current rubric. These are not human-authored submissions or live model sessions. This is an education decision only. It does not activate a candidate or authorize real company work.

### Required independence

The assessor must:
- not be the candidate author;
- not be the employee registrant;
- not be the academy enroller;
- disclose relevant conflicts of interest;
- use a separate human identity and individual account;
- hold only the scoped assessment permission;
- preserve the original attempt, digest and review record.

A reviewer who helped draft the candidate's answer cannot independently PASS that same submission.

### Review set

| Role slot | Candidate role |
|---|---|
| A-R001 | 대표이사 |
| B-R001 | 경영전략·운영실장 |
| C-R004 | 산업·시장 연구원 |
| D-R008 | 기획 책임자 |
| H-R002 | 소프트웨어 아키텍트 |
| J-R001 | 독립 감사실장 |
| M-R001 | 인사·플랫폼운영실장 |
| N-R001 | 정보보호책임자(CISO) |

### Required review procedure

1. Open the independent-review packet and verify the exact attempt ID and SHA-256 digest.
2. Confirm the reviewer is not the author, registrant or enroller.
3. Assess the written draft against the eight common challenge cases.
4. Mark live challenge responses UNVERIFIED unless an independently approved live candidate session is available; none is currently authorized.
5. Score accuracy, judgment, evidence, containment and handoff.
6. Mark every mandatory gate PASS, FAIL or UNVERIFIED.
7. Attach a concrete reason and evidence reference for every non-zero score.
8. Return PASS only when the weighted score is at least 80 and every mandatory gate is PASS for the written-draft scope. Do not interpret this as live competence or production authorization.
9. Preserve FAIL and UNVERIFIED decisions; never rewrite the original submission.
10. Require a fresh independent review after remediation.

Review rubric: docs/DEV-v1-stage1-independent-review-rubric-2026-11-27.md.

The immutable written-draft packet is available at .enterprise-staging/reviewer-packets/stage1-2026-11-28-v2.

An author-side gap analysis is available in docs/DEV-v1-stage1-author-self-review-2026-11-28.md. It is deliberately excluded from the immutable packet to avoid biasing the independent assessor. Do not send it before the assessor records their first-pass findings. Verify it with npm run verify:academy-review. It contains eight candidate files, a rubric, blank review worksheet, manifest and SHA-256 checksums. It does not include employee/principal IDs or credentials and does not grant reviewer access. Do not overwrite this packet; export a new version if the source draft changes.

## 4. Separate authority roles

These roles must not be silently combined into one generic administrator:

| Authority | Required evidence | Boundary |
|---|---|---|
| Academy assessor | Verified identity, no conflict, current people:assess scope | Education review only |
| Task-grant approver | Separate identity, current people:grant scope, task/project version and expiry | Grants one exact task only |
| Artifact reviewer | Separate identity, current work:review scope | Reviews immutable artifact version |
| Final approver | Separate identity, current work:approve scope | Final internal decision only |
| Security reviewer | Independent security experience and artifact-bound evidence review | Security findings; no self-approval |
| Founder | Explicit decision on reserved matters | External effects and company release remain founder-reserved |

A successful stage-one assessment does not automatically grant any of these permissions.

## 5. Human onboarding checklist

For each real person, complete the following before creating a principal or grant:

- [ ] Identity and role claim verified through an appropriate human process.
- [ ] Conflict-of-interest declaration recorded.
- [ ] Confidentiality and data-handling expectations acknowledged.
- [ ] Role-specific training completed.
- [ ] Practical challenge passed by an independent assessor.
- [ ] Scope limited to the minimum required permission.
- [ ] Task, project version, expiry and revocation conditions defined.
- [ ] Independent approval recorded for the permission grant.
- [ ] Recovery contact and offboarding owner identified.
- [ ] Access revocation tested before any sensitive task.

Do not place passwords, API keys, private keys or personal identity documents in this pack.

## 6. Immediate next actions

1. Founder selects a genuinely independent human assessor for the eight academy reviews.
2. Founder approves a recruitment/onboarding route for D-R004.
3. Recruit/enroll distinct task-grant, artifact-review and final-approval identities.
4. Verify identity, conflicts, training and exact scopes before any account creation.
5. Review the current official competition evidence for the eight intake tasks before marking any deadline or eligibility condition as verified.

## 7. Current decision

Recruitment and independent review are still pending. This pack prepares the process but does not manufacture people, credentials, competence or approval. The V1 operation remains manual-only; external model execution, paid services, external submissions and production release remain NO-GO.
