#!/usr/bin/env python3
"""Offline validator for the 2026 K-water AI competition submission schema.
Uses only Python's standard library. It does not read or upload competition training images.
"""
from __future__ import annotations
import argparse, json, re, sys
from pathlib import Path

CODES = {
    "fall_height", "slip_trip", "caught_in_machine", "struck_by_lifting",
    "electrical_energy", "drowning_inundation", "fire_explosion",
    "confined_space", "chemical_exposure", "thermal_weather", "other",
}
LIKELIHOOD = {"최하": 1, "하": 2, "중": 3, "상": 4, "최상": 5}
SEVERITY = {"소": 1, "중": 2, "대": 3, "최대": 4}
RISK_GRADE = {
    1: "매우낮음", 2: "매우낮음", 3: "매우낮음",
    4: "낮음", 5: "낮음", 6: "낮음",
    7: "보통", 8: "보통",
    9: "약간높음", 10: "약간높음", 11: "약간높음", 12: "약간높음",
    13: "높음", 14: "높음", 15: "높음",
    16: "매우높음", 17: "매우높음", 18: "매우높음",
    19: "매우높음", 20: "매우높음",
}
IMAGE_ID = re.compile(r"^[0-9a-f]{32}$")
LAW_ID = re.compile(r"^OSH-[0-9]+(?:-[0-9]+)?$")
MAX_LINE_BYTES = 1024 * 1024

class ValidationError(Exception):
    pass

def no_duplicate_keys(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValidationError(f"duplicate JSON key: {key}")
        out[key] = value
    return out

def reject_constant(value):
    raise ValidationError(f"invalid JSON numeric constant: {value}")

def parse_json_line(raw: bytes, label: str):
    if len(raw) > MAX_LINE_BYTES:
        raise ValidationError(f"{label}: line exceeds 1 MiB")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValidationError(f"{label}: not valid UTF-8") from exc
    try:
        return json.loads(text, object_pairs_hook=no_duplicate_keys, parse_constant=reject_constant)
    except (json.JSONDecodeError, ValidationError) as exc:
        raise ValidationError(f"{label}: {exc}") from exc

def read_jsonl(path: Path):
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        raise ValidationError(f"{path.name}: UTF-8 BOM is not allowed")
    try:
        raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValidationError(f"{path.name}: not valid UTF-8") from exc
    lines = raw.splitlines()
    if not lines:
        raise ValidationError(f"{path.name}: file is empty")
    rows = []
    for index, line in enumerate(lines, 1):
        if not line.strip():
            raise ValidationError(f"{path.name}:{index}: blank line is not allowed")
        rows.append(parse_json_line(line, f"{path.name}:{index}"))
    return rows

def read_manifest(path: Path):
    rows = read_jsonl(path)
    ids = []
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict) or set(row) != {"image_id"}:
            raise ValidationError(f"manifest:{index}: expected only image_id")
        image_id = row["image_id"]
        if not isinstance(image_id, str) or not IMAGE_ID.fullmatch(image_id):
            raise ValidationError(f"manifest:{index}: invalid 32-character lowercase image_id")
        ids.append(image_id)
    if len(ids) != len(set(ids)):
        raise ValidationError("manifest contains duplicate image_id values")
    return set(ids)

def validate_risk_level(value, where):
    if not isinstance(value, dict) or set(value) != {"likelihood", "severity", "risk"}:
        raise ValidationError(f"{where}: risk_level must contain likelihood, severity, risk only")
    for key, grades in (("likelihood", LIKELIHOOD), ("severity", SEVERITY)):
        item = value[key]
        if not isinstance(item, dict) or set(item) != {"grade", "score"}:
            raise ValidationError(f"{where}: {key} must contain grade and score only")
        grade, score = item["grade"], item["score"]
        if not isinstance(grade, str) or grade not in grades or type(score) is not int or grades[grade] != score:
            raise ValidationError(f"{where}: invalid {key} grade/score pair")
    risk = value["risk"]
    if not isinstance(risk, dict) or set(risk) != {"grade", "score"}:
        raise ValidationError(f"{where}: risk must contain grade and score only")
    score = value["likelihood"]["score"] * value["severity"]["score"]
    if type(risk["score"]) is not int or risk["score"] != score:
        raise ValidationError(f"{where}: risk score must equal likelihood × severity")
    if not isinstance(risk["grade"], str) or risk["grade"] != RISK_GRADE[score]:
        raise ValidationError(f"{where}: risk grade does not match the official 5×4 matrix")

