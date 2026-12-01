import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';
import {provisionV1Management} from '../src/v1-company-cycle.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {initializeTrendMonitor} from '../src/v1-trend-monitor.mjs';
import {initializeOpportunityRadar} from '../src/v1-opportunity-radar.mjs';
import {completeSyntheticAcademy,allCriteria} from '../test-support/queue-fixture.mjs';
test('code-first session admits only approved deterministic tasks and automatically recognizes independently activated candidates',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'code-first-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);initializeTrendMonitor(root);initializeOpportunityRadar(root);
 const workspace='fixture';let now=Date.now();const clock=()=>now;
 let s=openV1StagingStore(root);
 const p=(id,scopes)=>s.authenticate(s.provision({id,workspace,scopes}));
 const owner=p('owner',['work:write','tool:configure']),assessor=p('assessor',['people:assess']),approver=p('approver',['people:activate','people:grant']),toolApprover=p('tool-approver',['tool:approve']);
 const work=new WorkStore(s);
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Fixture',kind:'internal',department:'B',status:'active'}});
 const task=(key)=>work.createTask(owner,project.id,{requestKey:key,task:{title:key,department:'B',roleSlot:'B-R001',acceptance:'Fixture only'}});
 const normal=task('requires-judgment'),code=task('calculate');
 s.close();
 const managementToken=provisionV1Management(root,workspace),candidateRoster=enrollFirstCandidates(root,workspace);
 const trendFetcher=async url=>({status:200,url,headers:{get:()=> 'application/rss+xml'},arrayBuffer:async()=>Buffer.from('<rss><channel></channel></rss>')});
 const session=createV1OperationSession(root,{workspace,managementToken,candidateRoster,clock,trendFetcher});
 assert.equal((await session.run()).dispatch.resultReady,0);
 s=openV1StagingStore(root);
 const candidate=candidateRoster.candidates.find(c=>c.roleSlot==='B-R001');
 const worker=s.authenticate(candidate.token),people=new People(s,{clock}),tools=new LocalTools(s,{clock});
 completeSyntheticAcademy(s,worker,assessor,clock);
 people.assess(assessor,candidate.employeeId,{criteria:allCriteria,evidence:'Synthetic fixture only'});
 people.activate(approver,candidate.employeeId);
 for(const t of [normal,code])people.grant(approver,candidate.employeeId,{taskId:t.id,expectedVersion:1,expiresAt:now+1800000,evidence:'Synthetic fixture only'});
 const plan=tools.configure(owner,{taskId:code.id,taskVersion:1,tool:'unit-economics',input:{priceKrw:1000,variableCostKrw:300,fixedCostKrw:1000,feeBps:100,units:10}});
 tools.approve(toolApprover,{taskId:code.id,taskVersion:1,digest:plan.digest});
 s.close();now+=300001;
 const result=await session.run();
 assert.equal(result.dispatch.available,1);assert.equal(result.dispatch.resultReady,1);assert.equal(result.modelCalled,false);
 assert.equal(result.paidBudget,0);assert.equal(result.externalAuthorized,false);
 now+=300001;await session.run();
 s=openV1StagingStore(root);try{
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM run WHERE task_id=?').get(normal.id).n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM draft_artifact').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM artifact_review').get().n,0);
 }finally{s.close();}
});

test('V1 code-only cycles queue an independently approved exact service grant, never ungranted work',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'code-service-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);initializeTrendMonitor(root);initializeOpportunityRadar(root);
 const workspace='fixture';let now=Date.now();const clock=()=>now;
 let s=openV1StagingStore(root);
 const p=(id,scopes)=>s.authenticate(s.provision({id,workspace,scopes}));
 const owner=p('owner',['work:write','tool:configure','people:manage']),approver=p('approver',['people:grant','tool:approve']);
 const work=new WorkStore(s),people=new People(s,{clock}),tools=new LocalTools(s,{clock});
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Service fixture',kind:'internal',department:'B',status:'active'}});
 const task=key=>work.createTask(owner,project.id,{requestKey:key,task:{title:key,department:'B',roleSlot:'B-R001',acceptance:'Fixture only'}});
 const granted=task('granted'),ungranted=task('ungranted'),revoked=task('revoked');
 const service=people.provisionServiceWorker(owner,{roleSlot:'B-R001',principalId:'service-fixture',allowedTools:['unit-economics']});
 for(const x of [granted,ungranted,revoked]){
  const plan=tools.configure(owner,{taskId:x.id,taskVersion:1,tool:'unit-economics',input:{priceKrw:1000,variableCostKrw:300,fixedCostKrw:1000,feeBps:100,units:10}});
  tools.approve(approver,{taskId:x.id,taskVersion:1,digest:plan.digest});
 }
 people.grantService(approver,service.id,{taskId:granted.id,expectedVersion:1,expiresAt:now+1800000,evidence:'Fixture exact approval'});
 const g=people.grantService(approver,service.id,{taskId:revoked.id,expectedVersion:1,expiresAt:now+1800000,evidence:'Fixture revoked approval'});people.revoke(approver,g.id);
 s.close();
 const managementToken=provisionV1Management(root,workspace);
 const trendFetcher=async url=>({status:200,url,headers:{get:()=> 'application/rss+xml'},arrayBuffer:async()=>Buffer.from('<rss><channel></channel></rss>')});
 const session=createV1OperationSession(root,{workspace,managementToken,workerTokens:[service.token],clock,trendFetcher});
 const offline=createV1OperationSession(root,{workspace,managementToken,clock,trendFetcher});
 const noWorker=await offline.run();assert.equal(noWorker.queued,0);assert.equal(noWorker.dispatch.resultReady,0);
 now+=300001;
 const first=await session.run();assert.equal(first.queued,1);assert.equal(first.dispatch.resultReady,1);assert.equal(first.dispatch.artifactCaptured,1);assert.equal(first.pipeline.awaitingReview,1);assert.equal(first.modelCalled,false);
 const replay=await session.run();assert.equal(replay.replayed,true);assert.equal(replay.dispatch.resultReady,0);assert.equal(replay.dispatch.artifactCaptured,0);
 now+=300001;await session.run();
 s=openV1StagingStore(root);try{
  assert.deepEqual(s.db.prepare('SELECT task_id,status FROM run').all().map(x=>({...x})),[{task_id:granted.id,status:'result_ready'}]);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM draft_artifact').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM artifact_review').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 }finally{s.close();}
});

