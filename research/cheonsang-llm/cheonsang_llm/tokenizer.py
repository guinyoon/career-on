"""Reversible byte and byte-level BPE tokenizers."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

BYTE_VOCAB_SIZE = 256
BOS_ID = 256
EOS_ID = 257
BASE_VOCAB_SIZE = 258
VOCAB_SIZE = BASE_VOCAB_SIZE


@dataclass(frozen=True)
class ByteTokenizer:
    """Simple reversible UTF-8 byte tokenizer; baseline for tiny experiments."""

    vocab_size: int = VOCAB_SIZE
    bos_id: int = BOS_ID
    eos_id: int = EOS_ID

    def encode(self, text: str, *, add_special_tokens: bool = True) -> list[int]:
        if not isinstance(text, str):
            raise TypeError("text must be str")
        token_ids = list(text.encode("utf-8"))
        if add_special_tokens:
            return [self.bos_id, *token_ids, self.eos_id]
        return token_ids

    def encode_prompt(self, text: str) -> list[int]:
        """Encode an inference prompt with BOS but without a premature EOS."""
        return [self.bos_id, *self.encode(text, add_special_tokens=False)]

    def decode(self, token_ids: list[int], *, skip_special_tokens: bool = True) -> str:
        raw = bytearray()
        for token_id in token_ids:
            value = int(token_id)
            if 0 <= value < BYTE_VOCAB_SIZE:
                raw.append(value)
            elif value in (self.bos_id, self.eos_id) and skip_special_tokens:
                continue
            else:
                raise ValueError(f"unknown token id: {value}")
        return raw.decode("utf-8", errors="replace")

    def to_dict(self) -> dict[str, int | str]:
        return {
            "type": "utf8-byte",
            "vocab_size": self.vocab_size,
            "bos_id": self.bos_id,
            "eos_id": self.eos_id,
        }

    @classmethod
    def from_dict(cls, values: dict[str, object]) -> "ByteTokenizer":
        if values.get("type") != "utf8-byte":
            raise ValueError("unsupported tokenizer type")
        tokenizer = cls(
            vocab_size=int(values["vocab_size"]),
            bos_id=int(values["bos_id"]),
            eos_id=int(values["eos_id"]),
        )
        if (
            tokenizer.vocab_size != BASE_VOCAB_SIZE
            or tokenizer.bos_id != BOS_ID
            or tokenizer.eos_id != EOS_ID
        ):
            raise ValueError("byte tokenizer vocabulary or special token IDs do not match")
        return tokenizer


@dataclass(frozen=True)
class ByteBPETokenizer:
    """Deterministic byte-level BPE tokenizer with recursively reversible merges."""

    merges: tuple[tuple[int, int], ...]
    bos_id: int = BOS_ID
    eos_id: int = EOS_ID

    def __post_init__(self) -> None:
        if self.bos_id != BOS_ID or self.eos_id != EOS_ID:
            raise ValueError("byte-BPE special token IDs must be 256 and 257")
        for index, pair in enumerate(self.merges):
            if len(pair) != 2:
                raise ValueError("each BPE merge must contain exactly two token IDs")
            left, right = pair
            current_id = BASE_VOCAB_SIZE + index
            if (
                type(left) is not int
                or type(right) is not int
                or left in (BOS_ID, EOS_ID)
                or right in (BOS_ID, EOS_ID)
                or not (0 <= left < current_id and 0 <= right < current_id)
            ):
                raise ValueError(f"merge {index} references an unavailable or special token")

    @property
    def vocab_size(self) -> int:
        return BASE_VOCAB_SIZE + len(self.merges)

    @classmethod
    def train(
        cls,
        texts: list[str],
        *,
        vocab_size: int = 384,
        min_frequency: int = 2,
    ) -> "ByteBPETokenizer":
        if not BASE_VOCAB_SIZE <= vocab_size <= 8192:
            raise ValueError("vocab_size must be between 258 and 8192")
        if min_frequency < 1:
            raise ValueError("min_frequency must be positive")
        sequences = [list(text.encode("utf-8")) for text in texts if text]
        if not sequences:
            raise ValueError("at least one non-empty training text is required")

        merges: list[tuple[int, int]] = []
        while BASE_VOCAB_SIZE + len(merges) < vocab_size:
            counts: Counter[tuple[int, int]] = Counter()
            for sequence in sequences:
                counts.update(zip(sequence, sequence[1:]))
            if not counts:
                break

            best_pair, frequency = min(
                counts.items(),
                key=lambda item: (-item[1], item[0]),
            )
            if frequency < min_frequency:
                break

            new_token_id = BASE_VOCAB_SIZE + len(merges)
            merges.append(best_pair)
            updated_sequences: list[list[int]] = []
            for sequence in sequences:
                output: list[int] = []
                index = 0
                while index < len(sequence):
                    if (
                        index + 1 < len(sequence)
                        and sequence[index] == best_pair[0]
                        and sequence[index + 1] == best_pair[1]
                    ):
                        output.append(new_token_id)
                        index += 2
                    else:
                        output.append(sequence[index])
                        index += 1
                updated_sequences.append(output)
            sequences = updated_sequences

        return cls(merges=tuple(merges))

    def encode(self, text: str, *, add_special_tokens: bool = True) -> list[int]:
        if not isinstance(text, str):
            raise TypeError("text must be str")
        token_ids = list(text.encode("utf-8"))
        for merge_index, pair in enumerate(self.merges):
            merged_id = BASE_VOCAB_SIZE + merge_index
            output: list[int] = []
            index = 0
            while index < len(token_ids):
                if (
                    index + 1 < len(token_ids)
                    and token_ids[index] == pair[0]
                    and token_ids[index + 1] == pair[1]
                ):
                    output.append(merged_id)
                    index += 2
                else:
                    output.append(token_ids[index])
                    index += 1
            token_ids = output
        if add_special_tokens:
            return [self.bos_id, *token_ids, self.eos_id]
        return token_ids

    def encode_prompt(self, text: str) -> list[int]:
        return [self.bos_id, *self.encode(text, add_special_tokens=False)]

    def decode(self, token_ids: list[int], *, skip_special_tokens: bool = True) -> str:
        pieces = [bytes([value]) for value in range(BYTE_VOCAB_SIZE)] + [bytes(), bytes()]
        for left, right in self.merges:
            pieces.append(pieces[left] + pieces[right])

        raw = bytearray()
        for token_id in token_ids:
            value = int(token_id)
            if 0 <= value < BYTE_VOCAB_SIZE:
                raw.extend(pieces[value])
            elif value in (self.bos_id, self.eos_id) and skip_special_tokens:
                continue
            elif BASE_VOCAB_SIZE <= value < len(pieces):
                raw.extend(pieces[value])
            else:
                raise ValueError(f"unknown token id: {value}")
        return raw.decode("utf-8", errors="replace")

    def to_dict(self) -> dict[str, object]:
        return {
            "type": "byte-bpe",
            "vocab_size": self.vocab_size,
            "bos_id": self.bos_id,
            "eos_id": self.eos_id,
            "merges": [[left, right] for left, right in self.merges],
        }

    @classmethod
    def from_dict(cls, values: dict[str, object]) -> "ByteBPETokenizer":
        if values.get("type") != "byte-bpe":
            raise ValueError("unsupported tokenizer type")
        raw_merges = values.get("merges")
        if not isinstance(raw_merges, list):
            raise ValueError("BPE merges must be a list")
        merges: list[tuple[int, int]] = []
        for pair in raw_merges:
            if (
                not isinstance(pair, list)
                or len(pair) != 2
                or not all(type(value) is int for value in pair)
            ):
                raise ValueError("invalid BPE merge entry")
            merges.append((pair[0], pair[1]))
        tokenizer = cls(
            merges=tuple(merges),
            bos_id=int(values["bos_id"]),
            eos_id=int(values["eos_id"]),
        )
        if int(values["vocab_size"]) != tokenizer.vocab_size:
            raise ValueError("BPE vocab_size does not match the merge table")
        return tokenizer


def tokenizer_from_dict(values: dict[str, object]) -> ByteTokenizer | ByteBPETokenizer:
    tokenizer_type = values.get("type")
    if tokenizer_type == "utf8-byte":
        return ByteTokenizer.from_dict(values)
    if tokenizer_type == "byte-bpe":
        return ByteBPETokenizer.from_dict(values)
    raise ValueError(f"unsupported tokenizer type: {tokenizer_type}")
