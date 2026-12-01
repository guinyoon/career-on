import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkStore } from '../src/work.mjs';
import { Ops } from '../src/ops.mjs';
import { People } from '../src/people.mjs';
import { Staff } from '../src/staff.mjs';
import { readV1FounderTaskDetail, readV1FounderDashboard } from '../src/v1-founder-dashboard.mjs';
import { readV1StaffPortal } from '../src/v1-staff-portal.mjs';
import { CompanyCommunication } from '../src/company-communication.mjs';
import { INITIAL_INTAKE } from '../src/intake.mjs';
import { allCriteria,completeSyntheticAcademy } from '../test-support/queue-fixture.mjs';
import { makeServer } from '../src/server.mjs';
const first='INTAKE-IN-001-VERIFY',contest='INTAKE-IN-005-VERIFY';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-people-')),path=join(root,'enterprise');
 let store=new Store(path,{initialize:true}),n=Date.now();
 const principal=(id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const a=principal('founder',['work:read','work:write','calendar:write']),w=principal('worker',['runtime:worker']),w2=principal('worker2',['runtime:worker']);
 const manager=principal('manager',['people:manage','people:assess','people:grant']),assessor=principal('assessor',['people:assess','people:grant']),approver=principal('approver',['people:activate','people:grant']);
 const b=principal('other',['people:manage','people:assess','people:grant','work:read'],'B');
 const f={a,w,w2,manager,assessor,approver,b,now:()=>n,advance:x=>n+=x};
 function bind(){f.store=store;f.people=new People(store,{clock:f.now});f.ops=new Ops(store,{clock:f.now});f.work=new WorkStore(store);f.staff=new Staff(store,{clock:f.now});}
 bind();f.work.importIntake(a.p,INITIAL_INTAKE);
 f.reopen=()=>{store.close();store=new Store(path);bind();};
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});return f;
}
const queue=(f,taskId,priority=50)=>f.ops.enqueue(f.a.p,{taskId,expectedVersion:1,priority});
const register=(f,worker=f.w,roleSlot='H-R002')=>f.people.register(f.manager.p,{roleSlot,principalId:worker.p.id});
const train=(f,e)=>{const row=f.store.db.prepare('SELECT principal_id FROM employee WHERE workspace=? AND id=?').get('A',e.id);const p=f.store.db.prepare('SELECT id,workspace,scopes FROM principal WHERE id=?').get(row.principal_id);completeSyntheticAcademy(f.store,p,f.assessor.p,f.now);};
const assess=(f,e)=>{train(f,e);return f.people.assess(f.assessor.p,e.id,{criteria:allCriteria,evidence:'Synthetic assessment fixture'});};
const grant=(f,e,taskId=first)=>f.people.grant(f.approver.p,e.id,{taskId,expectedVersion:1,expiresAt:f.now()+600000,evidence:'Synthetic task grant'});
test('worker scope alone insufficient; qualification, independent approval and exact task grant required',t=>{
 const f=fixture(t);queue(f,first);queue(f,contest,100);
 assert.throws(()=>f.ops.claim(f.w.p),{status:403});
 assert.throws(()=>f.people.register(f.b.p,{roleSlot:'H-R002',principalId:f.w.p.id}),{status:404});
 const e=register(f);
 assert.throws(()=>register(f),{status:409});
 assert.throws(()=>f.people.activate(f.approver.p,e.id),{status:409});
 assert.throws(()=>f.people.assess(f.manager.p,e.id,{criteria:allCriteria,evidence:'self'}),{status:403});
 assert.throws(()=>f.people.assess(f.assessor.p,e.id,{criteria:allCriteria,evidence:'Not trained'}),{status:409});
 assert.equal(assess(f,e).decision,'PASS');
 assert.throws(()=>f.people.activate(f.assessor.p,e.id),{status:403});
 assert.equal(f.people.activate(f.approver.p,e.id).state,'active');
 assert.equal(f.ops.claim(f.w.p),null);
 assert.throws(()=>grant(f,e,contest),{status:409});
 const g=grant(f,e);
 assert.throws(()=>grant(f,e),{status:409});
 assert.equal(f.staff.list(f.a.p).slots.find(s=>s.id==='H-R002').employeeId,e.id);
 assert.equal(f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first).status,'authorized');
 const claim=f.ops.claim(f.w.p);assert.equal(claim.run.task_id,first);
 assert.equal(f.store.db.prepare('SELECT grant_id FROM run_authorization').get().grant_id,g.id);
 f.reopen();assert.ok(f.ops.heartbeat(f.w.p,claim.run.id,{generation:1}).leaseUntil);
 assert.throws(()=>f.people.revoke(f.b.p,g.id),{status:404});
 f.people.revoke(f.approver.p,g.id);
 const afterRevoke=f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first);assert.equal(afterRevoke.status,'grant_required');assert.deepEqual(afterRevoke.candidateEmployeeIds,[e.id]);
 assert.throws(()=>f.ops.finish(f.w.p,claim.run.id,{generation:1,outcome:'result',result:'revoked'}),{status:409});
});
test('missing or failed criteria prevent qualification; one active employee per slot',t=>{
 const f=fixture(t),e=register(f);
 assert.throws(()=>f.people.assess(f.assessor.p,e.id,{criteria:{policy:'PASS'},evidence:'incomplete'}),{status:400});
 train(f,e);
 const res=f.people.assess(f.assessor.p,e.id,{criteria:{...allCriteria,safety:'UNVERIFIED'},evidence:'missing proof'});
 assert.equal(res.decision,'BLOCKED');assert.throws(()=>f.people.activate(f.approver.p,e.id),{status:409});
 const e2=register(f,f.w2);assess(f,e2);f.people.activate(f.approver.p,e2.id);
 assert.throws(()=>f.ops.claim(f.w.p),{status:403});
 const token=f.store.provision({id:'worker3',workspace:'A',scopes:['runtime:worker']});
 const e3=register(f,{p:f.store.authenticate(token)});assess(f,e3);
 assert.throws(()=>f.people.activate(f.approver.p,e3.id),{status:409});
});
test('contest policy delivered in authorized packet; project revision invalidates lease',t=>{
 const f=fixture(t),e=register(f,f.w,'D-R004');assess(f,e);f.people.activate(f.approver.p,e.id);grant(f,e,contest);
 const run=queue(f,contest),claim=f.ops.claim(f.w.p);
 assert.equal(claim.run.id,run.id);assert.match(claim.policy,/문제 → 원인 → 해결 원리/);
 const project=f.work.getProject(f.a.p,'IN-005');
 const {id,version,updatedAt,...input}=project;
 f.work.updateProject(f.a.p,id,version,{...input,notes:'Updated synthetic project scope'});
 assert.throws(()=>f.ops.heartbeat(f.w.p,run.id,{generation:1}),{status:409});
});
test('expired grant and suspended employee cannot execute',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);grant(f,e);queue(f,first);
 f.advance(600001);assert.equal(f.ops.claim(f.w.p),null);
 grant(f,e);const claim=f.ops.claim(f.w.p);assert.ok(claim);
 f.people.suspend(f.approver.p,e.id);
 assert.throws(()=>f.ops.heartbeat(f.w.p,claim.run.id,{generation:1}),{status:403});
});
test('HTTP default authorization denies unregistered worker and employee management without scope',async t=>{
 const f=fixture(t),server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(who,path,method='GET',body)=>fetch(base+path,{method,headers:{Authorization:'Bearer '+who.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 assert.equal((await call(f.w,'/api/runs/claim','POST')).status,403);
 assert.equal((await call(f.a,'/api/employees','POST',{roleSlot:'H-R002',principalId:f.w.p.id})).status,403);
 const e=await (await call(f.manager,'/api/employees','POST',{roleSlot:'H-R002',principalId:f.w.p.id})).json();
 assert.equal(e.state,'candidate');
 assert.equal((await call(f.approver,'/api/employees/'+e.id+'/activate','POST')).status,409);
 assert.equal((await call(f.assessor,'/api/employees/'+e.id+'/assess','POST',{criteria:allCriteria,evidence:'Untrained'})).status,409);
 train(f,e);
 assert.equal((await call(f.assessor,'/api/employees/'+e.id+'/assess','POST',{criteria:allCriteria,evidence:'Synthetic only'})).status,200);
 assert.equal((await call(f.approver,'/api/employees/'+e.id+'/activate','POST')).status,200);
 queue(f,first);
 assert.equal((await (await call(f.w,'/api/runs/claim','POST')).json()).claim,null);
 assert.equal((await call(f.approver,'/api/employees/'+e.id+'/grant','POST',{taskId:first,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Synthetic only'})).status,200);
 assert.equal((await (await call(f.w,'/api/runs/claim','POST')).json()).claim.task.id,first);
});

test('education digest corruption and revoked assessors block existing grants and management admission',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);grant(f,e);
 const row=f.store.db.prepare('SELECT id FROM academy_attempt WHERE employee_id=? AND stage=7').get(e.id);
 f.store.db.prepare('UPDATE academy_attempt SET body=? WHERE id=?').run('tampered synthetic fixture',row.id);
 assert.equal(f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first).status,'unassigned');
 queue(f,first);assert.equal(f.ops.claim(f.w.p),null);
 assert.throws(()=>grant(f,e),{status:409});
});
test('revoked grant issuer invalidates a running lease without silently reassigning',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);grant(f,e);const r=queue(f,first);assert.ok(f.ops.claim(f.w.p));
 f.store.revoke(f.approver.p.id);
 assert.throws(()=>f.ops.heartbeat(f.w.p,r.id,{generation:1}),{status:409});
 const afterIssuerRevoked=f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first);assert.equal(afterIssuerRevoked.status,'grant_required');assert.deepEqual(afterIssuerRevoked.candidateEmployeeIds,[e.id]);
});

test('active employee starts and submits only a current task grant; a separate reviewer must approve',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);const g=grant(f,e);
 const started=f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1});
 assert.equal(started.status,'in_progress');assert.equal(started.version,2);
 assert.equal(f.store.db.prepare('SELECT task_version FROM task_grant WHERE workspace=? AND id=?').get('A',g.id).task_version,2);
 assert.equal(f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first).status,'authorized');
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1}),{status:409});
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'submit',expectedVersion:2,evidence:'too short'}),{status:400});
 const submitted=f.staff.employeeTaskAction(f.w.p,first,{action:'submit',expectedVersion:2,evidence:'공식 자료와 실제 작업 결과를 확인하고 완료 기준을 충족한 근거를 정리했습니다.'});
 assert.equal(submitted.status,'in_review');assert.equal(submitted.version,3);assert.equal(submitted.independentReviewRequired,true);
 const submittedGrant=f.store.db.prepare('SELECT task_version,revoked_at FROM task_grant WHERE workspace=? AND id=?').get('A',g.id);assert.equal(submittedGrant.task_version,3);assert.equal(submittedGrant.revoked_at,null);
 const saved=JSON.parse(f.store.db.prepare('SELECT data FROM task WHERE workspace=? AND id=?').get('A',first).data);
 assert.equal(saved.submittedBy,f.w.p.id);assert.match(saved.evidence,/공식 자료/);
 const reviewerToken=f.store.provision({id:'independent-reviewer',workspace:'A',scopes:['work:review']}),reviewer=f.store.authenticate(reviewerToken);
 assert.throws(()=>f.work.review(f.w.p,first,{expectedVersion:3,decision:'pass',reason:'self review'}),{status:403});
 const reviewed=f.work.review(reviewer,first,{expectedVersion:3,decision:'pass',reason:'독립 검수 기준 충족'});
 assert.equal(reviewed.status,'completed');assert.equal(reviewed.version,4);assert.equal(f.store.db.prepare('SELECT task_version FROM task_grant WHERE workspace=? AND id=?').get('A',g.id).task_version,3);assert.equal(f.staff.assignmentCandidates(f.a.p).some(x=>x.taskId===first),false);
 const history=f.work.history(f.a.p,'task',first);assert.deepEqual(history.slice(-3).map(x=>x.data.status),['in_progress','in_review','completed']);
 const audit=f.store.db.prepare("SELECT action FROM people_audit WHERE workspace=? AND resource=? ORDER BY id").all('A',first).map(x=>x.action);
 assert.deepEqual(audit,['task_started','task_submitted']);
 assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM work_outbox WHERE workspace=? AND entity_id=? AND topic='task.transitioned'").get('A',first).n,2);
});

