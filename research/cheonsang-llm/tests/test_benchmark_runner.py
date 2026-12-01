import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from cheonsang_llm.tokenizer import ByteTokenizer, tokenizer_from_dict


ROOT = Path(__file__).resolve().parents[1]
RUNS = ROOT / "runs"
SCRIPT = ROOT / "scripts" / "run_benchmark.py"

spec = importlib.util.spec_from_file_location("run_benchmark", SCRIPT)
assert spec is not None and spec.loader is not None
run_benchmark = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run_benchmark)


class BenchmarkRunnerTests(unittest.TestCase):
    def test_benchmark_loader_discards_expected_answers(self) -> None:
        cases, digest = run_benchmark.load_benchmark(
            ROOT / "data" / "benchmark-v1.jsonl"
        )
        self.assertEqual(len(cases), 20)
        self.assertEqual(len(digest), 64)
        self.assertTrue(all(set(case) == {"id", "prompt"} for case in cases))

    def test_output_path_must_be_inside_runs(self) -> None:
        with self.assertRaisesRegex(ValueError, "child of the research runs directory"):
            run_benchmark.safe_output_path(ROOT / "outside-predictions.jsonl")

    def test_output_path_refuses_overwrite(self) -> None:
        with tempfile.TemporaryDirectory(prefix="benchmark-test-", dir=RUNS) as folder:
            output = Path(folder) / "predictions.jsonl"
            output.write_text("existing", encoding="utf-8")
            with self.assertRaises(FileExistsError):
                run_benchmark.safe_output_path(output)

    def test_new_output_path_inside_runs_is_accepted(self) -> None:
        with tempfile.TemporaryDirectory(prefix="benchmark-test-", dir=RUNS) as folder:
            output = Path(folder) / "new-predictions.jsonl"
            self.assertEqual(run_benchmark.safe_output_path(output), output.resolve())

    def test_over_context_prompt_is_rejected_without_truncation(self) -> None:
        with self.assertRaisesRegex(ValueError, "refusing silent truncation"):
            run_benchmark.encode_prompt_within_context(
                ByteTokenizer(),
                "12345678",
                8,
                "long-case",
            )

    def test_compact_v2_benchmark_fits_byte_and_bpe_context(self) -> None:
        tokenizer_path = RUNS / "bpe-tokenizer-v1" / "tokenizer.json"
        bpe_tokenizer = tokenizer_from_dict(
            json.loads(tokenizer_path.read_text(encoding="utf-8"))
        )
        cases, _ = run_benchmark.load_benchmark(
            ROOT / "data" / "benchmark-v2-compact.jsonl"
        )
        for tokenizer in (ByteTokenizer(), bpe_tokenizer):
            lengths = [
                len(run_benchmark.encode_prompt_within_context(
                    tokenizer, case["prompt"], 64, case["id"]
                ))
                for case in cases
            ]
            self.assertLessEqual(max(lengths), 64)
        self.assertEqual(len(cases), 20)


if __name__ == "__main__":
    unittest.main()
