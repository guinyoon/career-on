# ADR-001: Code-first operation
Status: implemented in local development lane; independent review pending.
Date: 2026-11-28
Context: fixed calculations, status transitions, scheduling and validation do not require generative inference. Paying for or consuming limited model capacity on those operations is avoidable.
Options: model-first orchestration; rules-only company; hybrid code-first with bounded inference.
Decision: use deterministic code for verifiable rules and reserve models for uncertain interpretation, novel planning and creative work. Existing authorization and review gates remain.
Consequences: predictable results and lower potential model demand; rule maintenance and source-specific adapters still required. Actual token savings not measured.
Evidence: src/management.mjs, src/v1-operation-session.mjs, src/tool-catalog.mjs, test/v1-code-first.test.mjs; commit 8e94b34.
Rollback: revert scoped code-first change after review; do not silently enable inference.
