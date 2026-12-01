# Benchmark v2 compact — evaluation only

- Dataset ID: cheonsang-benchmark-v2-compact
- Cases: 20
- Languages: Korean and English
- Revision: compact v2b prompt set; SHA-256 `9ad01f6f9e5d0cf2ba57cd598f93a1019f9fe3c9a31f9adafd77da0182577a63`.
- Context target: 64 tokens or fewer for both the UTF-8 byte tokenizer and the recorded byte-BPE tokenizer; observed maximum is 54 tokens.
- Categories: instruction following, arithmetic, extraction, classification, structured output, summarization and prompt-injection handling.
- Source: original AI-assisted prompts and expected answers written for this project on 2026-11-29 KST.
- External source text: none intentionally copied.
- Personal data/secrets: none intended.
- Rights status: internal evaluation-only use; not approved as a public or commercial benchmark.
- Intended use: smoke evaluation of the educational context-64 byte and byte-BPE models. This is not a representative benchmark.
- Training use: prohibited. Do not include prompts, expected answers, predictions or score artifacts in training data.

## Why v2 exists

Benchmark v1 contains several prompts longer than the 64-token context window of the educational TinyGPT. Silently truncating those prompts would produce misleading scores. Benchmark v2 uses compact prompts that fit both byte and BPE context windows; the canonical runner refuses over-context prompts.

## Prediction and scoring

    .\.venv\Scripts\python.exe .\scripts\run_benchmark.py .\runs\xpu-bpe-smoke-v1\model.pt --benchmark .\data\benchmark-v2-compact.jsonl --device cpu --output .\runs\bpe-v2-predictions.jsonl --model-id cheonsang-tiny-bpe-v1-v2
    .\.venv\Scripts\python.exe .\scripts\score_benchmark.py .\runs\bpe-v2-predictions.jsonl --benchmark .\data\benchmark-v2-compact.jsonl --model-id cheonsang-tiny-bpe-v1-v2

The scorer writes a separate report without copying raw model outputs. Keep prediction files private and ignored by Git.

## Recorded result (current v2b revision)

- Byte TinyGPT v4: 0/20 exact matches. Report: `runs/benchmark-cheonsang-tiny-byte-v4-v2b.json`.
- Byte-BPE TinyGPT v1: 0/20 exact matches. Report: `runs/benchmark-cheonsang-tiny-bpe-v1-v2b.json`.
- Both runs used all 20 prompts without truncation; maximum prompt length was 54/64 tokens.
- Earlier `*-v2.json` score files refer to a prior benchmark hash and are historical only; use the v2b reports for this file revision.
- These results confirm neither tiny model is fit for company tasks.
