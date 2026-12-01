import json
import tempfile
import unittest
from pathlib import Path

from cheonsang_llm.checkpoint import sha256_file, verify_checkpoint_integrity


class CheckpointIntegrityTests(unittest.TestCase):
    def test_matching_report_digest_passes(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            checkpoint = root / "model.pt"
            checkpoint.write_bytes(b"test-checkpoint")
            report = {
                "checkpoint": "model.pt",
                "checkpoint_sha256": sha256_file(checkpoint),
            }
            (root / "report.json").write_text(
                json.dumps(report),
                encoding="utf-8",
            )
            self.assertEqual(verify_checkpoint_integrity(checkpoint), report["checkpoint_sha256"])

    def test_modified_checkpoint_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            checkpoint = root / "model.pt"
            checkpoint.write_bytes(b"original")
            (root / "report.json").write_text(
                json.dumps({
                    "checkpoint": "model.pt",
                    "checkpoint_sha256": sha256_file(checkpoint),
                }),
                encoding="utf-8",
            )
            checkpoint.write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                verify_checkpoint_integrity(checkpoint)

    def test_report_for_another_filename_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            checkpoint = root / "model.pt"
            checkpoint.write_bytes(b"checkpoint")
            (root / "report.json").write_text(
                json.dumps({
                    "checkpoint": "other.pt",
                    "checkpoint_sha256": sha256_file(checkpoint),
                }),
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "different checkpoint"):
                verify_checkpoint_integrity(checkpoint)

    def test_legacy_checkpoint_without_report_is_allowed(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            checkpoint = Path(folder) / "legacy.pt"
            checkpoint.write_bytes(b"legacy")
            self.assertIsNone(verify_checkpoint_integrity(checkpoint))


if __name__ == "__main__":
    unittest.main()
