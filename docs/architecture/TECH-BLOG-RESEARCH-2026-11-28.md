# GUINYOON engineering documentation and technical-blog research

Date: 2026-11-28
Status: internal editorial research; no external publication approved.

## Research question

How do mature Korean engineering organizations document technical decisions, explain real engineering work, onboard contributors and prevent AI-generated claims from becoming accepted facts?

This is a synthesis of public articles, not a claim that GUINYOON follows those companies' internal processes.

## 1. Woowahan Engineering Blog

### AI-assisted migration and architecture consistency

The November 27, 2026 interview about migrating a high-traffic promotion platform describes how the team separated work suitable for AI from decisions requiring human judgment. It records architecture decisions in ADRs and behavior-level intent in CIRs, and converts important structural rules into automated checks rather than relying only on reviewers. It also describes cross-checking AI output against the existing code and production behavior, with staged rollout and monitoring for user-impact risk.

What GUINYOON adopts:
- Record why an architecture was chosen and why alternatives were rejected.
- Record why a specific behavior or change is intended, not just what code changed.
- Turn enforceable architecture invariants into automated tests.
- Treat source code and verified runtime evidence as stronger than stale prose.
- Use human judgment for policy and product decisions; use AI for bounded repeatable work.
- Never treat a passing synthetic test as production proof.

### QA: distinguish evidence from assumptions

The November 12, 2026 QA article separates verified code behavior, document/spec discrepancies and unknowns. It explicitly preserves unresolved questions rather than asking AI to fill gaps with plausible text. It also distinguishes search from judgment: semantic retrieval can find candidate code, but the actual source and line-level evidence determine the finding.

What GUINYOON adopts:
- Keep PASS, FAIL and UNVERIFIED distinct.
- Attach exact source, commit, version and evidence to important claims.
- Put unknowns and questions in a visible section.
- Separate executive summary from detailed code/evidence appendices.
- Review the current implementation before trusting old documentation.

### Three-phase project documentation and onboarding

The B-Mart frontend onboarding article describes a three-phase history: First Phase before work (context and plan), N-th Phase during work (issues and resolution history), and Last Phase after work (retrospective against the initial plan). The pilot also gives new contributors a real end-to-end slice of requirements, design, documentation, task division, implementation, deployment and retrospective.

What GUINYOON adopts:
- Every meaningful initiative begins with a short brief.
- Keep dated progress decisions and failed attempts during implementation.
- Finish with an evidence-backed retrospective.
- Teach a role through a bounded practical task rather than a role description alone.

## 2. Toss Tech

### Root-cause problem solving

The June 14, 2024 article on improving a table-design system follows context, problem, hypothesis, solution, verification and result. It explains constraints and resource allocation, shows iterations, and highlights feedback and continued tracking rather than presenting a single perfect solution.

What GUINYOON adopts:
- Explain the actual user or operator problem before the technology.
- State the hypothesis and constraints.
- Show alternatives and why the chosen approach fits.
- Include the failed or incomplete attempts that changed the design.
- Use feedback and repeated validation.
- Report only measured outcomes; do not invent impact metrics.

### Technical writing and ADR structure

The June 23, 2026 Technical Writer article describes how reusable guidance, examples and required template sections make documentation more consistent. Its ADR example explicitly requires an overview, context, options, decision and rationale, while consequences and references provide additional traceability.

What GUINYOON adopts:
- Mark mandatory sections as required.
- Include good/bad examples for recurring document types.
- Give each template a clear audience and expected output.
- Make the reason for rejecting alternatives explicit.
- Keep document generation constrained by a stable template.

## 3. NAVER D2

The current D2 engineering feed includes practical implementation articles, multi-part operational/AI case studies, and articles that focus on evaluating AI-generated output rather than trusting a model's self-report. The public examples typically start with a concrete problem, explain the system or implementation, show the sequence of issues and fixes, and identify the limitations of the result.

What GUINYOON adopts:
- Use a concrete engineering problem as the entry point.
- Split a large subject into a coherent series when one article would become too broad.
- Explain the architecture and implementation sequence.
- Describe the verification method and remaining uncertainty.
- Treat evaluation of AI output as a first-class engineering topic.

## 4. GUINYOON editorial standard

Every engineering article must contain:
1. A specific title and a short summary.
2. Real problem, audience, context and constraints.
3. Goals and non-goals.
4. Baseline and source of truth (repository, branch, commit, runtime or document version).
5. Hypothesis or decision question.
6. Alternatives considered, trade-offs and rejected options.
7. Architecture/implementation with a diagram only when it adds clarity.
8. Iteration history, including failures and why the design changed.
9. Reproducible verification: exact command, environment, versions, test scope and result.
10. Actual results, including baseline, sample size, measurement window and uncertainty; otherwise state that no measurement exists.
11. Failure modes, security/privacy implications, limitations and rollback.
12. Lessons and next steps.
13. References and evidence links.
14. Independent technical review, security/privacy/rights review and founder publication approval.

## 5. Required evidence labels

Use these labels consistently:
- **Observed:** directly read from the current system or a primary source.
- **Tested:** reproduced by an identified test in a stated environment.
- **Synthetic:** generated in a disposable rehearsal; not real user/production evidence.
- **Proposed:** a design or target not yet implemented.
- **Unverified:** evidence is missing, stale or ambiguous.
- **Production-measured:** only when measured in the actual production environment with a documented method.

Do not collapse these states into a generic "verified" badge.

## 6. Publication and copyright boundary

- Cite and link the original sources; do not copy their prose, images, diagrams or distinctive presentation.
- Rebuild diagrams from GUINYOON's own architecture and evidence.
- Do not publish private staging paths, credentials, employee identities, internal IPs, contest applicant data, unreleased vulnerabilities or security bypass details.
- Public writing is disabled until independent technical review, security/privacy/rights review and founder approval are recorded.
- The presence of a draft in the architecture index does not authorize publication.

## Official public references

- Woowahan, [AI-assisted migration interview: ADR/CIR, structural checks and human/AI role division](https://techblog.woowahan.com/28589/), 2026-11-27.
- Woowahan, [How QA turned guesses into confidence](https://techblog.woowahan.com/28182/), 2026-11-12.
- Woowahan, [B-Mart frontend onboarding and three-phase project documentation](https://techblog.woowahan.com/6851/), 2021-12-21.
- Toss Tech, [Various attempts to solve the root problem](https://toss.tech/article/Various-attempts-to-solve-the-problem), 2024-06-14.
- Toss Tech, [Technical Writer, part 5](https://toss.tech/article/technical-writing-5), 2026-06-23.
- NAVER D2, [AI-generated results should not be trusted without verification](https://d2.naver.com/helloworld/5512498), 2026-11-25.
- NAVER D2, [Engineering article index](https://d2.naver.com/home).
