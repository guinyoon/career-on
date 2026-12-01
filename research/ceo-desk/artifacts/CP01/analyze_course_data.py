import csv, json, collections, datetime, hashlib
from pathlib import Path
p=Path(__file__).with_name("course-data.csv")
raw=p.read_bytes()
encoding="cp949"
rows=list(csv.DictReader(raw.decode(encoding).splitlines()))
fields=list(rows[0]) if rows else []
blank={k:sum(1 for r in rows if not (r.get(k) or "").strip()) for k in fields}
def norm(s): return (s or "").strip()
def parse_date(s):
    try:return datetime.date.fromisoformat(norm(s))
    except:return None
reference_date=datetime.date(2026,12,1)
overlap=[]
for r in rows:
    start=parse_date(r.get("수강시작일")); end=parse_date(r.get("수강종료일"))
    if start and end and start<=reference_date<=end: overlap.append(r)
def top(key,data,n=15):
    c=collections.Counter(norm(r.get(key)) or "(blank)" for r in data)
    return [{"value":k,"count":v} for k,v in c.most_common(n)]
key_counts=collections.Counter((norm(r.get("강좌일련번호")),norm(r.get("강좌서브일련번호")),norm(r.get("수강월"))) for r in rows)
starts=[parse_date(r.get("수강시작일")) for r in rows if parse_date(r.get("수강시작일"))]
summary={
 "datasetId":"15110953","fileName":"한국체육산업개발주식회사_올림픽스포츠센터 강좌정보_20260601",
 "fileBytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"encoding":encoding,
 "rowCount":len(rows),"fieldCount":len(fields),"fields":fields,
 "blankByField":blank,"blankRates":{k:round(v/len(rows),4) for k,v in blank.items()},
 "dateRangeOverlapAsOfReferenceDate":len(overlap),
 "referenceDate":"2026-12-01","sourceSnapshotDate":"2026-06-01",
 "uniqueSportAll":len(set(norm(r.get("종목")) for r in rows)),
 "sportsAll":top("종목",rows),"sportsDateRangeOverlap":top("종목",overlap),
 "weekdaysDateRangeOverlap":top("수강요일",overlap),"timesDateRangeOverlap":top("수강시간",overlap),
 "feesDateRangeOverlap":top("수강금액",overlap),"capacityDateRangeOverlap":top("정원",overlap),
 "targetDateRangeOverlap":top("수강대상",overlap),
 "dateRange":{"minStart":min(starts).isoformat() if starts else None,"maxStart":max(starts).isoformat() if starts else None},
 "duplicateCompositeKeys":sum(1 for n in key_counts.values() if n>1),
 "limits":[
  "The date-range overlap count is arithmetic only. It does not establish that a class is actually operating or accepting registrations on 2026-12-01.",
  "The source snapshot is 2026-06-01; the portal says semiannual update and lists next registration 2026-12-29.",
  "This is a published course catalogue, not registrations, attendance, waitlists, cancellations, instructor assignments, actual seat availability or utilization.",
  "The target field is blank in 1,891 of 2,137 rows; do not infer target groups from missing values.",
  "The dataset describes the Olympic Sports Center course catalogue; it does not by itself represent all 57 provider datasets or all facilities."
 ]
}
out=p.with_name("course-data-analysis.json")
out.write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps({"datasetId":summary["datasetId"],"sha256":summary["sha256"],"rows":summary["rowCount"],"fields":summary["fieldCount"],"targetBlank":blank.get("수강대상"),"targetBlankRate":summary["blankRates"].get("수강대상"),"dateRangeOverlapOnly":len(overlap),"uniqueSports":summary["uniqueSportAll"],"duplicateCompositeKeys":summary["duplicateCompositeKeys"],"sourceSnapshotDate":summary["sourceSnapshotDate"],"limits":summary["limits"]},ensure_ascii=False,indent=2))