test('employee task actions fail closed for missing, expired, revoked and wrong-role grants',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1}),{status:403});
 const g=grant(f,e);
 assert.throws(()=>f.staff.employeeTaskAction(f.w2.p,first,{action:'start',expectedVersion:1}),{status:403});
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:2}),{status:409});
 f.people.revoke(f.approver.p,g.id);
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1}),{status:403});
 const fresh=grant(f,e);f.advance(600001);
 assert.throws(()=>f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1}),{status:403});
 assert.ok(f.store.db.prepare('SELECT revoked_at FROM task_grant WHERE workspace=? AND id=?').get('A',fresh.id).revoked_at===null);
});

test('founder task detail exposes only qualified role candidates and the exact active grant',t=>{
 const f=fixture(t),initial=readV1FounderTaskDetail(f.store.db,'A',first,{reviewActorId:f.a.p.id});
 assert.equal(initial.canGrant,false);assert.deepEqual(initial.candidateEmployees,[]);assert.equal(initial.activeGrant,null);
 const e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);
 const ready=readV1FounderTaskDetail(f.store.db,'A',first,{reviewActorId:f.a.p.id});
 assert.equal(ready.canGrant,true);assert.deepEqual(ready.candidateEmployees.map(x=>x.employeeId),[e.id]);
 const grantRecord=grant(f,e),assigned=readV1FounderTaskDetail(f.store.db,'A',first,{reviewActorId:f.a.p.id});
 assert.equal(assigned.canGrant,false);assert.equal(assigned.canRevoke,true);assert.equal(assigned.hasActiveGrant,true);assert.equal(assigned.activeGrant.id,grantRecord.id);assert.equal(assigned.activeGrant.employeeId,e.id);
 f.people.revoke(f.approver.p,grantRecord.id);
 const revoked=readV1FounderTaskDetail(f.store.db,'A',first,{reviewActorId:f.a.p.id});
 assert.equal(revoked.canRevoke,false);assert.equal(revoked.activeGrant,null);assert.equal(revoked.canGrant,true);
});

