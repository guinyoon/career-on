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
