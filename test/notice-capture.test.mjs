import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync,renameSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {NOTICE_CATALOG,initializeNoticeCaptureRoot,collectNotice,captureNoticeToFolder,verifyNoticeCapture,
 captureNoticeAttachmentToFolder,verifyNoticeAttachmentCapture} from '../src/notice-capture.mjs';
import {OFFICIAL_PDF_MAX_BYTES} from '../src/official-opportunity-discovery.mjs';
function response(url,body='<html>fixture</html>',headers={'content-type':'text/html; charset=utf-8'}){
 const r=new Response(body,{headers});Object.defineProperty(r,'url',{value:url});return r;
}
test('fixed public source capture persists exact bytes and independently verifies local integrity only',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'notice-capture-')),root=join(parent,'capture');
 t.after(()=>rmSync(parent,{recursive:true,force:true}));initializeNoticeCaptureRoot(root);
 assert.throws(()=>initializeNoticeCaptureRoot(root));
 const raw='<html><script>untrusted()</script><p>Fixture</p></html>';
 const r=await captureNoticeToFolder(root,'smartcity',{fetcher:async(url,options)=>{
  assert.equal(url,NOTICE_CATALOG.smartcity);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(Object.hasOwn(options.headers,'Authorization'),false);
  return response(url,raw);
 },clock:()=>1234});
 assert.equal(r.observedAt,1234);assert.equal(r.officialFactsVerifiedBySystem,false);assert.equal(r.contentParsed,false);
 assert.equal(readFileSync(join(root,r.captureId,'source.bin'),'utf8'),raw);
 assert.equal(verifyNoticeCapture(root,r.captureId).localIntegrityVerified,true);
 writeFileSync(join(root,r.captureId,'source.bin'),'changed');assert.throws(()=>verifyNoticeCapture(root,r.captureId),/integrity/);
});
test('arbitrary endpoint, redirects, wrong media type and oversized body rejected',async()=>{
 let called=false;await assert.rejects(collectNotice('https://example.invalid',{fetcher:()=>{called=true;}}),/unapproved/);assert.equal(called,false);
 await assert.rejects(collectNotice('finance',{fetcher:async()=>response('https://example.invalid')}),/response rejected/);
 await assert.rejects(collectNotice('finance',{fetcher:async url=>response(url,'PDF',{'content-type':'application/pdf'})}),/response rejected/);
 await assert.rejects(collectNotice('finance',{fetcher:async url=>response(url,'x',{'content-type':'text/html','content-length':'1048577'})}),/too large/);
 await assert.rejects(collectNotice('finance',{fetcher:async url=>response(url,Buffer.alloc(1048577))}),/too large/);
});

function attachments(t){
 const parent=mkdtempSync(join(tmpdir(),'notice-attachment-')),root=join(parent,'capture');
 t.after(()=>rmSync(parent,{recursive:true,force:true}));
 initializeNoticeCaptureRoot(root);
 const pdf=Buffer.from('%PDF-1.7\n%%EOF\n');
 const observed=[];
 const options=({status=200,headers={},chunks=[pdf],records=[{address:'93.184.216.34',family:4}]}={})=>({
  clock:()=>1234,
  lookup:async(host,opts)=>{
   observed.push(['dns',host,opts]);
   return records;
  },
  request:(opts,onResponse)=>{
   observed.push(['request',opts]);
   opts.lookup(opts.hostname,{all:true},(error,result)=>{
    assert.ifError(error);
    assert.deepEqual(result,[records[0]]);
   });
   const req=new EventEmitter();
   req.setTimeout=()=>{};
   req.destroy=error=>req.emit('error',error);
   req.end=()=>queueMicrotask(()=>{
    const res=Readable.from(chunks);
    res.statusCode=status;
    res.headers={'content-type':'application/pdf',...headers};
    onResponse(res);
   });
   return req;
  },
 });
 return {root,pdf,observed,options,collect:(url,opts)=>captureNoticeAttachmentToFolder(root,'finance',url,opts)};
}

