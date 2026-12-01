# V1 Official Opportunity Discovery — 2026-11-30

## Scope

Adds a founder-only official-source discovery view to the local GUINYOON portal. The feature is deliberately read-only: it captures public HTML from a fixed source registry, preserves source bytes and SHA-256 digests, detects content changes, and extracts unverified review candidates.

## Implementation

- \`src/official-opportunity-discovery.mjs\`: source registry, bounded query-plan generation, same-host HTTPS URL validation, DNS public-address checks and address pinning, redirect rejection, bounded HTML capture, visible-body extraction, same-host link extraction, attachment-link candidate detection, unverified deadline/eligibility/prize/AI-policy/copyright candidates, digest-addressed snapshot persistence, tamper checks, snapshot history, and bounded concurrent capture.
- \`src/manual-company-portal.mjs\`: admin-authenticated read and capture endpoints. The capture endpoint accepts only registered source IDs and bounded JSON input.
- \`scripts/v1-founder-portal.mjs\`: wires the official discovery service into the local founder portal.
- \`web/portal.html\`, \`web/portal.js\`, \`web/portal.css\`: official opportunity discovery page, source registry, snapshot history, unverified fact candidates, same-host attachment links, and search-plan display.
- \`scripts/v1-official-opportunity-discovery.mjs\`: CLI for initializing, listing, planning, capturing, and inspecting the source registry.
- \`test/official-opportunity-discovery.test.mjs\`: parser, URL, SSRF, snapshot integrity, history, and concurrency tests.
- \`test/manual-company-portal.test.mjs\`: admin-authenticated endpoint and non-authorizing capture tests.
- \`test/manual-company-portal.browser.test.mjs\`: Chromium end-to-end coverage for the new founder-portal view.

## Commands

- \`npm run company:official-discovery:init\`
- \`npm run company:official-discovery:list\`
- \`npm run company:official-discovery:plan\`
- \`npm run company:official-discovery:capture-all\`
- \`npm run company:official-discovery:status\`
- \`npm run verify\`
- \`npm run verify:portal-browser\`

All commands use the existing \`.enterprise-staging\` root and its explicit staging marker. No production data migration is performed.

## Current source-capture observation

Four registered HTTPS hosts responded to the read-only capture run. These are source-page snapshots, not four verified open contests:

1. \`www.mpb.go.kr\`: the requested historical URL now serves a temporary ministry homepage; two linked press-release attachment candidates were detected. Do not treat this as the original contest notice.
2. \`smartcity-ai.kr\`: an AI idea/technology competition guide page was captured. The page text contains a candidate deadline of 2026-12-14 18:00, a Track 01 eligibility candidate, and eight DOCX/HWPX form links. Every fact remains unverified.
3. \`prompt2026.sto.or.kr\`: the event page indicates the application period has ended. This is retained as a historical event reference, not an open opportunity.
4. \`fipa.or.kr\`: the organizer homepage contains a FiPA 3S idea-contest notice signal. The exact notice and eligibility details still require source-level review.

## Safety boundaries

- Only exact registered HTTPS hosts are accepted; credentials, ports, fragments, redirects, non-public DNS results, compressed responses, and oversized responses are rejected.
- DNS results are checked and the chosen public address is pinned for the HTTPS request.
- Only same-host links are retained. Attachment candidates are links only; files are not downloaded or executed.
- Source bytes are content-addressed and verified against their SHA-256 digest before being exposed in the status view.
- Deadline, eligibility, prize, AI policy, and copyright values are candidates with \`verified: false\`. The separate field ledger remains unknown.
- The capture service cannot submit applications, authorize external execution, invoke an AI model, or spend money.

## Verification observed

- Full project verification: 436 tests, 424 passed, 0 failed, 12 skipped (environment-dependent).
- Official discovery module tests: 10 passed, 0 failed.
- Chromium founder-portal test: 1 passed, 0 failed, including the official discovery panel and candidate rendering.

## Remaining work before treating this as a complete contest pipeline

- Resolve historical source leads to exact current official notice URLs.
- Download only explicitly selected attachment candidates using a separate bounded binary-capture path.
- Parse PDF/HWP/HWPX/DOCX into evidence-linked text, with format and integrity validation.
- Add an independent human-review workflow that records reviewer identity, evidence locator, decision, and source version.
- Reconcile approved opportunities with the existing contest/project/calendar workflow using stable deduplication keys.
- Expand the registry from known sources to a reviewed official-organizer directory. The generated query plan is not an executed exhaustive search.
