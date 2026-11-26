"""Explicit one-shot synthetic media/office diagnostic, no task or user file input."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from importlib.metadata import version

TOKEN = "GUINYOON TEST"
def main():
    if len(sys.argv) != 2 or sys.platform != "win32":
        raise ValueError("Windows fixture only")
    root = Path(sys.argv[1]).absolute()
    if root.resolve() != root or root.is_symlink() or not root.is_dir() or any(root.iterdir()):
        raise ValueError("fresh fixture directory required")
    for name, v in {"python-docx":"1.2.0","Pillow":"13.0.0","pypdf":"7.1.1"}.items():
        if version(name) != v:
            raise ValueError("version mismatch")
    from docx import Document
    from PIL import Image, ImageDraw, ImageFont
    from pypdf import PdfReader
    ff = Path.home() / r"AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin"
    paths = {"libreoffice":Path(r"C:\Program Files\LibreOffice\program\soffice.com"),"ffmpeg":ff/"ffmpeg.exe","ffprobe":ff/"ffprobe.exe","ocr":Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")}
    for p in paths.values():
        if p.resolve()!=p or not p.is_file() or p.is_symlink():
            raise ValueError("fixed executable missing")
    env={k:v for k,v in os.environ.items() if k.lower() in {"systemroot","windir","temp","tmp","userprofile","localappdata","appdata","path"}}
    def run(name,args,timeout=20):
        result=subprocess.run([str(paths[name]),*args],cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=True)
        if len(result.stdout)>65536 or len(result.stderr)>65536:
            raise ValueError("output limit")
        return result.stdout.decode("utf-8",errors="strict")
    for tool,flag,needle in [("libreoffice","--version","LibreOffice 26.8.3.1"),("ffmpeg","-version","ffmpeg version 9.1"),("ffprobe","-version","ffprobe version 9.1"),("ocr","--version","tesseract v5.5.3")]:
        if not run(tool,[flag]).startswith(needle):
            raise ValueError("tool version mismatch")
    doc=Document()
    doc.add_paragraph(TOKEN)
    doc.save(root/"source.docx")
    converted=root/"converted"
    converted.mkdir()
    run("libreoffice",["-env:UserInstallation="+(root/"lo-profile").as_uri(),"--headless","--nologo","--nodefault","--norestore","--convert-to","pdf","--outdir",str(converted),str(root/"source.docx")],40)
    pdf=converted/"source.pdf"
    reader=PdfReader(pdf,strict=True)
    if len(reader.pages)!=1 or TOKEN not in reader.pages[0].extract_text():
        raise ValueError("PDF conversion mismatch")
    im=Image.new("RGB",(600,120),"white")
    ImageDraw.Draw(im).text((24,30),TOKEN,font=ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf",44),fill="black")
    im.save(root/"ocr.png")
    langs=run("ocr",["--list-langs"]).splitlines()
    if not {"eng","kor"}.issubset(set(langs)):
        raise ValueError("OCR language data missing")
    extracted=run("ocr",["ocr.png","stdout","-l","eng","--psm","7"])
    if " ".join(extracted.split())!=TOKEN:
        raise ValueError("OCR recognition mismatch")
    run("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=blue:s=160x90:r=10:d=1","-threads","1","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p","-n","fixture.mp4"])
    media=json.loads(run("ffprobe",["-v","error","-show_entries","stream=codec_name,width,height:format=duration","-of","json","fixture.mp4"]))
    streams=media["streams"]
    if len(streams)!=1 or streams[0]!={"codec_name":"h264","width":160,"height":90} or not 0.9<=float(media["format"]["duration"])<=1.1:
        raise ValueError("video metadata mismatch")
    files=[]
    for p in [root/"source.docx",pdf,root/"ocr.png",root/"fixture.mp4"]:
        if p.is_symlink() or not p.is_file() or not 0<p.stat().st_size<=1048576:
            raise ValueError("bad output")
        b=p.read_bytes()
        files.append({"name":p.relative_to(root).as_posix(),"bytes":len(b),"sha256":hashlib.sha256(b).hexdigest()})
    print(json.dumps({"kind":"synthetic_media_fixture","files":files,"pdfTextVerified":True,"ocrEnglishVerified":True,"ocrKoreanLanguagePresent":True,"videoMetadataVerified":True,"layoutVerified":False,"videoPlaybackVerified":False,"productionAuthorized":False}))
if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        print("Fixture failed: "+type(exc).__name__,file=sys.stderr)
        sys.exit(1)
