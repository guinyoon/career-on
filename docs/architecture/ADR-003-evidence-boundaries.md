# ADR-003: Separate evidence queries from service orchestration

Status: implemented in local development; regression tests passed; independent review pending.
Date: 2026-11-28

## Context

The personnel, academy and revalidation services had a circular static import component. Academy imported People for transactional operations, People imported Academy for qualification checks, and Revalidation imported both People and Academy while People imported Revalidation for its blocking-state query.

The shared functions in the cycle were read-only evidence queries, not service orchestration. Keeping them inside the service classes made dependency direction harder to reason about and made it easier for unrelated domains to import a large service module.

## Options

1. Keep the cycle and maintain an explicit allowlist in the architecture test.
2. Move all personnel, academy and revalidation logic into a single large service module.
3. Extract read-only evidence queries into small dependency-free modules and keep write orchestration in the existing services.

## Decision

Choose option 3.

- academy-evidence.mjs owns the curriculum identifier, review rubric constants, review integrity validation, validated-stage calculation, review progress and the academy gate. It reads the database but does not import People, Academy or Revalidation.
- revalidation-evidence.mjs owns the read-only query for an open blocking revalidation case.
- academy.mjs remains the academy write/orchestration service and imports People plus the evidence module.
- people.mjs imports the evidence modules, not Academy or Revalidation.
- revalidation.mjs imports People and the evidence modules, not a service module that imports it.

Compatibility re-exports remain from academy.mjs and revalidation.mjs for existing callers. New internal modules should import evidence functions from the evidence modules directly.

## Consequences

- The three-service circular dependency is removed.
- Qualification and revalidation evidence can be tested without constructing service objects.
- Service write transactions remain in the existing classes; no data schema or authorization scope changed.
- Compatibility re-exports are retained to avoid unnecessary API churn.
- The architecture scanner is static import analysis, not an AST or runtime call graph.

## Verification

- Targeted tests: academy, academy operations, people, revalidation, specialist practice, department expertise, company readiness, company next actions, staffing plan and architecture inspection all passed (27/27).
- Static inventory after refactor: 141 source modules, 310 distinct local static import edges, zero missing references and zero cycles.
- Full repository suite after the refactor: 300 total, 295 passed, 0 failed, 5 environment-dependent skips; exit 0.

## Rollback

Revert the two evidence modules, their imports and the zero-cycle assertion together. Do not restore a cycle allowlist as a substitute for a reviewed dependency boundary.