test('two different service workers run together, capture outputs, and require independent final decisions',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-parallel-e2e-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);initializeTrendMonitor(root);initializeOpportunityRadar(root);const workspace='fixture';let now=Date.now();const clock=()=>now;let s=openV1StagingStore(root);
 const p=(id,scopes)=>s.authenticate(s.provision({id,workspace,scopes}));const owner=p('owner',['work:write','tool:configure','people:manage']),grantor=p('grantor',['people:grant','tool:approve']),reviewer=p('reviewer',['work:review']),approver=p('final',['work:approve']);const work=new WorkStore(s),people=new People(s,{clock}),tools=new LocalTools(s,{clock}),tokens=[];
 for(const role of ['B-R001','C-R001']){const project=work.createProject(owner,{requestKey:'p-'+role,project:{title:'Fixture '+role,kind:'internal',department:role[0],status:'active'}});const task=work.createTask(owner,project.id,{requestKey:'t-'+role,task:{title:'Calculate',department:role[0],roleSlot:role,acceptance:'Fixture calculation'}});const service=people.provisionServiceWorker(owner,{roleSlot:role,principalId:'service-'+role,allowedTools:['unit-economics']});tokens.push(service.token);const plan=tools.configure(owner,{taskId:task.id,taskVersion:1,tool:'unit-economics',input:{priceKrw:1000,variableCostKrw:300,fixedCostKrw:1000,feeBps:100,units:10}});tools.approve(grantor,{taskId:task.id,taskVersion:1,digest:plan.digest});people.grantService(grantor,service.id,{taskId:task.id,expectedVersion:1,expiresAt:now+1800000,evidence:'Fixture only'});}
 s.close();const managementToken=provisionV1Management(root,workspace);const trendFetcher=async url=>({status:200,url,headers:{get:()=> 'application/rss+xml'},arrayBuffer:async()=>Buffer.from('<rss><channel></channel></rss>')});const session=createV1OperationSession(root,{workspace,managementToken,workerTokens:tokens,clock,trendFetcher});const first=await session.run();assert.equal(first.queued,2);assert.equal(first.dispatch.claimedTogether,2);assert.equal(first.dispatch.parallelWorkers,2);assert.equal(first.dispatch.resultReady,2);assert.equal(first.dispatch.artifactCaptured,2);assert.equal(first.pipeline.awaitingReview,2);assert.equal(first.modelCalled,false);assert.equal((await session.run()).dispatch.resultReady,0);
 const {Quality}=await import('../src/quality.mjs');s=openV1StagingStore(root);try{const q=new Quality(s,{clock});const artifacts=s.db.prepare('SELECT * FROM draft_artifact').all();assert.equal(artifacts.length,2);assert.equal(s.db.prepare('SELECT count(*) AS n FROM task WHERE status=\'completed\'').get().n,0);for(const a of artifacts){assert.throws(()=>q.decide(approver,a.id,{digest:a.digest,expectedVersion:a.task_version,decision:'accept',reason:'Fixture approval'}),{status:409});q.review(reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Fixture review'});q.decide(approver,a.id,{digest:a.digest,expectedVersion:a.task_version,decision:'accept',reason:'Fixture final approval'});}assert.equal(s.db.prepare("SELECT count(*) AS n FROM task WHERE status='completed'").get().n,2);assert.equal(s.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);}finally{s.close();}
});
