import unittest

import torch

from cheonsang_llm.model import GPTConfig, TinyGPT, count_parameters
from cheonsang_llm.tokenizer import EOS_ID


class AlwaysEOSModel(TinyGPT):
    def forward(
        self,
        token_ids: torch.Tensor,
        targets: torch.Tensor | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor | None]:
        logits = torch.zeros(
            token_ids.size(0),
            token_ids.size(1),
            self.config.vocab_size,
            device=token_ids.device,
        )
        logits[:, :, EOS_ID] = 1.0
        return logits, None


class TinyGPTTests(unittest.TestCase):
    def setUp(self) -> None:
        torch.manual_seed(7)
        self.config = GPTConfig(
            vocab_size=258,
            block_size=16,
            n_layer=2,
            n_head=4,
            n_embd=32,
            dropout=0.0,
        )
        self.model = TinyGPT(self.config)

    def test_forward_shape_and_finite_loss(self) -> None:
        tokens = torch.randint(0, self.config.vocab_size, (2, 8), dtype=torch.long)
        logits, loss = self.model(tokens, tokens)
        self.assertEqual(tuple(logits.shape), (2, 8, self.config.vocab_size))
        self.assertIsNotNone(loss)
        self.assertTrue(torch.isfinite(loss).item())

    def test_causal_mask_prevents_future_leakage(self) -> None:
        self.model.eval()
        left = torch.tensor([[256, 10, 11, 12, 13, 14]], dtype=torch.long)
        right = torch.tensor([[256, 10, 11, 99, 98, 97]], dtype=torch.long)
        logits_left, _ = self.model(left)
        logits_right, _ = self.model(right)
        torch.testing.assert_close(logits_left[:, :3], logits_right[:, :3])

    def test_backward_produces_finite_gradients(self) -> None:
        tokens = torch.randint(0, self.config.vocab_size, (2, 8), dtype=torch.long)
        _, loss = self.model(tokens, tokens)
        assert loss is not None
        loss.backward()
        gradients = [p.grad for p in self.model.parameters() if p.grad is not None]
        self.assertGreater(len(gradients), 0)
        self.assertTrue(all(torch.isfinite(g).all().item() for g in gradients))

    def test_generation_grows_sequence(self) -> None:
        prompt = torch.tensor([[256, 65, 66]], dtype=torch.long)
        generated = self.model.generate(prompt, max_new_tokens=4)
        self.assertEqual(tuple(generated.shape), (1, 7))
        self.assertTrue(((generated >= 0) & (generated < self.config.vocab_size)).all().item())

    def test_generation_stops_on_eos(self) -> None:
        model = AlwaysEOSModel(self.config)
        prompt = torch.tensor([[256, 65]], dtype=torch.long)
        generated = model.generate(
            prompt,
            max_new_tokens=8,
            eos_token_id=EOS_ID,
        )
        self.assertEqual(generated.tolist(), [[256, 65, EOS_ID]])

    def test_generation_does_not_continue_after_prompt_eos(self) -> None:
        model = AlwaysEOSModel(self.config)
        prompt = torch.tensor([[256, 65, EOS_ID]], dtype=torch.long)
        generated = model.generate(
            prompt,
            max_new_tokens=8,
            eos_token_id=EOS_ID,
        )
        self.assertEqual(generated.tolist(), [[256, 65, EOS_ID]])

    def test_generation_restores_training_mode(self) -> None:
        self.model.train()
        prompt = torch.tensor([[256, 65]], dtype=torch.long)
        self.model.generate(prompt, max_new_tokens=1)
        self.assertTrue(self.model.training)

    def test_generation_rejects_invalid_token_ids(self) -> None:
        with self.assertRaises(ValueError):
            self.model.generate(torch.tensor([[999]], dtype=torch.long), max_new_tokens=1)

    def test_generation_rejects_non_finite_temperature(self) -> None:
        prompt = torch.tensor([[256, 65]], dtype=torch.long)
        for temperature in (float("nan"), float("inf"), float("-inf")):
            with self.subTest(temperature=temperature):
                with self.assertRaisesRegex(ValueError, "finite"):
                    self.model.generate(
                        prompt,
                        max_new_tokens=1,
                        temperature=temperature,
                    )

    def test_generation_rejects_empty_prompt(self) -> None:
        with self.assertRaises(ValueError):
            self.model.generate(torch.empty((1, 0), dtype=torch.long), max_new_tokens=1)

    def test_sequence_overflow_raises(self) -> None:
        tokens = torch.zeros((1, self.config.block_size + 1), dtype=torch.long)
        with self.assertRaises(ValueError):
            self.model(tokens)

    def test_parameter_count_is_positive(self) -> None:
        self.assertGreater(count_parameters(self.model), 0)

    def test_invalid_config_raises(self) -> None:
        with self.assertRaises(ValueError):
            GPTConfig(n_embd=30, n_head=4)


if __name__ == "__main__":
    unittest.main()
