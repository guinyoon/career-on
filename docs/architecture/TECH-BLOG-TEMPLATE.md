# [Specific engineering problem and outcome]

Status: internal draft | independent review | approved for publication
Publication date:
Authors / reviewers:
Related ADR / CIR / implementation:
Repository / branch / commit:
Audience:

## Summary

Two or three sentences describing the real problem, the approach and what was actually verified. State whether the evidence is synthetic, local or production-measured.

## Context and problem

Who experienced the problem? What was the previous behavior? Why did it matter? Include relevant scale only when supported by evidence.

## Goals and non-goals

Goals:
Non-goals:

## Baseline and source of truth

Repository / branch / commit:
Runtime / environment / versions:
Source documents / policy versions:
Known gaps or stale documentation:

## Hypothesis and constraints

What did we believe would improve? What constraints (time, cost, compatibility, safety, privacy, availability) shaped the work?

## Alternatives considered

| Option | Benefits | Costs / risks | Why selected or rejected |
|---|---|---|---|

## Architecture and implementation

Describe the actual design, trust boundaries, data flow and important code paths. Include a diagram only when it adds clarity. Link the relevant ADR and CIR.

## Iteration history: what failed and changed

| Phase / date | Attempt | Evidence | Finding | Resulting change |
|---|---|---|---|---|

## Verification and evidence

Exact commands:
Environment / versions:
Test IDs / coverage:
Observed results:
Negative controls:
Evidence references / digests:

Separate observed, tested, synthetic, proposed, unverified and production-measured evidence.

## Results

Report only measured outcomes. Include baseline, sample size, measurement window, method and uncertainty. If no production measurement exists, say so directly.

## Trade-offs and limitations

What remains unresolved? Which cases are unsupported? What failure modes remain? What did the approach make harder?

## Security, privacy and operations

Describe threat boundaries, access controls, data handling, recovery, rollback and operational consequences without disclosing exploit-enabling details.

## Lessons and next steps

What changed in our understanding? What should be repeated or avoided? What is the next verifiable milestone?

## References

- Official documentation:
- Related ADR / CIR:
- Code / tests / review evidence:
- Public technical references:

## Publication checklist

- [ ] Claims match the exact implementation and reproducible evidence.
- [ ] Every metric has a baseline, sample, time window and calculation method.
- [ ] Synthetic results are not presented as production results.
- [ ] Unknowns and limitations are explicit.
- [ ] No private data, credentials, internal addresses or exploitable details.
- [ ] Copyright, licenses, images and third-party material reviewed.
- [ ] Independent technical review completed.
- [ ] Security and privacy review completed.
- [ ] Founder publication approval recorded.
