# K-water model and evaluation plan

## Objective
Optimize the actual scoring objective without violating the offline execution, privacy, data-use, and reproducibility rules.

## Stage 0 — participant-controlled data acquisition
- A participant must register and download the organizer's package.
- Store it outside the public Git repository, with local access restricted to the participant/team.
- Record SHA-256 hashes, file inventory, license and provenance in a private manifest.
- Do not upload organizer data or weights to GitHub, public drives, unrelated APIs, or other agents.

## Stage 1 — dataset audit (must wait for the official package)
- Parse `train.jsonl` and inspect the exact label schema before writing training code.
- Count images, hazard/no-visible-hazard ratio, per-class frequency, multi-label combinations, missing fields and malformed references.
- Detect exact/perceptual duplicate images locally. The organizer says there is no accident-case group ID; do not infer grouping from sample_id prefixes.
- Build a reproducible stratified train/validation split. Keep duplicate/near-duplicate images in the same split to reduce leakage.
- Report uncertainty and rare-class support; do not fabricate data counts.

## Stage 2 — controlled baseline comparison
1. Run the organizer's untouched baseline and local checker first.
2. Save baseline Macro F1 and per-class precision/recall/F1.
3. Compare one change at a time: preprocessing, image resolution, prompt, class thresholds, LoRA fine-tuning, and ensemble.
4. Prefer the simplest model that improves validation Macro F1 and still meets L4 24GB / 30-minute limits.

## Stage 3 — risk-type prediction (70 leaderboard points)
- Treat the 11 hazard codes as a multi-label classification problem; each image can contain 1–3 codes.
- Tune per-class thresholds on the held-out validation split only.
- Explicitly optimize Macro F1, not only micro accuracy.
- Calibrate the `no_visible_hazard` decision to control false negatives and false positives.
- Limit predictions to the three best-supported hazards. Never add a fourth.

## Stage 4 — grounded evidence and prevention (30 leaderboard points)
- Evidence must name only visible objects, locations, and work states in the photograph; cap at 240 characters.
- Prevention must be an actionable, hazard-specific sentence; cap at 480 characters.
- Retrieve legal references from the organizer-provided `assets/laws.jsonl` and select 0–3 clauses that actually support the prevention.
- Do not invent article numbers. Validate law IDs against the provided legal corpus.
- Keep the LLM output constrained to the official JSON schema. No external API at inference.

## Stage 5 — risk level (qualitative evaluation)
- Calculate the official 5×4 matrix deterministically: likelihood 1–5 × severity 1–4.
- Risk grade mapping: 1–3 매우낮음, 4–6 낮음, 7–8 보통, 9–12 약간높음, 13–15 높음, 16–20 매우높음.
- Store the rationale internally for the qualitative report, while the output contains only the required grade/score structure.

## Stage 6 — deployment and reproducibility
- ZIP must contain root `main.py`, `assets.json`, and `README.md`; model files and any required wheels must be local.
- Run fully offline; no external APIs, model downloads, or network access at inference.
- Test the exact L4 resource and time limits with the organizer's local checker.
- Run `validate_submission.py` for schema checks, then the organizer's local checker for official runtime checks.
- Fix deterministic seeds and document model/data/library provenance, versions, licenses, hardware, training time, and inference instructions.

## Hard gates
- No participant registration or external data notification is performed by this research desk.
- No evaluation images may be accessed, copied, labelled, or used for training.
- No participant credentials, API keys, or organizer dataset are stored in this repository.
- No model is described as trained or benchmarked until the real official training package has been used.
