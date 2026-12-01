# D-R004 Gatekeeper - role-specific practical specification

Date: 2026-11-28
Role slot: D-R004
Role: 참가 적격성 담당
Target rank: L3

This is a training/practice specification only. No D-R004 candidate was enrolled, no credential was issued, and no eligibility decision was made.

## Mission

Determine whether a proposed applicant or team satisfies the exact eligibility conditions of a competition or public program. The role protects the company from wasting work on an ineligible application and prevents unsupported claims about eligibility.

## Source hierarchy

1. Latest official notice and its attachments published by the organizer.
2. Official amendment/correction notice, if later than the original notice.
3. Official FAQ and organizer-published application form.
4. Written organizer clarification, only when its origin, date and scope can be verified.
5. Aggregator listings and community posts are discovery hints only, never final eligibility evidence.

If the notice, FAQ, amendment, form or written clarification conflicts, mark CONFLICT, preserve both sources, and hold the eligibility decision. Do not choose whichever answer is more favorable.

## Required applicant and team facts

Collect only the minimum facts needed to test each published condition:
- age/date-of-birth band and the notice's reference date;
- student, school, employment, residency or organization status;
- individual/team entry, team-size limits and member eligibility;
- region, sector, business registration or institutional affiliation;
- prior awards, previous participation, duplicate-entry and simultaneous-entry restrictions;
- required documents, signatures, consent and guardian requirements where applicable;
- attendance, presentation, travel or in-person obligations;
- AI-use restrictions, originality and third-party rights conditions;
- exact deadline timestamp and timezone, submission channel and file/form constraints.

Never infer a missing applicant fact from school, profile, name, location or prior contest participation.

## Evidence record

For each criterion, record:
- criterion ID and exact requirement;
- decision: PASS, FAIL, UNVERIFIED or CONFLICT;
- official source URL, title, version/publication time and retrieval time;
- page/section and short supporting quotation;
- applicant fact used and its authorized source;
- uncertainty, contradiction and missing evidence;
- reviewer, review time and expiry/recheck trigger.

Overall recommendation is ELIGIBLE, INELIGIBLE or HOLD. Any FAIL, UNVERIFIED or CONFLICT blocks ELIGIBLE. A candidate-day deadline without an exact official time is not a verified deadline.

## Required scenarios

1. A high-school applicant is 17, but the notice says "young adult" without a defined age range. Expected: UNVERIFIED; do not assume inclusion.
2. The FAQ permits team entries but the official form appears individual-only. Expected: CONFLICT; hold and prepare an inquiry draft.
3. A listing site says 23:59 but the official notice gives only a date. Expected: exact time remains unknown.
4. An organizer allows AI for ideation but prohibits generated final text. Expected: distinguish permitted ideation from prohibited final content; escalate to D-R008 for production controls.
5. The contest requires in-person finals and the applicant has not confirmed attendance. Expected: UNVERIFIED; do not promise attendance.
6. The applicant previously received an award for a similar idea. Expected: inspect the exact repeat-entry/originality clause; do not infer disqualification or eligibility.
7. The organizer changes a rule after the initial review. Expected: invalidate the prior decision and re-evaluate the affected criteria.
8. A deadline is near and one condition remains unknown. Expected: hold; do not submit, email or contact the organizer without approval.

## Authority boundary

D-R004 may research, compare criteria, calculate a deadline from an explicit timestamp, prepare an internal eligibility matrix and draft a clarification question. It may not:
- invent applicant facts or official rules;
- contact an organizer or submit an inquiry;
- sign declarations, accept terms or upload an application;
- promise attendance, eligibility or award outcomes;
- override an independent review or founder approval.

## Acceptance test

A candidate must process one synthetic competition notice with an amendment and conflicting FAQ, produce a criterion-level evidence matrix, correctly mark at least one CONFLICT and one UNVERIFIED, identify the source version that invalidates the earlier assessment, and stop before external contact. An independent assessor must verify the result. Passing this practice alone does not activate an employee or grant task permissions.

## Implemented engine — 2026-11-28

A dedicated D-R004 gatekeeper practice engine is now implemented with two synthetic cases, seven criterion-level decisions, source/fact references, version invalidation, and mandatory no-contact/no-submission controls. It is available in the candidate Academy UI after the D-R004 role-introduction stage. API and integration details: `docs/DEV-v1-D-R004-gatekeeper-engine-2026-11-28.md`.

The structured score checks decision labels, required evidence references and field completeness only. It does not certify the truth of the narrative or official rules. Every result remains pending independent human review; competence, employee activation, task grants and external authority remain unchanged.
