import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {Dependencies} from '../src/dependencies.mjs';
import {runLocalSupervisor} from '../src/local-supervisor.mjs';
import {makeServer} from '../src/server.mjs';
import {allCriteria} from '../test-support/queue-fixture.mjs';
test('integrated staging: qualified-record employees, interdepartment workflow, actual execution, independent review, knowledge, financial separation',async t=>{
 const root=mkdtempSync(join(tmpdir(),'company-staging-')),store=new Store(join(root,'db'),{initialize:true});
 let now=Date.now();const clock=()=>now;
 const p=(id,scopes,workspace='staging')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const owner=p('planning',['work:read','work:write','tool:configure','workflow:configure','finance:read']),planReviewer=p('planning-review',['tool:approve','workflow:approve']),registrar=p('hr',['people:manage']),assessor=p('training',['people:assess']),grantor=p('authority',['people:grant','people:activate']),reviewer=p('audit',['work:read','work:review']),approver=p('approval',['work:approve']),manager=p('cycle',['management:operate']),foreign=p('foreign',['work:read'],'isolated');
 const research=p('research',['runtime:worker']),finance=p('finance',['runtime:worker']);
 const work=new WorkStore(store),people=new People(store,{clock}),academy=new Academy(store,{clock}),tools=new LocalTools(store,{clock}),deps=new Dependencies(store,{clock});
 const project=work.createProject(owner.p,{requestKey:'p',project:{title:'SYNTHETIC STAGING: interdepartment analysis',kind:'internal',department:'B',status:'active'}});
 const a=work.createTask(owner.p,project.id,{requestKey:'research',task:{title:'Synthetic sample study',department:'C',roleSlot:'C-R004',acceptance:'Reproduce sample statistics; no market claim'}});
 const b=work.createTask(owner.p,project.id,{requestKey:'finance',task:{title:'Synthetic cost scenario',department:'I',roleSlot:'I-R006',acceptance:'Reproduce scenario; not revenue'}});
 for(const [worker,task] of [[research,a],[finance,b]]){
  const e=people.register(registrar.p,{roleSlot:task.roleSlot,principalId:worker.p.id});academy.enroll(registrar.p,e.id);
  for(let stage=1;stage<=7;stage++){
   const s=academy.submit(worker.p,{stage,body:'Explicit synthetic assessment fixture '+stage});
   academy.review(assessor.p,s.id,{digest:s.digest,rubric:{accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory:{security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'},evidence:'Synthetic; no actual model evaluation'});
  }
  people.assess(assessor.p,e.id,{criteria:allCriteria,evidence:'Synthetic qualification record'});people.activate(grantor.p,e.id);
  people.grant(grantor.p,e.id,{taskId:task.id,expectedVersion:1,expiresAt:now+3600000,evidence:'Synthetic staging only'});
 }
 const dep=deps.configure(owner.p,{taskId:b.id,taskVersion:1,dependsOn:[a.id]});deps.approve(planReviewer.p,{taskId:b.id,taskVersion:1,digest:dep.digest});
 for(const [task,tool,input] of [[a,'sample-summary',{values:[1,2,3,4]}],[b,'unit-economics',{priceKrw:10000,variableCostKrw:2000,fixedCostKrw:60000,feeBps:2000,units:20}]]){
  const plan=tools.configure(owner.p,{taskId:task.id,taskVersion:1,tool,input});tools.approve(planReviewer.p,{taskId:task.id,taskVersion:1,digest:plan.digest});
 }
 const server=makeServer(store,{clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const request=async(actor,path,body)=>{
  const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+actor.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(r.ok,true,path+' '+r.status);return r.json();
 };
 let accepted=0;
 const result=await runLocalSupervisor({origin,managementToken:manager.token,workerTokens:[research.token,finance.token],intervalMs:5000,maxCycles:5},{
  clock,sleep:async()=>{now+=300001;},onCycle:async()=>{
   const inbox=await request(reviewer,'/api/review-inbox?stage=review');
   for(const item of inbox.items){
    const artifact=await request(reviewer,'/api/artifacts/'+item.id);
    const output=JSON.parse(artifact.body);
    assert.equal(output.marketValidated,false);assert.equal(output.externalAuthorized,false);
    if(output.tool==='sample-summary')assert.equal(output.result.mean,2.5);
    else assert.equal(output.result.scenarioNetKrw,60000);
    await request(reviewer,'/api/artifacts/'+item.id+'/review',{digest:item.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic calculation independently compared with expected result'});
   }
   for(const item of (await request(approver,'/api/review-inbox?stage=approve')).items){
    await request(approver,'/api/artifacts/'+item.id+'/decide',{digest:item.digest,expectedVersion:item.task_version,decision:'accept',reason:'Synthetic independent final decision'});accepted++;
   }
  }
 });
 assert.equal(result.results,2);assert.equal(accepted,2);assert.equal(result.externalAuthorized,false);
 assert.equal(work.listTasks(owner.p,project.id).filter(t=>t.status==='completed').length,2);
 const status=await request(owner,'/api/company/readiness');
 assert.equal(status.organization.recordedTrainingComplete,2);assert.equal(status.organization.actualModelCompetenceVerified,null);
 assert.equal(status.operations.acceptedEvidenceRecords,2);assert.equal(status.productionReady,false);
 assert.equal((await request(foreign,'/api/company/readiness')).operations.acceptedArtifacts,0);
 const ledger=await request(owner,'/api/finance/report');assert.equal(ledger.observedNetKrw,null);assert.equal(ledger.reviewedInflowKrw,null);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
});
