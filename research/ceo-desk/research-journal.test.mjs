import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {appendEvent,verifyJournal,persistEvent,loadJournal} from './research-journal.mjs';
const body={requestId:'D1',kind:'hold',projectId:'CP01',reason:'fixture',evidenceRefs:['fixture:1']};
const at='2026-12-01T13:39:00+09:00';
test('idempotency, conflict, hash chain, no approval',()=>{
 const a=appendEvent([],body,at);const b=appendEvent(a.events,body,at);
 assert.equal(b.replayed,true);assert.equal(b.events.length,1);
 assert.throws(()=>appendEvent(a.events,{...body,reason:'different'},at));
 const c=appendEvent(a.events,{...body,requestId:'D2'},at);
 assert.equal(verifyJournal(c.events).count,2);assert.equal(verifyJournal(c.events).authenticityVerified,false);
 assert.throws(()=>verifyJournal([{...a.event,reason:'changed'}]));
 assert.throws(()=>verifyJournal([...c.events].reverse()));
 assert.throws(()=>appendEvent([], {...body,kind:'approve'},at));
});
test('durable local replay and lock fail closed',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceo-journal-'));const p=join(dir,'journal.json');
 try{
  assert.equal(persistEvent(p,body,at).replayed,false);
  const before=readFileSync(p,'utf8');
  assert.equal(persistEvent(p,body,at).replayed,true);assert.equal(readFileSync(p,'utf8'),before);
  assert.equal(persistEvent(p,{...body,requestId:'D2'},at).integrity.count,2);
  writeFileSync(p+'.lock','fixture');
  assert.throws(()=>persistEvent(p,{...body,requestId:'D3'},at));
  assert.equal(loadJournal(p).length,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
