import unittest

from cheonsang_llm.evaluation import score_responses


class EvaluationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.benchmark = [
            {
                "id": "exact-1",
                "category": "instruction",
                "language": "ko",
                "prompt": "say ok",
                "expected": "확인",
                "scoring": "exact",
            },
            {
                "id": "json-1",
                "category": "format",
                "language": "en",
                "prompt": "json",
                "expected": '{"ok":true,"count":2}',
                "scoring": "json_exact",
            },
        ]

    def test_exact_and_json_semantic_scoring(self) -> None:
        report = score_responses(
            self.benchmark,
            [
                {"id": "exact-1", "output": "확인\n"},
                {"id": "json-1", "output": '{ "count": 2, "ok": true }'},
            ],
            model_id="test-model",
        )
        self.assertEqual(report["summary"]["correct"], 2)
        self.assertEqual(report["summary"]["accuracy"], 1.0)
        self.assertFalse(report["summary"]["raw_outputs_retained"])

    def test_exact_scoring_does_not_ignore_quotes(self) -> None:
        report = score_responses(
            self.benchmark[:1],
            [{"id": "exact-1", "output": '"확인"'}],
            model_id="test-model",
        )
        self.assertEqual(report["summary"]["correct"], 0)

    def test_json_duplicate_keys_are_rejected(self) -> None:
        report = score_responses(
            self.benchmark[1:],
            [{"id": "json-1", "output": '{"ok":true,"ok":false,"count":2}'}],
            model_id="test-model",
        )
        self.assertEqual(report["summary"]["correct"], 0)

    def test_nonstandard_json_nan_is_rejected(self) -> None:
        benchmark = [{
            "id": "json-nan",
            "category": "format",
            "language": "en",
            "prompt": "json",
            "expected": '{"value":1}',
            "scoring": "json_exact",
        }]
        report = score_responses(
            benchmark,
            [{"id": "json-nan", "output": '{"value":NaN}'}],
            model_id="test-model",
        )
        self.assertEqual(report["summary"]["correct"], 0)

    def test_missing_prediction_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "missing predictions"):
            score_responses(
                self.benchmark,
                [{"id": "exact-1", "output": "확인"}],
                model_id="test-model",
            )

    def test_duplicate_prediction_is_rejected(self) -> None:
        rows = [
            {"id": "exact-1", "output": "확인"},
            {"id": "exact-1", "output": "확인"},
            {"id": "json-1", "output": '{"ok":true,"count":2}'},
        ]
        with self.assertRaisesRegex(ValueError, "duplicate prediction"):
            score_responses(self.benchmark, rows, model_id="test-model")

    def test_unknown_prediction_is_rejected(self) -> None:
        rows = [
            {"id": "exact-1", "output": "확인"},
            {"id": "json-1", "output": '{"ok":true,"count":2}'},
            {"id": "unknown", "output": "extra"},
        ]
        with self.assertRaisesRegex(ValueError, "unknown benchmark"):
            score_responses(self.benchmark, rows, model_id="test-model")

    def test_duplicate_benchmark_id_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "duplicate benchmark"):
            score_responses(
                self.benchmark + [self.benchmark[0]],
                [],
                model_id="test-model",
            )


if __name__ == "__main__":
    unittest.main()
