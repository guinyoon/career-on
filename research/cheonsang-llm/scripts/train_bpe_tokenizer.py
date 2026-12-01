from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.data import split_corpus_lines
from cheonsang_llm.tokenizer import ByteBPETokenizer


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Train a deterministic byte-level BPE tokenizer on the training split only."
    )
    parser.add_argument("--vocab-size", type=int, default=384)
    parser.add_argument("--min-frequency", type=int, default=2)
    parser.add_argument("--output-dir", type=Path, default=Path("runs/bpe-tokenizer-v1"))
    args = parser.parse_args()

    corpus_path = ROOT / "data" / "toy_corpus.txt"
    train_lines, valid_lines, test_lines, corpus_hash = split_corpus_lines(corpus_path)

    runs_root = (ROOT / "runs").resolve()
    candidate = args.output_dir if args.output_dir.is_absolute() else ROOT / args.output_dir
    output_dir = candidate.resolve()
    if runs_root not in output_dir.parents:
        raise SystemExit("Output directory must be a child of runs/.")
    if output_dir.exists() and (not output_dir.is_dir() or any(output_dir.iterdir())):
        raise SystemExit(f"Output directory must be empty: {output_dir}")

    tokenizer = ByteBPETokenizer.train(
        train_lines,
        vocab_size=args.vocab_size,
        min_frequency=args.min_frequency,
    )
    output_dir.mkdir(parents=True, exist_ok=True)
    tokenizer_path = output_dir / "tokenizer.json"
    tokenizer_text = json.dumps(tokenizer.to_dict(), ensure_ascii=False, indent=2) + "\n"
    tokenizer_path.write_text(tokenizer_text, encoding="utf-8")
    tokenizer_hash = hashlib.sha256(tokenizer_path.read_bytes()).hexdigest()

    def compression(lines: list[str]) -> dict[str, float | int]:
        byte_count = sum(len(line.encode("utf-8")) for line in lines)
        token_count = sum(
            len(tokenizer.encode(line, add_special_tokens=False)) for line in lines
        )
        return {
            "utf8_bytes": byte_count,
            "tokens": token_count,
            "bytes_per_token": round(byte_count / token_count, 3) if token_count else 0.0,
        }

    report = {
        "status": "completed",
        "educational_only": True,
        "tokenizer_type": "byte-bpe",
        "vocab_size": tokenizer.vocab_size,
        "merge_count": len(tokenizer.merges),
        "min_frequency": args.min_frequency,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "training_source": {
            "path": "data/toy_corpus.txt",
            "sha256": corpus_hash,
            "train_lines": len(train_lines),
            "validation_lines": len(valid_lines),
            "test_lines": len(test_lines),
            "tokenizer_trained_on": "train split only",
        },
        "compression": {
            "train": compression(train_lines),
            "validation": compression(valid_lines),
            "test": compression(test_lines),
        },
        "tokenizer_file": "tokenizer.json",
        "tokenizer_sha256": tokenizer_hash,
        "limitations": [
            "Trained on a tiny educational corpus, not a production language corpus.",
            "Sequential line split is only a teaching baseline.",
            "Compression ratio does not measure language quality or generalization.",
        ],
    }
    (output_dir / "report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"OUTPUT_DIR={output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
