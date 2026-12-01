from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import sha256_file, verify_checkpoint_integrity
from cheonsang_llm.tokenizer import ByteBPETokenizer, tokenizer_from_dict


def is_inside(path: Path, parent: Path) -> bool:
    return parent.resolve() in path.resolve().parents


def resolve_file(value: str, *, base: Path, allowed_parent: Path) -> Path:
    candidate = Path(value)
    resolved = candidate.resolve() if candidate.is_absolute() else (base / candidate).resolve()
    if not is_inside(resolved, allowed_parent) or not resolved.is_file():
        raise ValueError(f"recorded file is missing or outside its allowed directory: {value}")
    return resolved


def verify_tokenizer(checkpoint: dict[str, object], run_report: dict[str, object], runs_root: Path) -> str:
    tokenizer = tokenizer_from_dict(checkpoint["tokenizer"])
    digest = checkpoint.get("tokenizer_sha256")
    model_tokenizer = run_report.get("tokenizer")
    dataset = run_report.get("dataset")
    if (
        not isinstance(digest, str)
        or len(digest) != 64
        or not isinstance(model_tokenizer, dict)
        or model_tokenizer.get("sha256") != digest
        or not isinstance(dataset, dict)
        or checkpoint.get("dataset_sha256") != dataset.get("sha256")
    ):
        raise ValueError("checkpoint, tokenizer and dataset provenance do not match")

    if isinstance(tokenizer, ByteBPETokenizer):
        source = model_tokenizer.get("source")
        if not isinstance(source, str):
            raise ValueError("BPE tokenizer source path is missing")
        tokenizer_path = resolve_file(source, base=ROOT, allowed_parent=runs_root)
        manifest_path = tokenizer_path.parent / "report.json"
        if not manifest_path.is_file():
            raise ValueError("BPE tokenizer provenance manifest is missing")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        training_source = manifest.get("training_source")
        if (
            manifest.get("status") != "completed"
            or manifest.get("tokenizer_type") != "byte-bpe"
            or manifest.get("tokenizer_file") != tokenizer_path.name
            or manifest.get("tokenizer_sha256") != digest
            or not isinstance(training_source, dict)
            or training_source.get("tokenizer_trained_on") != "train split only"
            or training_source.get("sha256") != dataset.get("sha256")
            or sha256_file(tokenizer_path) != digest
            or json.loads(tokenizer_path.read_text(encoding="utf-8")) != tokenizer.to_dict()
        ):
            raise ValueError("BPE tokenizer provenance or file integrity check failed")
    else:
        canonical = json.dumps(tokenizer.to_dict(), sort_keys=True).encode("utf-8")
        if hashlib.sha256(canonical).hexdigest() != digest:
            raise ValueError("byte tokenizer configuration hash does not match checkpoint")
    return digest


