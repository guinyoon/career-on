import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {inspectPdfStructure} from '../src/pdf-structure-preflight.mjs';
const enabled=process.env.GUINYOON_PDF_TEST==='1';
test('actual PDF page count and source excerpt extraction with exact byte digest', {skip:!enabled},t=>{
 const root=mkdtempSync(join(tmpdir(),'v1-pdf-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 writeFileSync(join(root,'GUINYOON-PDF-STAGING'),'guinyoon-pdf-staging-v1');
 const fixture=String.raw`from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
import sys
w=PdfWriter()
p=w.add_blank_page(width=595,height=842)
font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
p[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):font})})
c=DecodedStreamObject()
c.set_data(b'BT /F1 12 Tf 72 720 Td (Synthetic notice) Tj ET')
p[NameObject('/Contents')]=w._add_object(c)
w.add_blank_page(width=595,height=842)
w.write(sys.argv[1])
`;
 const path=join(root,'notice.pdf'),created=spawnSync('python',['-I','-B','-c',fixture,path],{timeout:10000,encoding:'utf8',windowsHide:true});
 assert.equal(created.status,0,created.stderr);
 const bytes=readFileSync(path),hash=createHash('sha256').update(bytes).digest('hex');assert.equal(inspectPdfStructure(bytes).pass,true);
 const plan={name:'notice.pdf',sha256:hash,maxPages:2,pages:[1,2]};
 const invoke=p=>spawnSync('python',['-I','-B','scripts/pdf-notice-preflight.py',root],{input:JSON.stringify(p),timeout:10000,maxBuffer:65536,encoding:'utf8',windowsHide:true});
 const r=invoke(plan);assert.equal(r.status,0,r.stderr);const data=JSON.parse(r.stdout);
 assert.equal(data.pageCount,2);assert.match(data.excerpts[0].excerpt,/Synthetic notice/);assert.equal(data.excerpts[1].textAvailable,false);assert.equal(data.layoutVerified,false);
 assert.equal(data.submissionAuthorized,false);assert.equal(data.excerpts[0].verifiedClaim,false);
 const over=invoke({...plan,maxPages:1});assert.equal(over.status,1);assert.equal(JSON.parse(over.stdout).pass,false);
 for(const p of [{...plan,sha256:'0'.repeat(64)},{...plan,pages:[3]},{...plan,name:'../notice.pdf'}]){const bad=invoke(p);assert.equal(bad.status,1);assert.equal(bad.stdout,'');}
 assert.deepEqual(readFileSync(path),bytes);
});
