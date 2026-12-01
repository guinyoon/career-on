import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Quality} from '../src/quality.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {enrollFirstCandidates,candidateStatus} from '../src/v1-candidate-enrollment.mjs';
import {prepareAcademyQueue} from '../src/v1-academy-queue.mjs';
import {provisionV1Management,runV1ManagementCycle} from '../src/v1-company-cycle.mjs';
import {completeSyntheticAcademy,allCriteria} from '../test-support/queue-fixture.mjs';
test('isolated company rehearsal: eight candidates, 56 synthetic stages, three departments and no real approvals',t=>{
 const parent=mkdtempSync(join(tmpdir(),'guinyoon-company-rehearsal-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 let now=Math.floor(Date.now()/300000)*300000+1000;const clock=()=>now;
 const workspace='synthetic-company';
 let s=openV1StagingStore(root);
 const principal=(id,scopes)=>s.authenticate(s.provision({id,workspace,scopes}));
 const owner=principal('fixture-owner',['work:read','work:write','tool:configure']);
 const assessor=principal('fixture-assessor',['people:assess']);
 const approver=principal('fixture-approver',['people:activate','people:grant']);
 const toolApprover=principal('fixture-tool-approver',['tool:approve']);
 const reviewer=principal('fixture-reviewer',['work:review']);
 const final=principal('fixture-final',['work:approve']);
 const work=new WorkStore(s);
 const specs=[['B-R001','project-schedule',{tasks:[{id:'a',durationMinutes:3,predecessors:[]},{id:'b',durationMinutes:4,predecessors:['a']}]}],['C-R004','sample-summary',{values:[2,4,6]}],['H-R002','sample-summary',{values:[10,20,30]}]];
 const tasks=specs.map(([role,tool,input])=>{
   const p=work.createProject(owner,{requestKey:'project-'+role,project:{title:'Synthetic '+role,kind:'internal',department:role[0],status:'active'}});
   const task=work.createTask(owner,p.id,{requestKey:'task-'+role,task:{title:'Synthetic '+tool,department:role[0],roleSlot:role,acceptance:'Fixture only'}});
   return {role,tool,input,task};
 });
 s.close();
 const roster=enrollFirstCandidates(root,workspace);
 assert.equal(prepareAcademyQueue(root,{workspace,roster}).created,8);
 assert.equal(candidateStatus(root,workspace).active,0);
 const manager=provisionV1Management(root,workspace);
 const workerTokens=roster.candidates.map(c=>c.token);
 const run=()=>runV1ManagementCycle(root,{workspace,token:manager,workerTokens,clock});
 const before=run();assert.equal(before.dispatch.available,0);assert.equal(before.queued,0);
 s=openV1StagingStore(root);const people=new People(s,{clock}),tools=new LocalTools(s,{clock});
 for(const c of roster.candidates){
   const w=s.authenticate(c.token);
   assert.throws(()=>people.activate(approver,c.employeeId),{status:409});
   completeSyntheticAcademy(s,w,assessor,clock);
   people.assess(assessor,c.employeeId,{criteria:allCriteria,evidence:'Explicit synthetic fixture only'});
   people.activate(approver,c.employeeId);
 }
 assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,56);
 for(const {role,tool,input,task} of tasks){
   const c=roster.candidates.find(c=>c.roleSlot===role);
   people.grant(approver,c.employeeId,{taskId:task.id,expectedVersion:1,expiresAt:now+3600000,evidence:'Synthetic fixture only'});
   const plan=tools.configure(owner,{taskId:task.id,taskVersion:1,tool,input});
   tools.approve(toolApprover,{taskId:task.id,taskVersion:1,digest:plan.digest});
 }
 s.close();
 let dispatched=0,captured=0;
 for(let i=0;i<5;i++){
   now+=300001;const r=run();dispatched+=r.dispatch.resultReady;captured+=r.pipeline.captured;
   assert.equal(r.modelCalled,false);assert.equal(r.paidBudget,0);assert.equal(r.externalAuthorized,false);
   assert.equal(run().replayed,true);
 }
 // Two pending reviews consume the WIP limit. No self-approval to clear it.
 assert.equal(dispatched,2);assert.equal(captured,2);
 s=openV1StagingStore(root);
 const q=new Quality(s,{clock});
 const art=s.db.prepare('SELECT id,digest,task_version FROM draft_artifact ORDER BY id LIMIT 1').get();
 assert.throws(()=>q.decide(final,art.id,{digest:art.digest,expectedVersion:art.task_version,decision:'accept',reason:'Synthetic'}),{status:409});
 assert.equal(q.review(reviewer,art.id,{digest:art.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic fixture only'}).decision,'PASS');
 q.decide(final,art.id,{digest:art.digest,expectedVersion:art.task_version,decision:'accept',reason:'Synthetic fixture only'});
 s.close();
 for(let i=0;i<2;i++){now+=300001;const r=run();dispatched+=r.dispatch.resultReady;captured+=r.pipeline.captured;assert.equal(r.modelCalled,false);}
 assert.equal(dispatched,3);assert.equal(captured,3);
 s=openV1StagingStore(root);
 for(const [table,n] of [['tool_receipt',3],['draft_artifact',3],['artifact_review',1],['artifact_decision',1],['provider_reservation',0]])assert.equal(s.db.prepare('SELECT count(*) AS n FROM '+table).get().n,n);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM employee WHERE state='active'").get().n,8);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM task WHERE status='open'").get().n,2);
 s.close();
});
