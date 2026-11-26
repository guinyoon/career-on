import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';import {provisionV1Management,runV1ManagementCycle,readV1CompanyCycle} from '../src/v1-company-cycle.mjs';import {WorkStore} from '../src/work.mjs';import {People} from '../src/people.mjs';import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
test('staging management persists real queue admission, restart replay and issue routing without model or collection',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-cycle-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));initializeV1Staging(root);
 let now=Date.now();const clock=()=>now;
 let s=openV1StagingStore(root),work=new WorkStore(s),owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:read','work:write']})),worker=s.authenticate(s.provision({id:'worker',workspace:'fixture',scopes:['runtime:worker']}));
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Internal fixture',kind:'internal',department:'H',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'t',task:{title:'Fixture task',department:'H',roleSlot:'H-R002',acceptance:'Synthetic only'}});
 syntheticEmployee(s,new People(s,{clock}),worker,'H-R002',[task.id],clock);s.close();
 const token=provisionV1Management(root,'fixture');
 assert.throws(()=>provisionV1Management(root,'fixture'));
 const run=()=>runV1ManagementCycle(root,{workspace:'fixture',token,clock});
 assert.throws(()=>runV1ManagementCycle(root,{workspace:'other',token,clock}));
 assert.equal(run().queued,1);assert.equal(run().replayed,true);now+=300001;assert.equal(run().queued,0);
 const state=readV1CompanyCycle(root,'fixture');assert.equal(state.cycleCount,2);assert.equal(state.runs[0].status,'queued');assert.equal(state.modelEnabled,false);
 s=openV1StagingStore(root);s.revoke('v1-local-management');s.close();assert.throws(run);
});

test('separate approved light worker auto-dispatches once, result captured after restart; no self-review or external model',async t=>{
 const {LocalTools}=await import('../src/local-tools.mjs');
 const parent=mkdtempSync(join(tmpdir(),'v1-dispatch-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));initializeV1Staging(root);
 let now=Date.now();const clock=()=>now;
 let s=openV1StagingStore(root),work=new WorkStore(s);
 const owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:read','work:write','tool:configure']})),approver=s.authenticate(s.provision({id:'approver',workspace:'fixture',scopes:['tool:approve']}));
 const workerToken=s.provision({id:'worker',workspace:'fixture',scopes:['runtime:worker']}),worker=s.authenticate(workerToken);
 const alien=s.provision({id:'alien',workspace:'other',scopes:['runtime:worker']});
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic management fixture',kind:'internal',department:'B',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'t',task:{title:'Synthetic schedule',department:'B',roleSlot:'B-R001',acceptance:'Fixture only'}});
 syntheticEmployee(s,new People(s,{clock}),worker,'B-R001',[task.id],clock);
 const tools=new LocalTools(s,{clock}),plan=tools.configure(owner,{taskId:task.id,taskVersion:1,tool:'project-schedule',input:{tasks:[{id:'a',durationMinutes:3,predecessors:[]},{id:'b',durationMinutes:4,predecessors:['a']}]}});
 tools.approve(approver,{taskId:task.id,taskVersion:1,digest:plan.digest});
 s.close();const token=provisionV1Management(root,'fixture'),run=()=>runV1ManagementCycle(root,{workspace:'fixture',token,workerTokens:[alien,workerToken],clock});
 const result=run();assert.equal(result.dispatch.resultReady,1);assert.equal(result.dispatch.unavailable,1);assert.equal(result.modelCalled,false);assert.equal(run().dispatch.status,'same_cycle');
 now+=300001;assert.equal(run().pipeline.captured,1);
 s=openV1StagingStore(root);assert.equal(s.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);assert.equal(s.db.prepare('SELECT count(*) AS n FROM draft_artifact').get().n,1);assert.equal(s.db.prepare('SELECT count(*) AS n FROM artifact_review').get().n,0);assert.equal(s.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);assert.equal(s.db.prepare('SELECT status FROM task WHERE id=?').get(task.id).status,'open');s.close();
});
