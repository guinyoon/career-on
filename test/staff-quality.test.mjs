import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { Ops } from '../src/ops.mjs';
import { syntheticEmployee } from '../test-support/queue-fixture.mjs';
import { People } from '../src/people.mjs';
import { Staff,ROLE_CAPACITY } from '../src/staff.mjs';
import { Quality } from '../src/quality.mjs';
import { INITIAL_INTAKE } from '../src/intake.mjs';
import { makeServer } from '../src/server.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-quality-')),path=join(root,'enterprise');
 let store=new Store(path,{initialize:true});
 const provision=(id,workspace,scopes)=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const a=provision('author','A',['work:read','work:write','calendar:write']);
 const w=provision('worker','A',['runtime:worker']);
 const r=provision('reviewer','A',['work:read','work:review','work:approve']);
 const b=provision('other','B',['work:read','work:write','work:review']);
 const f={a,w,r,b};
 function bind(){f.store=store;f.work=new WorkStore(store);f.ops=new Ops(store);f.staff=new Staff(store);f.quality=new Quality(store);}
 bind();f.work.importIntake(a.p,INITIAL_INTAKE);
 f.reopen=()=>{store.close();store=new Store(path);bind();};
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return f;
}
const taskId='INTAKE-IN-001-VERIFY';
const pass={acceptance:'PASS',evidence:'PASS',safety:'PASS'};
function draft(f){
 syntheticEmployee(f.store,new People(f.store),f.w.p,'H-R002',[taskId]);
 const run=f.ops.enqueue(f.a.p,{taskId,expectedVersion:1});
 const claim=f.ops.claim(f.w.p);
 f.ops.finish(f.w.p,run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic evidence only'});
 return f.quality.capture(f.a.p,run.id);
}
test('exact handbook roster, 163 vacant slots and workspace-filtered assignments',t=>{
 const f=fixture(t),roster=f.staff.list(f.a.p);
 assert.equal(roster.slots.length,163);assert.equal(new Set(roster.slots.map(s=>s.id)).size,163);
 for(const [dep,n] of Object.entries(ROLE_CAPACITY))assert.equal(roster.slots.filter(s=>s.department===dep).length,n);
 assert.ok(roster.slots.every(s=>s.employeeId===null&&s.actualRank===null&&s.toolScopes.length===0&&s.availability==='inactive'));
 assert.equal(f.staff.assignmentCandidates(f.a.p).length,10);
 assert.ok(f.staff.assignmentCandidates(f.a.p).every(s=>s.status==='unassigned'));
 assert.equal(f.staff.assignmentCandidates(f.b.p).length,0);
 assert.throws(()=>f.staff.list(f.w.p),{status:403});
});
test('result capture idempotent, immutable digest, separate review, no task approval',t=>{
 const f=fixture(t),a=draft(f);
 assert.equal(f.quality.capture(f.a.p,a.run_id).id,a.id);
 assert.throws(()=>f.quality.get(f.b.p,a.id),{status:404});
 assert.throws(()=>f.quality.capture(f.b.p,a.run_id),{status:404});
 assert.throws(()=>f.quality.review(f.w.p,a.id,{digest:a.digest,checks:pass,reason:'self'}),{status:403});
 assert.throws(()=>f.quality.review(f.a.p,a.id,{digest:a.digest,checks:pass,reason:'no scope'}),{status:403});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:'bad',checks:pass,reason:'wrong version'}),{status:409});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:{evidence:'PASS'},reason:'missing checks'}),{status:400});
 const result=f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'synthetic separate review'});
 assert.equal(result.decision,'PASS');assert.equal(result.externalAuthorized,false);
 assert.equal(f.work.listTasks(f.a.p,'IN-001')[0].status,'open');
 f.reopen();assert.equal(f.quality.get(f.a.p,a.id).review.decision,'PASS');
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'overwrite'}),{status:409});
});
test('unverified mandatory criterion blocks artifact',t=>{
 const f=fixture(t),a=draft(f);
 const result=f.quality.review(f.r.p,a.id,{digest:a.digest,checks:{...pass,evidence:'UNVERIFIED'},reason:'source absent'});
 assert.equal(result.decision,'BLOCKED');assert.equal(result.externalAuthorized,false);
});
test('stale task and revoked reviewer cannot review',t=>{
 const f=fixture(t),a=draft(f);
 f.work.updateTask(f.a.p,taskId,1,{title:'Changed',department:'H',acceptance:'New criteria'});
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'stale'}),{status:409});
 f.store.revoke(f.r.p.id);
 assert.throws(()=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:pass,reason:'revoked'}),{status:403});
});
test('HTTP staff and artifact routes enforce read scopes and workspace',async t=>{
 const f=fixture(t),a=draft(f),server=makeServer(f.store);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(base+path,{headers:{Authorization:'Bearer '+token}});
 assert.equal((await get('/api/staff/slots',f.w.token)).status,403);
 assert.equal((await (await get('/api/staff/slots',f.a.token)).json()).slots.length,163);
 assert.equal((await get('/api/artifacts/'+a.id,f.b.token)).status,404);
 assert.equal((await get('/api/artifacts/'+a.id,f.a.token)).status,200);
});

