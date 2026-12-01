"""Checkpoint integrity helpers."""

from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_checkpoint_integrity(checkpoint_path: Path) -> str | None:
    """Verify a checkpoint against its adjacent training report when present.

    Legacy or externally produced checkpoints without an adjacent digest report
    remain loadable, but a present digest must match exactly.
    """
    if not checkpoint_path.is_file():
        raise FileNotFoundError(checkpoint_path)

    report_path = checkpoint_path.parent / "report.json"
    if not report_path.is_file():
        return None

    report = json.loads(report_path.read_text(encoding="utf-8"))
    expected = report.get("checkpoint_sha256")
    if expected is None:
        return None
    if (
        not isinstance(expected, str)
        or len(expected) != 64
        or any(character not in "0123456789abcdef" for character in expected.lower())
    ):
        raise ValueError("checkpoint report contains an invalid SHA-256 value")
    if report.get("checkpoint") != checkpoint_path.name:
        raise ValueError("checkpoint report names a different checkpoint file")

    actual = sha256_file(checkpoint_path)
    if not hmac.compare_digest(actual, expected.lower()):
        raise ValueError("checkpoint SHA-256 does not match its training report")
    return actual
