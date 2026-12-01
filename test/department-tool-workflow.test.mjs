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
import {Quality} from '../src/quality.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';

test('D-R004 contest audit tool flows through scoped grant, independent approval, worker receipt and artifact capture', t => {
  const root = mkdtempSync(join(tmpdir(),'department-tool-workflow-'));
  const store = new Store(join(root,'db'),{initialize:true});
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
  const principal = (id,scopes) => {
    const token = store.provision({id,workspace:'A',scopes});
    return {token,p:store.authenticate(token)};
  };
  const owner = principal('owner',['work:read','work:write','tool:configure','tool:approve']);
  const approver = principal('tool-approver',['tool:approve']);
  const worker = principal('d-r004-worker',['runtime:worker']);
  const work = new WorkStore(store), people = new People(store), ops = new Ops(store);
  const tools = new LocalTools(store), quality = new Quality(store);
  const project = work.createProject(owner.p,{requestKey:'d-project',project:{
    title:'Synthetic contest eligibility review',kind:'internal',department:'D',status:'active'
  }});
  const task = work.createTask(owner.p,project.id,{requestKey:'d-task',task:{
    title:'Audit synthetic official requirements',department:'D',roleSlot:'D-R004',
    acceptance:'Identify unresolved official evidence and preserve HOLD'
  }});
  syntheticEmployee(store,people,worker.p,'D-R004',[task.id]);
  const incidentInput = {incidents:[{id:'INC-1',dataSensitivity:'PUBLIC',exposure:'NONE',persistence:'NONE',serviceImpact:'NONE',credentialExposure:false,thirdPartyImpact:false,evidencePreserved:true}]};
  assert.throws(()=>tools.configure(owner.p,{taskId:task.id,taskVersion:1,tool:'incident-triage',input:incidentInput}),{status:403});
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM tool_plan').get().n,0);
  const input = {requirements:[
    {id:'AGE',outcome:'UNVERIFIED',officialSource:false,evidenceRef:null},
    {id:'TEAM',outcome:'PASS',officialSource:true,evidenceRef:'OFFICIAL-FAQ-V2'}
  ]};
  const request = {taskId:task.id,taskVersion:1,tool:'contest-requirement-audit',input};
  const plan = tools.configure(owner.p,request);
  assert.equal(plan.approved,false);
  assert.throws(()=>tools.approve(owner.p,{taskId:task.id,taskVersion:1,digest:plan.digest}),{status:403});
  assert.equal(tools.approve(approver.p,{taskId:task.id,taskVersion:1,digest:plan.digest}).approved,true);
  const queued = ops.enqueue(owner.p,{taskId:task.id,expectedVersion:1});
  const claim = ops.claim(worker.p,{toolOnly:true});
  assert.equal(claim.run.id,queued.id);
  assert.equal(tools.execute(worker.p,queued.id,{generation:claim.run.generation}).status,'result_ready');
  const artifact = quality.capture(owner.p,queued.id);
  const body = JSON.parse(artifact.body);
  assert.equal(body.result.status,'HOLD');
  assert.deepEqual(body.result.unresolvedIds,['AGE']);
  assert.equal(body.externalAuthorized,false);
  assert.equal(body.additionalSpendAuthorizedKrw,0);
  assert.equal(work.listTasks(owner.p,project.id)[0].status,'open');
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM artifact_decision').get().n,0);
});
