import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BENCHMARK = ROOT / "data" / "benchmark-v1.jsonl"
SCRIPT = ROOT / "scripts" / "score_benchmark.py"


class ScoreCliTests(unittest.TestCase):
    def test_cli_scores_complete_predictions_without_copying_raw_outputs(self) -> None:
        benchmark = [
            json.loads(line)
            for line in BENCHMARK.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        predictions = [
            {"id": case["id"], "output": case["expected"]}
            for case in benchmark
        ]

        with tempfile.TemporaryDirectory() as folder:
            folder_path = Path(folder)
            predictions_path = folder_path / "predictions.jsonl"
            report_path = folder_path / "report.json"
            predictions_path.write_text(
                "\n".join(json.dumps(row, ensure_ascii=False) for row in predictions),
                encoding="utf-8",
            )
            result = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    str(predictions_path),
                    "--model-id",
                    "synthetic-test-fixture",
                    "--output",
                    str(report_path),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertEqual(report["summary"]["total"], 20)
            self.assertEqual(report["summary"]["correct"], 20)
            self.assertFalse(report["summary"]["raw_outputs_retained"])
            self.assertFalse(report["predictions"]["raw_outputs_copied_to_report"])

    def test_cli_rejects_path_like_model_id(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            predictions_path = Path(folder) / "predictions.jsonl"
            report_path = Path(folder) / "report.json"
            predictions_path.write_text("", encoding="utf-8")
            result = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    str(predictions_path),
                    "--model-id",
                    "../escape",
                    "--output",
                    str(report_path),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("--model-id", result.stderr)
            self.assertFalse(report_path.exists())


if __name__ == "__main__":
    unittest.main()
