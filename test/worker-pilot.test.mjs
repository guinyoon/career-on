import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { People } from '../src/people.mjs';
import { Ops } from '../src/ops.mjs';
import { Quality } from '../src/quality.mjs';
import { makeServer } from '../src/server.mjs';
import { WorkerClient } from '../src/worker-client.mjs';
import { syntheticEmployee } from '../test-support/queue-fixture.mjs';
async function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-worker-')),store=new Store(join(root,'enterprise'),{initialize:true});
 const provision=(id,scopes)=>{const token=store.provision({id,workspace:'SYNTHETIC',scopes});return {token,p:store.authenticate(token)};};
 const founder=provision('owner',['work:read','work:write']),worker=provision('worker',['runtime:worker']),reviewer=provision('reviewer',['work:review']),approver=provision('approver',['work:approve']);
 const work=new WorkStore(store),people=new People(store),ops=new Ops(store),quality=new Quality(store);
 const project=work.createProject(founder.p,{requestKey:'pilot-project',project:{title:'SYNTHETIC WORKER PILOT',kind:'internal',department:'H',status:'active'}});
 const task=work.createTask(founder.p,project.id,{requestKey:'pilot-task',task:{title:'SYNTHETIC PACKET CHECK',department:'H',roleSlot:'H-R002',acceptance:'Verify transport only'}});
 syntheticEmployee(store,people,worker.p,'H-R002',[task.id]);
 const run=ops.enqueue(founder.p,{taskId:task.id,expectedVersion:1});
 const server=makeServer(store);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 return {store,work,ops,quality,founder,worker,reviewer,approver,project,task,run,origin:'http://127.0.0.1:'+server.address().port};
}
async function childPilot(f,script='pilot-worker.mjs'){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../scripts/'+script,import.meta.url))],{shell:false,stdio:['pipe','pipe','pipe'],timeout:45000,windowsHide:true});
  let out='',err='';
  child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);child.on('error',reject);
  child.on('close',code=>{if(code!==0)return reject(Error('pilot exited '+code+': '+err));try{resolve(JSON.parse(out));}catch(e){reject(e);}});
  child.stdin.end(JSON.stringify({origin:f.origin,token:f.worker.token}));
 });
}
test('isolated worker subprocess performs synthetic end-to-end transport, then separate review and final approval',async t=>{
 const f=await fixture(t);
 const result=await childPilot(f);
 assert.deepEqual(result,{status:'result_ready',runId:f.run.id});
 assert.equal((await childPilot(f)).status,'idle');
 assert.equal(f.work.listTasks(f.founder.p,f.project.id)[0].status,'open');
 const a=f.quality.capture(f.founder.p,f.run.id),body=JSON.parse(a.body);
 assert.equal(body.kind,'synthetic_transport_test');assert.equal(body.modelCalled,false);assert.equal(body.externalActions,0);
 assert.equal(body.taskId,f.task.id);assert.equal(body.acceptance,f.task.acceptance);
 f.quality.review(f.reviewer.p,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic transport verified by test assertions'});
 const decision=f.quality.decide(f.approver.p,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic acceptance only'});
 assert.equal(decision.externalAuthorized,false);assert.equal(f.work.listTasks(f.founder.p,f.project.id)[0].status,'completed');
});
test('adapter exception blocks unknown without claiming success or retrying automatically',async t=>{
 const f=await fixture(t),client=new WorkerClient({origin:f.origin,token:f.worker.token});
 const result=await client.runOnce(()=>{throw Error('synthetic adapter error');});
 assert.equal(result.status,'blocked_unknown');
 assert.equal((await client.runOnce(()=>assert.fail('must not rerun'))).status,'idle');
 assert.throws(()=>f.quality.capture(f.founder.p,f.run.id),{status:409});
});
test('worker transport rejects non-loopback endpoints and unauthorized paths',async t=>{
 const f=await fixture(t);
 assert.throws(()=>new WorkerClient({origin:'https://example.com',token:f.worker.token}),/loopback/);
 const client=new WorkerClient({origin:f.origin,token:f.worker.token});
 await assert.rejects(client.post('/api/employees'),/forbidden/);
});

test('provider reservation rejects live calls, duplicate requests and unauthorized readers',async t=>{
 const f=await fixture(t);
 const {Providers}=await import('../src/providers.mjs');
 const providers=new Providers(f.store),claim=f.ops.claim(f.worker.p);
 assert.equal(providers.list(f.founder.p).liveEnabled,false);
 assert.equal(providers.list(f.founder.p).paidBudget,0);
 assert.throws(()=>providers.list(f.worker.p),{status:403});
 assert.throws(()=>providers.reserve(f.worker.p,f.run.id,{provider:'codex',generation:claim.run.generation}),{status:403});
 assert.throws(()=>providers.reserve(f.worker.p,f.run.id,{provider:'synthetic',generation:2}),{status:409});
 assert.equal(providers.reserve(f.worker.p,f.run.id,{provider:'synthetic',generation:1}).externalAuthorized,false);
 assert.throws(()=>providers.reserve(f.worker.p,f.run.id,{provider:'synthetic',generation:1}),{status:409});
 assert.equal(providers.list(f.founder.p).syntheticUsed,1);
 f.ops.finish(f.worker.p,f.run.id,{generation:1,outcome:'result',result:'Synthetic result'});
 assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'completed');
});
test('expired reservation blocks unknown rather than automatically re-executing',async t=>{
 const f=await fixture(t);
 const {Providers}=await import('../src/providers.mjs');
 const claim=f.ops.claim(f.worker.p);
 new Providers(f.store).reserve(f.worker.p,f.run.id,{provider:'synthetic',generation:claim.run.generation});
 const later=new Ops(f.store,{clock:()=>Date.now()+61000});
 assert.equal(later.claim(f.worker.p),null);
 assert.equal(later.listRuns(f.founder.p)[0].status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'unknown');
});
test('reserved retry requires reconciliation rather than automatic retry',async t=>{
 const f=await fixture(t),claim=f.ops.claim(f.worker.p);
 const {Providers}=await import('../src/providers.mjs');
 new Providers(f.store).reserve(f.worker.p,f.run.id,{provider:'synthetic',generation:claim.run.generation});
 assert.equal(f.ops.finish(f.worker.p,f.run.id,{generation:1,outcome:'retry',result:'uncertain'}).status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'unknown');
});
test('synthetic daily budget enforced across multiple authorized runs',async t=>{
 const f=await fixture(t);
 const {Providers}=await import('../src/providers.mjs');
 const providers=new Providers(f.store);
 const employee=f.store.db.prepare("SELECT id FROM employee WHERE state='active'").get().id;
 const grantor={id:'approver-'+f.worker.p.id,workspace:'SYNTHETIC'};
 const people=new People(f.store);
 for(let i=0;i<10;i++){
  const task=i===0?f.task:f.work.createTask(f.founder.p,f.project.id,{requestKey:'budget-'+i,task:{title:'SYNTHETIC PACKET CHECK',department:'H',roleSlot:'H-R002',acceptance:'Synthetic'}});
  if(i>0){people.grant(grantor,employee,{taskId:task.id,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Synthetic quota fixture'});f.ops.enqueue(f.founder.p,{taskId:task.id,expectedVersion:1});}
  const claim=f.ops.claim(f.worker.p);
  providers.reserve(f.worker.p,claim.run.id,{provider:'synthetic',generation:claim.run.generation});
  f.ops.finish(f.worker.p,claim.run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic'});
 }
 const next=f.work.createTask(f.founder.p,f.project.id,{requestKey:'budget-over',task:{title:'SYNTHETIC PACKET CHECK',department:'H',roleSlot:'H-R002',acceptance:'Synthetic'}});
 people.grant(grantor,employee,{taskId:next.id,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Synthetic quota fixture'});
 f.ops.enqueue(f.founder.p,{taskId:next.id,expectedVersion:1});
 const claim=f.ops.claim(f.worker.p);
 assert.equal(providers.list(f.founder.p).syntheticUsed,10);
 assert.throws(()=>providers.reserve(f.worker.p,claim.run.id,{provider:'synthetic',generation:claim.run.generation}),{status:429});
});

test('synthetic claim does not consume unrelated higher-priority tasks',async t=>{
 const f=await fixture(t),people=new People(f.store);
 const project=f.work.createProject(f.founder.p,{requestKey:'other-project',project:{title:'Unrelated project',kind:'internal',department:'H',status:'active'}});
 const task=f.work.createTask(f.founder.p,project.id,{requestKey:'other-task',task:{title:'Other task',department:'H',roleSlot:'H-R002',acceptance:'Not a synthetic packet'}});
 const employee=f.store.db.prepare("SELECT id FROM employee WHERE state='active'").get().id;
 people.grant({id:'approver-'+f.worker.p.id,workspace:'SYNTHETIC'},employee,{taskId:task.id,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Synthetic routing fixture'});
 const other=f.ops.enqueue(f.founder.p,{taskId:task.id,expectedVersion:1,priority:100});
 const result=await childPilot(f);assert.equal(result.runId,f.run.id);
 assert.equal((await childPilot(f)).status,'idle');
 assert.equal(f.ops.listRuns(f.founder.p).find(r=>r.id===other.id).status,'queued');
});
test('worker timeout cancels adapter and records uncertain outcome',async t=>{
 const f=await fixture(t),client=new WorkerClient({origin:f.origin,token:f.worker.token});
 let aborted=false;
 const result=await client.runOnce((_,{signal})=>new Promise(resolve=>{
  signal.addEventListener('abort',()=>{aborted=true;resolve({outcome:'result',result:'Late result'});},{once:true});
 }),{timeoutMs:35,heartbeatMs:10});
 assert.equal(aborted,true);assert.equal(result.status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'unknown');
});
test('adapter registry is fail-closed and container profile is fixed',async()=>{
 const {selectAdapter}=await import('../src/adapter-catalog.mjs');
 const {containerArgs,PILOT_IMAGE,packetFor}=await import('../src/sandbox-runner.mjs');
 for(const provider of ['codex','claude','opencode','orca','unknown','toString'])assert.throws(()=>selectAdapter(provider),/disabled/);
 assert.equal(selectAdapter('synthetic').external,false);
 const args=containerArgs(PILOT_IMAGE,'guinyoon-pilot-00000000-0000-0000-0000-000000000000');
 for(const flag of ['--read-only','--cap-drop','--network','--pids-limit','--memory','--user','--permission'])assert.ok(args.includes(flag));
 assert.equal(args[args.indexOf('--network')+1],'none');assert.equal(args[args.indexOf('--pull')+1],'never');
 assert.ok(!args.includes('--mount'));assert.ok(!args.includes('-v'));assert.ok(!args.includes('--privileged'));
 assert.throws(()=>containerArgs('node:latest','guinyoon-pilot-00000000-0000-0000-0000-000000000000'),/immutable/);
 assert.throws(()=>packetFor({project:{kind:'contest'},task:{}}),/synthetic/);
});
test('real offline Docker sandbox runs entire authorized workflow',{skip:process.env.GUINYOON_DOCKER_TEST!=='1'},async t=>{
 const f=await fixture(t),result=await childPilot(f,'sandbox-worker.mjs');
 assert.deepEqual(result,{status:'result_ready',runId:f.run.id});
 const a=f.quality.capture(f.founder.p,f.run.id),body=JSON.parse(a.body);
 assert.deepEqual(body.isolation,{nonRoot:true,filesystemDenied:true,childProcessDenied:true,networkUnreachable:true});
 assert.equal(body.modelCalled,false);assert.equal(body.externalActions,0);
 f.quality.review(f.reviewer.p,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic container isolation test assertions'});
 f.quality.decide(f.approver.p,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic sandbox pilot'});
 assert.equal(f.work.listTasks(f.founder.p,f.project.id)[0].status,'completed');
});
