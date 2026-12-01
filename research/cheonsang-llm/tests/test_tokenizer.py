import unittest

from cheonsang_llm.tokenizer import BOS_ID, EOS_ID, VOCAB_SIZE, ByteTokenizer


class ByteTokenizerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tokenizer = ByteTokenizer()

    def test_round_trip_korean_english_and_emoji(self) -> None:
        text = "커리온 Career On — AI 🤖"
        self.assertEqual(self.tokenizer.decode(self.tokenizer.encode(text)), text)

    def test_special_tokens(self) -> None:
        encoded = self.tokenizer.encode("A")
        self.assertEqual(encoded[0], BOS_ID)
        self.assertEqual(encoded[-1], EOS_ID)
        self.assertEqual(self.tokenizer.vocab_size, VOCAB_SIZE)

    def test_no_special_tokens(self) -> None:
        self.assertEqual(self.tokenizer.encode("A", add_special_tokens=False), [65])

    def test_prompt_has_bos_but_not_eos(self) -> None:
        self.assertEqual(self.tokenizer.encode_prompt("A"), [BOS_ID, 65])
        self.assertNotIn(EOS_ID, self.tokenizer.encode_prompt("A"))

    def test_unknown_token_raises(self) -> None:
        with self.assertRaises(ValueError):
            self.tokenizer.decode([999])

    def test_non_string_input_raises(self) -> None:
        with self.assertRaises(TypeError):
            self.tokenizer.encode(123)  # type: ignore[arg-type]

    def test_config_round_trip(self) -> None:
        restored = ByteTokenizer.from_dict(self.tokenizer.to_dict())
        self.assertEqual(restored, self.tokenizer)


if __name__ == "__main__":
    unittest.main()
