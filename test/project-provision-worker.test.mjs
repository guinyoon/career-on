import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectProvisionWorker} from '../src/project-provision-worker.mjs';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';
const event=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/project-provision-request/d26.json',import.meta.url)));
function task(){const p=event.payload;return {id:p.taskId,developmentCurriculum:structuredClone(p.curriculum),planningApproval:{policy:'D26',decisionId:p.decisionId,proposalId:p.proposalId,proposalVersion:p.proposalVersion,proposalDigest:p.proposalDigest,approvedAt:p.consent.approvedAt,projectName:p.projectName,components:structuredClone(p.components),curriculumDigest:bodyDigest(p.curriculum)}};}
function executor(){const resources=new Map(),calls=[];return {mode:'synthetic',resources,calls,
 async lookup(input){return resources.has(input.key)?{state:'found',receipt:resources.get(input.key)}:{state:'absent'};},
 async create(input){calls.push(input);const receipt={id:'synthetic-'+calls.length,key:input.key,kind:input.kind,workspace:input.workspace,taskId:input.taskId};resources.set(input.key,receipt);return {state:'created',receipt};}};}
function setup(t,{enabled=true}={}){const db=new DatabaseSync(':memory:');t.after(()=>db.close());let value=task(),now=1000;const driver=executor();
 const loadApprovedTask=async(workspace,id)=>workspace==='fixture'&&value?.id===id?structuredClone(value):null;
 const options={workspace:'fixture',loadApprovedTask,executor:driver,simulationEnabled:enabled,clock:()=>now,leaseMs:100};
 return {db,driver,options,make:()=>new ProjectProvisionWorker(db,options),setTask:x=>{value=x;},setTime:x=>{now=x;}};}
test('F-18 default dispatch gate is closed even with a valid approved task',async t=>{const f=setup(t,{enabled:false}),w=f.make();await w.enqueue(task().id);assert.equal((await w.tick()).state,'disabled');assert.equal(f.driver.calls.length,0);assert.throws(()=>new ProjectProvisionWorker(f.db,{...f.options,executor:{...f.driver,mode:'production'}}),/synthetic/);});
test('one channel and repository per approved task survive duplicate enqueue and worker restart',async t=>{const f=setup(t),w=f.make();await w.enqueue(task().id);await w.enqueue(task().id);await w.tick();const restarted=f.make();await restarted.tick();await restarted.tick();assert.equal(f.driver.calls.length,2);assert.deepEqual(f.driver.calls.map(x=>x.kind),['channel','repository']);assert.equal(restarted.status(task().id).state,'completed');});
test('a confirmed repository rejection retries only that step',async t=>{const f=setup(t),w=f.make(),create=f.driver.create;let reject=true;f.driver.create=async input=>input.kind==='repository'&&reject?{state:'rejected'}:create(input);await w.enqueue(task().id);await w.tick();assert.equal((await w.tick()).state,'pending');reject=false;await w.tick();assert.equal(f.driver.calls.filter(x=>x.kind==='channel').length,1);assert.equal(f.driver.calls.filter(x=>x.kind==='repository').length,1);});
test('lost provider response is reconciled by marker and never blindly recreated',async t=>{const f=setup(t),w=f.make(),create=f.driver.create;let lose=true;f.driver.create=async input=>{const r=await create(input);if(lose){lose=false;throw Error('synthetic lost response');}return r;};await w.enqueue(task().id);assert.equal((await w.tick()).state,'unknown');await f.make().tick();await w.tick();assert.equal(f.driver.calls.length,2);assert.equal(w.status(task().id).state,'completed');});
test('unknown outcome plus absent lookup stays unknown without another create',async t=>{const f=setup(t),w=f.make();let n=0;f.driver.create=async()=>{n++;throw Error('lost');};await w.enqueue(task().id);await w.tick();await f.make().tick();await w.tick();assert.equal(n,1);assert.equal(w.status(task().id).state,'unknown');});
test('external success followed by receipt write failure recovers without duplicate',async t=>{const f=setup(t),w=f.make();await w.enqueue(task().id);f.db.exec("CREATE TRIGGER fail_receipt BEFORE UPDATE ON provision_job WHEN NEW.steps LIKE '%synthetic-1%' BEGIN SELECT RAISE(ABORT,'receipt failure');END");await assert.rejects(w.tick(),/receipt failure/);assert.equal(f.driver.calls.length,1);f.db.exec('DROP TRIGGER fail_receipt');f.setTime(2000);await f.make().tick();await w.tick();assert.equal(f.driver.calls.length,2);assert.equal(w.status(task().id).state,'completed');});
test('revoked or changed approvals cannot dispatch and cannot overwrite an existing queued snapshot',async t=>{const f=setup(t),w=f.make();await w.enqueue(task().id);const changed=task();changed.planningApproval.projectName='Changed';f.setTask(changed);await assert.rejects(w.enqueue(task().id),/changed/);assert.equal((await w.tick()).state,'blocked');assert.equal(f.driver.calls.length,0);f.setTask(null);await assert.rejects(w.enqueue(task().id),/approved/);});
test('workspace binding isolates same task IDs and rejects malformed resource receipt markers',async t=>{const f=setup(t),w=f.make();await w.enqueue(task().id);const other=new ProjectProvisionWorker(f.db,{...f.options,workspace:'other',loadApprovedTask:async()=>task()});await other.enqueue(task().id);assert.equal(other.status(task().id).state,'pending');assert.equal(w.status('missing'),null);f.driver.create=async()=>({state:'created',receipt:{id:'bad',key:'wrong',kind:'channel',workspace:'other',taskId:task().id}});assert.equal((await w.tick()).state,'unknown');assert.equal(other.status(task().id).state,'pending');});
test('expired worker is fenced and a second worker cannot duplicate its unresolved create',async t=>{const f=setup(t),w=f.make(),create=f.driver.create;let release;const wait=new Promise(r=>{release=r;});f.driver.create=async input=>{await wait;return create(input);};await w.enqueue(task().id);const running=w.tick();for(let i=0;i<20&&w.status(task().id).state!=='unknown';i++)await new Promise(r=>setImmediate(r));f.setTime(2000);assert.equal((await f.make().tick()).state,'unknown');release();assert.equal((await running).state,'fenced');await w.tick();await w.tick();assert.equal(f.driver.calls.length,2);assert.equal(w.status(task().id).state,'completed');});

