import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {NOTICE_CATALOG,initializeNoticeCaptureRoot,collectNotice,captureNoticeToFolder,verifyNoticeCapture} from '../src/notice-capture.mjs';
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
