from __future__ import annotations

import argparse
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
    parser = argparse.ArgumentParser(description="Generate text from a local tiny GPT checkpoint.")
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--max-new-tokens", type=int, default=64)
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--top-k", type=int, default=None)
    parser.add_argument("--device", choices=("cpu", "xpu"), default="cpu")
    args = parser.parse_args()

    if args.max_new_tokens < 0 or args.max_new_tokens > 256:
        raise SystemExit("--max-new-tokens must be between 0 and 256")
    if args.device == "xpu" and (not hasattr(torch, "xpu") or not torch.xpu.is_available()):
        raise SystemExit("XPU requested but torch.xpu.is_available() is false.")

    checkpoint_path = args.checkpoint
    if not checkpoint_path.is_absolute():
        checkpoint_path = ROOT / checkpoint_path
    verify_checkpoint_integrity(checkpoint_path)

    device = torch.device(args.device)
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if checkpoint.get("format_version") != 1:
        raise SystemExit("Unsupported checkpoint format.")

    config = GPTConfig(**checkpoint["model_config"])
    tokenizer = tokenizer_from_dict(checkpoint["tokenizer"])
    model = TinyGPT(config)
    model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    model.to(device)
    model.eval()

    prompt_ids = tokenizer.encode_prompt(args.prompt)
    context = torch.tensor([prompt_ids], dtype=torch.long, device=device)
    output = model.generate(
        context,
        max_new_tokens=args.max_new_tokens,
        temperature=args.temperature,
        top_k=args.top_k,
        eos_token_id=tokenizer.eos_id,
    )
    print(tokenizer.decode(output[0].detach().cpu().tolist()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
