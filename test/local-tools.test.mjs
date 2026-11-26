import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Ops} from '../src/ops.mjs';
import {People} from '../src/people.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {executeLocalTool} from '../src/tool-catalog.mjs';
import {Management} from '../src/management.mjs';
import {Quality} from '../src/quality.mjs';
import {WorkerClient} from '../src/worker-client.mjs';
import {makeServer} from '../src/server.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
const scenario={priceKrw:10000,variableCostKrw:2000,fixedCostKrw:60000,feeBps:2000,units:20};
test('deterministic arithmetic, bounded inputs, no market validation or money movement',()=>{
 assert.deepEqual(executeLocalTool('unit-economics','1',scenario).result,{feePerUnitKrw:2000,contributionPerUnitKrw:6000,scenarioRevenueKrw:200000,scenarioNetKrw:60000,breakEvenUnits:10});
 assert.equal(executeLocalTool('unit-economics','1',{...scenario,variableCostKrw:9000}).result.breakEvenUnits,null);
 assert.deepEqual(executeLocalTool('sample-summary','1',{values:[-2,4,6,0]}).result,{count:4,sum:8,min:-2,max:6,mean:2,median:2});
 assert.throws(()=>executeLocalTool('sample-summary','1',{values:[NaN]}));assert.throws(()=>executeLocalTool('sample-summary','1',{values:Array(1001).fill(1)}));
 assert.throws(()=>executeLocalTool('shell','1',{}));assert.throws(()=>executeLocalTool('unit-economics','2',scenario));
 assert.equal(executeLocalTool('unit-economics','1',scenario).marketValidated,false);
});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-tools-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=(id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const owner=p('owner',['work:read','work:write','tool:configure','tool:approve']),approver=p('approver',['tool:approve']),worker=p('worker',['runtime:worker']),manager=p('management',['management:operate']),other=p('other',['tool:approve','work:read'],'B');
 const work=new WorkStore(store),ops=new Ops(store),tools=new LocalTools(store),people=new People(store),m=new Management(store),quality=new Quality(store);
 const project=work.createProject(owner.p,{requestKey:'p',project:{title:'Internal research analysis',kind:'internal',department:'I',status:'active'}});
 const task=work.createTask(owner.p,project.id,{requestKey:'t',task:{title:'Evaluate synthetic price scenario',department:'I',roleSlot:'I-R006',acceptance:'Reproducible calculation, not measured revenue'}});
 syntheticEmployee(store,people,worker.p,'I-R006',[task.id]);
 const request={taskId:task.id,taskVersion:1,tool:'unit-economics',input:scenario},plan=tools.configure(owner.p,request),approval={taskId:task.id,taskVersion:1,digest:plan.digest};
 return {store,owner,approver,worker,manager,other,work,ops,tools,m,quality,project,task,request,approval};
}
test('tool execution uses exact approved lease, produces immutable receipt and blocks fabricated result',t=>{
 const f=fixture(t);
 assert.throws(()=>f.tools.configure(f.owner.p,f.request),{status:409});
 assert.throws(()=>f.tools.approve(f.owner.p,f.approval),{status:403});
 assert.throws(()=>f.tools.approve(f.other.p,f.approval),{status:404});
 assert.throws(()=>f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),{status:409});
 assert.equal(f.m.tick(f.manager.p).queued.length,0);
 assert.ok(f.m.dashboard(f.owner.p).issues.some(i=>i.kind==='tool_blocked'));
 f.tools.approve(f.approver.p,f.approval);
 const run=f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1});
 assert.equal(f.ops.claim(f.worker.p),null);
 const claim=f.ops.claim(f.worker.p,{toolOnly:true});
 assert.equal(claim.run.id,run.id);
 const g=claim.run.generation;
 assert.throws(()=>f.ops.finish(f.worker.p,run.id,{generation:g,outcome:'result',result:'fabricated'}),{status:409});
 assert.throws(()=>f.tools.execute(f.worker.p,run.id,{generation:g+1}),{status:409});
 assert.equal(f.tools.execute(f.worker.p,run.id,{generation:g}).status,'result_ready');
 assert.throws(()=>f.tools.execute(f.worker.p,run.id,{generation:g}),{status:409});
 const artifact=f.quality.capture(f.owner.p,run.id);
 assert.equal(JSON.parse(artifact.body).result.scenarioNetKrw,60000);
 const receipt=f.store.db.prepare('SELECT * FROM tool_receipt').get();assert.equal(receipt.result_digest,artifact.digest);
 assert.equal(f.work.listTasks(f.owner.p,f.project.id)[0].status,'open');
});
test('revoked plan approver blocks lease and execution, plans are workspace isolated',t=>{
 const f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 const r=f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),claim=f.ops.claim(f.worker.p,{toolOnly:true});
 f.store.revoke(f.approver.p.id);
 assert.throws(()=>f.tools.execute(f.worker.p,r.id,{generation:claim.run.generation}),{status:409});
 assert.equal(f.tools.list(f.other.p).plans.length,0);assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,0);
});
test('real loopback worker client automatically executes approved tool through HTTP',async t=>{
 const f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 assert.equal(f.m.tick(f.manager.p).queued.length,1);
 const server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{
  const client=new WorkerClient({origin:'http://127.0.0.1:'+server.address().port,token:f.worker.token});
  const result=await client.runToolOnce();assert.equal(result.status,'result_ready');assert.equal((await client.runToolOnce()).status,'idle');
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);
 }finally{await new Promise(ok=>server.close(ok));}
});

