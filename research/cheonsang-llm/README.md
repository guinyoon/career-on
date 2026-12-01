# 천상천하유아독존 — LLM research workspace

Career On's in-house language-model research project. GUINYOON is the operating platform; 천상천하유아독존 is the internally researched model family.

This workspace is intentionally separate from the Career On application runtime. It contains research code and local experiment records only. It does not create employee identities, task grants, model approvals, or external-action permissions.

## Research tracks

1. **From-scratch learning:** a small decoder-only Transformer to verify tokenization, causal attention, next-token training, checkpoints and inference.
2. **Practical adaptation:** evaluate an eligible open-weight base model, curate rights-reviewed company-task examples, test LoRA/QLoRA only if the measured Windows/Intel stack and resource budget support it.
3. **RAG:** retrieve approved, permission-filtered company knowledge and evidence. RAG is not a substitute for model training; fine-tuning is not a substitute for a current evidence store.

The tiny from-scratch model is an educational artifact, not a useful general-purpose assistant. Its generated output can be nonsensical. A falling loss or successful device run is not evidence of factuality, reasoning, safety, or employee competence.

## Verified environment (2026-11-29 KST)

Primary machine: Windows 11, Intel Core Ultra 7 155H, Intel Arc integrated graphics, 16 GiB system RAM. Integrated graphics use shared system memory; the reported 8,103 MB XPU memory must not be interpreted as dedicated VRAM.

Two isolated Python environments are used. Pinned optional packages can be recreated with:

    .\.venv-xpu\Scripts\python.exe -m pip install -r requirements-xpu.txt
    .\.venv\Scripts\python.exe -m pip install -r requirements-openvino.txt

The CPU environment intentionally retains its existing CPU-only PyTorch installation; do not upgrade the main Career On Python runtime.

| Environment | Runtime | Verified use |
|---|---|---|
| .venv | Python 3.12.10, PyTorch 2.14.1+cpu, OpenVINO 2026.4.1, OpenVINO GenAI/tokenizers | CPU reference, OpenVINO CPU/GPU/NPU inference parity |
| .venv-xpu | Python 3.12.10, PyTorch 2.13.0+xpu, NumPy 2.5.4 | Intel Arc XPU tensor smoke, tiny GPT training, CPU/XPU parity |

Observed verification:
- Intel Arc XPU is available in .venv-xpu; a 64-element device computation matched the CPU reference exactly.
- The 834,560-parameter byte-level GPT completed a five-step training smoke on CPU and on Intel Arc XPU.
- CPU and XPU logits matched within rtol=1e-3, atol=1e-3; greedy generated token IDs matched exactly on the smoke prompt.
- OpenVINO inference parity passed on CPU (FP32), GPU (FP32), and NPU (FP16) for both byte and byte-BPE checkpoints at the tested fixed block size. This does not imply every model or sequence shape is supported.
- A deterministic 384-token byte-BPE tokenizer (126 merges) was trained on the training split only. On the toy corpus it reduced training tokens from 3,640 UTF-8 bytes to 1,715 BPE tokens; this is compression evidence, not language-quality evidence.
- The 850,688-parameter BPE GPT completed a five-step Intel Arc XPU smoke. CPU/XPU and OpenVINO CPU/GPU/NPU greedy-generation parity passed.
- The revised 20-case compact v2 benchmark was run with no prompt truncation (maximum prompt 54/64 tokens across both byte and BPE tokenizers). Both byte TinyGPT v4 and BPE TinyGPT v1 scored 0/20 exact matches and are explicitly not admitted for company use.
- Unit tests: 63 pass in the CPU environment and 63 pass in the XPU environment. Coverage includes tokenizers, benchmark loading/context guards, checkpoint integrity, causal masking, gradients, deterministic evaluation windows, train/validation/test split integrity and training gates.

Experiment artifacts are written under runs/ and are intentionally ignored by Git.

## Dataset policy

data/toy_corpus.txt is a small, original, AI-assisted educational seed corpus. It is not a licensed public benchmark and is not approved as production training data. Its source and limitations are recorded in data/README.md.

The loader produces sequential train/validation/test splits for this tiny teaching corpus. This is not sufficient for a real company dataset: practical training requires rights review, redaction, deduplication, group-aware splits, provenance and a held-out test set protected from tuning.

Never place secrets, credentials, personal data, private customer data or unlicensed third-party content in this workspace.

## Resource and safety gates

