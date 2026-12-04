import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {bindPreparationWork} from '../src/preparation-work.mjs';
import {buildProjectProvisionRequest} from '../src/planning-provision.mjs';
import {ProjectProvisionWorker,createApprovedProvisionTaskLoader} from '../src/project-provision-worker.mjs';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';

const fixture=name=>JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/'+name+'.json',import.meta.url)));
const clock=()=>Date.parse('2026-12-04T00:00:00Z');
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'d26-curriculum-')),root=join(dir,'enterprise'),prep=join(dir,'preparation.sqlite');
  let store=new Store(root,{initialize:true}),db=new DatabaseSync(prep),work=new WorkStore(store);
  const token=store.provision({id:'fixture-planning-writer',workspace:'fixture',scopes:['work:read','work:write']});
  let writer=store.authenticate(token);
  const project=work.createProject(writer,{requestKey:'fixture-project-1',project:{title:'합성 개발',kind:'development',department:'C'}});
  let ledger;
  const open=()=>{ledger=createPreparationLedger(db,{workspace:'fixture',clock,
    preparationWork:bindPreparationWork(store,work,'fixture',{principal:writer,projectId:project.id})});};
  open();new OpportunityRevisionStore(db,'fixture',{clock}).ingest({...fixture('opportunity/revision-1'),category:'sw_contest'});
  const request=fixture('prep-request/draft-proposal'),receipt=ledger.accept(request);
  const proposal=ledger.proposal(receipt.body.proposalIds[0],request.userRef,null);
  const decision={schemaVersion:1,proposalId:proposal.proposalId,version:proposal.version,digest:proposal.digest,scope:'development',
    decision:'approve',userRef:request.userRef,idempotencyKey:'curriculum-approval-1'};
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  return {proposal,decision,approve:()=>ledger.decide(decision),tasks:()=>work.listTasks(writer,project.id),
    get db(){return db;},get store(){return store;},get work(){return work;},get writer(){return writer;},
    restart(){db.close();store.close();store=new Store(root);db=new DatabaseSync(prep);work=new WorkStore(store);writer=store.authenticate(token);open();}};
}

test('approval creates exactly one task with verbatim curriculum, unique initial substeps and D26 provision snapshot',t=>{
  const f=setup(t),result=f.approve();assert.equal(result.status,201);
  const task=f.tasks()[0];assert.equal(f.tasks().length,1);assert.equal(result.body.createdTaskIds[0],task.id);
  assert.deepEqual(task.developmentCurriculum,f.proposal.planningKit.curriculum);
  assert.equal(task.curriculumProgress.length,f.proposal.planningKit.curriculum.reduce((sum,stage)=>sum+stage.checklist.length,0));
  assert.ok(task.curriculumProgress.every(check=>check.status==='open'));
  assert.equal(task.planningApproval.curriculumDigest,bodyDigest(task.developmentCurriculum));
  assert.equal(task.planningApproval.proposalDigest,f.proposal.digest);
  const event=buildProjectProvisionRequest({workspace:'fixture',task});assert.deepEqual(event.payload.curriculum,f.proposal.planningKit.curriculum);
  assert.equal(event.payload.consent.policy,'D26');assert.equal(event.payload.decisionId,result.body.decisionId);
  f.restart();assert.equal(f.approve().body.createdTaskIds[0],task.id);assert.equal(f.tasks().length,1);
  assert.deepEqual(f.tasks()[0].developmentCurriculum,f.proposal.planningKit.curriculum);
});

test('task commit followed by receipt failure resumes after restart without duplicate substeps',t=>{
  const f=setup(t);
  f.db.exec("CREATE TRIGGER fail_curriculum_delivery BEFORE UPDATE ON prep_work_delivery BEGIN SELECT RAISE(ABORT,'synthetic receipt failure');END");
  assert.throws(()=>f.approve(),/synthetic receipt failure/);assert.equal(f.tasks().length,1);
  const task=f.tasks()[0];f.restart();f.db.exec('DROP TRIGGER fail_curriculum_delivery');
  assert.equal(f.approve().body.createdTaskIds[0],task.id);assert.equal(f.tasks().length,1);
  assert.deepEqual(f.tasks()[0].curriculumProgress,task.curriculumProgress);
  assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM work_request WHERE operation='task.create'").get().n,1);
});

