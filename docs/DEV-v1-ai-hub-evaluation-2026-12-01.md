# AI Hub evaluation and model routing

Date 2026-12-01 KST. Scope is synthetic evaluation and verification of the existing founder dashboard.

## Observed API results

Three independent synthetic prompts reached `flash-next` through Chat Completions with `enable_thinking: false`, temperature 0 and a 600-token output limit. Each returned HTTP 200, valid JSON and a stop finish reason. The three supplied outputs used about 8.33 credits in total.

| Case | Elapsed | Input tokens | Output tokens | Quality finding |
| --- | ---: | ---: | ---: | --- |
| Work planning | 1,557 ms | 103 | 116 | The model proposed steps and preserved the founder's submission approval as a prerequisite. |
| Corrected notice | 844 ms | 112 | 62 | The model preserved the date-only deadline and marked the AI policy unknown. It returned two quoted sentences where the prompt asked for one. |
| Evidence brief | 1,433 ms | 102 | 89 | The model reported 18 detections in 20 cases, retained the single-site limitation and flagged the unmeasured false positives. |

Keep the corrected notice as a regression case. The source reads “마감만 변경한다. 12월 12일까지 받는다.” The expected deadline is “12월 12일” with date-only precision. The expected supporting sentence is “12월 12일까지 받는다.” The observed two-sentence answer should fail a one-sentence evidence check even though both sentences occur in the source.

The figures describe a single sequential run. Production availability, representative quality, repeatability, concurrency and provider data handling still require evidence.

## Proposed product behavior

1. Resolve structured actions with the existing work ledger. Status, schedules, deadlines, counts, permissions and standard notices should make zero model requests. Reuse founder dashboard projections for approval and blocked work where the existing fields apply.
2. Send only the relevant material to the model for ambiguous instructions, unfamiliar text extraction and synthesis. Use short output bounds by default. Validate required fields, exact evidence and date precision before presenting a result as verified.
3. Record actual usage per task and use workspace-scoped reuse keyed by source revision, task intent, rules version and model configuration. Reuse only validated results. On conflicting evidence, retain the unresolved fields for review.
4. Let Jebris consume a versioned, permission-checked task and calendar response from the same work ledger. Model selection belongs behind the provider adapter.

## Implementation order

Verify the existing zero-model dashboard path with synthetic SQLite data. After the product development gates are verified, define the model admission and evidence contract before wiring the credential into a live route. Compare repeated runs with the current manual workflow on schema validity, evidence precision, reviewer corrections, elapsed time and credits. Keep the provider behind a separately authorized evaluation route until its intended use and data handling are verified.
