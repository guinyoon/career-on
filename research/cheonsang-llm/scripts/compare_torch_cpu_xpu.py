from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import torch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import verify_checkpoint_integrity
from cheonsang_llm.model import GPTConfig, TinyGPT
from cheonsang_llm.tokenizer import tokenizer_from_dict


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="Compare CPU and Intel XPU inference.")
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--prompt", default="커리온은")
    parser.add_argument("--max-new-tokens", type=int, default=8)
    args = parser.parse_args()

    if not hasattr(torch, "xpu") or not torch.xpu.is_available():
        raise SystemExit("Intel XPU is not available in this Python environment.")

    checkpoint_path = args.checkpoint
    if not checkpoint_path.is_absolute():
        checkpoint_path = ROOT / checkpoint_path
    verify_checkpoint_integrity(checkpoint_path)
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if checkpoint.get("format_version") != 1:
        raise SystemExit("Unsupported checkpoint format.")

    config = GPTConfig(**checkpoint["model_config"])
    tokenizer = tokenizer_from_dict(checkpoint["tokenizer"])
    cpu_model = TinyGPT(config)
    cpu_model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    cpu_model.eval()

    xpu_model = TinyGPT(config)
    xpu_model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    xpu_model.to("xpu").eval()

    prompt_ids = tokenizer.encode_prompt(args.prompt)
    cpu_input = torch.tensor([prompt_ids], dtype=torch.long)
    xpu_input = cpu_input.to("xpu")

    with torch.no_grad():
        cpu_logits, _ = cpu_model(cpu_input)
        xpu_logits, _ = xpu_model(xpu_input)
        torch.xpu.synchronize()
        xpu_logits_cpu = xpu_logits.cpu()

        cpu_generated = cpu_model.generate(
            cpu_input,
            max_new_tokens=args.max_new_tokens,
            eos_token_id=tokenizer.eos_id,
        )[0]
        xpu_generated = xpu_model.generate(
            xpu_input,
            max_new_tokens=args.max_new_tokens,
            eos_token_id=tokenizer.eos_id,
        )[0].cpu()
        torch.xpu.synchronize()

    difference = (cpu_logits - xpu_logits_cpu).abs()
    exact_generation_match = bool(torch.equal(cpu_generated, xpu_generated))
    logits_close = bool(torch.allclose(cpu_logits, xpu_logits_cpu, rtol=1e-3, atol=1e-3))

    report = {
        "status": "PASS" if logits_close and exact_generation_match else "NUMERICAL_DIVERGENCE",
        "torch_version": torch.__version__,
        "device": torch.xpu.get_device_name(0),
        "checkpoint": str(checkpoint_path),
        "prompt": args.prompt,
        "max_new_tokens": args.max_new_tokens,
        "logits": {
            "allclose_rtol_1e-3_atol_1e-3": logits_close,
            "max_absolute_error": float(difference.max().item()),
            "mean_absolute_error": float(difference.mean().item()),
        },
        "generation": {
            "exact_token_match": exact_generation_match,
            "cpu_text": tokenizer.decode(cpu_generated.tolist()),
            "xpu_text": tokenizer.decode(xpu_generated.tolist()),
        },
    }
    output_path = ROOT / "runs" / f"cpu-xpu-parity-{checkpoint_path.parent.name}.json"
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"REPORT={output_path}")
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
