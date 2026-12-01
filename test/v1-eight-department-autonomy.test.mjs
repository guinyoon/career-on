import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {provisionV1Management,runV1ManagementCycle,readV1CompanyCycle} from '../src/v1-company-cycle.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {Quality} from '../src/quality.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';

const roles=['A-R001','B-R001','C-R004','D-R008','H-R002','J-R001','M-R001','N-R001'];

test('eight-department autonomous local-tool rehearsal completes through independent review and approval under WIP=2',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-eight-department-autonomy-'));
 const root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 const workspace='eight-department-autonomy';
 let now=Date.now();
 const clock=()=>now;
 const store=openV1StagingStore(root);
 const work=new WorkStore(store);
 const people=new People(store,{clock});
 const tools=new LocalTools(store,{clock});
 const ownerToken=store.provision({id:'sim-owner',workspace,scopes:['work:read','work:write','tool:configure']});
 const toolApproverToken=store.provision({id:'sim-tool-approver',workspace,scopes:['tool:approve']});
 const reviewerToken=store.provision({id:'sim-independent-reviewer',workspace,scopes:['work:review']});
 const finalToken=store.provision({id:'sim-final-approver',workspace,scopes:['work:approve']});
 const owner=store.authenticate(ownerToken);
 const toolApprover=store.authenticate(toolApproverToken);
 const workerTokens=[];
 const taskIds=[];
 for(let i=0;i<roles.length;i++){
  const slot=roles[i],department=slot[0];
  const project=work.createProject(owner,{requestKey:'project-'+slot,project:{title:'Synthetic '+department+' department rehearsal',kind:'internal',department,status:'active'}});
  const task=work.createTask(owner,project.id,{requestKey:'task-'+slot,task:{title:'Synthetic local evidence summary '+slot,department,roleSlot:slot,acceptance:'Fixture-only deterministic local summary; no external effect.'}});
  const workerToken=store.provision({id:'sim-worker-'+slot,workspace,scopes:['runtime:worker']});
  const worker=store.authenticate(workerToken);
  syntheticEmployee(store,people,worker,slot,[task.id],clock,86400000);
  const values=[i+1,(i+1)*2,(i+1)*3,(i+1)*5];
  const plan=tools.configure(owner,{taskId:task.id,taskVersion:1,tool:'sample-summary',input:{values}});
  const approval=tools.approve(toolApprover,{taskId:task.id,taskVersion:1,digest:plan.digest});
  assert.equal(approval.approved,true);
  assert.equal(approval.externalAuthorized,false);
  workerTokens.push(workerToken);
  taskIds.push(task.id);
 }
 store.close();
 const managementToken=provisionV1Management(root,workspace);
 const run=()=>runV1ManagementCycle(root,{workspace,token:managementToken,workerTokens,clock});
 const pendingCount=()=>{
  const s=openV1StagingStore(root);
  try{return s.db.prepare("SELECT count(*) AS n FROM draft_artifact a LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND d.artifact_id IS NULL").get(workspace).n;}
  finally{s.close();}
 };
 const reviewOne=()=>{
  const s=openV1StagingStore(root);
  try{
   const art=s.db.prepare("SELECT a.id,a.digest,a.task_version FROM draft_artifact a LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND d.artifact_id IS NULL ORDER BY a.created_at,a.id LIMIT 1").get(workspace);
   if(!art)return false;
   const quality=new Quality(s,{clock});
   const reviewer=s.authenticate(reviewerToken),final=s.authenticate(finalToken);
   const reviewed=quality.review(reviewer,art.id,{digest:art.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic fixture review only; not actual employee performance.'});
   assert.equal(reviewed.decision,'PASS');
   const decision=quality.decide(final,art.id,{digest:art.digest,expectedVersion:art.task_version,decision:'accept',reason:'Synthetic fixture approval only; no external authority.'});
   assert.equal(decision.decision,'accept');
   assert.equal(decision.externalAuthorized,false);
   return true;
  }finally{s.close();}
 };
 let dispatched=0,captured=0,cycles=0;
 while(dispatched<roles.length||captured<roles.length){
  if(pendingCount()>=2)assert.equal(reviewOne(),true);
  now+=300001;
  const result=run();
  dispatched+=result.dispatch.resultReady;
  captured+=result.pipeline.captured;
  cycles++;
  assert.equal(result.modelCalled,false);
  assert.equal(result.externalAuthorized,false);
  assert.equal(result.productionAuthorized,false);
  assert.equal(result.paidBudget,0);
  assert.ok(pendingCount()<=2,'WIP must never exceed two pending projects');
  assert.equal(run().replayed,true,'same-cycle retry must be idempotent');
  assert.ok(cycles<30,'simulation should converge within the bounded cycle budget');
 }
 while(pendingCount()>0)assert.equal(reviewOne(),true);
 const db=openV1StagingStore(root);
 try{
  const count=table=>db.db.prepare('SELECT count(*) AS n FROM '+table+' WHERE workspace=?').get(workspace).n;
  assert.equal(count('employee'),8);
  assert.equal(count('task'),8);
  assert.equal(count('task_grant'),8);
  assert.equal(count('tool_plan'),8);
  assert.equal(count('tool_approval'),8);
  assert.equal(count('tool_receipt'),8);
  assert.equal(count('draft_artifact'),8);
  assert.equal(count('artifact_review'),8);
  assert.equal(count('artifact_decision'),8);
  assert.equal(count('provider_reservation'),0);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM task WHERE workspace=? AND status='completed'").get(workspace).n,8);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM employee WHERE workspace=? AND state='active'").get(workspace).n,8);
  const state=readV1CompanyCycle(root,workspace);
  assert.equal(state.modelEnabled,false);
  assert.equal(state.externalAuthorized,false);
  assert.equal(state.productionAuthorized,false);
 }finally{db.close();}
 assert.equal(new Set(roles.map(x=>x[0])).size,8);
});

