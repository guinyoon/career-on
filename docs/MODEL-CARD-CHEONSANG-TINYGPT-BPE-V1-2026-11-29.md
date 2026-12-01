# Model card — Cheonsang TinyGPT Byte-BPE v1

## Identity

- Model family: 천상천하유아독존
- Artifact: educational TinyGPT with byte-level BPE
- Checkpoint: runs/xpu-bpe-smoke-v1/model.pt
- Checkpoint SHA-256: 1ff32f23e64f54ccd80c994901a0f572704b0c0f621f68880cb2c8a449ba0caa
- Architecture: decoder-only GPT-style Transformer
- Parameters: 850,688
- Layers / heads / embedding: 4 / 4 / 128
- Context length: 64 tokens
- Tokenizer: deterministic byte-level BPE, vocabulary 384, 126 merges
- Tokenizer SHA-256: c3d520460bfa368239e9ea0e68fe7bff8725bd72df740a97fd9de61be6a97dbc
- Runtime: PyTorch 2.13.0+xpu on Intel Arc; CPU reference PyTorch 2.14.1+cpu; OpenVINO 2026.4.1

## Intended use

Educational study of:
- byte-level BPE merge learning and reversible tokenization;
- training the tokenizer on the training split only;
- vocabulary-size-dependent Transformer configuration;
- checkpoint/tokenizer/data provenance binding;
- CPU/XPU and OpenVINO CPU/GPU/NPU inference parity;
- evaluation-only benchmark separation.

## Not intended for

- company operations or employee replacement;
- autonomous tool use, external communication, publishing or submission;
- factual question answering or source-grounded research;
- legal, financial, medical, safety or other high-impact decisions;
- processing personal data, customer information, credentials or secrets.

## Training data and tokenizer provenance

- Source: data/toy_corpus.txt.
- Origin: original AI-assisted educational seed text created for this workspace.
- Rights: internal educational use only; not approved as a commercial or production training corpus.
- Stable split: 38 training lines, 5 validation lines, 5 test lines.
- Tokenizer was trained only on the 38 training lines; validation and test text were not used for merge learning.
- Source corpus SHA-256: cb6646ec9a2f2f6842d0f3cf817b47a4437bd2b38e0701a8814d6924a9182c40.
- Training split: 3,640 UTF-8 bytes compressed to 1,715 BPE tokens (2.122 bytes/token).
- Validation split: 464 UTF-8 bytes to 243 BPE tokens.
- Test split: 458 UTF-8 bytes to 244 BPE tokens.
- The evaluation-only benchmark v2 is excluded from training and tokenizer learning.

## Training evidence

Five optimizer steps on Intel Arc XPU:
- Train tokens: 1,791.
- Validation tokens: 253.
- Held-out test tokens: 254.
- Initial train loss: 5.9646; final train loss: 5.7125.
- Initial validation loss: 5.9657; final validation loss: 5.7397.
- Held-out test loss: 5.7644.

These metrics are a tiny smoke experiment on a repetitive educational corpus. They do not establish useful language capability.

## Runtime verification

- CPU/XPU maximum absolute logit difference: approximately 4.17e-7.
- Greedy generation token IDs matched exactly between CPU and Intel Arc XPU.
- OpenVINO CPU FP32, GPU FP32 and NPU FP16 each matched the PyTorch reference token-for-token for the tested prompt and fixed context.
- These are numerical parity checks, not proof of model quality or general device support.

## Task benchmark

- Dataset: data/benchmark-v2-compact.jsonl.
- Cases: 20, Korean 11 / English 9.
- Prompt context: maximum 64 tokens for a 64-token checkpoint; no prompt truncation.
- Strict exact/semantic-JSON result: 0/20 (0%).
- Report: runs/benchmark-cheonsang-tiny-bpe-v1-v2b.json.
- Benchmark SHA-256: 9ad01f6f9e5d0cf2ba57cd598f93a1019f9fe3c9a31f9adafd77da0182577a63.
- Raw model outputs are kept separately in an ignored predictions file; the score report does not copy them.

The 0/20 result confirms that this model is not capable of performing even this small set of basic tasks. Do not try to tune against the held-out benchmark; it must remain evaluation-only.

## Limitations and risks

- Extremely small parameter count and educational corpus.
- BPE vocabulary is learned from a tiny, narrow corpus and is not a general-purpose Korean tokenizer.
- Five optimizer steps are insufficient for meaningful language learning.
- Sequential split can produce topic/order bias.
- Exact-match scoring is strict and the benchmark is small, but 0/20 is still an unequivocal failure for operational use.
- No independent broad factuality, safety, robustness, calibration or adversarial evaluation has been performed.

## Admission status

NOT ADMITTED.

No employee identity, project task grant, personal-data access, tool permission, external-action permission or autonomous company authority is granted. Operational candidate evaluation must use a legally usable pretrained base model and a much stronger independent held-out suite, plus security, resource, thermal, permission and human-review gates.
