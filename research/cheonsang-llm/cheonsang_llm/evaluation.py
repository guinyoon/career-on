"""Deterministic scoring for the fixed, held-out task benchmark."""

from __future__ import annotations

import json
import unicodedata
from collections import defaultdict
from collections.abc import Iterable
from typing import Any


def _normalise_text(value: str) -> str:
    return unicodedata.normalize("NFC", value).strip()


def _reject_json_constant(value: str) -> None:
    raise ValueError(f"non-standard JSON constant: {value}")


def _unique_json_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _parse_strict_json(value: str) -> Any:
    return json.loads(
        value,
        parse_constant=_reject_json_constant,
        object_pairs_hook=_unique_json_object,
    )


def _score_one(expected: str, actual: str, scoring: str) -> bool:
    if scoring == "exact":
        return _normalise_text(actual) == _normalise_text(expected)
    if scoring == "contains":
        return _normalise_text(expected) in _normalise_text(actual)
    if scoring == "json_exact":
        try:
            expected_value = _parse_strict_json(expected)
            actual_value = _parse_strict_json(actual)
        except (ValueError, TypeError):
            return False
        return actual_value == expected_value
    raise ValueError(f"unsupported scoring method: {scoring}")


def score_responses(
    benchmark: Iterable[dict[str, Any]],
    predictions: Iterable[dict[str, Any]],
    *,
    model_id: str,
) -> dict[str, Any]:
    """Score one prediction per benchmark ID without retaining raw outputs."""
    if not isinstance(model_id, str) or not model_id.strip():
        raise ValueError("model_id must be a non-empty string")

    cases: dict[str, dict[str, Any]] = {}
    for case in benchmark:
        case_id = case.get("id")
        if not isinstance(case_id, str) or not case_id.strip():
            raise ValueError("every benchmark case must have a non-empty id")
        if case_id in cases:
            raise ValueError(f"duplicate benchmark id: {case_id}")
        for field in ("category", "language", "prompt", "expected", "scoring"):
            if not isinstance(case.get(field), str) or not case[field]:
                raise ValueError(f"{case_id}: field {field} must be a non-empty string")
        if case["scoring"] not in {"exact", "contains", "json_exact"}:
            raise ValueError(f"{case_id}: unsupported scoring method")
        cases[case_id] = case

    if not cases:
        raise ValueError("benchmark is empty")

    predicted: dict[str, str] = {}
    for row in predictions:
        case_id = row.get("id")
        output = row.get("output")
        if not isinstance(case_id, str) or not case_id.strip():
            raise ValueError("every prediction must have a non-empty id")
        if case_id not in cases:
            raise ValueError(f"prediction references unknown benchmark id: {case_id}")
        if case_id in predicted:
            raise ValueError(f"duplicate prediction id: {case_id}")
        if not isinstance(output, str):
            raise ValueError(f"{case_id}: output must be a string")
        predicted[case_id] = output

    missing = sorted(set(cases) - set(predicted))
    if missing:
        raise ValueError("missing predictions: " + ", ".join(missing))

    results: list[dict[str, Any]] = []
    by_category: dict[str, list[bool]] = defaultdict(list)
    by_language: dict[str, list[bool]] = defaultdict(list)
    for case_id, case in cases.items():
        passed = _score_one(case["expected"], predicted[case_id], case["scoring"])
        by_category[case["category"]].append(passed)
        by_language[case["language"]].append(passed)
        results.append(
            {
                "id": case_id,
                "category": case["category"],
                "language": case["language"],
                "scoring": case["scoring"],
                "passed": passed,
            }
        )

    def aggregate(groups: dict[str, list[bool]]) -> dict[str, dict[str, int | float]]:
        output: dict[str, dict[str, int | float]] = {}
        for key, values in sorted(groups.items()):
            total = len(values)
            correct = sum(values)
            output[key] = {
                "correct": correct,
                "total": total,
                "accuracy": round(correct / total, 4),
            }
        return output

    correct = sum(item["passed"] for item in results)
    total = len(results)
    return {
        "schema_version": 1,
        "model_id": model_id,
        "status": "scored",
        "summary": {
            "correct": correct,
            "total": total,
            "accuracy": round(correct / total, 4),
            "missing_predictions": 0,
            "raw_outputs_retained": False,
        },
        "by_category": aggregate(by_category),
        "by_language": aggregate(by_language),
        "cases": results,
        "limitations": [
            "A small fixed smoke benchmark, not a representative capability evaluation.",
            "Exact-match scoring can penalize semantically correct alternative wording.",
            "A passing score does not establish factuality, safety, robustness or employee competence.",
            "Prompts and expected outputs must remain excluded from training data.",
        ],
    }