test('editing a configured tool task requires a new plan and forbids ordinary queue bypass',t=>{
 const f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 const revised=f.work.updateTask(f.owner.p,f.task.id,1,{title:'Revised analysis',department:'I',roleSlot:'I-R006',acceptance:'Revised assumptions'});
 assert.equal(revised.version,2);
 assert.throws(()=>f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:2}),{status:409});
 const plan=f.tools.configure(f.owner.p,{...f.request,taskVersion:2});
 f.tools.approve(f.approver.p,{taskId:f.task.id,taskVersion:2,digest:plan.digest});
 assert.equal(f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:2}).task_version,2);
});

test('management automatically captures a real deterministic result, routes independent review and closes on actual approval',async t=>{
 const {ReviewInbox}=await import('../src/pipeline.mjs'),f=fixture(t);
 let now=Date.now(),m=new Management(f.store,{clock:()=>now});
 const principal=(id,scopes,workspace='A')=>f.store.authenticate(f.store.provision({id,workspace,scopes}));
 const reviewer=principal('reviewer',['work:review','work:approve']),final=principal('final',['work:approve']),other=principal('other-review',['work:review'],'B');
 f.tools.approve(f.approver.p,f.approval);
 const first=m.tick(f.manager.p);assert.equal(first.queued.length,1);
 const claim=f.ops.claim(f.worker.p,{toolOnly:true});
 f.tools.execute(f.worker.p,claim.run.id,{generation:claim.run.generation});
 now+=300001;
 const cycle=m.tick(f.manager.p);assert.equal(cycle.pipeline.captured,1);assert.equal(cycle.pipeline.awaitingReview,1);
 const inbox=new ReviewInbox(f.store),items=inbox.list(reviewer,'review');assert.equal(items.length,1);
 assert.equal(inbox.list(other,'review').length,0);assert.throws(()=>inbox.list(f.worker.p,'review'),{status:403});
 assert.equal(inbox.list(final,'approve').length,0);
 const a=items[0];assert.equal(f.quality.capture(f.owner.p,claim.run.id).id,a.id);
 f.quality.review(reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic independent review'});
 now+=300001;assert.equal(m.tick(f.manager.p).pipeline.awaitingApproval,1);
 assert.equal(inbox.list(reviewer,'approve').length,0);assert.equal(inbox.list(final,'approve').length,1);
 f.quality.decide(final,a.id,{digest:a.digest,expectedVersion:a.task_version,decision:'accept',reason:'Synthetic final approval'});
 now+=300001;const last=m.tick(f.manager.p);assert.equal(last.pipeline.awaitingApproval,0);assert.equal(last.knowledge.captured,1);
 assert.equal(f.work.listTasks(f.owner.p,f.project.id)[0].status,'completed');
 assert.equal(m.dashboard(f.owner.p).issues.length,0);
});
test('corrupt receipt is isolated without inventing evidence or repeatedly blocking the whole management cycle',t=>{
 const f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 const r=f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),claim=f.ops.claim(f.worker.p,{toolOnly:true});
 f.tools.execute(f.worker.p,r.id,{generation:claim.run.generation});
 f.store.db.prepare('UPDATE run SET result=? WHERE workspace=? AND id=?').run('corrupt fixture','A',r.id);
 let now=Date.now();const m=new Management(f.store,{clock:()=>now});
 assert.equal(m.tick(f.manager.p).pipeline.blocked,1);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM draft_artifact').get().n,0);
 assert.ok(m.dashboard(f.owner.p).issues.some(i=>i.kind==='capture_blocked'&&i.department==='J'));
 now+=300001;assert.equal(m.tick(f.manager.p).pipeline.blocked,0);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM pipeline_block').get().n,1);
});

