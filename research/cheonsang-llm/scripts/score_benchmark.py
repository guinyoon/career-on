from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.evaluation import score_responses


def read_jsonl(path: Path) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            value = json.loads(line)
        except json.JSONDecodeError as exc:
            raise SystemExit(f"{path}:{line_number}: invalid JSON: {exc}") from exc
        if not isinstance(value, dict):
            raise SystemExit(f"{path}:{line_number}: each JSONL line must be an object")
        rows.append(value)
    return rows


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Score model outputs against the fixed held-out benchmark."
    )
    parser.add_argument("predictions", type=Path)
    parser.add_argument("--benchmark", type=Path, default=ROOT / "data" / "benchmark-v1.jsonl")
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,79}", args.model_id):
        raise SystemExit("--model-id must contain only letters, numbers, dot, underscore or hyphen.")

    predictions_path = args.predictions if args.predictions.is_absolute() else ROOT / args.predictions
    benchmark_path = args.benchmark if args.benchmark.is_absolute() else ROOT / args.benchmark
    if not predictions_path.is_file():
        raise SystemExit(f"Predictions file not found: {predictions_path}")
    if not benchmark_path.is_file():
        raise SystemExit(f"Benchmark file not found: {benchmark_path}")

    report = score_responses(
        read_jsonl(benchmark_path),
        read_jsonl(predictions_path),
        model_id=args.model_id,
    )
    report["timestamp_utc"] = datetime.now(timezone.utc).isoformat()
    report["benchmark"] = {
        "path": str(benchmark_path),
        "sha256": sha256_file(benchmark_path),
    }
    report["predictions"] = {
        "path": str(predictions_path),
        "sha256": sha256_file(predictions_path),
        "raw_outputs_copied_to_report": False,
    }

    output_path = args.output
    if output_path is None:
        output_path = ROOT / "runs" / f"benchmark-{args.model_id.replace('/', '_')}.json"
    elif not output_path.is_absolute():
        output_path = ROOT / output_path
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.exists():
        raise SystemExit(f"Refusing to overwrite existing report: {output_path}")
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"REPORT={output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
