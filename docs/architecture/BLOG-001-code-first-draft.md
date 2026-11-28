# Why we chose code-first for an AI-operated team
DRAFT / internal only / not approved for publication

## Problem
Not every task requires language-model reasoning. An AI-led system still needs deterministic state transitions, arithmetic and permissions.
## Decision
Use a bounded local-tool lane and reserve model execution for judgment-dependent work. The manual session admits only independently approved deterministic plans. An activated employee is discovered using its existing scoped identity.
## Verification
The code-first integration test uses a disposable staging DB. It checks that an approved calculation runs and produces a draft, ordinary reasoning work is not queued in this lane, and no provider reservation or automatic review occurs. This is synthetic evidence, not real employee performance.
## Tradeoffs
Rules need maintenance, and semantic judgments may still need AI. Real-world token savings and workload throughput are not measured. External model release remains unavailable.
## Next
Measure actual rule coverage and model-call counts when a separately authorized pilot is available. Before publication, independently verify all claims and redact internal implementation details.
Evidence: commit 8e94b34, test/v1-code-first.test.mjs.