test('one-shot PDF capture uses an approved same-origin TLS connection with pinned DNS',async t=>{
 const f=attachments(t);
 const result=await f.collect('/download?file=1',f.options());
 assert.equal(result.attachmentUrl,'https://www.mpb.go.kr/download?file=1');
 assert.equal(result.rawDigest.length,64);
 assert.deepEqual(f.observed[0],['dns','www.mpb.go.kr',{all:true,verbatim:true,family:4}]);
 const [,request]=f.observed[1];
 assert.equal(request.hostname,'www.mpb.go.kr');
 assert.equal(request.servername,request.hostname);
 assert.equal(request.rejectUnauthorized,true);
 assert.equal(request.agent,false);
 assert.equal(request.method,'GET');
 assert.equal(request.headers['Accept-Encoding'],'identity');
 assert.equal(verifyNoticeAttachmentCapture(f.root,result.captureId).localIntegrityVerified,true);
 assert.throws(()=>verifyNoticeCapture(f.root,result.captureId),/invalid capture ID/);
 writeFileSync(join(f.root,result.captureId,'source.bin'),Buffer.concat([f.pdf,Buffer.from('changed')]));
 assert.throws(()=>verifyNoticeAttachmentCapture(f.root,result.captureId),/integrity/);
});

test('attachment capture rejects unapproved origins, non-public DNS answers and redirects',async t=>{
 const f=attachments(t);
 for(const url of ['','https://example.invalid/a.pdf','//example.invalid/a.pdf','http://www.mpb.go.kr/a.pdf',
  'https://www.mpb.go.kr:444/a.pdf','https://member@www.mpb.go.kr/a.pdf','blob:https://www.mpb.go.kr/abc','/a.pdf#view']){
  await assert.rejects(f.collect(url,f.options()),/attachment/);
 }
 assert.deepEqual(f.observed,[]);
 await assert.rejects(f.collect('/a.pdf',f.options({records:[{address:'93.184.216.34',family:4},{address:'127.0.0.1',family:4}]})),/non-public/);
 assert.equal(f.observed.filter(([kind])=>kind==='request').length,0);
 await assert.rejects(f.collect('/a.pdf',f.options({status:302,headers:{location:'/next.pdf'}})),/redirect rejected/);
 assert.equal(f.observed.filter(([kind])=>kind==='request').length,1);
 assert.deepEqual(readdirSync(f.root),['GUINYOON-NOTICE-CAPTURE']);
});

test('attachment capture rejects encoded bodies, oversized streams, archives and macro formats',async t=>{
 const f=attachments(t);
 for(const [config,error] of [
  [{headers:{'content-encoding':'gzip'}},/compressed/],
  [{headers:{'content-length':String(OFFICIAL_PDF_MAX_BYTES+1)}},/too large/],
  [{chunks:[Buffer.alloc(OFFICIAL_PDF_MAX_BYTES),Buffer.from('x')]},/too large/],
  [{headers:{'content-length':String(f.pdf.length+1)}},/incomplete/],
  [{headers:{'content-type':'application/vnd.ms-word.document.macroenabled.12'}},/media type/],
  [{chunks:[Buffer.from([0x50,0x4b,0x03,0x04])]},/signature/],
  [{chunks:[Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])]},/signature/],
 ]) await assert.rejects(f.collect('/download',f.options(config)),error);
 assert.deepEqual(readdirSync(f.root),['GUINYOON-NOTICE-CAPTURE']);
});

test('attachment capture refuses to write when the isolated root changes during retrieval',async t=>{
 const f=attachments(t),options=f.options(),lookup=options.lookup;
 options.lookup=async(...args)=>{
  renameSync(f.root,f.root+'-old');
  initializeNoticeCaptureRoot(f.root);
  return lookup(...args);
 };
 await assert.rejects(f.collect('/a.pdf',options),/capture root changed/);
 assert.deepEqual(readdirSync(f.root),['GUINYOON-NOTICE-CAPTURE']);
 assert.deepEqual(readdirSync(f.root+'-old'),['GUINYOON-NOTICE-CAPTURE']);
});
