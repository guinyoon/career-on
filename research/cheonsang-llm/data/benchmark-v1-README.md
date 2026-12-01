# Benchmark v1 — fixed evaluation-only task set

- Dataset ID: cheonsang-benchmark-v1
- Cases: 20
- Languages: Korean and English
- Categories: instruction following, arithmetic, extraction, classification, structured output, summarization and safety/prompt-injection handling.
- Source: original AI-assisted prompts and expected answers written for this project on 2026-11-29 KST.
- External source text: none intentionally copied.
- Personal data/secrets: none intended.
- Rights status: internal evaluation-only use; not approved as a public or commercial benchmark.
- Intended use: compare unchanged base models and adapted candidates on the same fixed prompts.
- Scoring: exact normalized text or semantic JSON object equality.
- Raw model outputs: accepted from a separate predictions JSONL file and not copied into the score report.
- Training use: prohibited. Do not include benchmark prompts, expected answers, predictions or score artifacts in training data.
- Limitations: 20 cases are a smoke suite, not statistically representative; exact match penalizes semantically correct alternative wording; prompt-injection cases do not prove robust security.

## Prediction input format

One JSON object per line:

    {"id":"ko-instruction-001","output":"안전"}
    {"id":"en-instruction-001","output":"READY"}

Every benchmark ID must appear exactly once. Unknown, duplicate or missing IDs cause a hard failure.

## Scoring command

    .\.venv\Scripts\python.exe .\scripts\score_benchmark.py .\runs\<model-id>-predictions.jsonl --model-id <model-id>

The scorer creates a new JSON report under runs/ and refuses to overwrite an existing report. It records benchmark and prediction SHA-256 values, aggregate metrics and pass/fail per case, but does not retain raw output strings.

A 100% score on this small suite is not model admission evidence.
