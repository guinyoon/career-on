"""Bounded text-only extraction from verified UTF-8 HTML bytes passed via stdin."""
import sys
import json
import base64
import re
import hashlib
from html.parser import HTMLParser

class Reader(HTMLParser):
    skip = {"head","script","style","template","noscript","svg","iframe","object","embed"}
    block = {"p","div","section","article","li","br","tr","td","th","h1","h2","h3","h4","h5","h6","dt","dd","main"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.ignored = []
        self.size = 0
    def append(self, text):
        self.size += len(text)
        if self.size > 1048576 or len(self.parts)>150000:
            raise ValueError("text limit")
        self.parts.append(text)
    def handle_starttag(self, tag, attrs):
        if self.ignored:
            if tag in self.skip:
                self.ignored.append(tag)
            return
        if tag in self.skip:
            self.ignored.append(tag)
        elif tag in self.block:
            self.append("\n")
    def handle_startendtag(self, tag, attrs):
        if not self.ignored and tag in self.block:
            self.append("\n")
    def handle_endtag(self, tag):
        if self.ignored:
            if tag==self.ignored[-1]:
                self.ignored.pop()
            return
        if tag in self.block:
            self.append("\n")
    def handle_data(self, text):
        if not self.ignored:
            self.append(text)
def main():
    raw = sys.stdin.buffer.read(1500001)
    if len(raw)>1500000:
        raise ValueError("request limit")
    req=json.loads(raw)
    if set(req)!={"raw","queries"} or not isinstance(req["queries"],list) or not 1<=len(req["queries"])<=8 or any(not isinstance(q,str) or not 1<=len(q)<=80 or not q.strip() for q in req["queries"]) or len(set(req["queries"]))!=len(req["queries"]):
        raise ValueError("invalid queries")
    data=base64.b64decode(req["raw"],validate=True)
    if not 0<len(data)<=1048576:
        raise ValueError("byte limit")
    r=Reader()
    r.feed(data.decode("utf-8-sig",errors="strict"))
    r.close()
    clean=re.sub(r"[ \t\r\f\v]+"," ","".join(r.parts))
    clean=re.sub(r" *\n+ *","\n",clean).strip()
    # Context is contiguous normalized text, not reconstructed claims. No rendering or script execution.
    results=[]
    for query in req["queries"]:
        matches=[]
        pos=0
        while len(matches)<3:
            i=clean.find(query,pos)
            if i<0:
                break
            start=max(0,i-150)
            end=min(len(clean),i+len(query)+350)
            matches.append({"start":start,"end":end,"excerpt":clean[start:end],"untrustedData":True,"verifiedClaim":False})
            pos=i+len(query)
        results.append({"query":query,"matches":matches})
    print(json.dumps({"textDigest":hashlib.sha256(clean.encode("utf-8")).hexdigest(),"textLength":len(clean),"results":results,"visualOrderVerified":False,"contentParsed":True,"officialFactsVerifiedBySystem":False},ensure_ascii=True,separators=(",",":")))
if __name__=="__main__":
    try:
        main()
    except Exception:
        print("Notice text extraction rejected",file=sys.stderr)
        sys.exit(1)