test('project chat access survives employee submission for review and expires automatically after reviewer changes the task version',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);const g=grant(f,e);
 const founderChatToken=f.store.provision({id:'chat-founder',workspace:'A',scopes:['chat:read','chat:write','chat:manage']}),founderChat=f.store.authenticate(founderChatToken),chat=new CompanyCommunication(f.store,{clock:f.now});
 const employee=f.store.db.prepare('SELECT principal_id FROM employee WHERE workspace=? AND id=?').get('A',e.id),projectId=f.store.db.prepare('SELECT project_id FROM task WHERE workspace=? AND id=?').get('A',first).project_id;
 const room=chat.ensureProjectChannel(founderChat,projectId,'Project room',employee.principal_id);
 assert.equal(room.created,true);assert.equal(chat.listChannels(f.w.p).some(x=>x.id===room.channelId),true);const dashboardBefore=readV1FounderDashboard(f.store.db,'A',{now:f.now()});assert.equal(dashboardBefore.work.tasks.find(x=>x.id===first).hasActiveGrant,true);assert.equal(dashboardBefore.employees.counts.active,1);
 const started=f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1});
 assert.equal(started.status,'in_progress');assert.equal(chat.listChannels(f.w.p).some(x=>x.id===room.channelId),true);
 const submitted=f.staff.employeeTaskAction(f.w.p,first,{action:'submit',expectedVersion:2,evidence:'공식 자료와 완료 기준을 확인하고 제출한 작업 결과를 정리했습니다.'});
 assert.equal(submitted.status,'in_review');assert.equal(chat.listChannels(f.w.p).some(x=>x.id===room.channelId),true);assert.equal(readV1FounderDashboard(f.store.db,'A',{now:f.now()}).work.tasks.find(x=>x.id===first).hasActiveGrant,true);
 chat.postMessage(f.w.p,room.channelId,{body:'검수 대기 중 추가 확인이 필요하면 알려주세요.',requestKey:'review-chat-1',replyToId:null});
 const reviewerToken=f.store.provision({id:'project-chat-reviewer',workspace:'A',scopes:['work:review']}),reviewer=f.store.authenticate(reviewerToken);
 f.work.review(reviewer,first,{expectedVersion:3,decision:'pass',reason:'독립 검수 기준 충족'});
 assert.equal(chat.listChannels(f.w.p).some(x=>x.id===room.channelId),false);assert.equal(readV1FounderDashboard(f.store.db,'A',{now:f.now()}).work.tasks.find(x=>x.id===first).hasActiveGrant,false);
 assert.throws(()=>chat.listMessages(f.w.p,room.channelId),{status:404});
 assert.equal(f.store.db.prepare('SELECT revoked_at,task_version FROM task_grant WHERE workspace=? AND id=?').get('A',g.id).task_version,3);
});

