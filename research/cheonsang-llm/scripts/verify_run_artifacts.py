from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cheonsang_llm.checkpoint import sha256_file, verify_checkpoint_integrity


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(sys.argv) < 2:
        raise SystemExit("usage: verify_run_artifacts.py RUN_NAME [RUN_NAME ...]")

    import torch

    summaries = []
    runs_root = (ROOT / "runs").resolve()
    for run_name in sys.argv[1:]:
        if not run_name or any(character not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_" for character in run_name):
            raise SystemExit(f"invalid run name: {run_name}")
        run_dir = (ROOT / "runs" / run_name).resolve()
        if runs_root not in run_dir.parents:
            raise SystemExit(f"run directory escaped runs/: {run_name}")

        report_path = run_dir / "report.json"
        checkpoint_path = run_dir / "model.pt"
        if not report_path.is_file():
            raise SystemExit(f"missing report: {report_path}")
        report = json.loads(report_path.read_text(encoding="utf-8"))

        test_loss = float(report["metrics"]["final_test_loss"])
        test_tokens = int(report["dataset"]["test_tokens"])
        if (
            report.get("status") != "completed"
            or report.get("educational_only") is not True
            or test_tokens <= 0
            or not math.isfinite(test_loss)
        ):
            raise SystemExit(f"invalid training report: {run_name}")

        digest = verify_checkpoint_integrity(checkpoint_path)
        if not digest:
            raise SystemExit(f"checkpoint digest is missing: {run_name}")

        checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
        tokenizer_report = report.get("tokenizer", {})
        tokenizer_digest = tokenizer_report.get("sha256")
        if checkpoint.get("tokenizer_sha256") != tokenizer_digest:
            raise SystemExit(f"checkpoint/tokenizer digest mismatch: {run_name}")

        if tokenizer_report.get("type") == "bpe":
            tokenizer_path = (ROOT / str(tokenizer_report.get("source", ""))).resolve()
            if runs_root not in tokenizer_path.parents or not tokenizer_path.is_file():
                raise SystemExit(f"BPE tokenizer path is invalid: {run_name}")
            actual_tokenizer_digest = sha256_file(tokenizer_path)
            if actual_tokenizer_digest != tokenizer_digest:
                raise SystemExit(f"BPE tokenizer file hash mismatch: {run_name}")
            tokenizer_manifest = json.loads(
                (tokenizer_path.parent / "report.json").read_text(encoding="utf-8")
            )
            if tokenizer_manifest.get("tokenizer_sha256") != tokenizer_digest:
                raise SystemExit(f"BPE tokenizer manifest mismatch: {run_name}")
        elif tokenizer_report.get("type") == "byte":
            canonical = json.dumps(
                checkpoint["tokenizer"], sort_keys=True
            ).encode("utf-8")
            if hashlib.sha256(canonical).hexdigest() != tokenizer_digest:
                raise SystemExit(f"byte tokenizer configuration hash mismatch: {run_name}")
        else:
            raise SystemExit(f"unsupported tokenizer type in run report: {run_name}")

        summaries.append(
            {
                "run": run_name,
                "device": report["device"],
                "test_tokens": test_tokens,
                "test_loss": test_loss,
                "checkpoint_sha256": digest,
                "status": "PASS",
            }
        )

    print(json.dumps({"status": "PASS", "runs": summaries}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
