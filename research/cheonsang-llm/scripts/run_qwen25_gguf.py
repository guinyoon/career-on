from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]
EXPECTED_SHA256 = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
DEFAULT_MODEL = REPO / ".enterprise-models" / "qwen2.5-0.5b-instruct-q4_k_m.gguf"


def available_memory_gib() -> float | None:
    if os.name != "nt":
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
        description="Gated local OpenVINO GenAI inference for the existing Qwen2.5-0.5B GGUF."
    )
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    parser.add_argument("--device", choices=("CPU", "GPU"), default="GPU")
    parser.add_argument(
        "--prompt",
        default="한국어로 안녕하세요라고 한 문장만 답해 주세요.",
    )
    parser.add_argument("--max-new-tokens", type=int, default=16)
    parser.add_argument("--cpu-temperature-c", type=float, default=None)
    parser.add_argument("--confirm-development-inference", action="store_true")
    args = parser.parse_args()

    if not args.confirm_development_inference:
        raise SystemExit("Explicit development inference confirmation is required.")
    if args.cpu_temperature_c is None:
        raise SystemExit("Thermal gate: a current CPU temperature reading is required.")
    if not 0.0 < args.cpu_temperature_c < 75.0:
        raise SystemExit("Thermal gate: CPU temperature must be above 0 C and below 75 C.")
    if not 1 <= args.max_new_tokens <= 32:
        raise SystemExit("max-new-tokens must be between 1 and 32.")

    model_path = args.model if args.model.is_absolute() else (REPO / args.model)
    if not model_path.is_file():
        raise SystemExit(f"Model file not found: {model_path}")

    free_memory = available_memory_gib()
    if free_memory is None or free_memory < 4.0:
        raise SystemExit(
            f"Resource gate: at least 4.0 GiB free RAM is required; observed {free_memory}."
        )
    ac = ac_power_connected()
    if os.name == "nt" and ac is not True:
        raise SystemExit("Power gate: connect AC power before local model inference.")

    actual_hash = sha256_file(model_path)
    if actual_hash != EXPECTED_SHA256:
        raise SystemExit(
            f"Model integrity gate failed: expected {EXPECTED_SHA256}, got {actual_hash}."
        )

    import openvino
    import openvino_genai

    started = time.perf_counter()
    try:
        pipeline = openvino_genai.LLMPipeline(str(model_path), args.device)
        load_ms = (time.perf_counter() - started) * 1000.0

        generation_started = time.perf_counter()
        output = pipeline.generate(args.prompt, max_new_tokens=args.max_new_tokens)
        generation_ms = (time.perf_counter() - generation_started) * 1000.0
        result = {
            "status": "completed",
            "model": model_path.name,
            "model_sha256": actual_hash,
            "device": args.device,
            "openvino": openvino.__version__,
            "openvino_genai": getattr(openvino_genai, "__version__", "version-unreported"),
            "cpu_temperature_c_user_supplied": args.cpu_temperature_c,
            "free_memory_gib_before_load": round(free_memory, 3),
            "ac_power_connected": ac,
            "prompt": args.prompt,
            "max_new_tokens": args.max_new_tokens,
            "model_load_ms": round(load_ms, 2),
            "generation_ms": round(generation_ms, 2),
            "output": str(output),
            "limitations": [
                "Development-only inference smoke; not an employee competence evaluation.",
                "No tool calls, external actions, personal data or paid APIs are enabled.",
            ],
        }
    except Exception as exc:
        result = {
            "status": "failed",
            "model": model_path.name,
            "model_sha256": actual_hash,
            "device": args.device,
            "error": str(exc)[:3000],
        }
        raise
    finally:
        pass

    report_path = ROOT / "runs" / f"qwen25-gguf-{args.device.lower()}-report.json"
    report_path.write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    print(f"REPORT={report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