test('root task insert failure rolls back all checklist data and retry creates the same approved content once',t=>{
  const f=setup(t);
  f.store.db.exec("CREATE TRIGGER fail_curriculum_task BEFORE INSERT ON task BEGIN SELECT RAISE(ABORT,'synthetic task failure');END");
  assert.throws(()=>f.approve(),/synthetic task failure/);assert.equal(f.tasks().length,0);
  f.store.db.exec('DROP TRIGGER fail_curriculum_task');f.approve();assert.equal(f.tasks().length,1);
  assert.deepEqual(f.tasks()[0].developmentCurriculum,f.proposal.planningKit.curriculum);
});

test('ordinary task edits preserve the signed checklist and cannot overwrite read-only approval/substep fields',t=>{
  const f=setup(t);f.approve();const task=f.tasks()[0];
  const input={title:'표시 제목 수정',department:'C',description:task.description,acceptance:task.acceptance};
  const edited=f.work.updateTask(f.writer,task.id,task.version,input);
  assert.deepEqual(edited.developmentCurriculum,task.developmentCurriculum);assert.deepEqual(edited.planningApproval,task.planningApproval);
  assert.throws(()=>f.work.updateTask(f.writer,task.id,edited.version,{...input,developmentCurriculum:[]}),/unknown field/);
  const corrupted=structuredClone(edited);corrupted.developmentCurriculum[0].checklist[0].text='tampered';
  assert.throws(()=>buildProjectProvisionRequest({workspace:'fixture',task:corrupted}),/digest mismatch/);
});

test('F-18 trusted loader matches live approval, delivered work and fixed workspace before staging',async t=>{
 const f=setup(t);f.approve();const task=f.tasks()[0];
 const load=createApprovedProvisionTaskLoader({store:f.store,principal:f.writer,projectId:task.projectId,preparationDb:f.db});
 assert.equal((await load('fixture',task.id)).id,task.id);assert.equal(await load('other',task.id),null);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());let calls=0;
 const worker=new ProjectProvisionWorker(db,{workspace:'fixture',loadApprovedTask:load,simulationEnabled:true,executor:{mode:'synthetic',lookup:async()=>{calls++;return {state:'absent'};},create:async()=>{calls++;throw Error('must not dispatch');}}});
 await worker.enqueue(task.id);
 f.db.prepare("UPDATE prep_decision SET decision='reject' WHERE decision_id=?").run(task.planningApproval.decisionId);
 assert.equal(await load('fixture',task.id),null);assert.equal((await worker.tick()).state,'blocked');assert.equal(calls,0);
});

test('F-18 trusted loader refuses task/proposal tampering, stale opportunity, wrong delivery and revoked principal',async t=>{
 for(const mutate of [
  f=>{const row=f.store.db.prepare('SELECT workspace,id,data FROM task').get(),data=JSON.parse(row.data);data.developmentCurriculum[0].title='tampered';f.store.db.prepare('UPDATE task SET data=? WHERE workspace=? AND id=?').run(JSON.stringify(data),row.workspace,row.id);},
  f=>{const row=f.db.prepare('SELECT workspace,proposal_id,document FROM prep_proposal ORDER BY ordinal LIMIT 1').get(),data=JSON.parse(row.document);data.goal='tampered';f.db.prepare('UPDATE prep_proposal SET document=? WHERE workspace=? AND proposal_id=?').run(JSON.stringify(data),row.workspace,row.proposal_id);},
  f=>new OpportunityRevisionStore(f.db,'fixture',{clock}).ingest({...fixture('opportunity/revision-1'),category:'sw_contest',title:'changed rules'}),
  f=>f.db.exec('UPDATE prep_work_delivery SET task_id=NULL'),
  f=>f.store.revoke(f.writer.id)
 ]){
  const f=setup(t);f.approve();const approved=f.tasks()[0],load=createApprovedProvisionTaskLoader({store:f.store,principal:f.writer,projectId:approved.projectId,preparationDb:f.db});
  assert.ok(await load('fixture',approved.id));mutate(f);assert.equal(await load('fixture',approved.id),null);
 }
});
