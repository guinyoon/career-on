import json, tempfile, unittest
from pathlib import Path
from validate_submission import ValidationError, validate_submission, validate_row

IMAGE = "0123456789abcdef0123456789abcdef"
def risk():
    return {"likelihood":{"grade":"하","score":2},"severity":{"grade":"소","score":1},"risk":{"grade":"매우낮음","score":2}}
def hazard_row(image_id=IMAGE):
    return {"schema_version":"1.0","image_id":image_id,"status":"hazard","hazards":{"slip_trip":{"evidence":"통로 바닥에 물기가 보임","prevention":"바닥을 정리하고 미끄럼 방지 조치를 한다","references":[{"kind":"law","id":"OSH-3"}],"risk_level":risk()}}}
def clear_row(image_id=IMAGE):
    return {"schema_version":"1.0","image_id":image_id,"status":"no_visible_hazard","hazards":{},"scene_evidence":"사진에서 확인 가능한 통로와 작업면에 뚜렷한 위험요인이 보이지 않음"}
class ValidatorTests(unittest.TestCase):
    def test_valid_hazard(self): self.assertEqual(validate_row(hazard_row(),{IMAGE}),IMAGE)
    def test_valid_no_visible_hazard(self): self.assertEqual(validate_row(clear_row(),{IMAGE}),IMAGE)
    def test_missing_scene_evidence(self):
        x=clear_row();x.pop("scene_evidence")
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_scene_evidence_for_hazard_rejected(self):
        x=hazard_row();x["scene_evidence"]="not allowed"
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_four_hazard_codes_rejected(self):
        x=hazard_row();x["hazards"].update({k:dict(next(iter(x["hazards"].values()))) for k in ["fall_height","fire_explosion","other"]})
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_unknown_hazard_code_rejected(self):
        x=hazard_row();x["hazards"]["invented"]=x["hazards"].pop("slip_trip")
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_bad_image_id_rejected(self):
        with self.assertRaises(ValidationError):validate_row(hazard_row("ABC"),{IMAGE})
    def test_unknown_manifest_id_rejected(self):
        with self.assertRaises(ValidationError):validate_row(hazard_row(),{"f"*32})
    def test_invalid_reference_kind(self):
        x=hazard_row();x["hazards"]["slip_trip"]["references"]=[{"kind":"web","id":"x"}]
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_unhashable_reference_kind_rejected(self):
        x=hazard_row();x["hazards"]["slip_trip"]["references"]=[{"kind":[],"id":"x"}]
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_unhashable_likelihood_grade_rejected(self):
        x=hazard_row();x["hazards"]["slip_trip"]["risk_level"]["likelihood"]["grade"]=[]
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_too_many_references(self):
        x=hazard_row();x["hazards"]["slip_trip"]["references"]=[{"kind":"case","id":str(i)} for i in range(4)]
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_bad_law_id(self):
        x=hazard_row();x["hazards"]["slip_trip"]["references"]=[{"kind":"law","id":"OSH-4-2-extra"}]
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_evidence_length(self):
        x=hazard_row();x["hazards"]["slip_trip"]["evidence"]="x"*241
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_prevention_length(self):
        x=hazard_row();x["hazards"]["slip_trip"]["prevention"]="x"*481
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_risk_product_must_match(self):
        x=hazard_row();x["hazards"]["slip_trip"]["risk_level"]["risk"]["score"]=3
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_risk_band_must_match(self):
        x=hazard_row();x["hazards"]["slip_trip"]["risk_level"]["risk"]["grade"]="낮음"
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_unknown_top_level_field(self):
        x=hazard_row();x["extra"]="x"
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_hazard_count_not_empty(self):
        x=hazard_row();x["hazards"]={}
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_schema_version_is_string(self):
        x=hazard_row();x["schema_version"]=1.0
        with self.assertRaises(ValidationError):validate_row(x,{IMAGE})
    def test_submission_complete_and_exact_directory(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);inp=root/"input";out=root/"output";inp.mkdir();out.mkdir()
            (inp/"manifest.jsonl").write_text(json.dumps({"image_id":IMAGE})+"\n",encoding="utf-8")
            (out/"submission.jsonl").write_text(json.dumps(hazard_row(),ensure_ascii=False)+"\n",encoding="utf-8")
            self.assertTrue(validate_submission(inp,out)["ok"])
            (out/"extra.txt").write_text("x",encoding="utf-8")
            with self.assertRaises(ValidationError):validate_submission(inp,out)
    def test_missing_prediction(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);inp=root/"input";out=root/"output";inp.mkdir();out.mkdir()
            (inp/"manifest.jsonl").write_text(json.dumps({"image_id":IMAGE})+"\n",encoding="utf-8")
            (out/"submission.jsonl").write_text("",encoding="utf-8")
            with self.assertRaises(ValidationError):validate_submission(inp,out)
    def test_bom_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);inp=root/"input";out=root/"output";inp.mkdir();out.mkdir()
            (inp/"manifest.jsonl").write_bytes(b"\\xef\\xbb\\xbf"+(json.dumps({"image_id":IMAGE})+"\n").encode())
            (out/"submission.jsonl").write_text(json.dumps(hazard_row(),ensure_ascii=False)+"\n",encoding="utf-8")
            with self.assertRaises(ValidationError):validate_submission(inp,out)
    def test_duplicate_image_prediction(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);inp=root/"input";out=root/"output";inp.mkdir();out.mkdir()
            (inp/"manifest.jsonl").write_text(json.dumps({"image_id":IMAGE})+"\n",encoding="utf-8")
            row=json.dumps(hazard_row(),ensure_ascii=False)
            (out/"submission.jsonl").write_text(row+"\n"+row+"\n",encoding="utf-8")
            with self.assertRaises(ValidationError):validate_submission(inp,out)
    def test_duplicate_json_key_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);inp=root/"input";out=root/"output";inp.mkdir();out.mkdir()
            (inp/"manifest.jsonl").write_text('{"image_id":"'+IMAGE+'"}\n',encoding="utf-8")
            (out/"submission.jsonl").write_text('{"schema_version":"1.0","schema_version":"1.0"}\n',encoding="utf-8")
            with self.assertRaises(ValidationError):validate_submission(inp,out)
if __name__=="__main__":unittest.main()
