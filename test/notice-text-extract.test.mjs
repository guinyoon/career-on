import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initializeNoticeCaptureRoot,captureNoticeToFolder} from '../src/notice-capture.mjs';
import {extractNoticeExcerpts} from '../src/notice-text-extract.mjs';
test('real standard-library parser extracts bounded literal matches without executing HTML',{skip:process.env.GUINYOON_PDF_TEST!=='1'},async t=>{
 const parent=mkdtempSync(join(tmpdir(),'notice-text-')),root=join(parent,'capture');
 t.after(()=>rmSync(parent,{recursive:true,force:true}));initializeNoticeCaptureRoot(root);
 const capture=await captureNoticeToFolder(root,'finance',{fetcher:async url=>{
  const r=new Response('<html><head><title>hiddenhead</title></head><body><script>hiddenkeyword</script><style>hiddenstyle</style><p>접수 &amp; 공모전</p><p>마감 18:00</p></body></html>',{headers:{'content-type':'text/html; charset=utf-8'}});Object.defineProperty(r,'url',{value:url});return r;
 }});
 const out=extractNoticeExcerpts(root,capture.captureId,['접수','18:00','hiddenkeyword','hiddenhead','hiddenstyle']);
 assert.equal(out.results[0].matches.length,1);assert.match(out.results[0].matches[0].excerpt,/접수 & 공모전/);
 assert.equal(out.results[1].matches.length,1);assert.ok(out.results.slice(2).every(r=>r.matches.length===0));
 assert.equal(out.rawDigest,capture.rawDigest);assert.equal(out.officialFactsVerifiedBySystem,false);assert.equal(out.visualOrderVerified,false);
 assert.throws(()=>extractNoticeExcerpts(root,capture.captureId,['x','x']),/queries/);
});
