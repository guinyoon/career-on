import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { Ops } from '../src/ops.mjs';
import { INITIAL_INTAKE } from '../src/intake.mjs';
import { makeServer } from '../src/server.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { DevelopmentDesk } from '../research/ceo-desk/development-desk.mjs';

const all=['work:read','work:write','work:review','calendar:read','calendar:write'];
const project={title:'Synthetic work',kind:'contest',department:'D',sourceUrl:'https://example.org/work',status:'intake'};
const task={title:'Prepare evidence',department:'D',roleSlot:'D-R004',dueDay:'2026-12-04',acceptance:'Provide evidence'};
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-work-'));
 const store=new Store(join(root,'enterprise'),{initialize:true}),work=new WorkStore(store);
 const make=(id,workspace,scopes)=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const a=make('author','A',all),r=make('reviewer','A',['work:read','work:review']),b=make('other','B',all),c=make('calendar-only','A',['calendar:read']);
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});return {store,work,a,r,b,c};
}
function sample(work,a){
 const p=work.createProject(a.p,{requestKey:'project-one',project});
 const t=work.createTask(a.p,p.id,{requestKey:'task-one',task});
 return {p,t};
}
test('initial intake is atomic and idempotent; all portal dates are tentative',t=>{
 const {store,work,a}=fixture(t);
 assert.deepEqual(work.importIntake(a.p,INITIAL_INTAKE),{alreadyImported:false,projects:10,tasks:10,events:8});
 assert.equal(work.listProjects(a.p).length,10);
 assert.equal(work.getProject(a.p,'IN-003').duplicateCandidate,'IN-005');
 assert.equal(work.getProject(a.p,'IN-003').status,'on_hold');
 assert.equal(work.listTasks(a.p,'IN-003').length,1);
 const task=work.listTasks(a.p,'IN-001')[0];
 work.updateTask(a.p,task.id,1,{title:'Updated',department:'H',acceptance:'Evidence',dueDay:'2026-11-26'});
 assert.deepEqual(work.importIntake(a.p,INITIAL_INTAKE),{alreadyImported:true,projects:0,tasks:0,events:0});
 assert.equal(work.listTasks(a.p,'IN-001')[0].title,'Updated');
 assert.equal(store.list(a.p,'2026-11').filter(x=>x.dateKind==='day').length,2);
 assert.ok(store.list(a.p,'2026-11').every(x=>x.status==='tentative'&&x.sourceType==='portal'));
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM work_outbox').get().n,21);
});
test('failed batch rolls back projects, tasks and receipt',t=>{
 const {store,work,a}=fixture(t);
 const invalid=structuredClone(INITIAL_INTAKE);invalid.items[9].event.start='invalid';invalid.items[9].event.dateKind='day';
 assert.throws(()=>work.importIntake(a.p,invalid));
 assert.equal(work.listProjects(a.p).length,0);
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM intake_receipt').get().n,0);
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM work_outbox').get().n,0);
 assert.equal(work.importIntake(a.p,INITIAL_INTAKE).projects,10);
});
const intakeState=store=>Object.fromEntries(['project','task','calendar','calendar_history','work_history','work_outbox','intake_receipt'].map(n=>[n,store.db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]));
const reorder=v=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).reverse().map(k=>[k,reorder(v[k])])):v;
test('P1-A: same batchId with same payload digest is idempotent regardless of key order',t=>{
 const {store,work,a}=fixture(t);
 work.importIntake(a.p,INITIAL_INTAKE);const before=intakeState(store);
 assert.deepEqual(work.importIntake(a.p,reorder(structuredClone(INITIAL_INTAKE))),{alreadyImported:true,projects:0,tasks:0,events:0});
 assert.deepEqual(intakeState(store),before);
});
test('P1-A: same batchId with a different payload is a 409 conflict with zero data change',t=>{
 const {store,work,a}=fixture(t);
 work.importIntake(a.p,INITIAL_INTAKE);const before=intakeState(store);
 const corrected=structuredClone(INITIAL_INTAKE);corrected.items[0].project.title='Corrected title';
 assert.throws(()=>work.importIntake(a.p,corrected),e=>e.status===409&&/different payload/.test(e.message));
 const added=structuredClone(INITIAL_INTAKE);added.items.push({...structuredClone(added.items[0]),id:'IN-EXTRA'});
 assert.throws(()=>work.importIntake(a.p,added),e=>e.status===409);
 assert.deepEqual(intakeState(store),before);
 assert.equal(work.getProject(a.p,'IN-001').title,INITIAL_INTAKE.items[0].project.title);
});
test('P1-A: receipt stores the canonical SHA-256 payload digest',t=>{
 const {store,work,a}=fixture(t);
 work.importIntake(a.p,INITIAL_INTAKE);
 const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
 const row=store.db.prepare('SELECT payload_digest FROM intake_receipt_digest WHERE workspace=? AND batch_id=?').get('A',INITIAL_INTAKE.id);
 assert.equal(row.payload_digest,createHash('sha256').update(canonical(INITIAL_INTAKE)).digest('hex'));
});
test('P1-A: legacy receipt without a digest fails closed as 409 instead of silently succeeding',t=>{
 const {store,work,a}=fixture(t);
 const batch={id:'LEGACY-BATCH',items:[{id:'LEGACY-P',project:{...project,sourceUrl:'https://example.org/legacy'},task:{title:'Verify',department:'D',acceptance:'Evidence'}}]};
 store.db.prepare('INSERT INTO intake_receipt VALUES(?,?,?)').run('A','LEGACY-BATCH','2026-11-01T00:00:00.000Z');
 const before=intakeState(store);
 assert.throws(()=>work.importIntake(a.p,batch),e=>e.status===409&&/no payload digest/.test(e.message));
 assert.deepEqual(intakeState(store),before);
});

