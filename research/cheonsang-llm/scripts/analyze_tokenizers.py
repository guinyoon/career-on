from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.tokenizer import ByteBPETokenizer, ByteTokenizer


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Compare byte and byte-BPE prompt lengths without using benchmark answers."
    )
    parser.add_argument("--block-size", type=int, default=64)
    parser.add_argument(
        "--bpe-tokenizer",
        type=Path,
        default=Path("runs/bpe-tokenizer-v1/tokenizer.json"),
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("runs/tokenizer-benchmark-analysis-v1.json"),
    )
    args = parser.parse_args()
    if not 8 <= args.block_size <= 4096:
        raise SystemExit("--block-size must be between 8 and 4096")

    benchmark_path = ROOT / "data" / "benchmark-v1.jsonl"
    raw = benchmark_path.read_bytes()
    cases = []
    for line_number, line in enumerate(raw.decode("utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        row = json.loads(line)
        if not isinstance(row, dict) or not isinstance(row.get("id"), str):
            raise SystemExit(f"Invalid benchmark row at line {line_number}")
        if not isinstance(row.get("prompt"), str):
            raise SystemExit(f"Invalid prompt at line {line_number}")
        cases.append(
            {
                "id": row["id"],
                "language": row.get("language", "unknown"),
                "prompt": row["prompt"],
            }
        )

    bpe_path = args.bpe_tokenizer
    if not bpe_path.is_absolute():
        bpe_path = ROOT / bpe_path
    bpe_path = bpe_path.resolve()
    runs_root = (ROOT / "runs").resolve()
    if runs_root not in bpe_path.parents or not bpe_path.is_file():
        raise SystemExit("BPE tokenizer must be a file inside runs/.")
    bpe = ByteBPETokenizer.from_dict(json.loads(bpe_path.read_text(encoding="utf-8")))
    byte = ByteTokenizer()

    rows = []
    byte_counts: list[int] = []
    bpe_counts: list[int] = []
    byte_truncated = 0
    bpe_truncated = 0
    by_language: dict[str, dict[str, int]] = {}

    for case in cases:
        byte_count = len(byte.encode_prompt(case["prompt"]))
        bpe_count = len(bpe.encode_prompt(case["prompt"]))
        byte_counts.append(byte_count)
        bpe_counts.append(bpe_count)
        byte_truncated += byte_count > args.block_size
        bpe_truncated += bpe_count > args.block_size
        language = str(case["language"])
        group = by_language.setdefault(
            language,
            {"cases": 0, "byte_tokens": 0, "bpe_tokens": 0},
        )
        group["cases"] += 1
        group["byte_tokens"] += byte_count
        group["bpe_tokens"] += bpe_count
        rows.append(
            {
                "id": case["id"],
                "language": language,
                "byte_prompt_tokens": byte_count,
                "bpe_prompt_tokens": bpe_count,
                "byte_exceeds_context": byte_count > args.block_size,
                "bpe_exceeds_context": bpe_count > args.block_size,
            }
        )

    output_path = args.output if args.output.is_absolute() else ROOT / args.output
    output_path = output_path.resolve()
    if runs_root not in output_path.parents:
        raise SystemExit("Output report must be inside runs/.")
    if output_path.exists():
        raise SystemExit(f"Refusing to overwrite existing report: {output_path}")

    byte_total = sum(byte_counts)
    bpe_total = sum(bpe_counts)
    reduction = 1.0 - (bpe_total / byte_total) if byte_total else 0.0
    report = {
        "status": "completed",
        "evaluation_only_analysis": True,
        "benchmark_sha256": hashlib.sha256(raw).hexdigest(),
        "bpe_tokenizer_sha256": hashlib.sha256(bpe_path.read_bytes()).hexdigest(),
        "case_count": len(cases),
        "block_size": args.block_size,
        "expected_answers_used": False,
        "aggregate": {
            "byte_prompt_tokens": byte_total,
            "bpe_prompt_tokens": bpe_total,
            "token_reduction_fraction": round(reduction, 4),
            "byte_mean_tokens": round(statistics.mean(byte_counts), 2),
            "bpe_mean_tokens": round(statistics.mean(bpe_counts), 2),
            "byte_prompts_over_context": byte_truncated,
            "bpe_prompts_over_context": bpe_truncated,
        },
        "by_language": by_language,
        "cases": rows,
        "limitations": [
            "This measures token count only, not model quality or inference speed.",
            "The BPE tokenizer was trained on a tiny educational corpus, not the evaluation prompts.",
            "The evaluation benchmark must remain excluded from tokenizer and model training.",
        ],
        "created_utc": datetime.now(timezone.utc).isoformat(),
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"REPORT={output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
