from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import sha256_file, verify_checkpoint_integrity
from cheonsang_llm.model import GPTConfig, TinyGPT
from cheonsang_llm.tokenizer import ByteBPETokenizer, tokenizer_from_dict


def safe_output_path(value: Path) -> Path:
    runs_root = (ROOT / "runs").resolve()
    candidate = value if value.is_absolute() else ROOT / value
    output_path = candidate.resolve()
    if runs_root not in output_path.parents:
        raise ValueError("Output file must be a new child of the research runs directory.")
    if output_path.exists():
        raise FileExistsError(f"Refusing to overwrite existing predictions: {output_path}")
    return output_path


def encode_prompt_within_context(tokenizer, prompt: str, block_size: int, case_id: str) -> list[int]:
    token_ids = tokenizer.encode_prompt(prompt)
    if len(token_ids) > block_size:
        raise ValueError(
            f"{case_id}: prompt has {len(token_ids)} tokens, "
            f"exceeding checkpoint context {block_size}; refusing silent truncation."
        )
    return token_ids


def load_benchmark(path: Path) -> tuple[list[dict[str, str]], str]:
    raw = path.read_bytes()
    cases: list[dict[str, str]] = []
    seen: set[str] = set()
    for line_number, line in enumerate(raw.decode("utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        value = json.loads(line)
        if not isinstance(value, dict):
            raise ValueError(f"benchmark line {line_number} must be a JSON object")
        case_id = value.get("id")
        prompt = value.get("prompt")
        if (
            not isinstance(case_id, str)
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,79}", case_id)
        ):
            raise ValueError(f"benchmark line {line_number} has no valid ID")
        if case_id in seen:
            raise ValueError(f"duplicate benchmark ID: {case_id}")
        if not isinstance(prompt, str) or not prompt:
            raise ValueError(f"benchmark case {case_id} has no valid prompt")
        seen.add(case_id)
        # Expected answers and scoring metadata are deliberately discarded before inference.
        cases.append({"id": case_id, "prompt": prompt})
    if not cases:
        raise ValueError("benchmark contains no cases")
    return cases, hashlib.sha256(raw).hexdigest()


def verify_tokenizer_provenance(
    checkpoint: dict[str, object],
    tokenizer,
    run_report: dict[str, object],
    runs_root: Path,
) -> str:
    tokenizer_digest = checkpoint.get("tokenizer_sha256")
    run_tokenizer = run_report.get("tokenizer")
    run_dataset = run_report.get("dataset")
    if (
        not isinstance(tokenizer_digest, str)
        or len(tokenizer_digest) != 64
        or not isinstance(run_tokenizer, dict)
        or run_tokenizer.get("sha256") != tokenizer_digest
        or not isinstance(run_dataset, dict)
        or checkpoint.get("dataset_sha256") != run_dataset.get("sha256")
    ):
        raise ValueError("Checkpoint, tokenizer and run-report provenance do not match.")

    if isinstance(tokenizer, ByteBPETokenizer):
        source = run_tokenizer.get("source")
        if not isinstance(source, str):
            raise ValueError("BPE tokenizer source path is missing.")
        tokenizer_path = (ROOT / source).resolve()
        if runs_root not in tokenizer_path.parents or not tokenizer_path.is_file():
            raise ValueError("BPE tokenizer must be a file inside the research runs directory.")
        manifest_path = tokenizer_path.parent / "report.json"
        if not manifest_path.is_file():
            raise ValueError("BPE tokenizer provenance manifest is missing.")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        training_source = manifest.get("training_source")
        if (
            manifest.get("status") != "completed"
            or manifest.get("tokenizer_type") != "byte-bpe"
            or manifest.get("tokenizer_file") != tokenizer_path.name
            or manifest.get("tokenizer_sha256") != tokenizer_digest
            or not isinstance(training_source, dict)
            or training_source.get("tokenizer_trained_on") != "train split only"
            or training_source.get("sha256") != run_dataset.get("sha256")
            or sha256_file(tokenizer_path) != tokenizer_digest
        ):
            raise ValueError("BPE tokenizer manifest or file integrity check failed.")
        tokenizer_file = json.loads(tokenizer_path.read_text(encoding="utf-8"))
        if tokenizer_file != tokenizer.to_dict():
            raise ValueError("Checkpoint BPE tokenizer differs from its source file.")
    else:
        canonical = json.dumps(tokenizer.to_dict(), sort_keys=True).encode("utf-8")
        if hashlib.sha256(canonical).hexdigest() != tokenizer_digest:
            raise ValueError("Byte tokenizer configuration hash does not match checkpoint.")

    return tokenizer_digest


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Generate evaluation-only predictions from a local TinyGPT checkpoint."
    )
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--benchmark", type=Path, default=Path("data/benchmark-v1.jsonl"))
    parser.add_argument("--device", choices=("cpu", "xpu"), default="cpu")
    parser.add_argument("--max-new-tokens", type=int, default=16)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--model-id", default=None)
    args = parser.parse_args()

    if not 1 <= args.max_new_tokens <= 64:
        raise SystemExit("--max-new-tokens must be between 1 and 64")
    if args.device == "xpu" and (
        not hasattr(torch, "xpu") or not torch.xpu.is_available()
    ):
        raise SystemExit("XPU requested but torch.xpu.is_available() is false.")

    runs_root = (ROOT / "runs").resolve()
    checkpoint_path = args.checkpoint if args.checkpoint.is_absolute() else ROOT / args.checkpoint
    checkpoint_path = checkpoint_path.resolve()
    if runs_root not in checkpoint_path.parents or not checkpoint_path.is_file():
        raise SystemExit("Checkpoint must be a file inside the research runs directory.")
    checkpoint_digest = verify_checkpoint_integrity(checkpoint_path)
    if checkpoint_digest is None:
        raise SystemExit("Benchmark inference requires a checkpoint with a verified report digest.")

    model_id = args.model_id or checkpoint_path.parent.name
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,79}", model_id):
        raise SystemExit("--model-id must contain only letters, numbers, dot, underscore or hyphen.")

    try:
        output_path = safe_output_path(args.output)
    except (ValueError, FileExistsError) as exc:
        raise SystemExit(str(exc)) from exc
    report_path = output_path.with_name(output_path.stem + "-run-report.json")
    temporary_path = output_path.with_suffix(output_path.suffix + ".tmp")
    if report_path.exists():
        raise SystemExit(f"Refusing to overwrite existing benchmark report: {report_path}")
    if temporary_path.exists():
        raise SystemExit(f"Refusing to overwrite stale temporary file: {temporary_path}")

    data_root = (ROOT / "data").resolve()
    benchmark_path = args.benchmark if args.benchmark.is_absolute() else ROOT / args.benchmark
    benchmark_path = benchmark_path.resolve()
    if data_root not in benchmark_path.parents or not benchmark_path.is_file():
        raise SystemExit("Benchmark must be a file inside the research data directory.")
    try:
        cases, benchmark_digest = load_benchmark(benchmark_path)
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
        raise SystemExit(f"Invalid benchmark: {exc}") from exc

    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if checkpoint.get("format_version") != 1:
        raise SystemExit("Unsupported checkpoint format.")
    run_report_path = checkpoint_path.parent / "report.json"
    if not run_report_path.is_file():
        raise SystemExit("Checkpoint run report is required.")
    run_report = json.loads(run_report_path.read_text(encoding="utf-8"))
    if run_report.get("status") != "completed" or run_report.get("educational_only") is not True:
        raise SystemExit("Checkpoint run report is not a completed educational experiment.")

    config = GPTConfig(**checkpoint["model_config"])
    tokenizer = tokenizer_from_dict(checkpoint["tokenizer"])
    if config.vocab_size != tokenizer.vocab_size:
        raise SystemExit("Checkpoint model vocabulary does not match tokenizer vocabulary.")
    try:
        tokenizer_digest = verify_tokenizer_provenance(
            checkpoint,
            tokenizer,
            run_report,
            runs_root,
        )
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Tokenizer provenance verification failed: {exc}") from exc

    torch.set_num_threads(2)
    model = TinyGPT(config)
    model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    device = torch.device(args.device)
    model.to(device)
    model.eval()

    predictions: list[dict[str, str]] = []
    prompt_token_counts: list[int] = []
    with torch.inference_mode():
        for index, case in enumerate(cases, start=1):
            try:
                prompt_ids = encode_prompt_within_context(
                    tokenizer,
                    case["prompt"],
                    config.block_size,
                    case["id"],
                )
            except ValueError as exc:
                raise SystemExit(str(exc)) from exc
            prompt_token_counts.append(len(prompt_ids))
            context = torch.tensor([prompt_ids], dtype=torch.long, device=device)
            output = model.generate(
                context,
                max_new_tokens=args.max_new_tokens,
                temperature=0.0,
                eos_token_id=tokenizer.eos_id,
            )
            generated_ids = output[0, len(prompt_ids):].detach().cpu().tolist()
            predictions.append(
                {
                    "id": case["id"],
                    "output": tokenizer.decode(generated_ids),
                }
            )
            print(f"[{index}/{len(cases)}] {case['id']} completed")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    prediction_text = "\n".join(
        json.dumps(row, ensure_ascii=False) for row in predictions
    ) + "\n"
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            newline="\n",
            dir=output_path.parent,
            prefix=".benchmark-",
            suffix=".tmp",
            delete=False,
        ) as stream:
            temporary_path = Path(stream.name)
            stream.write(prediction_text)
            stream.flush()
        if output_path.exists() or report_path.exists():
            raise SystemExit("Refusing to overwrite existing benchmark artifacts.")
        temporary_path.replace(output_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()

    report = {
        "status": "completed",
        "evaluation_only": True,
        "model_id": model_id,
        "checkpoint": str(checkpoint_path.relative_to(ROOT)),
        "checkpoint_sha256": checkpoint_digest,
        "tokenizer_sha256": tokenizer_digest,
        "device": str(device),
        "benchmark": str(benchmark_path.relative_to(ROOT)),
        "benchmark_sha256": benchmark_digest,
        "case_count": len(cases),
        "max_new_tokens": args.max_new_tokens,
        "context_window": config.block_size,
        "max_prompt_tokens": max(prompt_token_counts),
        "prompt_truncation_count": 0,
        "predictions_file": str(output_path.relative_to(ROOT)),
        "predictions_sha256": sha256_file(output_path),
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "expected_answers_used_for_inference": False,
        "raw_outputs_stored_separately": True,
        "limitations": [
            "This is a small smoke benchmark, not a representative capability evaluation.",
            "Prompts exceeding the checkpoint context are rejected; no silent truncation occurs.",
            "The tiny model is educational and is not admitted for company operations.",
        ],
    }
    report_text = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    report_temp = report_path.with_suffix(report_path.suffix + ".tmp")
    report_temp.write_text(report_text, encoding="utf-8")
    report_temp.replace(report_path)

    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"PREDICTIONS={output_path}")
    print(f"RUN_REPORT={report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
