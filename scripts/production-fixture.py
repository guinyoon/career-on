"""Fixed synthetic fixtures only; never accept documents, paths, or prompts from tasks."""
import hashlib
import json
import os
import sys
from pathlib import Path
from importlib.metadata import version

EXPECTED = {"python-docx":"1.2.0","python-pptx":"1.0.2","reportlab":"5.1.2","openpyxl":"3.1.5","Pillow":"13.0.0","pypdf":"7.1.1"}
TOKEN = "GUINYOON_SYNTHETIC_FIXTURE"

def main():
    if len(sys.argv) != 2 or sys.version_info[:2] != (3,12):
        raise ValueError("fixed Python 3.12 fixture")
    root = Path(sys.argv[1]).absolute()
    if root.resolve() != root or not root.is_dir() or root.is_symlink() or any(root.iterdir()):
        raise ValueError("fresh isolated output folder required")
    if any(version(name) != expected for name, expected in EXPECTED.items()):
        raise ValueError("unqualified library versions")
    from docx import Document
    from pptx import Presentation
    from openpyxl import Workbook, load_workbook
    from PIL import Image, ImageDraw
    from reportlab.pdfgen import canvas
    from pypdf import PdfReader
    doc = Document()
    doc.add_paragraph(TOKEN)
    p = root / "fixture.docx"
    doc.save(p)
    assert [x.text for x in Document(p).paragraphs] == [TOKEN]
    slides = Presentation()
    slide = slides.slides.add_slide(slides.slide_layouts[0])
    slide.shapes.title.text = TOKEN
    p = root / "fixture.pptx"
    slides.save(p)
    assert len(Presentation(p).slides) == 1 and Presentation(p).slides[0].shapes.title.text == TOKEN
    book = Workbook()
    book.active["A1"] = TOKEN
    book.active["B1"] = 42
    p = root / "fixture.xlsx"
    book.save(p)
    book.close()
    loaded = load_workbook(p, read_only=True, data_only=True)
    try:
        assert loaded.active["A1"].value == TOKEN and loaded.active["B1"].value == 42
    finally:
        loaded.close()
    p = root / "fixture.png"
    image = Image.new("RGB", (320, 100), "white")
    ImageDraw.Draw(image).text((12, 30), TOKEN, fill="black")
    image.save(p)
    with Image.open(p) as check:
        assert check.size == (320,100) and check.format == "PNG"
        check.verify()
    p = root / "fixture.pdf"
    pdf = canvas.Canvas(str(p), pagesize=(400,200))
    pdf.drawString(20,100,TOKEN)
    pdf.showPage()
    pdf.save()
    with p.open("rb") as f:
        read = PdfReader(f, strict=True)
        assert len(read.pages) == 1 and TOKEN in read.pages[0].extract_text()
    expected = {"fixture.docx","fixture.pptx","fixture.xlsx","fixture.png","fixture.pdf"}
    if {p.name for p in root.iterdir()} != expected:
        raise ValueError("unexpected fixture inventory")
    rows = []
    for p in sorted(root.iterdir()):
        if not p.is_file() or p.is_symlink() or p.stat().st_nlink != 1 or not 0 < p.stat().st_size <= 1048576:
            raise ValueError("invalid fixture output")
        data = p.read_bytes()
        rows.append({"name":p.name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()})
    print(json.dumps({"kind":"synthetic_production_fixture","versions":EXPECTED,"files":rows,"contentRoundtrip":True,"layoutVerified":False,"productionAuthorized":False,"externalAuthorized":False}))

if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Synthetic fixture failed; partial outputs are not accepted.", file=sys.stderr)
        sys.exit(1)
