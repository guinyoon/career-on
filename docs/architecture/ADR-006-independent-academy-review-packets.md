# ADR-006: Immutable independent academy review packets

- Status: Accepted for V1 development workflow
- Date: 2026-11-28
- Decision owner: Founder-authorized development; independent production review remains pending

## Context

The V1 rehearsal has eight stage-one candidate records whose written training drafts were generated from GPT-6.2 role prompts and inserted by the local development workflow. The local company engine did not call a model. These records are not human-authored applications, live agent sessions, proof of competence or active employees.

An independent human assessor is not currently enrolled. The company still needs a safe way to hand the exact written drafts and the current rubric to an assessor without exposing internal employee IDs, principal IDs, credentials or unrelated staging data.

## Decision

Create a read-only, self-contained review packet under the explicit staging path:

    .enterprise-staging/reviewer-packets/stage1-2026-11-28-v2

The exporter:
- selects exactly the eight expected role slots from workspace v1-rehearsal and stage 1;
- accepts only unreviewed candidate records with the expected attempt and digest shape;
- verifies the stored body SHA-256 before export;
- rejects sensitive-looking email, credential, bearer-token and national-ID patterns;
- exports only role slot, role title, attempt ID, stage, attempt, timestamp, content digest, written draft, rubric and a blank reviewer worksheet;
- excludes employee IDs, principal IDs, credentials and unrelated company records;
- writes into a fresh temporary directory and atomically renames it to a new output path;
- refuses to overwrite an existing packet;
- writes a manifest digest and per-file SHA256SUMS;
- explicitly marks live competence, qualification, execution and external authorization false.

The independent verifier checks the exact file inventory, regular-file/no-symlink conditions, all file hashes, manifest scope and candidate content. The packet can be rechecked using:

    npm run verify:academy-review

Regenerate a new packet only after the source attempts or rubric have intentionally changed. Never overwrite an existing review packet; create a new dated/versioned directory.

## Review boundary

A human reviewer must be recruited or enrolled through a separate process, have their identity and conflict of interest checked out of band, and receive only the minimum assessment scope. The reviewer must not be the candidate author, employee registrant or academy enroller.

This packet supports written-draft review only. No live model session is authorized, so unobserved live challenge behavior must remain UNVERIFIED. A written-draft PASS does not prove interactive competence, authorize a task grant, activate an employee, approve a provider call or clear a production release gate.

## Consequences

Positive:
- A reproducible evidence package can be transferred to a genuinely independent reviewer.
- Reviewers can verify the exact candidate content and rubric version.
- The export is separated from the live staging database and does not mutate candidate records.
- Accidental overwrite and silent packet tampering are detected.

Limitations:
- The exporter does not verify the identity of the human recipient or secure the packet after it leaves the local machine.
- SHA-256 detects changes but does not prove authorship or reviewer identity.
- The packet is not encrypted. Transfer must use an approved secure channel; do not email it publicly or place it in an open repository.
- The current V1 staging store remains a development environment, not a production employee system.

## Verification

- Unit tests cover exact role count, source digest, duplicate/missing/reviewed records, sensitive-looking content and manifest generation.
- Verifier tests cover valid packet, modified content and unexpected files.
- The initial v1 packet is preserved as an immutable historical version. The current v2 packet produced 8 candidates and 14 files after adding checks for active dedicated candidate principals, author-to-principal binding and current curriculum.
- Actual packet verification confirmed 13 checksum entries and no authorization flags.
- Independent human review is still pending.
