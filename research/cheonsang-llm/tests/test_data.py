import tempfile
import unittest
from pathlib import Path

import torch

from cheonsang_llm.data import get_batch, get_eval_batch, load_corpus
from cheonsang_llm.tokenizer import ByteTokenizer


class DataTests(unittest.TestCase):
    def setUp(self) -> None:
        self.lines = [f"한국어 문장 번호 {index}." for index in range(20)]

    def test_load_corpus_returns_three_disjoint_ordered_splits(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "corpus.txt"
            path.write_text("\n".join(self.lines), encoding="utf-8")
            train, valid, test, digest = load_corpus(path, ByteTokenizer())
            self.assertEqual(len(digest), 64)
            self.assertGreater(train.numel(), 0)
            self.assertGreater(valid.numel(), 0)
            self.assertGreater(test.numel(), 0)
            self.assertEqual(train.dtype, torch.long)
            self.assertEqual(valid.dtype, torch.long)
            self.assertEqual(test.dtype, torch.long)

    def test_random_training_batch_is_shifted_by_one_token(self) -> None:
        data = torch.arange(100, dtype=torch.long)
        x, y = get_batch(
            data,
            batch_size=4,
            block_size=8,
            device=torch.device("cpu"),
        )
        self.assertEqual(tuple(x.shape), (4, 8))
        self.assertEqual(tuple(y.shape), (4, 8))
        torch.testing.assert_close(x[:, 1:], y[:, :-1])

    def test_evaluation_batch_is_repeatable(self) -> None:
        data = torch.arange(200, dtype=torch.long)
        first = get_eval_batch(
            data,
            batch_size=8,
            block_size=16,
            device=torch.device("cpu"),
        )
        second = get_eval_batch(
            data,
            batch_size=8,
            block_size=16,
            device=torch.device("cpu"),
        )
        torch.testing.assert_close(first[0], second[0])
        torch.testing.assert_close(first[1], second[1])
        torch.testing.assert_close(first[0][:, 1:], first[1][:, :-1])

    def test_eval_windows_cover_first_and_last_valid_starts(self) -> None:
        data = torch.arange(100, dtype=torch.long)
        x, _ = get_eval_batch(
            data,
            batch_size=5,
            block_size=8,
            device=torch.device("cpu"),
        )
        self.assertEqual(int(x[0, 0]), 0)
        self.assertEqual(int(x[-1, 0]), 91)

    def test_short_dataset_raises(self) -> None:
        with self.assertRaises(ValueError):
            get_batch(
                torch.tensor([1, 2, 3]),
                batch_size=1,
                block_size=8,
                device=torch.device("cpu"),
            )

    def test_invalid_split_fractions_raise(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "corpus.txt"
            path.write_text("\n".join(self.lines), encoding="utf-8")
            with self.assertRaises(ValueError):
                load_corpus(path, ByteTokenizer(), validation_fraction=0.4, test_fraction=0.2)


if __name__ == "__main__":
    unittest.main()
