# V1 academy operations in the existing company web service
Date: 2026-11-28

Purpose: remove the operator-facing gap between candidate education, independent review, qualification and activation. This is an internal operational page, not the postponed public homepage.

- Added /academy and a link from /company, using the existing server and scoped bearer authentication. Candidate, assessor and activation approver each have separate views. No credentials persist in browser storage. All rendered data is textContent, not injected HTML.
- Candidate can read their own training packet and manually submit a response. Assessment requires explicit rubric and mandatory choices, plus evidence; no default PASS. Separate activation approval uses an explicit confirmation. Activation creates no task grant.
- Added two read-only scoped queues for qualification and activation. They verify academy validity, active identities, independent actor separation, revalidation and occupied slots. Existing assessment/activation methods now reject inactive candidates, open revalidation cases and inactive or improperly scoped final assessors.
- Existing APIs and data schema are unchanged. No real employee or permission changed; no actual model called; no scheduler enabled. This page does not prove real independent reviewer identity or model competence.
- Verification: node --check web/academy-operations.js; node --test test/people.test.mjs test/academy.test.mjs (11 passed); node --test test/academy-operations.test.mjs (1 passed). HTTP integration verified cross-workspace denial, role denial, explicit activation separation and zero grants after activation. Full npm test: 294 total, 289 passed, 0 failed, 5 skipped. git diff --check passed. Browser rendering/interactive DOM was not exercised.
- Current local model preflight (actual device): image, engine and model present; development gate blocked by AC power required. Production gate also reports unknown temperature, capacity and user activity. No inference performed. Existing external model release gates remain blocked.
- Rollback: revert this scoped commit; no migration required. Prior pending unrelated changes preserved.

Local staging web launch (explicit operator action):
  node scripts/v1-staging.mjs serve .enterprise-staging 5187
  http://127.0.0.1:5187/academy
Requires existing authorized candidate/assessor/approver bearer credentials. No new reviewer identities were provisioned. Do not use the existing author's session as an independent assessor.
