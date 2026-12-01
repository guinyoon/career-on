# K-water AI competition workbench

This folder contains a **schema-only validator and research plan**. It does not contain the organizer's training/evaluation images, labels, model weights, or baseline package.

## Before touching the dataset
1. Register one real participant account on the official competition site and choose exactly one team. The rules prohibit multiple accounts or multiple teams per person.
2. Download the training package and local checker only after registration.
3. Keep all organizer-provided data and model files in a private local directory. Do not put images, labels, baseline weights, tokens, or credentials in GitHub or public storage.
4. The provided data may only be used for this competition. Delete it after the competition; winners must provide deletion confirmation.
5. External public data must be licensed and declared through the participant portal by 2026-12-06 23:59 KST. Do not use any evaluation images or label them.

## Official task snapshot
- Training: 1,045 accident-case images and labels.
- Evaluation: Public 200, Private 300.
- Input: one site photograph per prediction.
- Output: `/output/submission.jsonl`, one UTF-8 JSON object per manifest image, no BOM, at most 1 MiB per line.
- Hazard types: 11 codes; each photo may have 1–3 hazard codes or `no_visible_hazard`.
- Per hazard: observed evidence, actionable prevention, 0–3 references, and KOSHA 5×4 risk level.
- Public leaderboard: hazard-type Macro F1 is 70/100; evidence/prevention/legal-reference LLM scoring is 30/100.
- Final: Public 100 + Private 100 + qualitative 100. Qualitative: field usability 40, methodology contribution 30, reproducibility/handover 30.
- Inference: offline; NVIDIA L4 24GB, CPU 6, RAM 56 GiB; 30 minutes Public / 60 minutes Private including package install; ZIP <=20 GB.
- Baseline: Qwen3-VL-4B; the organizer's baseline is optional. The exact baseline and training data are available after registration.

## Local schema validation
Run this after the organizer's local checker and after generating predictions:

```powershell
python .\validate_submission.py --input-dir C:\private\kwater\public-input --output-dir C:\private\kwater\output
python -m unittest -v .\test_validate_submission.py
```

The validator checks format only. A successful result does **not** imply model accuracy, rule compliance beyond the checked schema, or eligibility for a prize.
