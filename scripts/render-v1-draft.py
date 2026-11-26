"""Bounded plain-text draft renderer. No external templates, commands or file input."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from importlib.metadata import version

def main():
    if len(sys.argv)!=2 or sys.version_info[:2]!=(3,12):
        raise ValueError("fixed venv required")
    out=Path(sys.argv[1]).absolute()
    if out.resolve()!=out or out.is_symlink() or not out.is_dir() or any(out.iterdir()):
        raise ValueError("fresh output directory required")
    raw=sys.stdin.buffer.read(32769)
    if len(raw)>32768:
        raise ValueError("input limit")
    plan=json.loads(raw)
    kind=plan["kind"]
    title=plan["title"]
    sections=plan["sections"]
    expected={"document":("python-docx","1.2.0"),"presentation":("python-pptx","1.0.2"),"data":("openpyxl","3.1.5"),"design":("Pillow","13.0.0"),"video":("Pillow","13.0.0")}
    lib,v=expected[kind]
    if version(lib)!=v:
        raise ValueError("library version")
    if kind=="document":
        from docx import Document
        from docx.shared import Pt, Inches
        from docx.oxml.ns import qn
        doc=Document()
        sec=doc.sections[0]
        sec.top_margin=sec.bottom_margin=Inches(.8)
        style=doc.styles["Normal"]
        style.font.name="Malgun Gothic"
        style.font.size=Pt(11)
        style.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"),"Malgun Gothic")
        doc.add_heading(title,0)
        doc.add_paragraph("DRAFT / REVIEW REQUIRED")
        for s in sections:
            doc.add_heading(s["heading"],1)
            doc.add_paragraph(s["body"])
        name="draft.docx"
        doc.save(out/name)
        check=Document(out/name)
        assert check.paragraphs[0].text==title
        assert [p.text for p in check.paragraphs[2:]]==[x for s in sections for x in (s["heading"],s["body"])]
    elif kind=="presentation":
        from pptx import Presentation
        from pptx.util import Inches,Pt
        from pptx.dml.color import RGBColor
        prs=Presentation()
        prs.slide_width=Inches(13.333)
        prs.slide_height=Inches(7.5)
        for heading,body in [(title,"DRAFT / REVIEW REQUIRED")]+[(s["heading"],s["body"]) for s in sections]:
            slide=prs.slides.add_slide(prs.slide_layouts[6])
            bg=slide.background.fill
            bg.solid()
            bg.fore_color.rgb=RGBColor(247,250,253)
            for text,x,y,w,h,size,color in [(heading,.8,.65,11.7,1.2,32,(22,57,90)),(body,.8,2.0,11.7,4.8,20,(34,46,60))]:
                box=slide.shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h))
                tf=box.text_frame
                tf.word_wrap=True
                tf.text=text
                for p in tf.paragraphs:
                    for r in p.runs:
                        r.font.name="Malgun Gothic"
                        r.font.size=Pt(size)
                        r.font.color.rgb=RGBColor(*color)
        name="draft.pptx"
        prs.save(out/name)
        check=Presentation(out/name)
        assert len(check.slides)==len(sections)+1
        assert check.slides[0].shapes[0].text==title
        assert all(check.slides[i+1].shapes[1].text==s["body"] for i,s in enumerate(sections))
    elif kind=="data":
        from openpyxl import Workbook,load_workbook
        from openpyxl.styles import Font,PatternFill,Alignment
        wb=Workbook()
        ws=wb.active
        ws.title="Draft"
        ws.append(["DRAFT / REVIEW REQUIRED",title])
        ws.append(["Heading","Content"])
        for s in sections:
            for col,k in [(1,"heading"),(2,"body")]:
                cell=ws.cell(ws.max_row+1 if col==1 else ws.max_row,col,s[k])
                cell.data_type="s"
                cell.alignment=Alignment(wrap_text=True,vertical="top")
        for row in ws.iter_rows(min_row=1,max_row=2):
            for cell in row:
                cell.data_type="s"
                cell.font=Font(bold=True,color="FFFFFF")
                cell.fill=PatternFill("solid",fgColor="315C82")
        ws.column_dimensions["A"].width=36
        ws.column_dimensions["B"].width=100
        ws.freeze_panes="A3"
        name="draft.xlsx"
        wb.save(out/name)
        wb.close()
        read=load_workbook(out/name,read_only=True,data_only=False)
        try:
            assert [tuple(r) for r in read.active.iter_rows(min_row=3,values_only=True)]==[(s["heading"],s["body"]) for s in sections]
            assert all(c.data_type!="f" for row in read.active.iter_rows() for c in row)
        finally:read.close()
    else:
        from PIL import Image,ImageDraw,ImageFont
        im=Image.new("RGB",(1280,720),(246,250,253))
        draw=ImageDraw.Draw(im)
        fontpath=Path(r"C:\Windows\Fonts\malgun.ttf")
        if not fontpath.is_file():
            raise ValueError("Korean font missing")
        def wrap(text,font,max_width):
            lines=[]
            for para in text.split("\n"):
                line=""
                for c in para:
                    if draw.textlength(line+c,font=font)>max_width:
                        lines.append(line);line=c
                    else:line+=c
                lines.append(line)
            return lines
        y=36
        for text,size,color in [(title,42,(22,57,90)),("DRAFT / REVIEW REQUIRED",18,(86,106,124))]+[item for s in sections for item in [(s["heading"],28,(22,57,90)),(s["body"],23,(34,46,60))]]:
            font=ImageFont.truetype(str(fontpath),size)
            for line in wrap(text,font,1160):
                if y+size+12>680:
                    raise ValueError("text does not fit; shorten draft")
                draw.text((60,y),line,font=font,fill=color)
                y+=size+12
            y+=10
        if kind=="design":
            name="draft.png"
            im.save(out/name)
            with Image.open(out/name) as check:
                assert check.size==(1280,720)
                check.verify()
        else:
            # A five-second still-image clip, not a complete video production.
            import io
            png=io.BytesIO()
            im.save(png,format="PNG")
            ff=Path.home()/r"AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin"
            name="draft.mp4"
            env={k:v for k,v in os.environ.items() if k.lower() in {"systemroot","windir","temp","tmp","userprofile","localappdata","appdata","path"}}
            def run(exe,args,data=None):
                p=ff/exe
                if p.resolve()!=p or not p.is_file() or p.is_symlink():
                    raise ValueError("fixed media executable required")
                return subprocess.run([str(p),*args],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=True,env=env,cwd=out).stdout
            run("ffmpeg.exe",["-nostdin","-hide_banner","-loglevel","error","-f","image2pipe","-vcodec","png","-i","pipe:0","-vf","tpad=stop_mode=clone:stop_duration=5,fps=10","-t","5","-threads","1","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p","-n",name],png.getvalue())
            r=json.loads(run("ffprobe.exe",["-v","error","-show_entries","stream=codec_name,width,height:format=duration","-of","json",name]))
            assert r["streams"]==[{"codec_name":"h264","width":1280,"height":720}] and 4.9<=float(r["format"]["duration"])<=5.1
    f=out/name
    if list(out.iterdir())!=[f] or f.is_symlink() or not f.is_file() or not 0<f.stat().st_size<=8388608:
        raise ValueError("output limits")
    data=f.read_bytes()
    print(json.dumps({"kind":kind,"name":name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest(),"basicCheckPassed":True,"officialFormatVerified":False,"visualReviewPassed":False,"submissionAuthorized":False}))
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("Draft rendering stopped: "+type(e).__name__,file=sys.stderr)
        sys.exit(1)
