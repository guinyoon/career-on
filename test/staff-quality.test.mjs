import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { Ops } from '../src/ops.mjs';
import { queueMechanicsAuthorization } from '../test-support/queue-fixture.mjs';
import { Staff,ROLE_CAPACITY } from '../src/staff.mjs';
import { Quality } from '../src/quality.mjs';
import { INITIAL_INTAKE } from '../src/intake.mjs';
import { makeServer } from '../src/server.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-quality-')),path=join(root,'enterprise');
 let store=new Store(path,{initialize:true});
 const provision=(id,workspace,scopes)=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const a=provision('author','A',['work:read','work:write','calendar:write']);
 const w=provision('worker','A',['runtime:worker','work:review']);
 const r=provision('reviewer','A',['work:read','work:review']);
 const b=provision('other','B',['work:read','work:write','work:review']);
 const f={a,w,r,b};
 function bind(){f.store=store;f.work=new WorkStore(store);f.ops=new Ops(store,{authorization:queueMechanicsAuthorization});f.staff=new Staff(store);f.quality=new Quality(store);}
 bind();f.work.importIntake(a.p,INITIAL_INTAKE);
 f.reopen=()=>{store.close();store=new Store(path);bind();};
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return f;
}
const taskId='INTAKE-IN-001-VERIFY';
const pass={acceptance:'PASS',evidence:'PASS',safety:'PASS'};
function draft(f){
 const run=f.ops.enqueue(f.a.p,{taskId,expectedVersion:1});
 const claim=f.ops.claim(f.w.p);
 f.ops.finish(f.w.p,run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic evidence only'});
 return f.quality.capture(f.a.p,run.id);
}
test('exact handbook roster, 163 vacant slots and workspace-filtered assignments',t=>{
 const f=fixture(t),roster=f.staff.list(f.a.p);
 assert.equal(roster.slots.length,163);assert.equal(new Set(roster.slots.map(s=>s.id)).size,163);
 for(const [dep,n] of Object.entries(ROLE_CAPACITY))assert.equal(roster.slots.filter(s=>s.department===dep).length,n);
 assert.ok(roster.slots.every(s=>s.employeeId===null&&s.actualRank===null&&s.toolScopes.length===0&&s.availability==='inactive'));
 assert.equal(f.staff.assignmentCandidates(f.a.p).length,10);
 assert.ok(f.staff.assignmentCandidates(f.a.p).every(s=>s.status==='unassigned'));
 assert.equal(f.staff.assignmentCandidates(f.b.p).length,0);
 assert.throws(()=>f.staff.list(f.w.p),{status:403});
});
test('result capture idempotent, immutable digest, separate review, no task approval',t=>{
 const f=fixture(t),a=draft(f);
 assert.equal(f.quality.capture(f.a.p,a.run_id).id,a.id);
 assert.throws(()=>f.quality.get(f.b.p,a.id),{status:404});
 assert.throws(()=>f.quality.capture(f.b.p,a.run_id),{status:404});
 assert.throws(()=>f.quality.review(f.w.p,a.id,{digest:a.digest,checks:pass,reason:'self'}),{status:403});
 assert.throws(()=>f.quality.review(f.a.p,a.id,{digest:a.digest,checks:pass,reason:'no scope'}),{status:403});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:'bad',checks:pass,reason:'wrong version'}),{status:409});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:{evidence:'PASS'},reason:'missing checks'}),{status:400});
 const result=f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'synthetic separate review'});
 assert.equal(result.decision,'PASS');assert.equal(result.externalAuthorized,false);
 assert.equal(f.work.listTasks(f.a.p,'IN-001')[0].status,'open');
 f.reopen();assert.equal(f.quality.get(f.a.p,a.id).review.decision,'PASS');
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'overwrite'}),{status:409});
});
test('unverified mandatory criterion blocks artifact',t=>{
 const f=fixture(t),a=draft(f);
 const result=f.quality.review(f.r.p,a.id,{digest:a.digest,checks:{...pass,evidence:'UNVERIFIED'},reason:'source absent'});
 assert.equal(result.decision,'BLOCKED');assert.equal(result.externalAuthorized,false);
});
test('stale task and revoked reviewer cannot review',t=>{
 const f=fixture(t),a=draft(f);
 f.work.updateTask(f.a.p,taskId,1,{title:'Changed',department:'H',acceptance:'New criteria'});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'stale'}),{status:409});
 f.store.revoke(f.r.p.id);
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'revoked'}),{status:403});
});
test('HTTP staff and artifact routes enforce read scopes and workspace',async t=>{
 const f=fixture(t),a=draft(f),server=makeServer(f.store);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(base+path,{headers:{Authorization:'Bearer '+token}});
 assert.equal((await get('/api/staff/slots',f.w.token)).status,403);
 assert.equal((await (await get('/api/staff/slots',f.a.token)).json()).slots.length,163);
 assert.equal((await get('/api/artifacts/'+a.id,f.b.token)).status,404);
 assert.equal((await get('/api/artifacts/'+a.id,f.a.token)).status,200);
});
