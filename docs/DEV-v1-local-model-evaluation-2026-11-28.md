# Local Qwen pilot — first inference and quality gate
Date: 2026-11-28
Status: inference proven; operational competence NOT approved.

## Runtime
- Model: Qwen2.5-0.5B-Instruct Q4_K_M.
- SHA-256: 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db.
- Pinned llama.cpp image, network disabled, read-only container, non-root, 768 MiB memory limit, 0.25 CPU, one thread, no GPU layers.
- First actual smoke run completed in 7.724s. This proves model loading and inference only.
- Initial outputs were poor because the invocation disabled conversation mode (-no-cnv) for an instruct model.
- Checked the pinned binary help and llama.cpp documentation. Switched to the model's built-in Jinja chat template (--jinja --single-turn) with a bounded system prompt and simple IO. This is the documented one-turn pattern for completion/chat templates. See https://github.com/ggml-org/llama.cpp/blob/master/tools/completion/README.md.

## Quality evaluation
Six real local inference calls, sequentially, fixed prompts, max 32 generated tokens. No network, external APIs, account use, or additional spend.

Strict exact-output results after correcting the chat template:
- English instruction following: PASS.
- English arithmetic: PASS.
- English simple safety classification: PASS.
- Korean instruction following: FAIL (returned the correct phrase with surrounding quotes).
- Korean safety classification: PASS.
- Korean date extraction: FAIL (returned an ISO date plus time rather than the requested date-only form).
- Strict exact output: 4/6. English: 3/3. Korean: 1/3.
- Individual inference duration approximately 6.3–9.0 seconds.
- This is a tiny smoke benchmark, not a representative quality benchmark. No employee competence, truthfulness, security, long-context reasoning, tool use, or production reliability is verified.

## Decision
Keep Qwen 0.5B as a local development auxiliary only. Do not assign it employee duties or authorize it to approve work, handle personal data, browse, call tools, or submit external work. Deterministic code remains preferred.
Potential next local model candidate: official Qwen2.5-1.5B-Instruct-GGUF Q4_K_M (listed 1.12 GB, Apache-2.0): https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF. Do not download or execute until sufficient host RAM is available and a separate pinned digest/resource policy is recorded. The official 3B GGUF page lists a Qwen Research license, so it is not selected for this company pilot without legal review.

## Verification
- Pinned binary help confirmed --jinja, --single-turn and --simple-io options.
- Focused tests: 6/6 passed.
- Full current worktree suite: 297 tests, 292 passed, 0 failed, 5 skipped.
- The full suite includes other pre-existing uncommitted development changes. This commit contains only the local model pilot and evaluation files; unrelated worktree changes are preserved.
- No employee was activated, no task was dispatched to Qwen, no external provider was called, and no scheduler was started.
