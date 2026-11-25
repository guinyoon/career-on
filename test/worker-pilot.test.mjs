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
async function childPilot(f){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../scripts/pilot-worker.mjs',import.meta.url))],{shell:false,stdio:['pipe','pipe','pipe'],timeout:15000,windowsHide:true});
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
