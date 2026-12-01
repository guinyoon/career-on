import unittest

from cheonsang_llm.tokenizer import ByteBPETokenizer, EOS_ID, tokenizer_from_dict


class ByteBPETokenizerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.texts = [
            "커리온은 좋은 제품을 만든다.",
            "커리온은 사람을 돕는다.",
            "Career On builds useful products.",
            "커리온 Career On 🤖",
        ]
        self.tokenizer = ByteBPETokenizer.train(
            self.texts,
            vocab_size=320,
            min_frequency=2,
        )

    def test_korean_english_and_emoji_round_trip(self) -> None:
        for text in self.texts:
            self.assertEqual(
                self.tokenizer.decode(self.tokenizer.encode(text)),
                text,
            )

    def test_training_is_deterministic(self) -> None:
        second = ByteBPETokenizer.train(
            self.texts,
            vocab_size=320,
            min_frequency=2,
        )
        self.assertEqual(self.tokenizer.merges, second.merges)

    def test_vocabulary_matches_merge_count(self) -> None:
        self.assertEqual(self.tokenizer.vocab_size, 258 + len(self.tokenizer.merges))
        self.assertGreater(len(self.tokenizer.merges), 0)

    def test_prompt_has_bos_without_eos(self) -> None:
        prompt = self.tokenizer.encode_prompt("커리온")
        self.assertEqual(prompt[0], 256)
        self.assertNotIn(EOS_ID, prompt)

    def test_config_round_trip(self) -> None:
        restored = tokenizer_from_dict(self.tokenizer.to_dict())
        self.assertIsInstance(restored, ByteBPETokenizer)
        self.assertEqual(restored.to_dict(), self.tokenizer.to_dict())
        for text in self.texts:
            self.assertEqual(restored.encode(text), self.tokenizer.encode(text))

    def test_invalid_merge_reference_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            ByteBPETokenizer(merges=((258, 0),))

    def test_special_tokens_cannot_be_used_in_merges(self) -> None:
        with self.assertRaisesRegex(ValueError, "special token"):
            ByteBPETokenizer(merges=((256, 65),))
        with self.assertRaisesRegex(ValueError, "special token"):
            ByteBPETokenizer(merges=((65, 257),))

    def test_boolean_merge_ids_are_rejected(self) -> None:
        values = {
            "type": "byte-bpe",
            "vocab_size": 259,
            "bos_id": 256,
            "eos_id": 257,
            "merges": [[True, 65]],
        }
        with self.assertRaises(ValueError):
            ByteBPETokenizer.from_dict(values)
        with self.assertRaises(ValueError):
            ByteBPETokenizer(merges=((True, 65),))

    def test_vocab_size_mismatch_is_rejected(self) -> None:
        values = self.tokenizer.to_dict()
        values["vocab_size"] = self.tokenizer.vocab_size + 1
        with self.assertRaises(ValueError):
            ByteBPETokenizer.from_dict(values)

    def test_unknown_token_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            self.tokenizer.decode([self.tokenizer.vocab_size + 1])


if __name__ == "__main__":
    unittest.main()
