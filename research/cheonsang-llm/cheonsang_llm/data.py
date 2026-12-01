"""Small, deterministic byte-token dataset helpers."""

from __future__ import annotations

import hashlib
from pathlib import Path

import torch

from .tokenizer import ByteBPETokenizer, ByteTokenizer


def split_corpus_lines(
    path: Path,
    *,
    validation_fraction: float = 0.1,
    test_fraction: float = 0.1,
) -> tuple[list[str], list[str], list[str], str]:
    """Split source lines before tokenization and return the raw corpus digest.

    This stable sequential splitter is only for the educational seed corpus.
    Real company datasets require deduplication and group-aware splits.
    """
    if not 0.0 < validation_fraction < 0.5:
        raise ValueError("validation_fraction must be between 0 and 0.5")
    if not 0.0 < test_fraction < 0.5:
        raise ValueError("test_fraction must be between 0 and 0.5")
    if validation_fraction + test_fraction >= 0.5:
        raise ValueError("validation_fraction + test_fraction must be below 0.5")

    raw = path.read_bytes()
    text = raw.decode("utf-8")
    paragraphs = [line.strip() for line in text.splitlines() if line.strip()]
    if len(paragraphs) < 5:
        raise ValueError("corpus must contain at least five non-empty lines")

    train_end = int(len(paragraphs) * (1.0 - validation_fraction - test_fraction))
    valid_end = int(len(paragraphs) * (1.0 - test_fraction))
    if train_end < 1 or valid_end <= train_end or valid_end >= len(paragraphs):
        raise ValueError("corpus is too small for the requested train/validation/test split")

    digest = hashlib.sha256(raw).hexdigest()
    return (
        paragraphs[:train_end],
        paragraphs[train_end:valid_end],
        paragraphs[valid_end:],
        digest,
    )


def load_corpus(
    path: Path,
    tokenizer: ByteTokenizer | ByteBPETokenizer,
    *,
    validation_fraction: float = 0.1,
    test_fraction: float = 0.1,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, str]:
    """Load a UTF-8 corpus and tokenize its stable train/validation/test splits."""
    train_lines, valid_lines, test_lines, digest = split_corpus_lines(
        path,
        validation_fraction=validation_fraction,
        test_fraction=test_fraction,
    )

    def encode_lines(lines: list[str]) -> torch.Tensor:
        token_ids = [token for line in lines for token in tokenizer.encode(line)]
        if len(token_ids) < 3:
            raise ValueError("a dataset split contains too few tokens")
        return torch.tensor(token_ids, dtype=torch.long)

    return (
        encode_lines(train_lines),
        encode_lines(valid_lines),
        encode_lines(test_lines),
        digest,
    )


def get_batch(
    data: torch.Tensor,
    *,
    batch_size: int,
    block_size: int,
    device: torch.device,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Draw random next-token training windows."""
    if data.ndim != 1:
        raise ValueError("data must be a one-dimensional token tensor")
    if batch_size < 1:
        raise ValueError("batch_size must be positive")
    max_start = data.numel() - block_size - 1
    if max_start < 0:
        raise ValueError(
            f"dataset has {data.numel()} tokens; needs at least {block_size + 2}"
        )

    starts = torch.randint(0, max_start + 1, (batch_size,))
    x = torch.stack([data[int(start) : int(start) + block_size] for start in starts])
    y = torch.stack(
        [data[int(start) + 1 : int(start) + block_size + 1] for start in starts]
    )
    return x.to(device), y.to(device)


def get_eval_batch(
    data: torch.Tensor,
    *,
    batch_size: int,
    block_size: int,
    device: torch.device,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Return fixed, evenly spaced windows for repeatable evaluation."""
    if data.ndim != 1:
        raise ValueError("data must be a one-dimensional token tensor")
    if batch_size < 1:
        raise ValueError("batch_size must be positive")
    max_start = data.numel() - block_size - 1
    if max_start < 0:
        raise ValueError(
            f"dataset has {data.numel()} tokens; needs at least {block_size + 2}"
        )

    count = min(batch_size, max_start + 1)
    starts = torch.linspace(0, max_start, steps=count).round().to(torch.long)
    x = torch.stack([data[int(start) : int(start) + block_size] for start in starts])
    y = torch.stack(
        [data[int(start) + 1 : int(start) + block_size + 1] for start in starts]
    )
    return x.to(device), y.to(device)
