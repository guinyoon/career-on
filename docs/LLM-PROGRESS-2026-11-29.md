# 천상천하유아독존 LLM 연구 진행 기록

Date: 2026-11-29 KST  
Workspace: career-on/research/cheonsang-llm  
Decision: research only; no model admission or employee task grant.

## Verified runtime

### PyTorch Intel XPU

- Separate interpreter: .venv-xpu
- Python: 3.12.10
- PyTorch: 2.13.0+xpu
- NumPy: 2.5.4
- torch.xpu.is_available(): true
- Device: Intel(R) Arc(TM) Graphics
- Device runtime: Intel oneAPI Unified Runtime over Level-Zero
- Reported XPU memory: 8,103 MB; integrated/shared system memory, not dedicated VRAM.
- 64-element arithmetic smoke: exact match against CPU.
- pip check: no broken requirements.

### CPU and OpenVINO

- Separate interpreter: .venv
- Python: 3.12.10
- PyTorch: 2.14.1+cpu
- OpenVINO: 2026.4.1
- OpenVINO GenAI: 2026.4.1.0
- OpenVINO Tokenizers: 2026.4.1.0
- pip check: no broken requirements.

## From-scratch models

### UTF-8 byte baseline
- Architecture: decoder-only Transformer / GPT; 834,560 parameters; 4 layers, 4 heads, embedding 128; context 64.
- Tokenizer: reversible UTF-8 byte tokenizer, vocabulary 258.
- Stable train/validation/test token counts: 3,716 / 474 / 468.
- Five-step CPU smoke: train loss 5.561391 -> 4.957490; validation 5.588809 -> 4.966830; held-out test loss 5.026719.
- Five-step Intel Arc XPU smoke: train loss 5.561391 -> 4.955606; validation 5.588809 -> 4.964864; held-out test loss 5.025245.

### Byte-level BPE variant
- Architecture: decoder-only GPT; 850,688 parameters; 4 layers, 4 heads, embedding 128; context 64.
- Tokenizer: deterministic 384-token byte-BPE vocabulary with 126 merges.
- Tokenizer was trained only on the 38-line training split; validation/test were not used for merge learning.
- Training split: 3,640 UTF-8 bytes -> 1,715 BPE tokens; validation: 464 -> 243; test: 458 -> 244.
- Five-step XPU smoke: train loss 5.964621 -> 5.712543; validation 5.965667 -> 5.739727; held-out test loss 5.764440.
- Tokenizer and checkpoint hashes are bound to the source corpus and run report.

Both models use an original AI-assisted educational seed corpus that is not approved for production. Five-step smoke metrics do not establish useful language ability.

## Cross-device verification

- Byte GPT CPU/XPU maximum absolute logit difference: approximately 3.73e-7; greedy generation matched exactly.
- BPE GPT CPU/XPU maximum absolute logit difference: approximately 4.17e-7; greedy generation matched exactly.
- Both byte and BPE checkpoints passed OpenVINO CPU FP32, GPU FP32 and NPU FP16 greedy-generation parity for the tested prompt and fixed context.
- Prompt encoding uses BOS without prematurely appending EOS; generation terminates on EOS.
- The benchmark runner rejects over-context prompts rather than silently truncating them. On original benchmark v1, byte-BPE reduced aggregate prompt token count by 20.3% (2,419 to 1,928), but 15/20 prompts still exceeded the 64-token context for both tokenizers; this is token compression evidence, not model-quality evidence.
- Device parity is numerical consistency, not language quality. The tiny models still generate incoherent text.

## Evaluation harness

- Original benchmark v1: 20 Korean/English cases; several prompts exceed the tiny model's context window.
- Compact benchmark v2b revision: 20 Korean/English cases, all fit both byte and BPE checkpoint contexts; maximum prompt length 54/64 tokens; no prompt truncation. Benchmark SHA-256: 9ad01f6f9e5d0cf2ba57cd598f93a1019f9fe3c9a31f9adafd77da0182577a63.
- Categories: instruction following, arithmetic, extraction, classification, structured output, summarization and safety/prompt-injection handling.
- Canonical runner: scripts/run_benchmark.py discards expected answers before inference, verifies checkpoint/tokenizer provenance, refuses over-context prompts and stores raw outputs separately.
- Scorer supports strict exact text and semantic JSON object equality; missing, duplicate and unknown prediction IDs fail closed.
- Byte TinyGPT v4 and BPE TinyGPT v1 both scored 0/20 exact matches (0%) on the same compact-v2b benchmark; neither is admitted for company operations.
- Benchmark, predictions and score report SHA-256 hashes are recorded. Raw model outputs are not copied into score reports.
- Both benchmarks are evaluation-only and must never be used for training.

