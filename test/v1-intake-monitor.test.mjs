import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {initializeNoticeCaptureRoot,captureNoticeToFolder,NOTICE_CATALOG} from '../src/notice-capture.mjs';import {initializeIntakeMonitor,runIntakeMonitor,selectMonitorRows} from '../src/v1-intake-monitor.mjs';
const now=Date.parse('2026-11-26T18:09:00+09:00');
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'v1-intake-monitor-'));t.after(()=>rmSync(root,{recursive:true,force:true}));writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1');initializeNoticeCaptureRoot(join(root,'notices'));initializeIntakeMonitor(root);
 return root;
}
function fetcher(text,log){return async url=>{log.push(url);const r=new Response('<html>'+text+'</html>',{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:url});return r;};}
test('monitor avoids underage, duplicates and exact elapsed deadlines',()=>{const rows=selectMonitorRows('under19',now);assert.equal(rows.length,8);assert.equal(rows.find(r=>r.projectId==='IN-009').fetchEligible,false);assert.equal(rows.find(r=>r.projectId==='IN-008').fetchEligible,false);assert.equal(selectMonitorRows('under19',Date.parse('2026-12-01T18:00:00+09:00')).find(r=>r.projectId==='IN-007').fetchEligible,false);});
test('real capture files with fake HTTP transport; unchanged/changed candidates and no duplicate daily requests',async t=>{
 const root=fixture(t),log=[],clock=()=>now;
 await captureNoticeToFolder(join(root,'notices'),'finance',{fetcher:fetcher('same',[]),clock:()=>now-1000});
 await captureNoticeToFolder(join(root,'notices'),'sports',{fetcher:fetcher('before',[]),clock:()=>now-1000});
 const cfg={ageBand:'under19',clock,captureOptions:{fetcher:fetcher('same',log),clock}};
 const r=await runIntakeMonitor(root,cfg);assert.equal(r.summary.collected,6);assert.equal(r.items.find(i=>i.sourceKey==='finance').status,'unchanged_bytes');assert.equal(r.items.find(i=>i.sourceKey==='sports').status,'changed_bytes_review');assert.ok(!log.includes(NOTICE_CATALOG.seoul));assert.equal(r.modelCalled,false);
 assert.equal((await runIntakeMonitor(root,cfg)).replayed,true);assert.equal(log.length,6);
});
test('interrupted daily cycle is not replayed and wrong root rejected',async t=>{const root=fixture(t),log=[];mkdirSync(join(root,'intake-monitor','2026-11-26'));const r=await runIntakeMonitor(root,{ageBand:'under19',clock:()=>now,captureOptions:{fetcher:fetcher('x',log)}});assert.equal(r.status,'interrupted_review_required');assert.equal(log.length,0);assert.throws(()=>initializeIntakeMonitor(tmpdir()));});
