from __future__ import annotations

import importlib.util
import json
import platform
import shutil
import subprocess
import sys
from pathlib import Path


def powershell_json(command: str):
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
        )
        if result.returncode != 0 or not result.stdout.strip():
            return {"error": result.stderr.strip() or f"exit={result.returncode}"}
        return json.loads(result.stdout)
    except Exception as exc:
        return {"error": str(exc)}


def module_present(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def torch_status():
    if not module_present("torch"):
        return {"installed": False}
    try:
        import torch

        xpu = getattr(torch, "xpu", None)
        return {
            "installed": True,
            "version": torch.__version__,
            "cuda_available": bool(torch.cuda.is_available()),
            "xpu_api": xpu is not None,
            "xpu_available": bool(xpu.is_available()) if xpu is not None else False,
            "xpu_device_count": int(xpu.device_count())
            if xpu is not None and xpu.is_available()
            else 0,
        }
    except Exception as exc:
        return {"installed": True, "error": str(exc)}


def main():
    ps = powershell_json(
        "$os=Get-CimInstance Win32_OperatingSystem; "
        "$cpu=Get-CimInstance Win32_Processor | Select-Object -First 1 Name; "
        "$gpu=Get-CimInstance Win32_VideoController | "
        "Select-Object Name,DriverVersion,AdapterRAM; "
        "[pscustomobject]@{CPU=$cpu.Name; GPU=@($gpu); "
        "TotalRAMGiB=[math]::Round($os.TotalVisibleMemorySize/1MB,2); "
        "FreeRAMGiB=[math]::Round($os.FreePhysicalMemory/1MB,2)} | "
        "ConvertTo-Json -Depth 4 -Compress"
    )
    disk = shutil.disk_usage(Path.cwd().anchor or ".")
    report = {
        "purpose": "read-only local LLM environment inventory",
        "python": sys.version,
        "platform": platform.platform(),
        "machine": platform.machine(),
        "hardware": ps,
        "system_drive_free_gib": round(disk.free / (1024**3), 2),
        "packages": {
            name: module_present(name)
            for name in ("transformers", "peft", "openvino", "bitsandbytes")
        },
        "torch": torch_status(),
        "network_used": False,
        "files_written": False,
        "external_actions": False,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
