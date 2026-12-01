import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ResearchHandoffs} from './handoff-store.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const data={projects:read('portfolio.json').projects,tasks:read('work.json').tasks,workflow:read('workflow.json')};
const now='2026-12-01T13:39:00+09:00';
const result=p=>({packetDigest:p.packetDigest,taskDigest:p.taskDigest,taskId:p.taskId,findings:[{claim:'test fixture only',kind:'observation',evidenceRefs:['fixture:1']}]});
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'ceo-handoff-'));const db=new ResearchHandoffs(join(dir,'test.sqlite'));t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});return {db,path:join(dir,'test.sqlite')}}
test('parallel drafts persisted, idempotent, no live call',t=>{
 const {db,path}=fixture(t);const a=db.prepare(data,{asOf:now,limit:4});assert.equal(a.items.length,4);
 assert.equal(new Set(a.items.map(x=>x.taskId.split('-')[0])).size,4);
 assert.ok(a.items.every(x=>!x.executionAuthorized&&x.state==='prepared'));
 const b=db.prepare(data,{asOf:now,limit:4});assert.ok(b.items.every(x=>x.replayed));
 const other=new ResearchHandoffs(path);try{assert.equal(other.list().items.length,4);assert.equal(other.verify().items,4)}finally{other.close()}
});
test('manual result, replay, stale version and no approval',t=>{
 const {db}=fixture(t),h=db.prepare(data,{asOf:now,limit:1}).items[0];
 const p=db.prompt(h.id,data.tasks).packet,r=result(p);
 assert.throws(()=>db.receive(h.id,{...r,gate:'PASS'},data.tasks));
 const stale=data.tasks.map(x=>x.id===h.taskId?{...x,evidence:[...x.evidence,'changed']}:x);
 assert.throws(()=>db.receive(h.id,r,stale));
 assert.equal(db.receive(h.id,r,data.tasks).gate,'UNKNOWN');
 assert.equal(db.receive(h.id,r,data.tasks).replayed,true);
 assert.throws(()=>db.receive(h.id,{...r,findings:[{claim:'different',kind:'unknown',evidenceRefs:[]}]},data.tasks));
 assert.throws(()=>db.cancel(h.id));assert.equal(db.verify().items,1);
});
test('cancel and forged result fail closed',t=>{
 const {db}=fixture(t),h=db.prepare(data,{asOf:now,limit:1}).items[0];
 const p=db.prompt(h.id,data.tasks).packet;
 assert.throws(()=>db.receive(h.id,{...result(p),packetDigest:'forged'},data.tasks));
 assert.equal(db.cancel(h.id).state,'cancelled');assert.equal(db.cancel(h.id).replayed,true);
 assert.throws(()=>db.prompt(h.id,data.tasks));assert.throws(()=>db.receive(h.id,result(p),data.tasks));db.verify();
});
test('concurrent database handles cannot create two open handoffs for same task',t=>{
 const {db,path}=fixture(t);const h=db.prepare(data,{asOf:now,limit:1}).items[0];
 const other=new ResearchHandoffs(path);
 try{const out=other.prepare(data,{asOf:'2026-12-01T13:40:00+09:00',limit:1});assert.equal(out.items[0].id,h.id);assert.equal(other.list().items.length,1)}finally{other.close()}
});

test('explicit role work targets R0 without bypassing prerequisites or project lock',t=>{
 const {db}=fixture(t);
 const a=db.prepare(data,{asOf:now,taskId:'CP06-R0'});
 assert.equal(a.items.length,1);assert.equal(a.items[0].taskId,'CP06-R0');
 const b=db.prepare(data,{asOf:now,taskId:'CP06-R1'});
 assert.equal(b.items.length,0);assert.ok(b.skipped.some(x=>x.reason==='active_project_handoff_exists'));
 assert.equal(db.prepare(data,{asOf:now,taskId:'CP06-D1'}).items.length,0);
 assert.throws(()=>db.prepare(data,{asOf:now,taskId:'CP06-R0',projectId:'CP01'}));
 assert.throws(()=>db.prepare(data,{asOf:now,taskId:'CP99-R0'}));
 db.cancel(a.items[0].id);
 assert.equal(db.prepare(data,{asOf:now,taskId:'CP06-R1'}).items.length,1);
});
