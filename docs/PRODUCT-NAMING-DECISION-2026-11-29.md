# Product naming decision — 2026-11-29 KST

Status: founder-confirmed naming decision. This document supersedes conflicting naming in earlier drafts.

## Canonical names

| Layer | Canonical name | Meaning |
|---|---|---|
| Company / enterprise | Career On (커리온) | The independent AI-native company: strategy, business units, staff, finance, R&D, customers and operations |
| Operating software | GUINYOON (구인윤) | The program used to operate Career On: command desk, employee identities, workflow, messenger, administration, approvals, records and audit |
| In-house LLM | 천상천하유아독존 | Career On's internally researched and developed language-model family |

## Relationship

Career On is the company. GUINYOON is the integrated operating platform of that company. 천상천하유아독존 is an owned/developed AI technology asset and model family that can be routed to eligible tasks through GUINYOON.

Do not describe GUINYOON as the company or 천상천하유아독존 as the operating program. Do not merge the company, program and model into one product identity.

## LLM development decision

The founder selected a combined two-track approach:

1. **From-scratch learning/research track:** study and implement a small decoder-only Transformer, tokenizer, training loop, checkpoints and evaluation to understand the full LLM lifecycle. This is initially an educational/research model, not presumed production-grade.
2. **Practical adaptation track:** select a legally usable open-weight base model, evaluate it, build a reviewed Career On task dataset, fine-tune with LoRA/QLoRA where the hardware and software stack actually support it, quantize/optimize and evaluate against the untouched base model.
3. **RAG track:** connect approved company knowledge and evidence to the model separately from weight training. New company facts should normally be updated in the knowledge store, not repeatedly baked into model weights.

The from-scratch track and practical adaptation track are complementary, not competing projects. The practical adapted model is the first candidate for limited operational use; the small from-scratch model remains a research artifact until it proves useful.

## Initial operating environment

The initial primary environment is the founder's personal Windows laptop. The operating platform, local development, small-model inference experiments and evaluation harness should work on Windows first. No dedicated NVIDIA/CUDA GPU is assumed. The company must not require buying a GPU or paid cloud compute to begin.

Observed device snapshot on 2026-11-29:
- Samsung system model: 960QGK.
- CPU: Intel Core Ultra 7 155H (Meteor Lake-H).
- GPU: Intel Arc integrated graphics; Windows reports adapter memory around 2 GiB, which must not be treated as guaranteed dedicated VRAM.
- Physical RAM: 16 GiB (15.59 GiB visible).
- Free RAM at inspection: 3.63 GiB.
- C: free space at inspection: 40.1 GiB.
- Intel graphics driver: 32.0.101.8424.
- Python: 3.12.10.
- PyTorch: 2.14.1+cpu; torch.xpu.is_available() was false. This is a CPU-only installed build, not proof that the hardware cannot use XPU.
- transformers and peft are installed; OpenVINO and bitsandbytes were not installed at inspection.
- nvidia-smi was not present.

Resource values are a point-in-time snapshot, not permanent machine properties. Re-check free RAM, disk, AC power, CPU temperature and GPU driver before every heavy experiment.

## Hardware strategy and constraints

- Keep GUINYOON development and the initial LLM lab on Windows.
- First test an isolated Intel XPU-enabled PyTorch environment. Official PyTorch documentation lists Windows 11 support for Intel Core Ultra processors with built-in Arc graphics (Meteor Lake-H), and documents training and inference workflows; actual XPU availability must be verified on this exact machine.
- Evaluate OpenVINO as a separate Intel CPU/GPU/NPU inference path. Do not assume that a supported plugin means a specific model will fit or run quickly.
- Existing CPU-only Qwen 0.5B experiment remains a baseline, not a competent employee model. Its six-case strict exact-output score was 4/6.
- Existing Qwen 2.5 1.5B Q4 artifact is hash-verified but its prior execution gate was blocked by insufficient free RAM and unknown CPU temperature. Do not bypass that gate.
- Initial from-scratch training should be a tiny educational model sized by measured CPU/RAM throughput, starting in the low millions of parameters rather than promising a general-purpose LLM.
- Practical fine-tuning starts with the smallest suitable open-weight model and a short-context, low-batch experiment. 0.5B/1.5B are candidates to test, not a promise of feasibility. 7B+ fine-tuning is out of scope for this laptop until measured evidence supports it.
- If local fine-tuning is infeasible, preserve Windows as the main development/control environment and defer training to an explicitly approved, no-cost/available external GPU environment. No paid compute or provider call without explicit approval.
- Never install a large ML stack into the existing global Python environment or the main Career On runtime. Use an isolated research virtual environment and pinned dependencies.
- Do not reclaim RAM by killing user applications or relax thermal/resource gates.

## Dataset and IP policy

- Only use datasets and base-model weights whose licenses and usage conditions have been checked and recorded.
- Preserve source, license, acquisition date, version, checksum, filtering and split metadata.
- Exclude personal/sensitive information and secrets unless a separately approved lawful basis and data boundary exists; default is exclusion.
- Separate train, validation and held-out test sets. Prevent duplicates and test leakage.
- Human-reviewed high-quality work is eligible as training data only after rights, privacy and provenance checks.
- Raw model outputs are not automatically ground truth. Failed, unreviewed or hallucinated artifacts must not become positive training examples.
- Keep company knowledge retrieval (RAG) separate from model-weight training.

## Model quality and admission gates

Before an adapted model receives any employee task grant:
1. Reproduce the base-model baseline on a fixed evaluation suite.
2. Compare base vs fine-tuned model on held-out Korean and English tasks.
3. Test structured output, instruction following, extraction, summarization, domain tasks, refusal/safety and prompt-injection resistance.
4. Measure hallucination and source-grounding; require citations/evidence where the task needs them.
5. Measure latency, throughput, peak RAM/VRAM/shared memory, disk footprint and thermal behavior.
6. Record dataset/model/license/checksum, training config, software versions, random seed, metrics and evaluation report.
7. Require independent review and a narrowly scoped, read-only or sandboxed pilot before operational admission.

A successful model load or a single good answer is not competence evidence. The model cannot approve work, spend money, publish, submit, send correspondence, modify permissions or execute destructive actions.

## Implementation sequence

- LLM-00: freeze names, scope, dataset policy and baseline.
- LLM-01: read-only hardware/software inventory and isolated XPU/OpenVINO compatibility probes.
- LLM-02: build a tiny from-scratch Transformer tutorial implementation and reproducible training/evaluation scripts.
- LLM-03: create a clean, licensed, reviewed task dataset and held-out benchmark.
- LLM-04: evaluate a small open-weight base model; preserve the original baseline.
- LLM-05: test LoRA/QLoRA on Intel XPU only after device/runtime preflight; stop if memory/thermal/performance gates fail.
- LLM-06: compare base vs adapted model and produce an independent review packet.
- LLM-07: connect approved company knowledge through RAG.
- LLM-08: expose the model through a local, authenticated GUINYOON model gateway with employee identity, task grant, budget/resource policy and audit ledger.
- LLM-09: limited read-only pilot; operational admission only after all quality, security and resource gates pass.

## Change-control rules

The existing Career On repository has extensive uncommitted work. Preserve all modified and untracked files. Do not reset, clean, stash, bulk-reformat, commit, push, merge or deploy as part of this LLM project without a separate explicit instruction. Keep LLM work isolated under a dedicated research directory and add only focused files.
