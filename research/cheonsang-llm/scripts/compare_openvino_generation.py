from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import torch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import verify_checkpoint_integrity
from cheonsang_llm.model import GPTConfig, TinyGPT
from cheonsang_llm.openvino_backend import OpenVINOGenerator
from cheonsang_llm.tokenizer import tokenizer_from_dict


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Compare greedy generation between PyTorch and OpenVINO devices."
    )
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--prompt", default="커리온은")
    parser.add_argument("--max-new-tokens", type=int, default=8)
    parser.add_argument("--devices", nargs="+", default=["CPU", "GPU", "NPU"])
    args = parser.parse_args()

    if not 0 <= args.max_new_tokens <= 32:
        raise SystemExit("max-new-tokens must be between 0 and 32")
    checkpoint_path = args.checkpoint
    if not checkpoint_path.is_absolute():
        checkpoint_path = ROOT / checkpoint_path

    verify_checkpoint_integrity(checkpoint_path)
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if checkpoint.get("format_version") != 1:
        raise SystemExit("Unsupported checkpoint format.")
    config = GPTConfig(**checkpoint["model_config"])
    tokenizer = tokenizer_from_dict(checkpoint["tokenizer"])
    model = TinyGPT(config)
    model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    model.eval()

    prompt_ids = tokenizer.encode_prompt(args.prompt)
    with torch.no_grad():
        torch_ids = model.generate(
            torch.tensor([prompt_ids], dtype=torch.long),
            max_new_tokens=args.max_new_tokens,
            eos_token_id=tokenizer.eos_id,
        )[0].tolist()

    report: dict[str, object] = {
        "project": "천상천하유아독존",
        "experiment": "greedy-generation-parity",
        "prompt": args.prompt,
        "max_new_tokens": args.max_new_tokens,
        "pytorch_reference": tokenizer.decode(torch_ids),
        "devices": {},
    }

    for device in args.devices:
        try:
            started = time.perf_counter()
            backend = OpenVINOGenerator(model, device=device)
            output_ids = backend.generate(
                prompt_ids,
                max_new_tokens=args.max_new_tokens,
                eos_token_id=tokenizer.eos_id,
            )
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            matches = [
                left == right for left, right in zip(torch_ids, output_ids, strict=True)
            ]
            report["devices"][device] = {
                "status": "PASS" if all(matches) else "NUMERICAL_DIVERGENCE",
                "precision": backend.precision,
                "exact_token_match": all(matches),
                "matching_tokens": sum(matches),
                "total_tokens": len(matches),
                "generated_text": tokenizer.decode(output_ids),
                "elapsed_ms_including_compile": round(elapsed_ms, 2),
            }
        except Exception as exc:
            report["devices"][device] = {
                "status": "FAIL",
                "error": str(exc)[:2000],
            }

    output_path = ROOT / "runs" / f"openvino-parity-{checkpoint_path.parent.name}.json"
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"REPORT={output_path}")
    failed = any(
        isinstance(item, dict) and item.get("status") == "FAIL"
        for item in report["devices"].values()
    )
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
