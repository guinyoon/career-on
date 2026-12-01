# GUINYOON engineering blog — editorial policy

Status: internal draft workflow; no public publication or automatic posting is authorized.
Audience: developers, students, future collaborators and technical reviewers.

## 1. Editorial principles

- Start with a real engineering or product problem, not a technology name.
- Explain who experiences the problem, why it matters and what constraints shaped the decision.
- Show the reasoning: hypothesis, alternatives, trade-offs, rejected options and why the design changed.
- Prefer specific implementation evidence to generic claims about best practices.
- Include failures and uncertainty. A useful article is not a victory report.
- Use natural, direct language. Avoid promotional filler, fake quotes, invented team voices and unsupported "AI transformed everything" claims.
- Do not imitate another company's wording, diagrams, layout or signature style. Use public references for lessons, not as copy templates.

## 2. Evidence and source-of-truth rules

Use these labels consistently:
- Observed: directly read from the current system or a primary source.
- Tested: reproduced by an identified test in a stated environment.
- Synthetic: generated in a disposable rehearsal; not real user/production evidence.
- Proposed: a design or target not yet implemented.
- Unverified: evidence is missing, stale or ambiguous.
- Production-measured: measured in the actual production environment with a documented method.

Every technical claim must point to an approved source: repository/branch/commit, ADR/CIR, test, official external document, or measured dashboard/report. State the environment and date. If a fact is unknown, write UNVERIFIED and explain what evidence is missing. Never let a model fill an evidence gap with plausible prose.

When documentation conflicts with the current implementation, inspect the current source and exact commit first. Do not present an outdated document as current behavior.

## 3. Required article structure

Use docs/architecture/TECH-BLOG-TEMPLATE.md. Every article must include:
1. Specific title and short summary.
2. Context, real problem, affected users/operators and constraints.
3. Goals and non-goals.
4. Baseline and source of truth (repository, branch, commit, runtime or document version).
5. Hypothesis or decision question.
6. Alternatives, trade-offs and rejected options.
7. Architecture/implementation; include a diagram only when it clarifies a real design.
8. Iteration history: what failed, what changed and why.
9. Reproducible verification: exact commands, environment, versions, test scope and results.
10. Actual results with baseline, sample size, measurement window and uncertainty; otherwise state no production measurement exists.
11. Failure modes, security/privacy implications, limitations and rollback.
12. Lessons and next steps.
13. References and evidence links.

## 4. Three-phase engineering documentation

For each meaningful initiative, keep the working history in three phases:
- First Phase — before work: problem, context, hypothesis, constraints, non-goals, alternatives, acceptance criteria and risks.
- N-th Phase — during work: dated implementation notes, decisions, test results, failures, deviations and changed assumptions. Record ADRs for architecture choices and CIRs for behavior intent.
- Last Phase — after work: compare the initial plan with actual results, show measured/unmeasured outcomes, list remaining risks and define the next verifiable milestone.

The public article is written from these records after implementation, not instead of them.

## 5. ADR and CIR usage

- ADR records why an architecture or technology choice was made, including options and consequences.
- CIR records why a specific behavior should change, what must remain invariant and how the change will be verified.
- Required template sections must not be omitted. Templates include prompts and explicit required fields.
- Important invariants should become automated checks when they can be expressed deterministically.

## 6. Review and publication workflow

Technical author drafts -> independent technical reviewer -> security/privacy and copyright/license review -> founder publication approval -> manually published sanitized version.

- The author cannot be the sole independent reviewer.
- Reviewers must check claims against the exact code/evidence, not just polish prose.
- Do not expose credentials, private data, employee identities, internal endpoints, private IPs, unreleased contest submissions, customer data, exploit steps or security bypass details.
- Rebuild all diagrams from GUINYOON-owned architecture and evidence.
- Keep a dated correction history. A draft, review packet or approved article text does not itself publish anything.
- No public blog connector, scheduled posting or auto-publication is configured.

## 7. Research basis

See docs/architecture/TECH-BLOG-RESEARCH-2026-11-28.md for a dated synthesis of public Woowahan, Toss Tech and NAVER D2 articles. The synthesis records transferable editorial lessons and original source links; it does not claim access to those companies' internal processes.
