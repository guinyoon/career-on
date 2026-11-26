import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {Management} from '../src/management.mjs';
import {Quality} from '../src/quality.mjs';
import {Knowledge} from '../src/knowledge.mjs';
import {Dependencies,dependencyGate} from '../src/dependencies.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-deps-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.now(),clock=()=>now;
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner',['work:read','work:write','workflow:configure','workflow:approve','knowledge:curate']),approve=p('plan-review',['workflow:approve']),reviewer=p('reviewer',['work:review']),final=p('final',['work:approve']),manager=p('manager',['management:operate']),worker=p('worker',['runtime:worker']),worker2=p('worker2',['runtime:worker']),worker3=p('worker3',['runtime:worker']);
 const work=new WorkStore(store),people=new People(store,{clock}),ops=new Ops(store,{clock}),q=new Quality(store),d=new Dependencies(store,{clock}),m=new Management(store,{clock});
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic cross-department workflow',kind:'internal',department:'B',status:'active'}});
 const task=(key,department,roleSlot)=>work.createTask(owner,project.id,{requestKey:key,task:{title:'Synthetic '+key,department,roleSlot,acceptance:'Synthetic fixture'}});
 const a=task('research','C','C-R004'),b=task('finance','I','I-R006'),c=task('planning','B','B-R002');
 syntheticEmployee(store,people,worker,'C-R004',[a.id],clock);syntheticEmployee(store,people,worker2,'I-R006',[b.id],clock);syntheticEmployee(store,people,worker3,'B-R002',[c.id],clock);
 const plan=(task,prev)=>d.configure(owner,{taskId:task.id,taskVersion:task.version,dependsOn:prev.map(x=>x.id)});
 const accept=(task,worker)=>{
  const r=ops.enqueue(owner,{taskId:task.id,expectedVersion:task.version}),cl=ops.claim(worker);assert.equal(cl.run.id,r.id);
  ops.finish(worker,r.id,{generation:cl.run.generation,outcome:'result',result:'Synthetic '+task.title});
  const art=q.capture(owner,r.id);q.review(reviewer,art.id,{digest:art.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic'});q.decide(final,art.id,{digest:art.digest,expectedVersion:art.task_version,decision:'accept',reason:'Synthetic'});return art;
 };
 return {store,clock,advance:ms=>now+=ms,owner,approve,reviewer,final,manager,worker,worker2,worker3,work,people,ops,q,d,m,project,a,b,c,plan,accept};
}
test('cross-department workflow waits for verified predecessor, rejects cycles and preserves independent approval',t=>{
 const f=fixture(t),b=f.plan(f.b,[f.a]),c=f.plan(f.c,[f.b]);
 assert.throws(()=>f.plan(f.a,[f.c]),{status:409});
 assert.throws(()=>f.d.approve(f.owner,{taskId:b.taskId,taskVersion:1,digest:b.digest}),{status:403});
 f.d.approve(f.approve,{taskId:b.taskId,taskVersion:1,digest:b.digest});f.d.approve(f.approve,{taskId:c.taskId,taskVersion:1,digest:c.digest});
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:f.b.id,expectedVersion:1}),{status:409});
 assert.equal(f.m.tick(f.manager).queued.length,1);
 assert.ok(f.m.dashboard(f.owner).issues.some(i=>i.kind==='dependency_blocked'));
 const first=f.accept(f.a,f.worker);
 assert.equal(dependencyGate(f.store.db,'A',f.b.id,1),true);assert.equal(dependencyGate(f.store.db,'A',f.c.id,1),false);
 f.accept(f.b,f.worker2);assert.equal(dependencyGate(f.store.db,'A',f.c.id,1),true);
 f.advance(300001);f.m.tick(f.manager);
 new Knowledge(f.store).quarantine(f.owner,first.id,{reason:'Synthetic source correction'});
 assert.equal(dependencyGate(f.store.db,'A',f.c.id,1),false);
 assert.equal(f.ops.claim(f.worker3),null);
});
test('dependency loss during lease and before final approval blocks work; revision cannot silently drop dependency',t=>{
 const f=fixture(t),b=f.plan(f.b,[f.a]),c=f.plan(f.c,[f.b]);f.d.approve(f.approve,{taskId:b.taskId,taskVersion:1,digest:b.digest});f.d.approve(f.approve,{taskId:c.taskId,taskVersion:1,digest:c.digest});
 const first=f.accept(f.a,f.worker);f.m.tick(f.manager);
 const r=f.ops.enqueue(f.owner,{taskId:f.b.id,expectedVersion:1}),cl=f.ops.claim(f.worker2);
 new Knowledge(f.store).quarantine(f.owner,first.id,{reason:'Synthetic source correction'});
 assert.throws(()=>f.ops.heartbeat(f.worker2,r.id,{generation:cl.run.generation}),{status:409});
 assert.throws(()=>f.ops.finish(f.worker2,r.id,{generation:cl.run.generation,outcome:'result',result:'stale'}),{status:409});
 f.work.updateTask(f.owner,f.c.id,1,{title:'Revised plan',department:'B',roleSlot:'B-R002',acceptance:'Synthetic'});
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:f.c.id,expectedVersion:2}),{status:409});
});

