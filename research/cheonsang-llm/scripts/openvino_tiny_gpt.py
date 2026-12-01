from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import openvino as ov
import torch
from torch import nn


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import verify_checkpoint_integrity
from cheonsang_llm.model import GPTConfig, TinyGPT


class LogitsOnly(nn.Module):
    def __init__(self, model: TinyGPT) -> None:
        super().__init__()
        self.model = model

    def forward(self, token_ids: torch.Tensor) -> torch.Tensor:
        logits, _ = self.model(token_ids)
        return logits


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Convert the educational tiny GPT to OpenVINO and compare inference."
    )
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--devices", nargs="+", default=["CPU", "GPU"])
    parser.add_argument("--sequence-length", type=int, default=16)
    args = parser.parse_args()

    checkpoint_path = args.checkpoint
    if not checkpoint_path.is_absolute():
        checkpoint_path = ROOT / checkpoint_path
    if not checkpoint_path.is_file():
        raise SystemExit(f"Checkpoint not found: {checkpoint_path}")

    verify_checkpoint_integrity(checkpoint_path)
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if checkpoint.get("format_version") != 1:
        raise SystemExit("Unsupported checkpoint format.")

    config = GPTConfig(**checkpoint["model_config"])
    if not 2 <= args.sequence_length <= config.block_size:
        raise SystemExit("sequence-length must fit the checkpoint block_size.")

    torch.set_num_threads(2)
    torch.manual_seed(20261129)
    model = TinyGPT(config)
    model.load_state_dict(checkpoint["model_state_dict"], strict=True)
    model.eval()
    wrapper = LogitsOnly(model).eval()

    token_ids = torch.tensor(
        [[256] + [index % 256 for index in range(args.sequence_length - 1)]],
        dtype=torch.long,
    )
    with torch.no_grad():
        expected = wrapper(token_ids).cpu().numpy()

    converted = ov.convert_model(wrapper, example_input=token_ids)
    converted.reshape({converted.input(0): [1, args.sequence_length]})
    core = ov.Core()
    report: dict[str, object] = {
        "project": "천상천하유아독존",
        "experiment": "tiny-gpt-openvino-inference",
        "openvino_version": ov.__version__,
        "checkpoint": str(checkpoint_path),
        "sequence_length": args.sequence_length,
        "devices": {},
    }

    for device in args.devices:
        if device not in core.available_devices:
            report["devices"][device] = {"status": "UNAVAILABLE"}
            continue
        try:
            precision = ov.Type.f16 if device == "NPU" else ov.Type.f32
            tolerance = 1e-2 if device == "NPU" else 1e-4
            compile_config = {
                ov.properties.hint.execution_mode: ov.properties.hint.ExecutionMode.ACCURACY,
                ov.properties.hint.inference_precision: precision,
            }
            compiled = core.compile_model(converted, device, compile_config)
            output = compiled([token_ids.numpy()])[compiled.output(0)]
            difference = np.abs(output - expected)
            max_abs_error = float(np.max(difference))
            report["devices"][device] = {
                "status": "PASS" if np.allclose(output, expected, rtol=tolerance, atol=tolerance) else "MISMATCH",
                "precision_hint": str(precision),
                "tolerance": tolerance,
                "execution_mode": "ACCURACY",
                "shape": list(output.shape),
                "max_absolute_error": max_abs_error,
                "mean_absolute_error": float(np.mean(difference)),
                "max_expected_absolute_value": float(np.max(np.abs(expected))),
                "all_finite": bool(np.isfinite(output).all()),
            }
        except Exception as exc:
            report["devices"][device] = {
                "status": "FAIL",
                "error": str(exc)[:2000],
            }

    output_path = ROOT / "runs" / "openvino-tiny-gpt-report.json"
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"REPORT={output_path}")
    failed = any(
        isinstance(item, dict) and item.get("status") in ("FAIL", "MISMATCH")
        for item in report["devices"].values()
    )
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