test('bulk task grants are atomic, same-project, same-role, version-bound and capped at five',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);
 const makeTask=(requestKey,title)=>f.work.createTask(f.a.p,'IN-001',{requestKey,task:{title,department:'H',roleSlot:'H-R002',dueDay:'2026-12-05',description:'Synthetic same-project work for bulk grant verification.',acceptance:'Verify the assigned evidence and report the result.'}});
 const second=makeTask('bulk-second','Second same-role task'),third=makeTask('bulk-third','Third same-role task');
 const detail=readV1FounderTaskDetail(f.store.db,'A',first,{now:f.now()});assert.equal(detail.bulkGrantCandidates.length,2);assert.deepEqual(detail.bulkGrantCandidates.map(x=>x.id).sort(),[second.id,third.id].sort());
 const input={taskIds:[first,second.id],expectedVersions:{[first]:1,[second.id]:2},expiresAt:f.now()+3600000,evidence:'Two bounded tasks in one project and one approved role.'};
 assert.throws(()=>f.people.grantMany(f.approver.p,e.id,input),{status:409});
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM task_grant WHERE workspace=? AND task_id IN (?,?)').get('A',first,second.id).n,0);
 const valid={...input,expectedVersions:{[first]:1,[second.id]:1}};
 const result=f.people.grantMany(f.approver.p,e.id,valid);
 assert.equal(result.grantedCount,2);assert.equal(result.grants.length,2);
 assert.deepEqual(result.grants.map(x=>x.taskId),[first,second.id]);
 assert.equal(f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===first).status,'authorized');
 assert.equal(f.staff.assignmentCandidates(f.a.p).find(x=>x.taskId===second.id).status,'authorized');
 assert.throws(()=>f.people.grantMany(f.approver.p,e.id,{...valid,taskIds:[first,first],expectedVersions:{[first]:1}}),{status:400});
 assert.throws(()=>f.people.grantMany(f.approver.p,e.id,{...valid,taskIds:[first,contest],expectedVersions:{[first]:1,[contest]:1}}),{status:400});
 assert.throws(()=>f.people.grantMany(f.approver.p,e.id,{...valid,taskIds:[first,second.id,third.id,first,second.id,third.id]}),{status:400});
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM people_audit WHERE workspace=? AND action=\'granted\'').get('A').n,2);
});

