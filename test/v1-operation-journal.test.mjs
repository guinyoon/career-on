import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openOperationJournal} from '../src/v1-operation-journal.mjs';
import {ManualOperation} from '../src/manual-company-portal.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'operation-journal-'));
 writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1');
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 return root;
}
const result=at=>({at,queued:2,openIssues:1,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false});
test('journal locks one host, records real cycles, and reports interrupted state without automatic resume',t=>{
 const root=fixture(t);let now=1000,first=openOperationJournal(root,'fixture',{clock:()=>now});
 try{
  assert.throws(()=>openOperationJournal(root,'fixture'));
  const o=new ManualOperation({clock:()=>now,requireFounderHeartbeat:false,journal:first,run:({progress})=>{progress({stage:'staff',label:'secret-not-recorded',detail:'private detail'});return result(now);}});
  assert.equal(first.snapshot().events.length,0);
  o.start();o.pulse();assert.equal(o.status().cycles,1);
  assert.deepEqual(first.snapshot().events.map(x=>x.kind),['started','cycle_started','progress','cycle_completed']);
  assert.equal(first.snapshot().events.at(-1).queued,2);
  assert.ok(!JSON.stringify(first.snapshot()).includes('secret-not-recorded'));
 }finally{first.close();}
 now+=1000;
 const next=openOperationJournal(root,'fixture',{clock:()=>now});
 try{
  assert.equal(next.snapshot().previousInterrupted,true);
  assert.equal(next.snapshot().events.at(-1).kind,'interrupted');
  const o=new ManualOperation({journal:next,run:()=>result(now)});
  assert.equal(o.status().state,'stopped');assert.equal(o.status().journal.automaticResume,false);
  o.start();assert.equal(o.status().journal.previousInterrupted,false);o.stop();
  assert.equal(next.snapshot().previousInterrupted,false);
  assert.equal(next.snapshot().events.at(-1).kind,'stopped');
 }finally{next.close();}
 const final=openOperationJournal(root,'fixture');try{assert.equal(final.snapshot().events.at(-1).kind,'stopped');}finally{final.close();}
});
test('journal failure prevents starting or dispatching a cycle',()=>{
 let called=0,fail=false;
 const journal={snapshot:()=>({events:[]}),record:()=>{if(fail)throw Error('disk failure');}};
 const o=new ManualOperation({journal,run:()=>{called++;return result(Date.now());}});
 o.start();fail=true;o.pulse();
 assert.equal(called,0);assert.equal(o.status().reason,'journal_unavailable');assert.equal(o.status().journal.available,false);
 assert.throws(()=>o.start());
});
