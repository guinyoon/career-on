# Why our AI worker stays stopped when its tool boundary is uncertain

**Status:** Internal draft - Not approved for publication

## The problem

An AI worker is not isolated merely because its configured plugin or MCP list is empty. The process that hosts a model may expose tools through another layer. A command-line setting is useful evidence, but it does not prove the complete set of actions the model can invoke.

For an AI-operated company, this matters more than a failed prompt. A worker that can access an unreviewed filesystem, launch processes, communicate with other agents or reach the network could create effects outside its assigned task.

## The decision

We use a fail-closed admission rule: if the effective model-visible tool surface, operating-system boundary, network policy, failure cleanup, billing controls or independent release evidence is not verified, the model does not receive a work assignment.

Deterministic code remains responsible for fixed calculations, state transitions, queue bookkeeping, permission checks and other operations whose expected result can be specified and tested. Model inference is reserved for work that genuinely requires interpretation, research synthesis or creative judgment, and only after a separate release review.

## What we verified

The local preflight inspected the actual prompt-input representation available to the pilot and found additional host-provided tools beyond the configured tool list. A broader feature inventory also contained enabled flags outside the previously reviewed blocklist. The result was a NO-GO decision, not a model call.

The security fixture suite now verifies that direct pilot entry points reject the current NO-GO state before environment setup or network activity. It also checks that unsigned JSON approval receipts cannot release the pilot.

The repository's full automated suite passed 294 of 299 tests on 2026-11-28; five environment-dependent tests were skipped and none failed. These tests demonstrate code behavior in the tested environment. They do not certify a production deployment or prove that an independent reviewer has approved the release.

## Trade-offs

Fail-closed admission delays AI automation and requires more engineering work to verify the boundary. That cost is deliberate. A configured tool list, a successful login, a local smoke test or a green unit-test suite is not a substitute for evidence about the exact runtime and release.

We have not measured token savings, production throughput, latency improvements or the productivity of real AI employees. No such claims belong in this article.

## What must happen before publication

1. An independent reviewer must inspect the exact candidate artifact and effective runtime boundary.
2. Evidence must bind the review to the exact artifact, environment, scope and time.
3. Privacy, security and intellectual-property review must approve the sanitized article.
4. The founder must approve publication.

This draft intentionally omits internal host-tool names, network addresses, credential locations and implementation details that could help bypass the controls.