const approver=(f,id='final-approver',workspace='A')=>f.store.authenticate(f.store.provision({id,workspace,scopes:['work:approve']}));
const finalInput=(a,decision='accept')=>({digest:a.digest,expectedVersion:a.task_version,decision,reason:'Synthetic final decision'});
const reviewDraft=(f,a,criteria=pass)=>f.quality.review(f.r.p,a.id,{digest:a.digest,checks:criteria,reason:'Synthetic review'});
test('separate final approval atomically closes task, is idempotent and never authorizes external effects',t=>{
 const f=fixture(t),a=draft(f),p=approver(f);
 assert.throws(()=>f.quality.decide(p,a.id,finalInput(a)),{status:409});
 reviewDraft(f,a);
 assert.throws(()=>f.quality.decide(f.r.p,a.id,finalInput(a)),{status:403});
 assert.throws(()=>f.quality.decide(approver(f,'other-approver','B'),a.id,finalInput(a)),{status:404});
 assert.throws(()=>f.quality.decide(p,a.id,{...finalInput(a),digest:'wrong'}),{status:409});
 const result=f.quality.decide(p,a.id,finalInput(a));
 assert.deepEqual(result,{id:a.id,decision:'accept',taskVersion:2,externalAuthorized:false});
 assert.equal(f.work.listTasks(f.a.p,'IN-001')[0].status,'completed');
 f.reopen();
 assert.deepEqual(f.quality.decide(p,a.id,finalInput(a)),result);
 assert.throws(()=>f.quality.decide(p,a.id,finalInput(a,'rework')),{status:409});
 assert.equal(f.work.history(f.a.p,'task',taskId).length,2);
 assert.equal(f.quality.get(f.a.p,a.id).decision.actor,p.id);
});
test('blocked evidence cannot be accepted; rework creates a new executable task version',t=>{
 const f=fixture(t),a=draft(f),p=approver(f);
 reviewDraft(f,a,{...pass,evidence:'UNVERIFIED'});
 assert.throws(()=>f.quality.decide(p,a.id,finalInput(a)),{status:409});
 assert.equal(f.quality.decide(p,a.id,finalInput(a,'rework')).taskVersion,2);
 assert.equal(f.work.listTasks(f.a.p,'IN-001')[0].status,'rework');
 assert.equal(f.ops.enqueue(f.a.p,{taskId,expectedVersion:2}).task_version,2);
 assert.equal(f.ops.claim(f.w.p),null);
});
test('project update and revoked reviewer invalidate final approval',t=>{
 const f=fixture(t),a=draft(f),p=approver(f);reviewDraft(f,a);
 f.store.revoke(f.r.p.id);
 assert.throws(()=>f.quality.decide(p,a.id,finalInput(a)),{status:409});
 const {id,version,updatedAt,...data}=f.work.getProject(f.a.p,'IN-001');
 f.work.updateProject(f.a.p,id,version,{...data,notes:'Changed project'});
 assert.throws(()=>f.quality.decide(p,a.id,finalInput(a)),{status:409});
});
test('queued work cannot be completed using legacy manual review',t=>{
 const f=fixture(t);f.ops.enqueue(f.a.p,{taskId,expectedVersion:1});
 const v=f.work.transition(f.a.p,taskId,{expectedVersion:1,status:'in_progress'}).version;
 assert.throws(()=>f.work.transition(f.a.p,taskId,{expectedVersion:v,status:'in_review',evidence:'bypass'}),{status:409});
});
test('project change before artifact capture invalidates historical run',t=>{
 const f=fixture(t);syntheticEmployee(f.store,new People(f.store),f.w.p,'H-R002',[taskId]);
 const run=f.ops.enqueue(f.a.p,{taskId,expectedVersion:1}),claim=f.ops.claim(f.w.p);
 f.ops.finish(f.w.p,run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic output'});
 const {id,version,updatedAt,...data}=f.work.getProject(f.a.p,'IN-001');
 f.work.updateProject(f.a.p,id,version,{...data,notes:'Changed project'});
 assert.throws(()=>f.quality.capture(f.a.p,run.id),{status:409});
});

test('management captures reviewed final decisions as metadata only, with scoped quarantine and no resurrection',async t=>{
 const {Knowledge}=await import('../src/knowledge.mjs'),{Management}=await import('../src/management.mjs'),f=fixture(t),a=draft(f);
 const p=(id,workspace,scopes)=>f.store.authenticate(f.store.provision({id,workspace,scopes}));
 const manager=p('manager-knowledge','A',['management:operate']),reader=p('knowledge-reader','A',['knowledge:read']),curator=p('curator','A',['knowledge:curate']),other=p('knowledge-other','B',['knowledge:read']);
 let now=Date.now();const m=new Management(f.store,{clock:()=>now}),k=new Knowledge(f.store,{clock:()=>now});
 reviewDraft(f,a);assert.equal(m.tick(manager).knowledge.captured,0);
 f.quality.decide(approver(f),a.id,finalInput(a));now+=300001;
 assert.equal(m.tick(manager).knowledge.captured,1);
 const row=k.list(reader,'IN-001')[0];assert.equal(row.artifact_id,a.id);assert.equal(row.digest,a.digest);assert.equal(row.final_outcome,'accept');assert.equal(row.verifiedClaim,false);assert.equal(row.reuseAuthorized,false);assert.ok(!Object.hasOwn(row,'body'));
 assert.throws(()=>k.list(f.a.p,'IN-001'),{status:403});assert.throws(()=>k.list(other,'IN-001'),{status:404});
 assert.throws(()=>k.quarantine(reader,a.id,{reason:'Synthetic correction'}),{status:403});
 assert.equal(k.report(reader).accepted,1);k.quarantine(curator,a.id,{reason:'Synthetic correction'});
 assert.equal(k.list(reader,'IN-001').length,0);now+=300001;assert.equal(m.tick(manager).knowledge.captured,0);
 assert.equal(k.report(reader).quarantined,1);assert.equal(k.report(other).quarantined,0);
});
test('rework is preserved separately; digest mismatch is not indexed',async t=>{
 const {Knowledge,captureKnowledge}=await import('../src/knowledge.mjs'),f=fixture(t),a=draft(f);
 const reader=f.store.authenticate(f.store.provision({id:'knowledge-reader','workspace':'A',scopes:['knowledge:read']}));
 reviewDraft(f,a,{...pass,evidence:'UNVERIFIED'});f.quality.decide(approver(f),a.id,finalInput(a,'rework'));
 f.store.db.prepare('UPDATE draft_artifact SET body=? WHERE workspace=? AND id=?').run('corrupted fixture','A',a.id);
 assert.deepEqual(captureKnowledge(f.store.db,'A',Date.now()),{captured:0,invalid:1});
 f.store.db.prepare('UPDATE draft_artifact SET body=? WHERE workspace=? AND id=?').run(a.body,'A',a.id);
 assert.equal(captureKnowledge(f.store.db,'A',Date.now()).captured,1);
 const k=new Knowledge(f.store);assert.equal(k.report(reader).rework,1);assert.equal(k.report(reader).accepted,0);
});

test('finance observations separate reviewed actuals, estimates and missing data; no payment authority',async t=>{
 const {Finance}=await import('../src/finance.mjs'),f=fixture(t),fin=new Finance(f.store);
 const p=(id,workspace,scopes)=>f.store.authenticate(f.store.provision({id,workspace,scopes}));
 const recorder=p('fin-recorder','A',['finance:record','finance:review']),reviewer=p('fin-reviewer','A',['finance:review']),reader=p('fin-reader','A',['finance:read']),other=p('fin-other','B',['finance:read','finance:record','finance:review']);
 const base={projectId:'IN-001',kind:'inflow',amountKrw:10000,evidenceRef:'synthetic:receipt:1'};
 assert.equal(fin.report(reader).observedNetKrw,null);assert.equal(fin.report(reader).reviewedInflowKrw,null);
 assert.throws(()=>fin.record(reader,base),{status:403});assert.throws(()=>fin.record(other,base),{status:404});
 const entry=fin.record(recorder,base);assert.equal(fin.record(recorder,base).replayed,true);
 assert.throws(()=>fin.record(recorder,{...base,amountKrw:10}),{status:409});
 assert.throws(()=>fin.review(recorder,entry.id,{decision:'PASS',reason:'self'}),{status:403});
 assert.throws(()=>fin.review(other,entry.id,{decision:'PASS',reason:'cross workspace'}),{status:404});
 const review=id=>fin.review(reviewer,id,{decision:'PASS',reason:'Synthetic receipt review only'});
 assert.equal(fin.report(reader).pendingOrBlocked,1);assert.equal(review(entry.id).paymentAuthorized,false);
 assert.equal(fin.report(reader).observedNetKrw,null);
 const out=fin.record(recorder,{...base,kind:'outflow',amountKrw:3000,evidenceRef:'synthetic:receipt:2'});
 const est=fin.record(recorder,{...base,kind:'estimate',amountKrw:9000,evidenceRef:'synthetic:estimate:1'});
 review(out.id);review(est.id);
 const report=fin.report(reader);assert.equal(report.observedNetKrw,7000);assert.equal(report.reviewedEstimateKrw,9000);assert.equal(report.additionalSpendAuthorizedKrw,0);assert.equal(report.ledgerComplete,false);
 assert.equal(fin.report(other).reviewedInflowKrw,null);
});
test('preapproved virtual reward only after independent final acceptance, idempotent and quarantine-aware',async t=>{
 const {Finance}=await import('../src/finance.mjs'),{Management}=await import('../src/management.mjs'),{Knowledge}=await import('../src/knowledge.mjs'),f=fixture(t),fin=new Finance(f.store);
 const p=(id,scopes)=>f.store.authenticate(f.store.provision({id,workspace:'A',scopes}));
 const propose=p('pool-proposer',['reward:propose','reward:approve']),approve=p('pool-approver',['reward:approve']),reader=p('performance-reader',['performance:read']),manager=p('management-fin',['management:operate']),curator=p('knowledge-curator',['knowledge:curate']);
 const project=f.work.createProject(f.a.p,{requestKey:'reward-project',project:{title:'Reward fixture',kind:'internal',department:'H',status:'active'}});
 const task=f.work.createTask(f.a.p,project.id,{requestKey:'reward-task',task:{title:'Reward fixture task',department:'H',roleSlot:'H-R002',acceptance:'Synthetic only'}});
 const h=syntheticEmployee(f.store,new People(f.store),f.w.p,'H-R002',[task.id]);
 const pool={taskId:task.id,taskVersion:1,points:80,reason:'Synthetic single worker allocation'};
 fin.proposePool(propose,pool);assert.throws(()=>fin.approvePool(propose,{taskId:task.id,taskVersion:1}),{status:403});
 fin.approvePool(approve,{taskId:task.id,taskVersion:1});
 const r=f.ops.enqueue(f.a.p,{taskId:task.id,expectedVersion:1});
 assert.throws(()=>fin.approvePool(approve,{taskId:task.id,taskVersion:1}),{status:409});
 const claim=f.ops.claim(f.w.p);
 f.ops.finish(f.w.p,r.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic reward evidence'});
 const a=f.quality.capture(f.a.p,r.id);reviewDraft(f,a);
 let now=Date.now();const m=new Management(f.store,{clock:()=>now});
 assert.equal(m.tick(manager).performance.rewards,0);
 f.quality.decide(approver(f),a.id,finalInput(a));now+=300001;
 assert.equal(m.tick(manager).performance.rewards,1);
 assert.equal(fin.performance(reader).employees.find(e=>e.id===h.e.id).points,80);
 now+=300001;assert.equal(m.tick(manager).performance.rewards,0);
 assert.equal(fin.performance(reader).convertibleToMoney,false);
 new Knowledge(f.store).quarantine(curator,a.id,{reason:'Synthetic correction'});
 assert.equal(fin.performance(reader).employees.find(e=>e.id===h.e.id).points,0);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM reward_event').get().n,1);
});
test('rework opens a learning review case without reward, blame, or automatic promotion',async t=>{
 const {Finance}=await import('../src/finance.mjs'),{Management}=await import('../src/management.mjs'),f=fixture(t),a=draft(f);
 const p=(id,scopes)=>f.store.authenticate(f.store.provision({id,workspace:'A',scopes}));
 const manager=p('management-learning',['management:operate']),reader=p('learning-reader',['performance:read']);
 reviewDraft(f,a,{...pass,evidence:'UNVERIFIED'});f.quality.decide(approver(f),a.id,finalInput(a,'rework'));
 let now=Date.now();const m=new Management(f.store,{clock:()=>now}),fin=new Finance(f.store);
 assert.deepEqual(m.tick(manager).performance,{rewards:0,learningCases:1});
 now+=300001;assert.equal(m.tick(manager).performance.learningCases,0);
 const row=fin.performance(reader).employees[0];assert.equal(row.learning_cases,1);assert.equal(row.points,0);assert.equal(row.performanceScore,null);assert.equal(row.automaticPromotion,false);
});
