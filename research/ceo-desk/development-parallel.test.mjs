import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {DevelopmentDesk} from './development-desk.mjs';
test('parallel handoffs capped at 10 and overlapping paths fenced',()=>{
 const db=new DatabaseSync(':memory:');try{const d=new DevelopmentDesk(db);
 const plan=(i,path)=>d.plan({title:'Task '+i,problem:'Fix',baseCommit:'a'.repeat(40),scope:[path],acceptance:['Tests']}).id;
 const first=plan(0,'src/a.mjs');d.handoff(first);
 const overlap=plan(1,'src/A.mjs');assert.throws(()=>d.handoff(overlap),/overlapping/);
 for(let i=2;i<=10;i++)d.handoff(plan(i,'src/f'+i+'.mjs'));
 const next=plan(11,'src/next.mjs');assert.throws(()=>d.handoff(next),/limit/);
 assert.equal(d.list().filter(x=>x.state==='handed_off').length,10);
 d.abandon(first,'Cancelled');assert.equal(d.handoff(overlap).attempt,1);assert.throws(()=>d.handoff(next),/limit/);
 }finally{db.close();}
});