test('three-service rehearsal preserves one contest, a read-only date and a review-required handoff',t=>{
 const {store,work,a,b,c}=fixture(t);
 const projectId='CONTEST-FIXTURE';
 const sourceUrl='https://example.invalid/organizer/notice';
 const batch={
  id:'ISEOL-FIXTURE-1',
  items:[{
   id:projectId,
   project:{title:'합성 공모전',kind:'contest',department:'D',sourceUrl,status:'intake'},
   task:{title:'공식 공고 조건 검토',department:'D',roleSlot:'D-R004',acceptance:'원문 근거 확인'},
   event:{title:'합성 접수 마감',kind:'application_deadline',dateKind:'day',start:'2026-12-12',
    sourceType:'portal',sourceUrl:'https://example.invalid/listings/one',status:'tentative'}
  }]
 };
 assert.deepEqual(work.importIntake(a.p,batch),{alreadyImported:false,projects:1,tasks:1,events:1});
 assert.deepEqual(work.importIntake(a.p,batch),{alreadyImported:true,projects:0,tasks:0,events:0});
 assert.equal(work.getProject(a.p,projectId).sourceUrl,sourceUrl);
 assert.equal(work.listTasks(a.p,projectId).length,1);

 const [event]=store.list(c.p,'2026-12');
 assert.equal(event.projectId,projectId);
 assert.equal(event.dateKind,'day');
 assert.equal(event.start,'2026-12-12');
 assert.equal(event.status,'tentative');
 assert.equal(store.list(c.p,'2026-12').length,1);
 assert.deepEqual(store.list(b.p,'2026-12'),[]);
 assert.throws(()=>store.create(c.p,batch.items[0].event),{status:403});
 assert.throws(()=>work.getProject(c.p,projectId),{status:403});

 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const desk=new DevelopmentDesk(db);
 const baseCommit='a'.repeat(40),scope=['src/fixture.mjs'];
 const {id}=desk.plan({title:'합성 시제품',problem:'Project '+projectId,baseCommit,scope,acceptance:['테스트 통과']});
 const packet=desk.handoff(id);
 assert.equal(packet.mode,'manual_handoff');
 assert.equal(packet.executionAuthorized,false);
 assert.deepEqual(packet.spec.scope,scope);
 const result={id,attempt:packet.attempt,baseCommit,changedPaths:['outside.mjs'],summary:'합성 결과',
  claims:[{kind:'observation',claim:'검수 대기 중'}]};
 assert.throws(()=>desk.receive(id,result),/out-of-scope/);
 const received=desk.receive(id,{...result,changedPaths:scope});
 assert.equal(received.state,'review_required');
 assert.equal(received.productionAuthorized,false);
});
test('idempotent creation and distinct source guard',t=>{
 const {work,a}=fixture(t),{p,t:taskRecord}=sample(work,a);
 assert.equal(work.createProject(a.p,{requestKey:'project-one',project}).id,p.id);
 assert.throws(()=>work.createProject(a.p,{requestKey:'project-one',project:{...project,title:'Different'}}),{status:409});
 assert.throws(()=>work.createProject(a.p,{requestKey:'project-two',project}),{status:409});
 assert.equal(work.createTask(a.p,p.id,{requestKey:'task-one',task}).id,taskRecord.id);
 assert.equal(work.listTasks(a.p,p.id).length,1);
 assert.throws(()=>work.createTask(a.p,p.id,{requestKey:'invalid-role',task:{...task,roleSlot:'D-R999'}}),{status:400});
});
test('cross-workspace task, history and calendar linkage are denied',t=>{
 const {store,work,a,b,r}=fixture(t),{p,t:taskRecord}=sample(work,a);
 assert.throws(()=>work.getProject(b.p,p.id),{status:404});
 assert.throws(()=>work.listTasks(b.p,p.id),{status:404});
 assert.throws(()=>work.history(b.p,'task',taskRecord.id),{status:404});
 assert.throws(()=>work.createTask(r.p,p.id,{requestKey:'reviewer-write',task}),{status:403});
 assert.throws(()=>store.create(b.p,{projectId:p.id,title:'Cross workspace',kind:'internal_deadline',dateKind:'day',start:'2026-12-01',sourceType:'internal',status:'confirmed'}),{status:404});
});
test('task calendar projection updates in place and stops on completion',t=>{
 const {work,a,r}=fixture(t),{p,t:taskRecord}=sample(work,a);
 assert.equal(work.deadlines(a.p,'2026-12')[0].id,taskRecord.id);
 const changed=work.updateTask(a.p,taskRecord.id,1,{...task,dueDay:'2027-01-05'});
 assert.equal(work.deadlines(a.p,'2026-12').length,0);
 assert.equal(work.deadlines(a.p,'2027-01')[0].start,'2027-01-05');
 assert.throws(()=>work.updateTask(a.p,taskRecord.id,1,task),{status:409});
 const started=work.transition(a.p,taskRecord.id,{expectedVersion:changed.version,status:'in_progress'});
 assert.throws(()=>work.transition(a.p,taskRecord.id,{expectedVersion:started.version,status:'completed'}),{status:409});
 const submitted=work.transition(a.p,taskRecord.id,{expectedVersion:started.version,status:'in_review',evidence:'Synthetic evidence'});
 assert.throws(()=>work.review(a.p,taskRecord.id,{expectedVersion:submitted.version,decision:'pass',reason:'Self'}),{status:403});
 assert.throws(()=>work.updateProject(a.p,p.id,1,{...project,status:'completed'}),{status:409});
 const reworked=work.review(r.p,taskRecord.id,{expectedVersion:submitted.version,decision:'rework',reason:'Missing evidence'});
 assert.equal(reworked.status,'rework');
 const restart=work.transition(a.p,taskRecord.id,{expectedVersion:reworked.version,status:'in_progress'});
 const again=work.transition(a.p,taskRecord.id,{expectedVersion:restart.version,status:'in_review',evidence:'Updated synthetic evidence'});
 const done=work.review(r.p,taskRecord.id,{expectedVersion:again.version,decision:'pass',reason:'Independent test'});
 assert.equal(done.status,'completed');assert.equal(work.deadlines(a.p,'2027-01').length,0);
 assert.equal(work.history(a.p,'task',taskRecord.id).length,8);
 assert.equal(work.updateProject(a.p,p.id,1,{...project,status:'completed'}).status,'completed');
});
test('duplicate candidate permits verification but prevents other task starts',t=>{
 const {store,work,a}=fixture(t);work.importIntake(a.p,INITIAL_INTAKE);
 const verification=work.listTasks(a.p,'IN-003')[0];
 assert.equal(work.transition(a.p,verification.id,{expectedVersion:1,status:'in_progress'}).status,'in_progress');
 const preparation=work.createTask(a.p,'IN-003',{requestKey:'duplicate-prep',task});
 assert.throws(()=>work.transition(a.p,preparation.id,{expectedVersion:1,status:'in_progress'}),{status:409});
 assert.throws(()=>store.create(a.p,{projectId:'IN-003',title:'Duplicate deadline',kind:'application_deadline',dateKind:'day',start:'2026-11-27',sourceType:'portal',status:'tentative'}),{status:409});
 const p=work.getProject(a.p,'IN-003');
 const {title,kind,department,sourceUrl,notes}=p;
 assert.throws(()=>work.updateProject(a.p,p.id,1,{title,kind,department,sourceUrl,notes,duplicateCandidate:'IN-005',status:'active'}));
 assert.throws(()=>work.updateProject(a.p,p.id,1,{title,kind,department,sourceUrl,notes,duplicateCandidate:null,status:'active'}));
});
test('HTTP project/task API and scoped task projections',async t=>{
 const {store,work,a,b,c}=fixture(t),{p,t:taskRecord}=sample(work,a);
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const root='http://127.0.0.1:'+server.address().port;
 const call=(who,path,method='GET',body)=>fetch(root+path,{method,headers:{Authorization:'Bearer '+who.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 assert.equal((await call(b,'/api/projects/'+p.id+'/tasks')).status,404);
 assert.equal((await call(c,'/api/projects')).status,403);
 const month='/api/calendar?month=2026-12';
 const events=(await (await call(a,month)).json()).events;
 assert.equal(events[0].origin,'task');assert.equal(events[0].id,taskRecord.id);
 assert.deepEqual((await (await call(c,month)).json()).events,[]);
 const update=await call(a,'/api/tasks/'+taskRecord.id,'PUT',{expectedVersion:1,task:{...task,dueDay:'2027-01-01'}});
 assert.equal(update.status,200);assert.deepEqual((await (await call(a,month)).json()).events,[]);
 assert.equal((await call(a,'/api/projects','POST',{requestKey:'invalid',project:{...project,workspace:'B'}})).status,400);
});

test('scholarship and practice tasks advance through independently reviewed manual gates', t=>{
 const {store,work,a,r,b}=fixture(t);
 const ops=new Ops(store);
 const tracks=[
  ['scholarship',['eligibility','documents','recommendation_and_essay','submission_readiness']],
  ['practice',['practice_plan','practice_attempt','practice_review']],
 ];
 for(const [kind,gates] of tracks){
  const input={...project,kind,status:'active',sourceUrl:null};
  const created=work.createProject(a.p,{requestKey:'track-'+kind,project:input});
  assert.equal(created.kind,kind);
  assert.throws(()=>work.updateProject(a.p,created.id,1,{...input,status:'completed'}),/preparation gates remain/);
  assert.throws(()=>work.createTask(b.p,created.id,{requestKey:'cross-workspace',task}),{status:404});
  for(const gate of gates){
   const params={requestKey:'step-'+gate,task};
   let saved=work.createTask(a.p,created.id,params);
   assert.equal(saved.preparationGate,gate);
   assert.equal(work.createTask(a.p,created.id,params).id,saved.id);
   assert.throws(()=>work.createTask(a.p,created.id,{requestKey:'other-'+gate,task}),/next preparation gate is unavailable/);
   assert.throws(()=>ops.enqueue(a.p,{taskId:saved.id,expectedVersion:saved.version}),/manual work/);
   saved=work.updateTask(a.p,saved.id,saved.version,task);
   assert.equal(saved.preparationGate,gate);
   saved=work.transition(a.p,saved.id,{expectedVersion:saved.version,status:'in_progress'});
   saved=work.transition(a.p,saved.id,{expectedVersion:saved.version,status:'in_review',evidence:'Synthetic gate evidence'});
   assert.throws(()=>work.review(a.p,saved.id,{expectedVersion:saved.version,decision:'pass',reason:'Synthetic review'}),{status:403});
   work.review(r.p,saved.id,{expectedVersion:saved.version,decision:'pass',reason:'Synthetic independent review'});
  }
  assert.equal(work.listTasks(a.p,created.id).length,gates.length);
  assert.equal(ops.listRuns(a.p).length,0);
  assert.throws(()=>work.createTask(a.p,created.id,{requestKey:'extra-'+kind,task}),/next preparation gate is unavailable/);
  assert.equal(work.updateProject(a.p,created.id,1,{...input,status:'completed'}).status,'completed');
 }
});
