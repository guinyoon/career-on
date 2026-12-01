# 천상천하유아독존 — in-house LLM research charter

Date: 2026-11-29 KST  
Owner: Career On  
Operating program: GUINYOON  
Status: founder-approved direction; research only until all model admission gates pass.

## 1. Objective

Develop Career On's own language-model capability in two complementary tracks:

- Learn the complete LLM lifecycle by implementing and training a tiny decoder-only Transformer from scratch.
- Build a practical company-specialized model by evaluating and fine-tuning a legally usable open-weight base model with LoRA/QLoRA where feasible.

Use RAG for changing company knowledge and source evidence. Do not confuse retrieval with fine-tuning or use fine-tuning as a substitute for a current evidence store.

## 2. Research tracks

### Track A — from-scratch LLM learning

Implement the core components in PyTorch:
- text normalization and tokenizer training;
- token embeddings and positional representation;
- causal self-attention and masking;
- feed-forward/MLP blocks, normalization and residual paths;
- decoder-only Transformer;
- next-token prediction and cross-entropy loss;
- AdamW optimizer, learning-rate schedule and gradient clipping;
- training/validation loops, checkpointing and deterministic seeds;
- sampling, inference and basic chat formatting;
- small held-out evaluation suite.

Start with a tiny model (initially approximately 1M–10M parameters, then resize only after measuring memory and training speed). Use a small, legally usable corpus. This track demonstrates understanding and produces a research artifact; it is not expected to match general-purpose assistants.

### Track B — practical open-weight adaptation

1. Inventory and license-check candidate base models.
2. Preserve a fixed, unmodified base-model baseline.
3. Build task examples from reviewed Career On work, with provenance and rights.
4. Deduplicate, redact sensitive data, and create train/validation/held-out splits.
5. Run a small LoRA/QLoRA feasibility experiment.
6. Compare base and adapted checkpoints on the same held-out suite.
7. Quantize/optimize for local inference only after quality is measured.
8. Publish a model card and internal admission report.

Candidate starting points include the already evaluated Qwen2.5-0.5B-Instruct artifact and the staged Qwen2.5-1.5B-Instruct Q4 artifact. They are candidates, not approved defaults. Re-check model licenses, exact file hashes and the previous resource/thermal gates before use.

### Track C — company knowledge with RAG

- Curate approved company documents, policies, project records and source evidence.
- Preserve document ID, author, version, timestamp, access classification, source URL/reference and checksum.
- Enforce employee and project permissions before retrieval.
- Return source references with answers.
- Support corrections, superseded versions and deletion/retention policies.
- Keep retrieval data separate from training corpora and model weights.

## 3. Windows-first hardware reality

The primary machine is a Samsung 960QGK with Intel Core Ultra 7 155H, Intel Arc integrated graphics, 16 GiB RAM, no NVIDIA/CUDA device, and approximately 40.1 GiB free C: space at the 2026-11-29 inspection. Free RAM was approximately 3.63 GiB before the PyTorch-loaded probe and 2.46 GiB during the later read-only probe with PyTorch imported. Intel reports about 2 GiB adapter memory; this is not a guarantee of 2 GiB dedicated VRAM because the graphics are integrated/shared.

Initial baseline Python environment (superseded for isolated research experiments by the verified environments below):
- Python 3.12.10
- PyTorch 2.14.1+cpu
- torch.xpu.is_available() == false in that CPU-only interpreter
- transformers installed
- peft installed
- OpenVINO not installed at initial inspection
- bitsandbytes not installed
- no nvidia-smi

Subsequent isolated verification on 2026-11-29 KST is recorded in docs/LLM-PROGRESS-2026-11-29.md: .venv-xpu uses PyTorch 2.13.0+xpu and reports Intel Arc XPU available; .venv uses PyTorch 2.14.1+cpu and OpenVINO 2026.4.1 with GenAI/tokenizers. Tiny GPT CPU/XPU training smoke and OpenVINO CPU/GPU/NPU inference parity passed. This does not establish long-run thermal capacity or model competence.

Interpretation: the original shared/system PyTorch interpreter remains CPU-only, but a separate .venv-xpu environment now activates Intel Arc XPU successfully on this exact laptop. The verified paths and limitations are recorded in docs/LLM-PROGRESS-2026-11-29.md. This does not establish long-run thermal capacity or compatibility with every training/quantization package. Official platform support is not a substitute for local runtime verification.

## 4. Initial execution policy

- Windows is the primary development and operating environment.
- Keep the existing Career On production/development Python environment untouched.
- Create a dedicated research virtual environment with pinned dependencies.
- First perform read-only driver, device, memory, temperature, disk and package inventory.
- Probe Intel PyTorch XPU and OpenVINO separately; do not assume either works merely because the documentation lists the platform.
- Run one experiment at a time, on AC power, with conservative memory limits and a hard stop on unknown temperature or low free RAM.
- Do not kill unrelated applications to free memory.
- Do not download multiple large checkpoints at once.
- Keep model weights and datasets outside Git; record hashes and license metadata.
- Do not use paid cloud GPUs or paid APIs without explicit approval.

## 5. Existing baseline

The prior Qwen2.5-0.5B-Instruct Q4_K_M CPU smoke test loaded and generated output. A six-case exact-output test scored 4/6; Korean instruction following and date extraction failed strict checks. This proves basic inference only, not reasoning, factuality, safety, tool use or employee competence.

The Qwen2.5-1.5B-Instruct Q4_K_M file was hash-verified, but the previous execution preflight blocked it because free host RAM was below the required 4 GiB and CPU temperature was unknown. Do not relax or bypass that gate.

## 6. Initial milestone plan

| Milestone | Deliverable | Exit condition |
|---|---|---|
| LLM-00 | Naming and research charter | Company/program/model names and two-track goal recorded |
| LLM-01 | Hardware/runtime baseline | Intel Arc PyTorch XPU and OpenVINO CPU/GPU/NPU smoke paths verified in isolated environments; long-run capacity remains unverified |
| LLM-02 | Tiny Transformer | 834,560-parameter GPT training/checkpoint/inference smoke passes on CPU and XPU; deterministic train/validation/test evaluation implemented; language quality not established |
| LLM-03 | Dataset + benchmark | 20-case Korean/English evaluation-only smoke suite created; production training corpus and independently reviewed representative benchmark remain pending |
| LLM-04 | Base-model baseline | Repeatable results on the held-out suite |
| LLM-05 | LoRA/QLoRA pilot | Feasible resource use and reproducible training |
| LLM-06 | Independent evaluation | Evidence-backed comparison against base model |
| LLM-07 | RAG prototype | Permission-aware source retrieval and citations |
| LLM-08 | GUINYOON gateway | Authenticated local inference with employee identity and audit |
| LLM-09 | Limited pilot | Read-only/sandboxed task grants after admission review |

## 7. Non-negotiable model admission rules

- No employee identity or task grant is created merely because a model file exists.
- No model may approve its own work or independently authorize external actions.
- The base model and adapted model are evaluated on the same held-out tests.
- No training example is accepted without rights, privacy, provenance and quality checks.
- No raw prompts, secrets or personal data are written to ordinary logs.
- A failed or unverified answer is not silently promoted to a success example.
- A successful load, token generation or smoke test is not competence evidence.
- Deterministic code remains responsible for routing, permissions, scheduling, cost caps and irreversible-action gates.
