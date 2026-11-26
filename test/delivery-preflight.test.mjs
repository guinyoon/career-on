import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {preflightDelivery,normalizeDeliveryPlan} from '../src/delivery-preflight.mjs';
import {syntheticPdf} from '../test-support/pdf-fixture.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'delivery-check-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const pdf=syntheticPdf(),mp4=Buffer.from('00000018667479706d703432','hex');
 writeFileSync(join(root,'제안서.pdf'),pdf);writeFileSync(join(root,'video.mp4'),mp4);
 const plan={files:[{name:'제안서.pdf',format:'pdf',maxBytes:1024,expectedSha256:createHash('sha256').update(pdf).digest('hex')},{name:'video.mp4',format:'mp4',maxBytes:1024,expectedSha256:null}]};return {root,plan};
}
test('real file bytes, filename, size, header and exact hash checked without claiming content validation',t=>{
 const f=fixture(t),r=preflightDelivery(f.root,f.plan);assert.equal(r.pass,true);assert.equal(r.pdfStructureVerified,true);assert.equal(r.files.find(x=>x.name==='제안서.pdf').expectedDigestMatches,true);
 assert.equal(r.files.find(x=>x.name==='video.mp4').expectedDigestMatches,null);assert.equal(r.documentLayoutVerified,false);assert.equal(r.videoPlaybackVerified,false);assert.equal(r.officialRequirementsVerified,false);assert.equal(r.submissionAuthorized,false);
 const child=spawnSync(process.execPath,['scripts/delivery-preflight.mjs',f.root],{input:JSON.stringify(f.plan),encoding:'utf8'});assert.equal(child.status,0);assert.equal(JSON.parse(child.stdout).pass,true);
});
test('missing, changed, oversized, unexpected, or linked file cannot pass',t=>{
 const f=fixture(t);
 writeFileSync(join(f.root,'제안서.pdf'),'not pdf');
 let r=preflightDelivery(f.root,f.plan);assert.equal(r.pass,false);assert.deepEqual(r.files.find(x=>x.name==='제안서.pdf').errors,['signature_mismatch','digest_mismatch']);
 rmSync(join(f.root,'video.mp4'));assert.ok(preflightDelivery(f.root,f.plan).files.find(x=>x.name==='video.mp4').errors.includes('missing'));
 writeFileSync(join(f.root,'video.mp4'),Buffer.alloc(1025));assert.ok(preflightDelivery(f.root,f.plan).files.find(x=>x.name==='video.mp4').errors.includes('size_limit'));
 mkdirSync(join(f.root,'unexpected'));assert.equal(preflightDelivery(f.root,f.plan).unexpectedEntryCount,1);
 rmSync(join(f.root,'video.mp4'));linkSync(join(f.root,'제안서.pdf'),join(f.root,'video.mp4'));
 assert.ok(preflightDelivery(f.root,f.plan).files.every(x=>x.errors.includes('non_regular_or_linked')));
});
test('ambiguous and traversing filenames, unsafe formats and excessive budgets are rejected',t=>{
 const f=fixture(t),one=f.plan.files[0];
 for(const name of ['../a.pdf','C:\\a.pdf','a.pdf:stream','CON.pdf','a.pdf.','a/b.pdf'])assert.throws(()=>normalizeDeliveryPlan({files:[{...one,name}]}));
 assert.throws(()=>normalizeDeliveryPlan({files:[{...one,name:'A.pdf'},{...one,name:'a.pdf'}]}));
 assert.throws(()=>normalizeDeliveryPlan({files:[{...one,name:'x.exe'}]}));
 assert.throws(()=>normalizeDeliveryPlan({files:[{...one,maxBytes:64*1024*1024},{...f.plan.files[1]}]}));
});

test('header-only and invalid PDF reference offsets fail package preflight',t=>{
 const f=fixture(t),pdf=f.plan.files.find(x=>x.format==='pdf'),plan={files:f.plan.files.map(x=>({...x,expectedSha256:null}))};
 const path=join(f.root,pdf.name),good=syntheticPdf();
 writeFileSync(path,Buffer.from('%PDF-1.7\nfake file padding only\nfake\n'));
 let result=preflightDelivery(f.root,plan);
 assert.equal(result.pass,false);assert.equal(result.pdfStructureVerified,false);assert.ok(result.files.find(x=>x.name===pdf.name).errors.includes('pdf_trailer_missing'));
 writeFileSync(path,Buffer.from(good.toString('ascii').replace(/startxref\n\d+/,'startxref\n10')));
 result=preflightDelivery(f.root,plan);assert.equal(result.pass,false);assert.ok(result.files.find(x=>x.name===pdf.name).errors.includes('pdf_reference_header_invalid'));
 writeFileSync(path,Buffer.concat([good,Buffer.from('unexpected suffix')]));
 assert.equal(preflightDelivery(f.root,plan).pass,false);
 writeFileSync(path,good);result=preflightDelivery(f.root,plan);assert.equal(result.pass,true);assert.equal(result.files.find(x=>x.name===pdf.name).pdf.fullDocumentParsed,false);
});
