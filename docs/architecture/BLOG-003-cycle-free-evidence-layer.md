# Removing a circular dependency by separating evidence from orchestration

**Status:** Internal draft - not approved for publication

## The problem

Three services in our local application depended on one another. The academy service needed People for transactions, People needed academy qualification checks, and revalidation needed People while People also needed to know whether a blocking revalidation case existed.

The shared functions were small read-only queries. Their placement inside larger services created a cycle that made the module graph harder to reason about.

## The change

We moved academy review validation, curriculum identity and qualification-stage queries into an evidence-only module. We moved the open-revalidation lookup into a second evidence-only module. The existing service classes continue to own writes, transactions and authorization.

The refactor deliberately did not change database schema, employee state transitions, grants or review decisions. Compatibility re-exports remain for callers that have not yet moved to the new imports.

## Verification

Before the change, the static import scanner recorded one cyclic component containing academy.mjs, people.mjs and revalidation.mjs. After the change, it recorded 141 source modules, 310 local import edges, no missing imports and zero cycles.

The targeted test group passed 27 of 27 tests, covering academy review and remediation, people qualification, revalidation, specialist practice, company readiness, staffing advice and the architecture guard.

This is a static dependency observation plus test evidence. It does not establish runtime performance improvements, deployment safety or a complete dynamic call graph.

## Trade-offs

Two small modules were added, and compatibility exports remain temporarily. The central server and store modules still have high fan-out and remain candidates for future boundary work. We did not split them merely to improve a graph metric.

## Publication requirements

The draft needs independent engineering review, security/privacy review and founder approval before any public posting. No public blog connection or automatic publication is configured.