test('final acceptance rechecks upstream dependency after work and review',t=>{
 const f=fixture(t),b=f.plan(f.b,[f.a]);f.d.approve(f.approve,{taskId:b.taskId,taskVersion:1,digest:b.digest});
 const first=f.accept(f.a,f.worker);f.m.tick(f.manager);
 const r=f.ops.enqueue(f.owner,{taskId:f.b.id,expectedVersion:1}),cl=f.ops.claim(f.worker2);f.ops.finish(f.worker2,r.id,{generation:cl.run.generation,outcome:'result',result:'Synthetic downstream'});
 const art=f.q.capture(f.owner,r.id);f.q.review(f.reviewer,art.id,{digest:art.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic'});
 new Knowledge(f.store).quarantine(f.owner,first.id,{reason:'Synthetic upstream correction'});
 assert.throws(()=>f.q.decide(f.final,art.id,{digest:art.digest,expectedVersion:1,decision:'accept',reason:'Synthetic'}),{status:409});
});

test('approved specialist consultation delivers exact accepted predecessor only to current downstream lease and records receipt',async t=>{
 const {Consultation}=await import('../src/consultation.mjs'),f=fixture(t),con=new Consultation(f.store,{clock:f.clock});
 const input={taskId:f.b.id,taskVersion:1,sourceTaskId:f.a.id,sourceVersion:1,question:'Synthetic research evidence for finance'};
 assert.throws(()=>con.plan(f.owner,input),{status:409});
 const b=f.plan(f.b,[f.a]);f.d.approve(f.approve,{taskId:b.taskId,taskVersion:1,digest:b.digest});
 const c=con.plan(f.owner,input);
 assert.throws(()=>con.plan(f.owner,input),{status:409});
 assert.throws(()=>con.approve(f.owner,c.id,{digest:c.digest}),{status:403});
 assert.throws(()=>con.approve(f.approve,c.id,{digest:'wrong'}),{status:409});
 con.approve(f.approve,c.id,{digest:c.digest});
 const first=f.accept(f.a,f.worker);f.m.tick(f.manager);const r=f.ops.enqueue(f.owner,{taskId:f.b.id,expectedVersion:1}),cl=f.ops.claim(f.worker2);
 assert.equal(cl.run.id,r.id);
 assert.throws(()=>con.forRun(f.worker,r.id,{generation:cl.run.generation}),{status:409});
 assert.throws(()=>con.forRun(f.owner,r.id,{generation:cl.run.generation}),{status:403});
 const received=con.forRun(f.worker2,r.id,{generation:cl.run.generation});
 assert.equal(received.consultations.length,1);assert.equal(received.consultations[0].artifactId,first.id);assert.equal(received.consultations[0].body,first.body);assert.equal(received.consultations[0].verifiedClaim,false);
 assert.deepEqual(con.forRun(f.worker2,r.id,{generation:cl.run.generation}),received);
 assert.equal(con.list(f.owner)[0].deliveries,1);
 const foreign=f.store.authenticate(f.store.provision({id:'foreign-consultation',workspace:'B',scopes:['work:read','workflow:approve']}));
 assert.equal(con.list(foreign).length,0);assert.throws(()=>con.approve(foreign,c.id,{digest:c.digest}),{status:404});
 new Knowledge(f.store).quarantine(f.owner,first.id,{reason:'Synthetic correction'});
 assert.throws(()=>con.forRun(f.worker2,r.id,{generation:cl.run.generation}),{status:409});
 assert.equal(con.list(f.owner)[0].deliveries,1);
});
test('dependency alone does not authorize consultation body access; revoked consultation approver blocks future retrieval',async t=>{
 const {Consultation}=await import('../src/consultation.mjs'),f=fixture(t),con=new Consultation(f.store,{clock:f.clock});
 const b=f.plan(f.b,[f.a]);f.d.approve(f.approve,{taskId:b.taskId,taskVersion:1,digest:b.digest});
 const c=con.plan(f.owner,{taskId:f.b.id,taskVersion:1,sourceTaskId:f.a.id,sourceVersion:1,question:'Synthetic review'});
 const separate=f.store.authenticate(f.store.provision({id:'access-approver',workspace:'A',scopes:['workflow:approve']}));
 con.approve(separate,c.id,{digest:c.digest});
 f.accept(f.a,f.worker);const r=f.ops.enqueue(f.owner,{taskId:f.b.id,expectedVersion:1}),cl=f.ops.claim(f.worker2);
 f.store.revoke(separate.id);
 assert.deepEqual(con.forRun(f.worker2,r.id,{generation:cl.run.generation}).consultations,[]);
 assert.equal(con.list(f.owner)[0].deliveries,0);
});