test('dedicated queue survives a closed/reopened SQLite file and rejects unrelated databases',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'provision-durable-')),file=join(dir,'queue.sqlite'),driver=executor();let db=new DatabaseSync(file);
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const options={workspace:'fixture',loadApprovedTask:async()=>task(),executor:driver,simulationEnabled:true};
 let worker=new ProjectProvisionWorker(db,options);await worker.enqueue(task().id);await worker.tick();db.close();db=new DatabaseSync(file);worker=new ProjectProvisionWorker(db,options);await worker.tick();assert.equal(worker.status(task().id).state,'completed');assert.equal(driver.calls.length,2);
 const foreign=new DatabaseSync(':memory:');try{foreign.exec('CREATE TABLE personal(id TEXT)');assert.throws(()=>new ProjectProvisionWorker(foreign,options),/dedicated/);assert.equal(foreign.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='provision_job'").get().n,0);}finally{foreign.close();}
});

test('unknown, rejected and failed-lookup jobs cannot starve other approved tasks',async t=>{
 for(const failure of ['unknown','rejected','lookup']){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());const driver=executor(),create=driver.create,lookup=driver.lookup;
  driver.lookup=async input=>{if(input.taskId==='TASK-A'&&failure==='lookup')throw Error('lookup');return lookup(input);};
  driver.create=async input=>{if(input.taskId==='TASK-A'){if(failure==='rejected')return {state:'rejected'};throw Error('unknown');}return create(input);};
  const worker=new ProjectProvisionWorker(db,{workspace:'fixture',loadApprovedTask:async(_,id)=>({...task(),id}),executor:driver,simulationEnabled:true});
  await worker.enqueue('TASK-A');await worker.enqueue('TASK-B');
  for(let i=0;i<6;i++)await worker.tick();
  assert.equal(worker.status('TASK-B').state,'completed',failure);assert.equal(driver.calls.filter(x=>x.taskId==='TASK-B').length,2);
 }
});

test('stored done flags without exact provider receipts cannot skip a resource step',async t=>{
 const f=setup(t),w=f.make();await w.enqueue(task().id);
 f.db.prepare('UPDATE provision_job SET steps=?').run(JSON.stringify({channel:{state:'done'},repository:{state:'pending'}}));
 assert.equal((await w.tick()).state,'blocked');assert.equal(f.driver.calls.length,0);
});