def validate_reference_list(value, where):
    if not isinstance(value, list) or len(value) > 3:
        raise ValidationError(f"{where}: references must be a list of 0 to 3 items")
    for index, item in enumerate(value):
        loc = f"{where}[{index}]"
        if not isinstance(item, dict) or set(item) != {"kind", "id"}:
            raise ValidationError(f"{loc}: expected kind and id only")
        if not isinstance(item["kind"], str) or item["kind"] not in {"case", "catalog", "law"}:
            raise ValidationError(f"{loc}: invalid reference kind")
        if not isinstance(item["id"], str) or not item["id"].strip():
            raise ValidationError(f"{loc}: id must be a non-empty string")
        if item["kind"] == "law" and not LAW_ID.fullmatch(item["id"]):
            raise ValidationError(f"{loc}: invalid law id")

def validate_row(row, expected_ids):
    if not isinstance(row, dict):
        raise ValidationError("each submission line must be a JSON object")
    allowed = {"schema_version", "image_id", "status", "hazards", "scene_evidence"}
    if set(row) - allowed:
        raise ValidationError("unknown top-level field(s): " + ", ".join(sorted(set(row) - allowed)))
    required = {"schema_version", "image_id", "status", "hazards"}
    if not required.issubset(row):
        raise ValidationError("missing top-level field(s): " + ", ".join(sorted(required - set(row))))
    if row["schema_version"] != "1.0":
        raise ValidationError("schema_version must be the string 1.0")
    image_id = row["image_id"]
    if not isinstance(image_id, str) or not IMAGE_ID.fullmatch(image_id):
        raise ValidationError("image_id must be 32 lowercase hexadecimal characters")
    if image_id not in expected_ids:
        raise ValidationError(f"image_id not present in manifest: {image_id}")
    if row["status"] not in {"hazard", "no_visible_hazard"}:
        raise ValidationError("invalid status")
    hazards = row["hazards"]
    if not isinstance(hazards, dict):
        raise ValidationError("hazards must be an object")
    if row["status"] == "no_visible_hazard":
        if hazards:
            raise ValidationError("no_visible_hazard requires hazards to be an empty object")
        if "scene_evidence" not in row:
            raise ValidationError("no_visible_hazard requires scene_evidence")
        evidence = row["scene_evidence"]
        if not isinstance(evidence, str) or not evidence.strip() or len(evidence) > 240:
            raise ValidationError("scene_evidence must be a non-empty string of at most 240 characters")
        return image_id
    if "scene_evidence" in row:
        raise ValidationError("scene_evidence must not be present when status is hazard")
    if not 1 <= len(hazards) <= 3:
        raise ValidationError("hazard status requires 1 to 3 hazard codes")
    for code, item in hazards.items():
        where = f"hazards.{code}"
        if code not in CODES:
            raise ValidationError(f"unknown hazard code: {code}")
        if not isinstance(item, dict) or set(item) != {"evidence", "prevention", "references", "risk_level"}:
            raise ValidationError(f"{where}: expected evidence, prevention, references, risk_level only")
        if not isinstance(item["evidence"], str) or not item["evidence"].strip() or len(item["evidence"]) > 240:
            raise ValidationError(f"{where}.evidence must be non-empty and at most 240 characters")
        if not isinstance(item["prevention"], str) or not item["prevention"].strip() or len(item["prevention"]) > 480:
            raise ValidationError(f"{where}.prevention must be non-empty and at most 480 characters")
        validate_reference_list(item["references"], where + ".references")
        validate_risk_level(item["risk_level"], where + ".risk_level")
    return image_id

def validate_submission(input_dir: Path, output_dir: Path):
    manifest_path = input_dir / "manifest.jsonl"
    output_path = output_dir / "submission.jsonl"
    if not manifest_path.is_file():
        raise ValidationError("missing input manifest.jsonl")
    if not output_path.is_file():
        raise ValidationError("missing output submission.jsonl")
    files = [p.name for p in output_dir.iterdir()]
    if files != ["submission.jsonl"]:
        raise ValidationError("output directory must contain submission.jsonl only")
    expected_ids = read_manifest(manifest_path)
    rows = read_jsonl(output_path)
    seen = set()
    for index, row in enumerate(rows, 1):
        try:
            image_id = validate_row(row, expected_ids)
        except ValidationError as exc:
            raise ValidationError(f"submission:{index}: {exc}") from exc
        if image_id in seen:
            raise ValidationError(f"duplicate submission image_id: {image_id}")
        seen.add(image_id)
    missing = expected_ids - seen
    if missing:
        raise ValidationError(f"missing predictions for {len(missing)} manifest image(s)")
    if len(rows) != len(expected_ids):
        raise ValidationError("submission line count must equal manifest image count")
    return {"ok": True, "images": len(rows), "hazardCodes": sorted(CODES), "scope": "schema_only_not_model_quality"}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = validate_submission(args.input_dir, args.output_dir)
    except (ValidationError, OSError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
