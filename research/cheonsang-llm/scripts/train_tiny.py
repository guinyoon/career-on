from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import math
import os
import random
import sys
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def available_memory_gib() -> float | None:
    if os.name != "nt":
        try:
            pages = os.sysconf("SC_AVPHYS_PAGES")
            page_size = os.sysconf("SC_PAGE_SIZE")
            return pages * page_size / (1024**3)
        except (ValueError, OSError, AttributeError):
            return None

    class MemoryStatus(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    status = MemoryStatus()
    status.dwLength = ctypes.sizeof(MemoryStatus)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    return status.ullAvailPhys / (1024**3)


def ac_power_connected() -> bool | None:
    if os.name != "nt":
        return None

    class PowerStatus(ctypes.Structure):
        _fields_ = [
            ("ACLineStatus", ctypes.c_ubyte),
            ("BatteryFlag", ctypes.c_ubyte),
            ("BatteryLifePercent", ctypes.c_ubyte),
            ("SystemStatusFlag", ctypes.c_ubyte),
            ("BatteryLifeTime", ctypes.c_ulong),
            ("BatteryFullLifeTime", ctypes.c_ulong),
        ]

    status = PowerStatus()
    if not ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status)):
        return None
    if status.ACLineStatus == 1:
        return True
    if status.ACLineStatus == 0:
        return False
    return None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Train a tiny GPT model from scratch with byte or byte-BPE tokenization (educational only)."
    )
    parser.add_argument("--steps", type=int, default=5)
    parser.add_argument("--batch-size", type=int, default=2)
    parser.add_argument("--block-size", type=int, default=64)
    parser.add_argument("--learning-rate", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=20261129)
    parser.add_argument("--device", choices=("auto", "cpu", "xpu"), default="auto")
    parser.add_argument("--tokenizer-type", choices=("byte", "bpe"), default="byte")
    parser.add_argument("--bpe-tokenizer", type=Path, default=None)
    parser.add_argument("--cpu-threads", type=int, default=2)
    parser.add_argument("--cpu-temperature-c", type=float, default=None)
    parser.add_argument("--cpu-temperature-measured-at", type=str, default=None)
    parser.add_argument("--min-free-memory-gib", type=float, default=1.5)
    parser.add_argument("--output-dir", type=Path, default=None)
    return parser.parse_args()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = parse_args()
    if not 1 <= args.steps <= 100:
        raise SystemExit("--steps must be between 1 and 100")
    if args.steps > 5 and (
        args.cpu_temperature_c is None or args.cpu_temperature_measured_at is None
    ):
        raise SystemExit(
            "Thermal gate: more than 5 steps requires both --cpu-temperature-c "
            "and a timezone-aware --cpu-temperature-measured-at timestamp."
        )
    if args.cpu_temperature_c is not None:
        if not math.isfinite(args.cpu_temperature_c) or not 0.0 < args.cpu_temperature_c < 75.0:
            raise SystemExit("Thermal gate: CPU temperature must be finite, above 0 C and below 75 C.")
    if args.cpu_temperature_measured_at is not None:
        if args.cpu_temperature_c is None:
            raise SystemExit("A temperature timestamp cannot be supplied without a temperature.")
        try:
            measured_at = datetime.fromisoformat(
                args.cpu_temperature_measured_at.replace("Z", "+00:00")
            )
        except ValueError as exc:
            raise SystemExit("Temperature timestamp must be ISO-8601 with a timezone.") from exc
        if measured_at.tzinfo is None:
            raise SystemExit("Temperature timestamp must include a timezone.")
        age_seconds = (
            datetime.now(timezone.utc) - measured_at.astimezone(timezone.utc)
        ).total_seconds()
        if age_seconds < -10 or age_seconds > 120:
            raise SystemExit("Thermal gate: temperature reading must be no more than 120 seconds old.")
    if not math.isfinite(args.learning_rate) or not 1e-6 <= args.learning_rate <= 1e-2:
        raise SystemExit("--learning-rate must be finite and between 1e-6 and 1e-2")
    if not math.isfinite(args.min_free_memory_gib) or not 0.5 <= args.min_free_memory_gib <= 16:
        raise SystemExit("--min-free-memory-gib must be between 0.5 and 16")
    if not 1 <= args.batch_size <= 16 or not 8 <= args.block_size <= 256:
        raise SystemExit("batch-size must be 1..16 and block-size must be 8..256")
    if not 1 <= args.cpu_threads <= 4:
        raise SystemExit("--cpu-threads must be between 1 and 4")
    if args.tokenizer_type == "byte" and args.bpe_tokenizer is not None:
        raise SystemExit("--bpe-tokenizer is only valid with --tokenizer-type bpe")
    if args.tokenizer_type == "bpe" and args.bpe_tokenizer is None:
        raise SystemExit("--tokenizer-type bpe requires --bpe-tokenizer")

    from cheonsang_llm.tokenizer import (
        ByteBPETokenizer,
        ByteTokenizer,
        tokenizer_from_dict,
    )

    runs_root = (ROOT / "runs").resolve()
    if args.output_dir is None:
        run_dir = runs_root / datetime.now().strftime("tiny-%Y%m%d-%H%M%S")
    else:
        candidate = args.output_dir if args.output_dir.is_absolute() else ROOT / args.output_dir
        run_dir = candidate.resolve()
    if runs_root not in run_dir.parents:
        raise SystemExit("Output directory must be a new child of the research runs directory.")
    if run_dir.exists() and (not run_dir.is_dir() or any(run_dir.iterdir())):
        raise SystemExit(f"Output directory must be empty: {run_dir}")

    tokenizer_path: Path | None = None
    tokenizer_report: dict[str, object] | None = None
    if args.tokenizer_type == "byte":
        tokenizer = ByteTokenizer()
        tokenizer_digest = hashlib.sha256(
            json.dumps(tokenizer.to_dict(), sort_keys=True).encode("utf-8")
        ).hexdigest()
        tokenizer_source = "built-in UTF-8 byte tokenizer"
    else:
        assert args.bpe_tokenizer is not None
        tokenizer_candidate = (
            args.bpe_tokenizer
            if args.bpe_tokenizer.is_absolute()
            else ROOT / args.bpe_tokenizer
        )
        tokenizer_path = tokenizer_candidate.resolve()
        if runs_root not in tokenizer_path.parents or not tokenizer_path.is_file():
            raise SystemExit("BPE tokenizer must be a file inside the research runs directory.")
        tokenizer_values = json.loads(tokenizer_path.read_text(encoding="utf-8"))
        tokenizer = tokenizer_from_dict(tokenizer_values)
        if not isinstance(tokenizer, ByteBPETokenizer):
            raise SystemExit("The supplied tokenizer file is not a byte-BPE tokenizer.")
        tokenizer_digest = hashlib.sha256(tokenizer_path.read_bytes()).hexdigest()
        tokenizer_report_path = tokenizer_path.parent / "report.json"
        if not tokenizer_report_path.is_file():
            raise SystemExit("BPE tokenizer requires its adjacent report.json provenance manifest.")
        tokenizer_report = json.loads(tokenizer_report_path.read_text(encoding="utf-8"))
        if (
            tokenizer_report.get("status") != "completed"
            or tokenizer_report.get("tokenizer_type") != "byte-bpe"
            or tokenizer_report.get("tokenizer_file") != tokenizer_path.name
            or tokenizer_report.get("tokenizer_sha256") != tokenizer_digest
            or tokenizer_report.get("training_source", {}).get("tokenizer_trained_on") != "train split only"
        ):
            raise SystemExit("BPE tokenizer provenance manifest is invalid or does not match.")
        tokenizer_source = str(tokenizer_path.relative_to(ROOT))

    free_memory = available_memory_gib()
    if free_memory is None:
        raise SystemExit("Resource gate: available physical memory could not be measured.")
    if free_memory < args.min_free_memory_gib:
        raise SystemExit(
            f"Resource gate: only {free_memory:.2f} GiB RAM is free; "
            f"at least {args.min_free_memory_gib:.2f} GiB is required."
        )

    ac = ac_power_connected()
    if os.name == "nt" and ac is not True:
        raise SystemExit("Power gate: connect AC power before running training.")

    import torch

    from cheonsang_llm.data import get_batch, get_eval_batch, load_corpus
    from cheonsang_llm.model import GPTConfig, TinyGPT, count_parameters
    if args.device == "xpu":
        if not hasattr(torch, "xpu") or not torch.xpu.is_available():
            raise SystemExit("XPU requested but torch.xpu.is_available() is false.")
        device = torch.device("xpu")
    elif args.device == "cpu":
        device = torch.device("cpu")
    else:
        device = torch.device("xpu" if hasattr(torch, "xpu") and torch.xpu.is_available() else "cpu")

    torch.set_num_threads(args.cpu_threads)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        pass

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    if device.type == "xpu":
        torch.xpu.manual_seed(args.seed)

    corpus_path = ROOT / "data" / "toy_corpus.txt"
    train_data, valid_data, test_data, data_hash = load_corpus(corpus_path, tokenizer)
    if tokenizer_report is not None:
        training_source = tokenizer_report.get("training_source", {})
        if training_source.get("sha256") != data_hash:
            raise SystemExit("BPE tokenizer was trained from a different corpus revision.")
    if min(train_data.numel(), valid_data.numel(), test_data.numel()) < args.block_size + 2:
        raise SystemExit("Train, validation and test splits must each fit the selected block-size.")

    config = GPTConfig(
        vocab_size=tokenizer.vocab_size,
        block_size=args.block_size,
        n_layer=4,
        n_head=4,
        n_embd=128,
        dropout=0.0,
    )
    model = TinyGPT(config).to(device)
    run_dir.mkdir(parents=True, exist_ok=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.learning_rate)
    parameter_count = count_parameters(model)

    def evaluate(data: torch.Tensor, count: int = 1) -> float:
        model.eval()
        values: list[float] = []
        with torch.no_grad():
            for _ in range(count):
                x, y = get_eval_batch(
                    data,
                    batch_size=max(8, args.batch_size),
                    block_size=args.block_size,
                    device=device,
                )
                _, loss = model(x, y)
                assert loss is not None
                values.append(float(loss.item()))
        model.train()
        return sum(values) / len(values)

    initial_train_loss = evaluate(train_data)
    initial_valid_loss = evaluate(valid_data)

    step_losses: list[float] = []
    for step in range(1, args.steps + 1):
        model.train()
        x, y = get_batch(
            train_data,
            batch_size=args.batch_size,
            block_size=args.block_size,
            device=device,
        )
        optimizer.zero_grad(set_to_none=True)
        _, loss = model(x, y)
        if loss is None or not torch.isfinite(loss):
            raise RuntimeError(f"Non-finite training loss at step {step}")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
        optimizer.step()
        step_losses.append(float(loss.item()))

    final_train_loss = evaluate(train_data)
    final_valid_loss = evaluate(valid_data)
    final_test_loss = evaluate(test_data)
    if device.type == "xpu":
        torch.xpu.synchronize()

    checkpoint = {
        "format_version": 1,
        "model_config": config.to_dict(),
        "model_state_dict": {
            key: value.detach().to("cpu") for key, value in model.state_dict().items()
        },
        "tokenizer": tokenizer.to_dict(),
        "tokenizer_sha256": tokenizer_digest,
        "seed": args.seed,
        "dataset_sha256": data_hash,
        "training": {
            "steps": args.steps,
            "batch_size": args.batch_size,
            "learning_rate": args.learning_rate,
            "device": str(device),
            "tokenizer_type": args.tokenizer_type,
        },
    }
    checkpoint_path = run_dir / "model.pt"
    torch.save(checkpoint, checkpoint_path)
    checkpoint_digest = hashlib.sha256(checkpoint_path.read_bytes()).hexdigest()

    report = {
        "project": "천상천하유아독존",
        "experiment": "tiny-from-scratch-gpt",
        "status": "completed",
        "educational_only": True,
        "not_a_production_llm": True,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "python": sys.version,
        "torch": torch.__version__,
        "device": str(device),
        "xpu_available": bool(hasattr(torch, "xpu") and torch.xpu.is_available()),
        "cpu_temperature_c": args.cpu_temperature_c,
        "cpu_temperature_measured_at": args.cpu_temperature_measured_at,
        "temperature_source": "founder-supplied" if args.cpu_temperature_c is not None else "unknown",
        "ac_power_connected": ac,
        "free_memory_gib_before_torch_import": round(free_memory, 3),
        "parameter_count": parameter_count,
        "tokenizer": {
            "type": args.tokenizer_type,
            "vocab_size": tokenizer.vocab_size,
            "source": tokenizer_source,
            "sha256": tokenizer_digest,
        },
        "dataset": {
            "path": "data/toy_corpus.txt",
            "sha256": data_hash,
            "train_tokens": int(train_data.numel()),
            "validation_tokens": int(valid_data.numel()),
            "test_tokens": int(test_data.numel()),
            "license_note": "Original educational toy corpus in this repository; not a production dataset.",
        },
        "config": config.to_dict(),
        "metrics": {
            "initial_train_loss": initial_train_loss,
            "initial_validation_loss": initial_valid_loss,
            "final_train_loss": final_train_loss,
            "final_validation_loss": final_valid_loss,
            "final_test_loss": final_test_loss,
            "evaluation_windows": max(8, args.batch_size),
            "step_losses": step_losses,
            "last_step_loss": step_losses[-1],
            "training_loss_decreased": final_train_loss < initial_train_loss,
        },
        "limitations": [
            "Tiny model trained on a small educational corpus.",
            "The tokenizer and corpus are educational baselines, not production assets.",
            "Loss reduction does not establish factuality, reasoning, safety or employee competence.",
            "No external data, paid API or cloud compute was used.",
        ],
        "checkpoint": "model.pt",
        "checkpoint_sha256": checkpoint_digest,
    }
    (run_dir / "report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"RUN_DIR={run_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
