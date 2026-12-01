import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {Quality} from '../src/quality.mjs';
import {makeServer} from '../src/server.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-service-worker-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const provision=(id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const founder=provision('founder',['work:read','work:write','people:manage','people:grant','people:activate','tool:configure','tool:approve']);
 const approver=provision('independent-approver',['tool:approve']);
 const other=provision('other-founder',['people:manage'],'B');
 const work=new WorkStore(store),people=new People(store),ops=new Ops(store),tools=new LocalTools(store),quality=new Quality(store);
 const project=work.createProject(founder.p,{requestKey:'service-project',project:{title:'Internal trend analysis',kind:'internal',department:'E',status:'active'}});
 const input={asOf:'2026-11-29',baseline:{startDay:'2026-11-01',endDay:'2026-11-10',observations:100,uniqueSources:2,sampleSize:100,definitionId:'TREND-V1'},current:{startDay:'2026-11-11',endDay:'2026-11-20',observations:120,uniqueSources:2,sampleSize:120,definitionId:'TREND-V1'},minimumSampleSize:20,sourceIndependenceConfirmed:true,seasonalityAssessed:true};
 const task=work.createTask(founder.p,project.id,{requestKey:'service-task',task:{title:'Analyze synthetic trend sample',department:'E',roleSlot:'E-R001',acceptance:'Reproducible rate comparison; no demand claims'}});
 const service=people.provisionServiceWorker(founder.p,{roleSlot:'E-R001',principalId:'AUTO-TREND-ANALYST',allowedTools:['trend-signal-analysis']});
 const worker=store.authenticate(service.token);
 const plan=tools.configure(founder.p,{taskId:task.id,taskVersion:1,tool:'trend-signal-analysis',input});
 return {root,store,founder,approver,other,work,people,ops,tools,quality,project,task,service,worker,plan,input};
}

test('service workers are non-employee machine identities with exact role/tool allowlists and independent grants',t=>{
 const f=fixture(t);
 assert.equal(JSON.parse(f.worker.scopes).join(','),'runtime:worker');
 assert.equal(f.service.state,'service');assert.equal(f.service.executionAuthorized,false);
 assert.equal(f.people.list(f.founder.p).length,0);
 assert.equal(f.people.listServiceWorkers(f.founder.p).length,1);
 assert.deepEqual(f.people.listServiceWorkers(f.founder.p)[0].allowedTools,['trend-signal-analysis']);
 assert.equal(f.people.listServiceWorkers(f.other.p).length,0);
 assert.throws(()=>f.people.registerServiceWorker(f.founder.p,{roleSlot:'E-R001',principalId:'AUTO-TREND-ANALYST',allowedTools:['trend-signal-analysis']}),{status:409});
 assert.throws(()=>f.people.provisionServiceWorker(f.founder.p,{roleSlot:'E-R001',principalId:'BAD-SERVICE',allowedTools:['incident-triage']}),{status:400});
 assert.throws(()=>f.people.grant(f.founder.p,f.service.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+3600000,evidence:'ordinary employee grant'}),{status:403});
 assert.throws(()=>f.people.grantService(f.founder.p,f.service.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+3600000,evidence:'before independent plan approval'}),{status:409});
});

test('approved service worker claims and executes only its exact granted deterministic tool task',t=>{
 const f=fixture(t);
 f.tools.approve(f.approver.p,{taskId:f.task.id,taskVersion:1,digest:f.plan.digest});
 const grant=f.people.grantService(f.founder.p,f.service.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+3600000,evidence:'Founder-approved exact local trend-analysis task'});
 const run=f.ops.enqueue(f.founder.p,{taskId:f.task.id,expectedVersion:1});
 assert.equal(f.ops.claim(f.worker),null);
 const claim=f.ops.claim(f.worker,{toolOnly:true});
 assert.equal(claim.run.id,run.id);assert.equal(f.store.db.prepare('SELECT grant_id FROM run_authorization WHERE workspace=? AND run_id=?').get('A',run.id).grant_id,grant.id);
 const result=f.tools.execute(f.worker,run.id,{generation:claim.run.generation});
 assert.equal(result.status,'result_ready');
 const artifact=f.quality.capture(f.founder.p,run.id);
 const body=JSON.parse(artifact.body);
 assert.equal(body.result.status,'READY_FOR_INDEPENDENT_REVIEW');
 assert.equal(body.result.purchaseDemandValidated,false);
 assert.equal(body.externalAuthorized,false);
 assert.equal(body.additionalSpendAuthorizedKrw,0);
});

test('service worker suspension revokes outstanding grants and cannot be used as an employee',t=>{
 const f=fixture(t);
 f.tools.approve(f.approver.p,{taskId:f.task.id,taskVersion:1,digest:f.plan.digest});
 f.people.grantService(f.founder.p,f.service.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+3600000,evidence:'Synthetic grant'});
 const run=f.ops.enqueue(f.founder.p,{taskId:f.task.id,expectedVersion:1});
 f.people.suspend(f.founder.p,f.service.id);
 assert.throws(()=>f.ops.claim(f.worker,{toolOnly:true}),{status:403});
 assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM task_grant WHERE employee_id=? AND revoked_at IS NOT NULL").get(f.service.id).n,1);
 assert.throws(()=>f.people.worker(f.worker),{status:403});
 assert.throws(()=>f.people.activate(f.founder.p,f.service.id),{status:409});
});

test('service worker provisioning and grant APIs are scoped and never expose tokens in listings',async t=>{
 const f=fixture(t),server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));});
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,actor,{method='GET',body}={})=>{
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+actor.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  return {status:r.status,body:await r.json()};
 };
 const noScope=provisionToken(f.store,'read-only',['work:read']);
 assert.equal((await call('/api/service-workers',noScope)).status,403);
 const list=await call('/api/service-workers',f.founder);
 assert.equal(list.status,200);assert.equal(list.body.serviceWorkers.length,1);
 const provision=await call('/api/service-workers/provision',f.founder,{method:'POST',body:{roleSlot:'E-R001',principalId:'API-SERVICE',allowedTools:['trend-signal-analysis']}});
 assert.equal(provision.status,201);assert.equal(provision.body.state,'service');
 assert.equal(typeof provision.body.token,'string');
 const after=await call('/api/service-workers',f.founder);
 assert.equal(after.body.serviceWorkers.length,2);
 assert.equal(Object.hasOwn(after.body.serviceWorkers[0],'token'),false);
});
function provisionToken(store,id,scopes){return {token:store.provision({id,workspace:'A',scopes})};}
