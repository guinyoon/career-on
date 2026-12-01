# Model card — Cheonsang TinyGPT v1

## Identity

- Model family: 천상천하유아독존
- Artifact: educational TinyGPT, from-scratch track
- Checkpoint example: runs/xpu-smoke-v4/model.pt
- Checkpoint SHA-256: 4f9875b56dd90d381d1df3d366693490563ca636d1da26f2fb2507f218e1be85
- Architecture: decoder-only GPT-style Transformer
- Parameters: 834,560
- Tokenizer: UTF-8 byte tokenizer; vocabulary size 258
- Context length: 64 tokens
- Layers / heads / embedding: 4 / 4 / 128
- Training steps in recorded smoke: 5
- Runtime: PyTorch 2.13.0+xpu on Intel Arc, with CPU reference PyTorch 2.14.1+cpu

## Intended use

Educational study of:
- byte tokenization and special tokens;
- token/position embeddings;
- causal self-attention and masking;
- residual and feed-forward blocks;
- next-token cross-entropy training;
- AdamW, gradient clipping and checkpointing;
- CPU/XPU numerical parity and OpenVINO inference conversion.

## Not intended for

- company operations or employee replacement;
- autonomous tool use, external communication, publishing or submission;
- legal, financial, medical, safety or other high-impact decisions;
- factual question answering or source-grounded research;
- processing personal data, customer information, credentials or secrets.

## Training data

- Source: data/toy_corpus.txt.
- Origin: original AI-assisted educational seed text created for this workspace.
- Rights: internal educational use only; not approved as a commercial or production training corpus.
- Split: sequential train/validation/test by source line.
- Token counts: 3,716 / 474 / 468.
- Corpus SHA-256 is recorded in each run report.
- The evaluation-only benchmark in data/benchmark-v1.jsonl is not used for training.

## Evaluation evidence

A second byte-level BPE variant is tracked separately at `runs/xpu-bpe-smoke-v1`; its tokenizer was trained only on the training split and bound to the exact source corpus hash. It passed CPU/XPU and OpenVINO CPU/GPU/NPU generation parity. Its held-out test loss is 5.7644, so it is not evidence of a quality improvement over the byte-token baseline.

Five-step smoke on the same dataset and seed:
- XPU train loss: 5.5614 to 4.9556.
- XPU validation loss: 5.5888 to 4.9649.
- XPU held-out test loss: 5.0252.
- CPU train loss: 5.5614 to 4.9575.
- CPU validation loss: 5.5888 to 4.9668.
- CPU held-out test loss: 5.0267.
- CPU/XPU maximum absolute logit difference: approximately 3.73e-7.
- Greedy token generation matched exactly between CPU and XPU.
- OpenVINO CPU FP32, GPU FP32 and NPU FP16 generation matched the PyTorch reference exactly for the tested prompt and fixed block size.

The byte-token v4 checkpoint was also run against the revised 20-case compact Korean/English benchmark with no truncation: 0/20 exact matches (0%). Report: runs/benchmark-cheonsang-tiny-byte-v4-v2b.json. These are implementation smoke results, not a language capability score. The model's generated text remains incoherent and may contain invalid UTF-8 byte sequences.

## Limitations and risks

- Extremely small parameter count and corpus.
- Byte-level tokens are inefficient for Korean and other multilingual text.
- Five optimizer steps are insufficient for meaningful language learning.
- Sequential split can produce topic/order bias.
- No independent human review of task performance.
- No robustness, factuality, refusal, prompt-injection, calibration or broad domain evaluation.
- Numerical parity only shows that runtimes execute the same computation within the measured tolerance.

## Admission status

NOT ADMITTED.

No employee identity, project task grant, personal-data access, tool permission, external-action permission or autonomous company authority is granted. Any future operational candidate requires a legally usable base model, reviewed data, held-out evaluation, security testing, resource/thermal qualification, independent review and a narrowly scoped sandbox pilot.