def verify_pair(
    *,
    benchmark_path: Path,
    run_report_path: Path,
    score_path: Path,
    runs_root: Path,
    benchmark_hash: str,
    benchmark_ids: list[str],
) -> dict[str, object]:
    run_report = json.loads(run_report_path.read_text(encoding="utf-8"))
    score_report = json.loads(score_path.read_text(encoding="utf-8"))
    if (
        run_report.get("status") != "completed"
        or run_report.get("evaluation_only") is not True
        or run_report.get("expected_answers_used_for_inference") is not False
        or run_report.get("raw_outputs_stored_separately") is not True
        or run_report.get("prompt_truncation_count") != 0
        or run_report.get("case_count") != len(benchmark_ids)
        or run_report.get("benchmark_sha256") != benchmark_hash
        or run_report.get("benchmark") != str(benchmark_path.relative_to(ROOT))
        or int(run_report.get("max_prompt_tokens", 0)) > int(run_report.get("context_window", 0))
    ):
        raise ValueError(f"run report failed provenance/context checks: {run_report_path.name}")

    prediction_path = resolve_file(
        str(run_report["predictions_file"]),
        base=ROOT,
        allowed_parent=runs_root,
    )
    checkpoint_path = resolve_file(
        str(run_report["checkpoint"]),
        base=ROOT,
        allowed_parent=runs_root,
    )
    prediction_hash = sha256_file(prediction_path)
    checkpoint_hash = verify_checkpoint_integrity(checkpoint_path)
    if (
        prediction_hash != run_report.get("predictions_sha256")
        or checkpoint_hash != run_report.get("checkpoint_sha256")
    ):
        raise ValueError(f"prediction/checkpoint SHA-256 verification failed: {run_report_path.name}")

    checkpoint = __import__("torch").load(
        checkpoint_path,
        map_location="cpu",
        weights_only=True,
    )
    model_report_path = checkpoint_path.parent / "report.json"
    if not model_report_path.is_file():
        raise ValueError(f"model run report is missing: {model_report_path}")
    model_report = json.loads(model_report_path.read_text(encoding="utf-8"))
    tokenizer_hash = verify_tokenizer(checkpoint, model_report, runs_root)
    if (
        tokenizer_hash != run_report.get("tokenizer_sha256")
        or model_report.get("checkpoint_sha256") != checkpoint_hash
    ):
        raise ValueError(f"checkpoint/tokenizer metadata mismatch: {run_report_path.name}")

    predictions = [
        json.loads(line)
        for line in prediction_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    prediction_ids = [row.get("id") for row in predictions]
    if (
        len(predictions) != len(benchmark_ids)
        or prediction_ids != benchmark_ids
        or any(not isinstance(row.get("output"), str) for row in predictions)
    ):
        raise ValueError(f"prediction IDs do not match benchmark: {prediction_path.name}")

    summary = score_report.get("summary", {})
    score_benchmark = score_report.get("benchmark", {})
    score_predictions = score_report.get("predictions", {})
    score_cases = score_report.get("cases", [])
    if (
        score_report.get("status") != "scored"
        or score_report.get("model_id") != run_report.get("model_id")
        or summary.get("total") != len(benchmark_ids)
        or summary.get("missing_predictions") != 0
        or summary.get("raw_outputs_retained") is not False
        or score_predictions.get("raw_outputs_copied_to_report") is not False
        or score_benchmark.get("sha256") != benchmark_hash
        or score_predictions.get("sha256") != prediction_hash
        or [case.get("id") for case in score_cases] != benchmark_ids
        or any("output" in case for case in score_cases)
    ):
        raise ValueError(f"score report failed provenance/privacy checks: {score_path.name}")

    correct = int(summary.get("correct", -1))
    accuracy = float(summary.get("accuracy", float("nan")))
    if (
        not 0 <= correct <= len(benchmark_ids)
        or not math.isfinite(accuracy)
        or abs(accuracy - correct / len(benchmark_ids)) > 1e-9
    ):
        raise ValueError(f"score metrics are invalid: {score_path.name}")

    return {
        "model_id": run_report["model_id"],
        "device": run_report["device"],
        "correct": correct,
        "total": len(benchmark_ids),
        "accuracy": accuracy,
        "context_window": run_report["context_window"],
        "max_prompt_tokens": run_report["max_prompt_tokens"],
        "prompt_truncation_count": 0,
        "checkpoint_sha256": checkpoint_hash,
        "predictions_sha256": prediction_hash,
        "raw_outputs_retained_in_score_report": False,
    }


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    runs_root = (ROOT / "runs").resolve()
    data_root = (ROOT / "data").resolve()
    benchmark_path = data_root / "benchmark-v2-compact.jsonl"
    if not benchmark_path.is_file():
        raise SystemExit(f"benchmark is missing: {benchmark_path}")

    try:
        benchmark_raw = benchmark_path.read_bytes()
        benchmark_hash = hashlib.sha256(benchmark_raw).hexdigest()
        benchmark = [
            json.loads(line)
            for line in benchmark_raw.decode("utf-8").splitlines()
            if line.strip()
        ]
        if not benchmark or any(not isinstance(case, dict) for case in benchmark):
            raise ValueError("benchmark must contain JSON objects")
        benchmark_ids = [case.get("id") for case in benchmark]
        if (
            any(not isinstance(case_id, str) or not case_id for case_id in benchmark_ids)
            or len(set(benchmark_ids)) != len(benchmark_ids)
        ):
            raise ValueError("benchmark IDs are invalid or duplicated")

        pairs = [
            (
                runs_root / "xpu-smoke-v4-v2b-predictions-run-report.json",
                runs_root / "benchmark-cheonsang-tiny-byte-v4-v2b.json",
            ),
            (
                runs_root / "xpu-bpe-smoke-v1-v2b-predictions-run-report.json",
                runs_root / "benchmark-cheonsang-tiny-bpe-v1-v2b.json",
            ),
        ]
        results = []
        for run_report_path, score_path in pairs:
            if not run_report_path.is_file() or not score_path.is_file():
                raise ValueError(f"required evaluation artifact is missing: {run_report_path.name}")
            results.append(
                verify_pair(
                    benchmark_path=benchmark_path,
                    run_report_path=run_report_path,
                    score_path=score_path,
                    runs_root=runs_root,
                    benchmark_hash=benchmark_hash,
                    benchmark_ids=benchmark_ids,
                )
            )
    except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
        raise SystemExit(f"benchmark artifact verification failed: {exc}") from exc

    print(
        json.dumps(
            {
                "status": "PASS",
                "benchmark": str(benchmark_path.relative_to(ROOT)),
                "benchmark_cases": len(benchmark_ids),
                "benchmark_sha256": benchmark_hash,
                "models": results,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
