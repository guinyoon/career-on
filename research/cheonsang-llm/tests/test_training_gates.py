import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "train_tiny.py"
RUNS = ROOT / "runs"


class TrainingGateTests(unittest.TestCase):
    def run_preflight(self, *arguments: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(SCRIPT), *arguments],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )

    def test_more_than_five_steps_requires_temperature_and_timestamp(self) -> None:
        result = self.run_preflight("--steps", "6")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Thermal gate", result.stderr)

    def test_stale_temperature_timestamp_is_rejected(self) -> None:
        result = self.run_preflight(
            "--steps", "6",
            "--cpu-temperature-c", "42",
            "--cpu-temperature-measured-at", "2020-01-01T00:00:00+00:00",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("120 seconds", result.stderr)

    def test_high_temperature_is_rejected(self) -> None:
        result = self.run_preflight("--steps", "5", "--cpu-temperature-c", "75")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("below 75 C", result.stderr)

    def test_output_directory_cannot_escape_runs(self) -> None:
        result = self.run_preflight("--steps", "5", "--output-dir", "..\\..\\outside-lab")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("child of the research runs directory", result.stderr)

    def test_bpe_mode_requires_a_tokenizer_file(self) -> None:
        result = self.run_preflight("--steps", "5", "--tokenizer-type", "bpe")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("requires --bpe-tokenizer", result.stderr)

    def test_bpe_tokenizer_path_must_stay_inside_runs(self) -> None:
        result = self.run_preflight(
            "--steps", "5",
            "--tokenizer-type", "bpe",
            "--bpe-tokenizer", "..\\..\\outside\\tokenizer.json",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("inside the research runs directory", result.stderr)

    def test_nonempty_output_directory_is_rejected_before_training(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gate-test-", dir=RUNS) as folder:
            folder_path = Path(folder)
            (folder_path / "keep.txt").write_text("do not overwrite", encoding="utf-8")
            relative = folder_path.relative_to(ROOT)
            result = self.run_preflight("--steps", "5", "--output-dir", str(relative))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("must be empty", result.stderr)
            self.assertEqual((folder_path / "keep.txt").read_text(encoding="utf-8"), "do not overwrite")


if __name__ == "__main__":
    unittest.main()
