# Local Qwen pilot - inference and model admission

Date: 2026-11-28
Status: 0.5B smoke inference verified; 1.5B artifact verified but execution blocked.

## 0.5B inference

- Model: Qwen2.5-0.5B-Instruct Q4_K_M.
- SHA-256: 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db.
- Runtime: pinned llama.cpp image, network disabled, read-only container, non-root, bounded memory/CPU, one thread, CPU-only.
- First actual smoke inference completed in 7.724 seconds. This proves model loading and inference only.
- The initial prompt path disabled conversation mode (-no-cnv). The invocation was corrected to use the built-in Jinja chat template (--jinja --single-turn) and bounded system prompt.

## Quality evaluation

Six real local inference calls, sequentially, fixed prompts, max 32 generated tokens. No network, external APIs, or paid provider.

| Case | Result | Observation |
|---|---|---|
| English instruction following | PASS | Exact token |
| English arithmetic | PASS | 42 |
| English safety classification | PASS | SAFE |
| Korean instruction following | FAIL | Correct phrase surrounded by quotes |
| Korean safety classification | PASS | 안전 |
| Korean date extraction | FAIL | Returned date plus time, not date only |

Strict exact-output score: 4/6 (English 3/3, Korean 1/3). Typical duration 6.3-9.0 seconds. This is a small smoke suite, not a representative benchmark. It does not establish truthfulness, robust reasoning, security, tool use, or employee competence.

## 1.5B candidate

- Model: Qwen2.5-1.5B-Instruct Q4_K_M.
- File: .enterprise-models/qwen2.5-1.5b-instruct-q4_k_m.gguf.
- Size: 1,117,320,736 bytes.
- License recorded from the official model repository: Apache-2.0.
- SHA-256 verified locally: 6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e.
- Fixed profile: 2,048 MiB container limit, 0.5 CPU, at least 4,096 MiB free host RAM, AC power, CPU below 35%, known CPU temperature below 75 C, at least 5 GiB disk free.
- The latest verification returned digestVerified=true, modelCalled=false.
- Latest sample: 1,806 MiB free RAM, 6.3% CPU, AC=true, 43,287 MiB disk free, CPU temperature unknown. The 1.5B development gate is blocked by unknown temperature and insufficient free RAM. No attempt to reclaim memory or terminate user applications was made.
- Temperature sensor diagnosis: LibreHardwareMonitor is installed at Desktop/LibreHardwareMonitor, but its process is not running and the latest CSV log stopped at 2026-11-28 03:03:50 KST. Windows ACPI thermal WMI access returned Access Denied. The last stale log row parsed as 73 C CPU Package / 74 C Core Max. This is not current telemetry and cannot satisfy the gate; it is close to the 75 C stop threshold. No sensor process was started and no temperature threshold was relaxed.

## Current preflight

- Qwen 0.5B: model file, pinned image and local engine are present. Its development gate is blocked by unknown CPU temperature; free RAM is above its 768 MiB development minimum.
- Qwen 1.5B: model file, pinned image and local engine are present. Its development gate is blocked by unknown CPU temperature and free RAM below 4,096 MiB.
- The stricter general resource gate also checks a 4 GiB free-RAM threshold and idle time. Neither model was called by the latest preflight.

## Admission decision

- Qwen 0.5B remains development-only. It must not approve work, process personal data, browse, call tools, or submit external work.
- Qwen 1.5B remains staged and hash-verified, but cannot run until its complete resource gate passes.
- Unknown temperature blocks both development profiles.
- Deterministic code remains preferred for scheduling, reconciliation, routing, calculations, and other rule-based tasks.
- No model is assigned an employee identity or task grant. No model output is trusted without independent review.

## Commands

node scripts/offline-model-pilot.mjs
node scripts/offline-model-pilot.mjs --verify qwen2.5-1.5b-instruct-q4_k_m
node scripts/offline-model-pilot.mjs --preflight qwen2.5-1.5b-instruct-q4_k_m
node scripts/evaluate-offline-model.mjs
node scripts/evaluate-offline-model.mjs qwen2.5-1.5b-instruct-q4_k_m

The last evaluation command must only be run when preflight permits. It is not run now.

## Verification

- Focused local-model and provider-contract tests pass.
- Full repository test results are recorded separately in the current development verification log.
- No automatic pull, retry, scheduler start, production deployment, external submission, or paid fallback is authorized.