test('operations schedule tool is independently approved and executed through existing worker receipts',t=>{
 const f=fixture(t);
 const input={tasks:[{id:'research',durationMinutes:30,predecessors:[]},{id:'design',durationMinutes:20,predecessors:['research']},{id:'review',durationMinutes:10,predecessors:['design']}]};
 const unauthorized=f.work.createTask(f.owner.p,f.project.id,{requestKey:'wrong-dept',task:{title:'Wrong department',department:'I',roleSlot:'I-R006',acceptance:'Estimate'}});
 assert.throws(()=>f.tools.configure(f.owner.p,{taskId:unauthorized.id,taskVersion:1,tool:'project-schedule',input}),{status:403});
 const task=f.work.createTask(f.owner.p,f.project.id,{requestKey:'schedule',task:{title:'Synthetic schedule estimate',department:'B',roleSlot:'B-R002',acceptance:'Explicit estimated critical path'}});
 const worker=f.store.authenticate(f.store.provision({id:'schedule-worker',workspace:'A',scopes:['runtime:worker']}));
 syntheticEmployee(f.store,new People(f.store),worker,'B-R002',[task.id]);
 const plan=f.tools.configure(f.owner.p,{taskId:task.id,taskVersion:1,tool:'project-schedule',input});
 f.tools.approve(f.approver.p,{taskId:task.id,taskVersion:1,digest:plan.digest});
 const run=f.ops.enqueue(f.owner.p,{taskId:task.id,expectedVersion:1}),claim=f.ops.claim(worker,{toolOnly:true});
 assert.equal(claim.run.id,run.id);
 f.tools.execute(worker,run.id,{generation:claim.run.generation});
 const artifact=f.quality.capture(f.owner.p,run.id),result=JSON.parse(artifact.body);
 assert.equal(result.result.estimatedDurationMinutes,60);assert.equal(result.inputDigest,plan.digest);
 assert.equal(result.inputVerified,false);
});

test('finance cashflow forecast runs through approved tool and preserves actual ledger separation',t=>{
 const f=fixture(t),task=f.work.createTask(f.owner.p,f.project.id,{requestKey:'cashflow',task:{title:'Synthetic cashflow forecast',department:'I',roleSlot:'I-R005',acceptance:'Separate assumptions and actual cash'}});
 const worker=f.store.authenticate(f.store.provision({id:'cashflow-worker',workspace:'A',scopes:['runtime:worker']}));
 syntheticEmployee(f.store,new People(f.store),worker,'I-R005',[task.id]);
 const input={initialCashKrw:1000000,reserveKrw:500000,months:[{month:1,receiptsKrw:0,operatingPaymentsKrw:600000,oneTimePaymentsKrw:0}],revenueReductionBps:0,costIncreaseBps:1000};
 const plan=f.tools.configure(f.owner.p,{taskId:task.id,taskVersion:1,tool:'cashflow-forecast',input});
 f.tools.approve(f.approver.p,{taskId:task.id,taskVersion:1,digest:plan.digest});
 const run=f.ops.enqueue(f.owner.p,{taskId:task.id,expectedVersion:1}),cl=f.ops.claim(worker,{toolOnly:true});
 assert.equal(cl.run.id,run.id);f.tools.execute(worker,run.id,{generation:cl.run.generation});
 const a=f.quality.capture(f.owner.p,run.id),r=JSON.parse(a.body);
 assert.equal(r.result.base.reserveGapKrw,100000);assert.equal(r.result.stress.reserveGapKrw,160000);assert.equal(r.result.actualBalanceVerified,false);
 assert.equal(r.externalAuthorized,false);assert.equal(r.inputDigest,plan.digest);
});