- Keep all dependencies in the dedicated research environments; do not alter Career On's main runtime.
- Do not kill unrelated applications to free memory.
- The training script requires AC power on Windows and at least 1.5 GiB free physical RAM.
- More than five training steps require a founder-supplied CPU-temperature reading below 75 C plus an ISO-8601 timezone-aware measurement timestamp no more than 120 seconds old. Unknown or stale temperature is rejected.
- Run one experiment at a time. Avoid long XPU/CPU runs when telemetry is unavailable.
- No paid GPU, paid API, external provider, automatic download, network action or external submission is authorized.
- No model may approve its own work or authorize tools, spending, publishing, submissions, messages or destructive actions.

## Quick verification

Run the full local verification from this directory:

    .\scripts\verify_lab.ps1

For the focused test suites:

    .\.venv\Scripts\python.exe -m unittest discover -s tests -v
    .\.venv-xpu\Scripts\python.exe -m unittest discover -s tests -v
    .\.venv-xpu\Scripts\python.exe .\scripts\probe_xpu.py

Five-step XPU training smoke (requires AC power and at least 1.5 GiB free RAM):

    .\.venv-xpu\Scripts\python.exe .\scripts\train_tiny.py --steps 5 --batch-size 2 --block-size 64 --device xpu

Use a new, empty --output-dir for each run. The script refuses to overwrite non-empty output directories.

Compare a checkpoint across CPU and XPU:

    .\.venv-xpu\Scripts\python.exe .\scripts\compare_torch_cpu_xpu.py .\runs\<run-name>\model.pt --prompt "커리온은" --max-new-tokens 8

OpenVINO parity:

    .\.venv\Scripts\python.exe .\scripts\compare_openvino_generation.py .\runs\<run-name>\model.pt --devices CPU GPU NPU

## Evaluation-only benchmark

- `data/benchmark-v1.jsonl` is the original 20-case Korean/English suite; several prompts exceed the tiny model's context window.
- `data/benchmark-v2-compact.jsonl` is the context-64 compact suite used for TinyGPT smoke evaluation. Its prompts and expected answers are evaluation-only and must never enter the training corpus.
- `scripts/run_benchmark.py` discards expected answers before inference, verifies checkpoint/tokenizer provenance, refuses prompt truncation, and stores raw outputs separately under runs/.
- `scripts/score_benchmark.py` rejects missing, duplicate and unknown IDs; JSON scoring rejects duplicate keys and non-standard constants. It records file hashes and metrics without copying raw model outputs into the score report.

Example:

    .\.venv\Scripts\python.exe .\scripts\run_benchmark.py .\runs\xpu-bpe-smoke-v1\model.pt --benchmark .\data\benchmark-v2-compact.jsonl --device cpu --max-new-tokens 48 --output .\runs\my-model-predictions.jsonl --model-id my-model
    .\.venv\Scripts\python.exe .\scripts\score_benchmark.py .\runs\my-model-predictions.jsonl --benchmark .\data\benchmark-v2-compact.jsonl --model-id my-model

Both the byte v4 and BPE v1 tiny models scored 0/20 exact matches on the revised compact-v2 benchmark. This small suite is a smoke test, not model-admission evidence. See data/benchmark-v1-README.md and data/benchmark-v2-compact-README.md.

## Existing practical base-model baseline

The separate Career On local-model pilot previously ran Qwen2.5-0.5B-Instruct Q4_K_M in a pinned, network-disabled container and recorded a strict six-case score of 4/6. That is only a small smoke suite. Further local Qwen inference is currently blocked until live temperature and resource preflight pass. The staged 1.5B model remains blocked. Do not bypass the existing gates or substitute the tiny educational model for the Qwen baseline.

## Milestones

- LLM-00: naming, scope and research charter — recorded.
- LLM-01: hardware/runtime baseline and isolated XPU/OpenVINO probes — verified for the tested paths.
- LLM-02: tiny from-scratch byte and byte-BPE Transformer, CPU/XPU and OpenVINO CPU/GPU/NPU paths — smoke path verified; 20-case compact benchmark score 0/20. Model cards: docs/MODEL-CARD-CHEONSANG-TINYGPT-V1-2026-11-29.md and docs/MODEL-CARD-CHEONSANG-TINYGPT-BPE-V1-2026-11-29.md.
- LLM-03: reviewed company-task dataset and held-out benchmark — not yet complete.
- LLM-04: repeatable base-model baseline — prior Qwen 0.5B six-case smoke only; broader suite pending.
- LLM-05: LoRA/QLoRA feasibility — not started; do not infer feasibility from XPU smoke.
- LLM-06: independent evaluation and model card — pending.
- LLM-07: permission-aware RAG — pending.
- LLM-08: authenticated GUINYOON local model gateway — pending and blocked by admission gates.
