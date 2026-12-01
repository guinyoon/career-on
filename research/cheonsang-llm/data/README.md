# Dataset provenance

## toy_corpus.txt

- Dataset ID: cheonsang-toy-corpus-v1
- Created: 2026-11-29 KST
- Content: short Korean educational statements about Transformers, model evaluation, Career On and safe automation.
- Origin: original AI-assisted seed text created for this research workspace; no external corpus was intentionally copied.
- Third-party source: none declared.
- Personal data/secrets: none intended.
- Rights status: internal educational use only; not yet approved as a production or commercial training dataset.
- Intended use: verify tokenizer, training, validation and checkpoint code paths.
- Known limitation: tiny and repetitive; it cannot establish useful language understanding or generalization.
- Split: stable sequential line split into train, validation and test by load_corpus. This is acceptable only for the toy smoke corpus and is not suitable for real company data.
- SHA-256: calculated and stored in each run's report.json.

## benchmark-v1.jsonl

See benchmark-v1-README.md. This is evaluation-only and must never be added to the training corpus.
