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
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';

test('two departments autonomously dispatch independently approved deterministic tools under WIP and no-spend controls',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-department-autonomy-'));
 const root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 const workspace='department-autonomy-sim';
 let now=Date.now();
 const clock=()=>now;
 const store=openV1StagingStore(root);
 const work=new WorkStore(store);
 const people=new People(store,{clock});
 const tools=new LocalTools(store,{clock});
 const owner=store.authenticate(store.provision({id:'simulation-owner',workspace,scopes:['work:read','work:write','tool:configure']}));
 const toolApprover=store.authenticate(store.provision({id:'simulation-tool-approver',workspace,scopes:['tool:approve']}));
 const workerSpecs=[
  {slot:'B-R001',department:'B',values:[4,8,12,16]},
  {slot:'C-R004',department:'C',values:[3,3,9,15,21]}
 ];
 const workerTokens=[];
 const tasks=[];
 for(const spec of workerSpecs){
  const project=work.createProject(owner,{requestKey:'project-'+spec.slot,project:{title:'Synthetic '+spec.department+' department rehearsal',kind:'internal',department:spec.department,status:'active'}});
  const task=work.createTask(owner,project.id,{requestKey:'task-'+spec.slot,task:{title:'Synthetic local analysis '+spec.slot,department:spec.department,roleSlot:spec.slot,acceptance:'Approved deterministic sample summary; no external effect.'}});
  const token=store.provision({id:'worker-'+spec.slot,workspace,scopes:['runtime:worker']});
  const worker=store.authenticate(token);
  const employee=syntheticEmployee(store,people,worker,spec.slot,[task.id],clock);
  const plan=tools.configure(owner,{taskId:task.id,taskVersion:1,tool:'sample-summary',input:{values:spec.values}});
  const approval=tools.approve(toolApprover,{taskId:task.id,taskVersion:1,digest:plan.digest});
  assert.equal(approval.approved,true);
  assert.equal(approval.externalAuthorized,false);
  workerTokens.push(token);
  tasks.push({slot:spec.slot,department:spec.department,taskId:task.id,employeeId:employee.e.id,planDigest:plan.digest});
 }
 store.close();
 const managementToken=provisionV1Management(root,workspace);
 const run=()=>runV1ManagementCycle(root,{workspace,token:managementToken,workerTokens,clock});
 const first=run();
 assert.equal(first.dispatch.resultReady,1);
 assert.equal(first.modelCalled,false);
 assert.equal(first.externalAuthorized,false);
 assert.equal(first.paidBudget,0);
 const replay=run();
 assert.equal(replay.replayed,true);
 assert.equal(replay.dispatch.status,'same_cycle');
 assert.equal(replay.modelCalled,false);
 now+=300001;
 const second=run();
 assert.equal(second.dispatch.resultReady,1);
 assert.equal(second.modelCalled,false);
 assert.equal(second.externalAuthorized,false);
 assert.equal(second.paidBudget,0);
 now+=300001;
 const capture=run();
 assert.equal(capture.modelCalled,false);
 assert.equal(capture.externalAuthorized,false);
 assert.equal(capture.paidBudget,0);
 const db=openV1StagingStore(root);
 try{
  const count=table=>db.db.prepare('SELECT count(*) AS n FROM '+table+' WHERE workspace=?').get(workspace).n;
  assert.equal(count('employee'),2);
  assert.equal(count('task_grant'),2);
  assert.equal(count('tool_plan'),2);
  assert.equal(count('tool_approval'),2);
  assert.equal(count('tool_receipt'),2);
  assert.equal(count('draft_artifact'),2);
  assert.equal(count('artifact_review'),0);
  assert.equal(count('artifact_decision'),0);
  assert.equal(count('provider_reservation'),0);
  assert.equal(count('run'),2);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM employee WHERE workspace=? AND state='active'").get(workspace).n,2);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM task WHERE workspace=? AND status='open'").get(workspace).n,2);
  const status=readV1CompanyCycle(root,workspace);
  assert.equal(status.modelEnabled,false);
  assert.equal(status.externalAuthorized,false);
  assert.equal(status.productionAuthorized,false);
 }finally{db.close();}
 assert.deepEqual(tasks.map(x=>x.department),['B','C']);
});