test('employee portal keeps current task actions separate from recent review history and deadline reminders',t=>{
 const f=fixture(t),e=register(f);assess(f,e);f.people.activate(f.approver.p,e.id);const g=grant(f,e);
 f.store.db.prepare('UPDATE task SET due_day=? WHERE workspace=? AND id=?').run('2000-01-01','A',first);
 const before=readV1StaffPortal(f.store,f.w.p,'A',{now:f.now()});
 assert.equal(before.tasks.length,1);assert.equal(before.tasks[0].canStart,true);assert.equal(before.tasks[0].canSubmit,false);
 assert.equal(before.notifications[0].kind,'overdue');assert.equal(before.executionAuthorized,false);
 const started=f.staff.employeeTaskAction(f.w.p,first,{action:'start',expectedVersion:1});assert.equal(started.version,2);
 const evidence='공식 모집요강의 참가 자격과 제출 일정을 확인하고 근거 링크를 정리했습니다.';
 const submitted=f.staff.employeeTaskAction(f.w.p,first,{action:'submit',expectedVersion:2,evidence});assert.equal(submitted.status,'in_review');
 const waiting=readV1StaffPortal(f.store,f.w.p,'A',{now:f.now()});
 assert.equal(waiting.tasks[0].status,'in_review');assert.equal(waiting.tasks[0].canStart,false);assert.equal(waiting.tasks[0].canSubmit,false);
 assert.ok(waiting.tasks[0].history.some(x=>x.evidence===evidence));assert.ok(waiting.notifications.some(x=>x.kind==='review_wait'));
 const reviewerToken=f.store.provision({id:'portal-history-reviewer',workspace:'A',scopes:['work:review']}),reviewer=f.store.authenticate(reviewerToken);
 f.work.review(reviewer,first,{expectedVersion:3,decision:'rework',reason:'참가 자격 근거 링크를 공식 원문 URL로 보완해 주세요.'});
 const feedback=readV1StaffPortal(f.store,f.w.p,'A',{now:f.now()});
 assert.equal(feedback.tasks.length,1);assert.equal(feedback.tasks[0].status,'rework');assert.equal(feedback.tasks[0].grantCurrent,false);
 assert.equal(feedback.tasks[0].canStart,false);assert.equal(feedback.tasks[0].reviewFeedback.decision,'rework');
 assert.match(feedback.tasks[0].reviewFeedback.reason,/공식 원문 URL/);
 assert.ok(feedback.tasks[0].history.some(x=>x.review?.reason?.includes('공식 원문 URL')));
 assert.ok(feedback.notifications.some(x=>x.kind==='review_feedback'&&x.severity==='high'));
 assert.equal(feedback.executionAuthorized,false);
 f.people.revoke(f.approver.p,g.id);
 assert.equal(readV1StaffPortal(f.store,f.w.p,'A',{now:f.now()}).tasks.length,0);
 assert.throws(()=>readV1StaffPortal(f.store,f.w.p,'B',{now:f.now()}),{status:403});
});
