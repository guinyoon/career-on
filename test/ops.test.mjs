import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { Ops } from '../src/ops.mjs';
import { People } from '../src/people.mjs';
import { queueMechanicsAuthorization,syntheticEmployee } from '../test-support/queue-fixture.mjs';
import { INITIAL_INTAKE } from '../src/intake.mjs';
import { SCHEDULE_OBSERVATIONS } from '../src/observations.mjs';
import { makeServer } from '../src/server.mjs';
const scopes=['work:read','work:write','calendar:read','calendar:write'];
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-ops-')),path=join(root,'enterprise');
 let store=new Store(path,{initialize:true}),clock=Date.parse('2026-11-25T10:00:00Z');
 const provision=(id,workspace,scopes)=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const a=provision('founder','A',scopes),b=provision('other','B',scopes),w=provision('worker','A',['runtime:worker']),w2=provision('worker2','A',['runtime:worker']),c=provision('calendar','A',['calendar:read']);
 new WorkStore(store).importIntake(a.p,INITIAL_INTAKE);
 const f={a,b,w,w2,c,advance:ms=>clock+=ms,now:()=>clock};
 function bind(){f.store=store;f.work=new WorkStore(store);f.ops=new Ops(store,{clock:()=>clock,authorization:queueMechanicsAuthorization});}bind();
 f.reopen=()=>{store.close();store=new Store(path);bind();};
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});return f;
}
const event={projectId:'IN-001',title:'Synthetic deadline',kind:'internal_deadline',dateKind:'day',start:'2026-11-26',sourceType:'internal',status:'confirmed'};
const queue=(f,taskId,priority=50)=>f.ops.enqueue(f.a.p,{taskId,expectedVersion:1,priority});
const first='INTAKE-IN-001-VERIFY',second='INTAKE-IN-005-VERIFY';
test('calendar reminder KST threshold, unknown dates and acknowledgment survive reopen',t=>{
 const f=fixture(t);const e=f.store.create(f.a.p,event);
 const r=f.ops.reminders(f.a.p).find(r=>r.id===e.id);
 assert.equal(r.bucket,'D-1');assert.equal(r.precision,'day');
 f.ops.acknowledge(f.a.p,r.key);f.ops.acknowledge(f.a.p,r.key);
 f.reopen();assert.ok(f.ops.reminders(f.a.p).find(x=>x.key===r.key).acknowledgedAt);
 assert.equal(f.ops.reminders(f.c.p).find(x=>x.key===r.key).acknowledgedAt,null);
 assert.throws(()=>f.ops.acknowledge(f.b.p,r.key),{status:404});
 f.store.update(f.a.p,e.id,1,{...event,start:'2026-11-27'});
 const changed=f.ops.reminders(f.a.p).find(x=>x.id===e.id);assert.equal(changed.bucket,'D-3');assert.notEqual(changed.key,r.key);assert.equal(changed.acknowledgedAt,null);
 assert.equal(f.ops.reminders(f.a.p).filter(x=>x.bucket==='verify_date').length,4);
 assert.equal(f.ops.reminders(f.b.p).length,0);
 f.store.update(f.a.p,e.id,2,{...event,start:'2026-11-27',status:'cancelled'});
 assert.ok(!f.ops.reminders(f.a.p).some(x=>x.id===e.id));
});
test('work deadlines are permission filtered, canceled tasks not shown',t=>{
 const f=fixture(t);
 const task=f.work.listTasks(f.a.p,'IN-001')[0];
 f.work.updateTask(f.a.p,task.id,1,{title:'Synthetic work',department:'H',dueDay:'2026-11-26',acceptance:'Check'});
 assert.ok(f.ops.reminders(f.a.p).some(r=>r.origin==='task'&&r.id===task.id));
 assert.ok(!f.ops.reminders(f.c.p).some(r=>r.origin==='task'));
 f.work.transition(f.a.p,task.id,{expectedVersion:2,status:'cancelled',reason:'Synthetic cancel'});
 assert.ok(!f.ops.reminders(f.a.p).some(r=>r.id===task.id));
});
test('source observations idempotent and immutable, no promotion of tentative calendar',t=>{
 const f=fixture(t);
 assert.deepEqual(f.ops.importObservations(f.a.p,SCHEDULE_OBSERVATIONS),{inserted:4});
 assert.deepEqual(f.ops.importObservations(f.a.p,SCHEDULE_OBSERVATIONS),{inserted:0});
 assert.equal(f.ops.observations(f.a.p,'IN-006')[0].detailOpened,false);
 assert.throws(()=>f.ops.observations(f.b.p,'IN-006'),{status:404});
 const changed=structuredClone(SCHEDULE_OBSERVATIONS);changed[0].data.notes='different';
 assert.throws(()=>f.ops.importObservations(f.a.p,changed),{status:409});
 assert.ok(f.store.list(f.a.p,'2026-11').every(x=>x.status==='tentative'));
});
test('queue idempotency, priority and separate worker scope',t=>{
 const f=fixture(t);const low=queue(f,first,20),high=queue(f,second,90);
 assert.equal(queue(f,first,20).id,low.id);
 assert.throws(()=>f.ops.claim(f.a.p),{status:403});
 assert.throws(()=>f.ops.enqueue(f.b.p,{taskId:first,expectedVersion:1}),{status:404});
 const claim=f.ops.claim(f.w.p);assert.equal(claim.run.id,high.id);assert.equal(claim.run.attempts,1);
 assert.equal(f.ops.claim(f.w2.p),null);
 assert.throws(()=>f.ops.heartbeat(f.w2.p,high.id,{generation:1}),{status:409});
 assert.throws(()=>f.ops.listRuns(f.w.p),{status:403});
 f.ops.finish(f.w.p,high.id,{generation:1,outcome:'result',result:'Synthetic draft only'});
 assert.equal(f.work.listTasks(f.a.p,'IN-005')[0].status,'open');
 assert.equal(f.ops.claim(f.w2.p).run.id,low.id);
});
test('lease expiry, durable checkpoint and old worker fencing',t=>{
 const f=fixture(t);const r=queue(f,first);
 f.ops.claim(f.w.p);f.ops.heartbeat(f.w.p,r.id,{generation:1,checkpoint:'Synthetic checkpoint'});
 f.reopen();f.advance(60001);
 assert.throws(()=>f.ops.finish(f.w.p,r.id,{generation:1,outcome:'result',result:'Too late'}),{status:409});
 assert.equal(f.ops.claim(f.w2.p),null);
 f.advance(30001);const next=f.ops.claim(f.w2.p);
 assert.equal(next.run.generation,2);assert.equal(next.run.checkpoint,'Synthetic checkpoint');
 assert.throws(()=>f.ops.finish(f.w.p,r.id,{generation:1,outcome:'result',result:'Old worker'}),{status:409});
 f.ops.finish(f.w2.p,r.id,{generation:2,outcome:'unknown',result:'Synthetic ambiguous result'});
 f.advance(600000);assert.equal(f.ops.claim(f.w.p),null);assert.equal(f.ops.listRuns(f.a.p)[0].status,'blocked_unknown');
});
test('bounded retries and changed task version invalidation',t=>{
 const f=fixture(t);const r=queue(f,first);
 for(let i=1;i<=3;i++){
  assert.equal(f.ops.claim(f.w.p).run.attempts,i);
  f.ops.finish(f.w.p,r.id,{generation:i,outcome:'retry',result:'Synthetic retry'});f.advance(30001);
 }
 assert.equal(f.ops.listRuns(f.a.p)[0].status,'failed');assert.equal(f.ops.claim(f.w.p),null);
 const other=queue(f,second);f.work.updateTask(f.a.p,second,1,{title:'Changed',department:'D',acceptance:'Check'});
 assert.equal(f.ops.claim(f.w.p),null);assert.equal(f.ops.listRuns(f.a.p).find(x=>x.id===other.id).status,'stale');
});
test('running lease invalidated by task version and revocation',t=>{
 const f=fixture(t);const r=queue(f,first);f.ops.claim(f.w.p);
 f.work.updateTask(f.a.p,first,1,{title:'New task version',department:'H',acceptance:'Check'});
 assert.throws(()=>f.ops.heartbeat(f.w.p,r.id,{generation:1}),{status:409});
 f.store.revoke(f.w.p.id);assert.throws(()=>f.ops.claim(f.w.p),{status:403});
});
test('HTTP runs, reminder and source endpoints do not grant worker privilege',async t=>{
 const f=fixture(t);f.ops.importObservations(f.a.p,SCHEDULE_OBSERVATIONS);
 syntheticEmployee(f.store,new People(f.store),f.w.p,'H-R002',[first]);
 const server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const root='http://127.0.0.1:'+server.address().port;
 const call=(who,path,method='GET',body)=>fetch(root+path,{method,headers:{Authorization:'Bearer '+who.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 assert.equal((await call(f.a,'/api/runs/claim','POST')).status,403);
 const created=await (await call(f.a,'/api/runs','POST',{taskId:first,expectedVersion:1})).json();
 assert.equal(created.status,'queued');
 const claim=await (await call(f.w,'/api/runs/claim','POST')).json();assert.equal(claim.claim.run.id,created.id);
 assert.equal((await call(f.b,'/api/projects/IN-006/observations')).status,404);
 const reminders=await (await call(f.a,'/api/reminders')).json();
 assert.equal((await call(f.a,'/api/reminders/ack','POST',{key:reminders.reminders[0].key})).status,200);
 assert.equal((await call(f.c,'/api/runs')).status,403);
});

test('unknown run can be independently reviewed and abandoned without erasing uncertainty or granting retry',async t=>{
 const {Reconciliation}=await import('../src/reconciliation.mjs'),{Management}=await import('../src/management.mjs'),{CompanyReadiness}=await import('../src/company-readiness.mjs'),f=fixture(t);
 const principal=(id,scopes,workspace='A')=>f.store.authenticate(f.store.provision({id,workspace,scopes}));
 const reviewer=principal('incident-reviewer',['work:review','work:approve']),final=principal('incident-final',['work:approve']),manager=principal('incident-manager',['management:operate']),other=principal('incident-other',['work:read','work:review','work:approve'],'B');
 const rec=new Reconciliation(f.store,{clock:f.now}),m=new Management(f.store,{clock:f.now});
 const r=queue(f,first),cl=f.ops.claim(f.w.p);
 assert.throws(()=>rec.propose(reviewer,'run',r.id,{reason:'Running'}),{status:409});
 f.ops.finish(f.w.p,r.id,{generation:cl.run.generation,outcome:'unknown',result:'Synthetic unknown result'});
 assert.equal(rec.list(f.a.p).run.unresolved,1);
 assert.equal(m.tick(manager).openIssues>0,true);assert.ok(m.dashboard(f.a.p).issues.some(i=>i.kind==='unknown_outcome'&&i.entity_id===r.id));
 assert.throws(()=>rec.propose(f.w.p,'run',r.id,{reason:'Worker review'}),{status:403});
 assert.throws(()=>rec.propose(other,'run',r.id,{reason:'Foreign incident'}),{status:409});
 const review=rec.propose(reviewer,'run',r.id,{reason:'No usable result; retain unknown outcome'});
 assert.throws(()=>rec.approve(reviewer,'run',r.id,{digest:review.digest,reason:'Self'}),{status:403});
 assert.throws(()=>rec.approve(final,'run',r.id,{digest:'wrong',reason:'Wrong hash'}),{status:409});
 const result=rec.approve(final,'run',r.id,{digest:review.digest,reason:'Abandon only; no retry'});
 assert.equal(result.retryAuthorized,false);assert.equal(result.outcomeVerified,false);
 assert.deepEqual(rec.list(f.a.p).run,{total:1,reviewed:1,unresolved:0});
 assert.equal(rec.list(other).incidents.length,0);assert.equal(f.ops.runRow(f.a.p,r.id).status,'blocked_unknown');
 assert.equal(f.ops.claim(f.w2.p),null);assert.throws(()=>f.ops.finish(f.w.p,r.id,{generation:1,outcome:'result',result:'Late draft'}),{status:409});
 f.advance(300001);m.tick(manager);assert.ok(!m.dashboard(f.a.p).issues.some(i=>i.kind==='unknown_outcome'&&i.entity_id===r.id));
 const readiness=new CompanyReadiness(f.store,{clock:f.now}).report(f.a.p);assert.equal(readiness.operations.unresolvedUnknown,0);assert.equal(readiness.operations.unknownHistory.total,1);
 f.store.revoke(final.id);assert.equal(rec.list(f.a.p).run.unresolved,1);
 f.advance(300001);m.tick(manager);assert.ok(m.dashboard(f.a.p).issues.some(i=>i.kind==='unknown_outcome'&&i.entity_id===r.id));
});
