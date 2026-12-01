from __future__ import annotations

import json
import sys
import time


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    import torch

    report: dict[str, object] = {
        "torch_version": torch.__version__,
        "xpu_api": hasattr(torch, "xpu"),
        "xpu_available": bool(hasattr(torch, "xpu") and torch.xpu.is_available()),
        "cuda_available": bool(torch.cuda.is_available()),
    }
    if not report["xpu_available"]:
        print(json.dumps(report, indent=2))
        return 2

    count = torch.xpu.device_count()
    report["xpu_device_count"] = count
    report["devices"] = []
    for index in range(count):
        report["devices"].append(
            {
                "index": index,
                "name": torch.xpu.get_device_name(index),
                "properties": str(torch.xpu.get_device_properties(index)),
            }
        )

    started = time.perf_counter()
    values = torch.arange(64, dtype=torch.float32, device="xpu")
    result = values * values + 1.0
    torch.xpu.synchronize()
    actual = result.cpu()
    expected = torch.arange(64, dtype=torch.float32) ** 2 + 1.0
    correct = bool(torch.equal(actual, expected))
    report["smoke_test"] = {
        "status": "PASS" if correct else "FAIL",
        "elements": int(actual.numel()),
        "exact_match": correct,
        "elapsed_ms": round((time.perf_counter() - started) * 1000.0, 3),
        "output_sample": actual[:8].tolist(),
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if correct else 1


if __name__ == "__main__":
    raise SystemExit(main())