test('tool plan integrity checked before approval and queue admission',t=>{
 const f=fixture(t);
 f.store.db.prepare('UPDATE tool_plan SET input=? WHERE workspace=? AND task_id=?').run(JSON.stringify({...scenario,units:999}),'A',f.task.id);
 assert.throws(()=>f.tools.approve(f.approver.p,f.approval),{status:409});
 assert.throws(()=>f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),{status:409});
});
test('tool receipt re-execution detects fabricated calculation even when stored result hash agrees',async t=>{
 const {createHash}=await import('node:crypto'),f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 const run=f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),cl=f.ops.claim(f.worker.p,{toolOnly:true});
 f.tools.execute(f.worker.p,run.id,{generation:cl.run.generation});
 const fake=JSON.stringify({...executeLocalTool('unit-economics','1',scenario),result:{scenarioNetKrw:999999},inputDigest:f.approval.digest});
 f.store.db.prepare('UPDATE run SET result=? WHERE workspace=? AND id=?').run(fake,'A',run.id);
 f.store.db.prepare('UPDATE tool_receipt SET result_digest=? WHERE workspace=? AND run_id=?').run(createHash('sha256').update(fake).digest('hex'),'A',run.id);
 assert.throws(()=>f.quality.capture(f.owner.p,run.id),/deterministic tool receipt/);
});
test('post-review tool approver revocation prevents final acceptance',t=>{
 const f=fixture(t);f.tools.approve(f.approver.p,f.approval);
 const run=f.ops.enqueue(f.owner.p,{taskId:f.task.id,expectedVersion:1}),cl=f.ops.claim(f.worker.p,{toolOnly:true});
 f.tools.execute(f.worker.p,run.id,{generation:cl.run.generation});const a=f.quality.capture(f.owner.p,run.id);
 const reviewer=f.store.authenticate(f.store.provision({id:'integrity-reviewer',workspace:'A',scopes:['work:review']}));
 const final=f.store.authenticate(f.store.provision({id:'integrity-final',workspace:'A',scopes:['work:approve']}));
 f.quality.review(reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});
 f.store.revoke(f.approver.p.id);
 assert.throws(()=>f.quality.decide(final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic'}),/tool evidence no longer valid/);
});

test('marketing conversion analysis produces independently approved reproducible result without customer or market claims',t=>{
 const f=fixture(t),input={baseline:{visitors:200,conversions:10},candidate:{visitors:200,conversions:20}};
 const blocked=f.work.createTask(f.owner.p,f.project.id,{requestKey:'conversion-wrong',task:{title:'Wrong department',department:'I',roleSlot:'I-R006',acceptance:'Synthetic'}});
 assert.throws(()=>f.tools.configure(f.owner.p,{taskId:blocked.id,taskVersion:1,tool:'conversion-analysis',input}),{status:403});
 const task=f.work.createTask(f.owner.p,f.project.id,{requestKey:'conversion',task:{title:'Synthetic conversion study',department:'K',roleSlot:'K-R003',acceptance:'Rates and uncertainty'}});
 const worker=f.store.authenticate(f.store.provision({id:'conversion-worker',workspace:'A',scopes:['runtime:worker']}));
 syntheticEmployee(f.store,new People(f.store),worker,'K-R003',[task.id]);
 const plan=f.tools.configure(f.owner.p,{taskId:task.id,taskVersion:1,tool:'conversion-analysis',input});f.tools.approve(f.approver.p,{taskId:task.id,taskVersion:1,digest:plan.digest});
 const run=f.ops.enqueue(f.owner.p,{taskId:task.id,expectedVersion:1}),cl=f.ops.claim(worker,{toolOnly:true});
 assert.equal(cl.run.id,run.id);f.tools.execute(worker,run.id,{generation:cl.run.generation});
 const a=f.quality.capture(f.owner.p,run.id),r=JSON.parse(a.body);
 assert.equal(r.result.candidate.rate,.1);assert.equal(r.result.direction,'inconclusive');assert.equal(r.result.causalEffectVerified,false);assert.equal(r.inputVerified,false);
});
