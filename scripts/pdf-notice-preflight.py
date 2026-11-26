"""One-shot inspection of operator-staged PDF bytes. Not a rendering or OCR tool."""
import hashlib
import io
import json
import os
import re
import stat
import sys
from pathlib import Path
from importlib.metadata import version

MAX_BYTES = 16 * 1024 * 1024
MAX_PAGES = 40
MAX_EXCERPT = 1000

def ordinary(path, directory=False):
    st = path.lstat()
    if path.resolve() != path or path.is_symlink() or (not directory and st.st_nlink != 1):
        raise ValueError("linked path")
    if not (stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode)):
        raise ValueError("invalid path")
    return st

def snapshot(path, limit):
    before = ordinary(path)
    if before.st_size < 1 or before.st_size > limit:
        raise ValueError("size limit")
    with path.open("rb") as f:
        opened = os.fstat(f.fileno())
        data = f.read(limit + 1)
        after = os.fstat(f.fileno())
    signature = lambda s: (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns,s.st_nlink)
    # Windows lstat and fstat expose different ctime semantics; compare each consistently.
    identity = lambda s: (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_nlink)
    if len(data) != before.st_size or signature(before) != signature(ordinary(path)) or signature(opened) != signature(after) or identity(before) != identity(opened):
        raise ValueError("file changed")
    return data

def inspect(root, spec):
    if type(spec) is not dict or set(spec) != {"name","sha256","maxPages","pages"}:
        raise ValueError("invalid plan")
    name, expected, maximum, pages = spec["name"], spec["sha256"], spec["maxPages"], spec["pages"]
    if not isinstance(name,str) or not re.fullmatch(r"[\w][\w .()-]{0,115}\.pdf",name,re.IGNORECASE) or re.match(r"^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)",name,re.IGNORECASE) or not isinstance(expected,str) or not re.fullmatch(r"[0-9a-f]{64}",expected):
        raise ValueError("invalid filename or digest")
    if type(maximum) is not int or not 1 <= maximum <= MAX_PAGES or type(pages) is not list or len(pages)>8 or any(type(p) is not int or p<1 or p>MAX_PAGES for p in pages) or len(set(pages))!=len(pages):
        raise ValueError("invalid page selection")
    root = Path(os.path.abspath(root))
    ordinary(root,True)
    if snapshot(root/"GUINYOON-PDF-STAGING",64).strip()!=b"guinyoon-pdf-staging-v1":
        raise ValueError("staging marker required")
    data=snapshot(root/name,MAX_BYTES)
    if hashlib.sha256(data).hexdigest()!=expected or not data.startswith(b"%PDF-"):
        raise ValueError("digest or header mismatch")
    if version("pypdf")!="6.21.2":
        raise ValueError("unqualified parser version")
    from pypdf import PdfReader
    pdf=PdfReader(io.BytesIO(data),strict=True)
    if pdf.is_encrypted:
        raise ValueError("encrypted PDF unsupported")
    count=len(pdf.pages)
    if not 1<=count<=MAX_PAGES or any(p>count for p in pages):
        raise ValueError("page count or selection outside bounds")
    excerpts=[]
    for i in sorted(pages):
        text=pdf.pages[i-1].extract_text() or ""
        clean="".join(c for c in text if c in "\n\t" or ord(c)>=32)
        excerpts.append({"page":i,"excerpt":clean[:MAX_EXCERPT],"truncated":len(clean)>MAX_EXCERPT,"textAvailable":bool(clean.strip()),"untrustedData":True,"verifiedClaim":False})
    return {"pass":count<=maximum,"sha256":expected,"pageCount":count,"maxPages":maximum,"excerpts":excerpts,"parserVersion":"6.21.2","layoutVerified":False,"ocrPerformed":False,"officialRequirementsVerified":False,"submissionAuthorized":False}

def main():
    try:
        if len(sys.argv)!=2:
            raise ValueError("explicit staging required")
        raw=sys.stdin.buffer.read(16385)
        if len(raw)>16384:
            raise ValueError("plan too large")
        report=inspect(sys.argv[1],json.loads(raw))
        print(json.dumps(report,ensure_ascii=True,separators=(",",":")))
        return 0 if report["pass"] else 1
    except Exception:
        print("PDF inspection rejected; check staged file, digest, parser and page selection.",file=sys.stderr)
        return 1

if __name__=="__main__":
    sys.exit(main())
