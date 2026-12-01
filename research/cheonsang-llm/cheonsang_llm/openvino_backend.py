"""Static-shape OpenVINO inference backend for the educational TinyGPT model."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import torch
from torch import nn

from .model import TinyGPT


class _LogitsOnly(nn.Module):
    def __init__(self, model: TinyGPT) -> None:
        super().__init__()
        self.model = model

    def forward(self, token_ids: torch.Tensor) -> torch.Tensor:
        logits, _ = self.model(token_ids)
        return logits


class OpenVINOGenerator:
    """Greedy autoregressive inference using a fixed block-size OpenVINO graph.

    Inputs are right-padded with byte token 0. The generated logit is read from
    the last real context position. Causal attention ensures future padding
    positions cannot affect that position.
    """

    def __init__(
        self,
        model: TinyGPT,
        *,
        device: str = "CPU",
        precision: str | None = None,
    ) -> None:
        import numpy as np
        import openvino as ov

        if device not in {"CPU", "GPU", "NPU"}:
            raise ValueError("device must be CPU, GPU or NPU")
        core = ov.Core()
        if device not in core.available_devices:
            raise RuntimeError(f"OpenVINO device is unavailable: {device}")

        self._np = np
        self.device = device
        self.block_size = model.config.block_size
        self.vocab_size = model.config.vocab_size
        selected_precision = precision or ("f16" if device == "NPU" else "f32")
        precision_types = {"f32": ov.Type.f32, "f16": ov.Type.f16, "bf16": ov.Type.bf16}
        if selected_precision not in precision_types:
            raise ValueError("precision must be f32, f16 or bf16")

        model = model.to("cpu").eval()
        wrapper = _LogitsOnly(model).eval()
        example = torch.zeros((1, self.block_size), dtype=torch.long)
        converted = ov.convert_model(wrapper, example_input=example)
        converted.reshape({converted.input(0): [1, self.block_size]})

        compile_config = {
            ov.properties.hint.execution_mode: ov.properties.hint.ExecutionMode.ACCURACY,
            ov.properties.hint.inference_precision: precision_types[selected_precision],
        }
        self.compiled_model = core.compile_model(converted, device, compile_config)
        self.input_port = self.compiled_model.input(0)
        self.output_port = self.compiled_model.output(0)
        self.precision = selected_precision

    def next_logits(self, token_ids: Sequence[int]) -> Any:
        if not token_ids:
            raise ValueError("token_ids must not be empty")
        context = [int(value) for value in token_ids[-self.block_size :]]
        if any(value < 0 or value >= self.vocab_size for value in context):
            raise ValueError("token id is outside the model vocabulary")

        padded = self._np.zeros((1, self.block_size), dtype=self._np.int64)
        padded[0, : len(context)] = context
        outputs = self.compiled_model([padded])
        return outputs[self.output_port][0, len(context) - 1, :]

    def generate(
        self,
        token_ids: Sequence[int],
        *,
        max_new_tokens: int,
        eos_token_id: int | None = 257,
    ) -> list[int]:
        if max_new_tokens < 0:
            raise ValueError("max_new_tokens must not be negative")
        if eos_token_id is not None and not 0 <= eos_token_id < self.vocab_size:
            raise ValueError("eos_token_id is outside the model vocabulary")
        generated = [int(value) for value in token_ids]
        if not generated:
            raise ValueError("token_ids must not be empty")
        if eos_token_id is not None and generated[-1] == eos_token_id:
            return generated
        for _ in range(max_new_tokens):
            logits = self.next_logits(generated)
            next_token = int(logits.argmax())
            generated.append(next_token)
            if eos_token_id is not None and next_token == eos_token_id:
                break
        return generated