## Tests and verification

- CPU unit tests: 63 passed, 0 failed.
- XPU-environment unit tests: 63 passed, 0 failed.
- Benchmark JSONL: 20 unique IDs; both ko and en present.
- CPU/XPU parity report: PASS.
- OpenVINO CPU/GPU/NPU parity report: PASS.
- Training reports: valid train/validation/test metrics and checkpoints.
- Git ignore checks: both .venv-xpu and runs checkpoints are ignored.
- scripts/verify_lab.ps1: VERIFICATION=PASS on 2026-11-29 KST. It completed compilation, 63 CPU tests, 63 XPU-environment tests, Intel XPU probe, CPU/XPU parity, OpenVINO CPU/GPU/NPU parity, checkpoint/run provenance, byte/BPE benchmark artifact verification and Git ignore checks.
- Canonical benchmark runner completed both byte v4 and BPE v1 on all 20 compact-v2b cases with zero truncation. Both scored 0/20. Reports: runs/benchmark-cheonsang-tiny-byte-v4-v2b.json and runs/benchmark-cheonsang-tiny-bpe-v1-v2b.json.
- scripts/verify_benchmark_artifacts.py independently verifies both run reports, checkpoints, tokenizer/data provenance, prediction IDs/hashes, score reports and raw-output separation.
- Added a separate BPE model card: docs/MODEL-CARD-CHEONSANG-TINYGPT-BPE-V1-2026-11-29.md.
- Training output paths are restricted to new/empty children of runs/; more than five steps require a founder-supplied temperature below 75 C and an ISO-8601 timezone-aware reading no more than 120 seconds old.
- Every new checkpoint has a SHA-256 digest in report.json; generation and device-parity scripts verify the adjacent digest before loading. A tampered checkpoint test is included.
- No commit, push, merge, deployment, paid API, paid compute or external submission occurred.

## Explicitly blocked / not claimed

- CPU temperature remains unknown. The local LibreHardwareMonitor process is not running and its previous CSV data is stale. Do not use stale temperature as current telemetry.
- Training beyond five steps remains blocked unless a current CPU temperature is measured and supplied below 75 C.
- The previous Qwen2.5-0.5B-Instruct baseline remains a six-case 4/6 smoke result. A fresh read-only preflight at 2026-11-29 KST reports blockers ac_required, cpu_temperature_unknown and user_active; canAttempt=false, modelCalled=false, externalAuthorized=false and additional spend 0 KRW.
- Qwen2.5-1.5B preflight reports the same current blockers; canAttempt=false and modelCalled=false. Neither model was loaded or invoked by these preflight checks.
- Local model inference remains blocked until the existing power, live thermal, idle/user-activity and resource conditions are independently satisfied. No gate was relaxed.
- LoRA/QLoRA has not been attempted. XPU tensor support does not prove that PEFT, optimizer kernels, quantization or fine-tuning fit the laptop.
- RAG, model gateway, tool use, autonomous company work and employee task grants are not implemented by this research workspace.

## Next work

1. Keep the current byte-BPE tokenizer as a teaching prototype only; build a larger rights-reviewed corpus before designing a production tokenizer or training set.
2. Expand and independently review the held-out Korean/English task benchmark; keep it excluded from training. The current 20-case compact suite is only a smoke test.
3. Obtain live thermal telemetry through an approved, non-invasive sensor path; do not launch long training while temperature is unknown.
4. Re-run the existing Qwen 0.5B preflight only; inference is permitted only if all original gates pass.
5. Evaluate LoRA/QLoRA feasibility in a separate environment only after a measured memory/thermal budget and license review.
6. Design permission-aware RAG and a local gateway after the practical base-model baseline is repeatable.
7. Keep all model routing and external actions behind deterministic GUINYOON policy gates and independent human approval.

## Change control

The Career On repository contains extensive unrelated uncommitted work. All changes in this session were confined to research/cheonsang-llm plus this progress note. Do not commit or push the mixed worktree.
