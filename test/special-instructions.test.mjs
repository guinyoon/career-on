import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {SpecialInstructions} from '../src/special-instructions.mjs';
import {WorkStore} from '../src/work.mjs';
import {makeServer} from '../src/server.mjs';

const scopes=['work:read','work:write'];
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-special-instruction-'));
 const store=new Store(join(root,'enterprise'),{initialize:true});
 const principal=(id,workspace,grants=scopes)=>{const token=store.provision({id,workspace,scopes:grants});return {token,p:store.authenticate(token)};} ;
 const founder=principal('founder','career',['work:read','work:write','work:review']),reviewer=principal('reviewer','career',['work:review']),readOnly=principal('read-only','career',['work:read']),other=principal('other','other-workspace');
 const service=new SpecialInstructions(store),work=new WorkStore(store);
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return {store,service,work,founder,reviewer,readOnly,other};
}
test('contest link intake creates a durable work order and role-routed task plan',t=>{
 const {store,service,work,founder}=fixture(t);
 const result=service.submit(founder.p,{requestKey:'contest-1',instruction:'이 공모전 참가 자격부터 수상 전략, 발표자료와 영상 제작 계획까지 준비해 줘. https://www.allforyoung.com/posts/90601'});
 assert.equal(result.classification,'contest');
 assert.equal(result.status,'awaiting_official_review');
 assert.match(result.workOrderNo,/^WO-\d{8}-[A-F0-9]{8}$/);
 assert.equal(result.links.length,1);
 assert.equal(result.plan.tasks.length,7);
 assert.deepEqual(result.plan.tasks.map(x=>x.roleSlot),['D-R002','D-R004','D-R005','D-R001','G-R001','B-R006','J-R001']);
 assert.ok(result.plan.tasks.every(x=>x.taskId&&x.assignment.employeeId===null));
 assert.ok(result.plan.tasks.every(x=>x.assignment.executionAuthorized===false&&x.assignment.candidateCount===0&&x.assignment.candidateEmployeeIds.length===0));
 assert.equal(result.modelCalled,false);assert.equal(result.executionAuthorized,false);assert.equal(result.additionalSpendKrw,0);
 const project=work.getProject(founder.p,result.projectId);
 assert.equal(project.kind,'contest');assert.equal(project.status,'intake');
 const tasks=work.listTasks(founder.p,result.projectId),byTaskId=new Map(tasks.map(x=>[x.id,x]));
 assert.equal(tasks.length,7);assert.equal(byTaskId.get(result.plan.tasks[0].taskId).status,'open');assert.ok(result.plan.tasks.slice(1).every(spec=>byTaskId.get(spec.taskId).status==='blocked'&&byTaskId.get(spec.taskId).blockReason));assert.ok(tasks.every(x=>x.dueDay===null));
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 assert.equal(result.plan.tasks[1].dependencyStatus,'waiting');assert.deepEqual(result.plan.tasks[1].prerequisites.map(x=>x.key),['notice']);
 assert.equal(service.history(founder.p,result.id)[0].action,'received');
});
test('dependency reconciliation unlocks only tasks whose predecessors passed independent review',t=>{
 const {service,work,founder,reviewer}=fixture(t);
 const result=service.submit(founder.p,{requestKey:'dependency-chain',instruction:'공모전 준비 https://example.org/contest'});
 const tasks=work.listTasks(founder.p,result.projectId),notice=tasks.find(x=>x.id===result.plan.tasks[0].taskId);
 const started=work.transition(founder.p,notice.id,{expectedVersion:notice.version,status:'in_progress',reason:''});
 const submitted=work.transition(founder.p,notice.id,{expectedVersion:started.version,status:'in_review',evidence:'공식 공고 원문 스냅샷과 확인 시각을 기록함'});
 work.review(reviewer.p,notice.id,{expectedVersion:submitted.version,decision:'pass',reason:'원문 링크와 게시 시각을 확인함'});
 const reconciled=service.reconcile(founder.p,result.id);
 assert.equal(reconciled.reconciliation.status,'released');
 assert.equal(reconciled.reconciliation.releasedTaskIds.length,2);
 const after=work.listTasks(founder.p,result.projectId),afterById=new Map(after.map(x=>[x.id,x]));
 assert.equal(afterById.get(result.plan.tasks[1].taskId).status,'open');assert.equal(afterById.get(result.plan.tasks[2].taskId).status,'open');
 assert.equal(afterById.get(result.plan.tasks[3].taskId).status,'blocked');assert.equal(afterById.get(result.plan.tasks[3].taskId).blockReason.includes('선행 업무 완료 대기'),true);
 assert.equal(reconciled.plan.tasks[1].dependencyStatus,'satisfied');
 const replay=service.reconcile(founder.p,result.id);
 assert.equal(replay.reconciliation.releasedTaskIds.length,0);
 assert.equal(service.history(founder.p,result.id)[0].action,'dependencies_reconciled');
});

test('same request key is idempotent and changed payload conflicts',t=>{
 const {service,work,founder}=fixture(t),input={requestKey:'same-key',instruction:'조사해 줘 https://example.org/brief'};
 const first=service.submit(founder.p,input),replay=service.submit(founder.p,input);
 assert.equal(replay.id,first.id);assert.equal(replay.replayed,true);
 assert.equal(work.listProjects(founder.p).length,1);assert.equal(work.listTasks(founder.p,first.projectId).length,3);
 assert.throws(()=>service.submit(founder.p,{...input,instruction:'다른 지시 https://example.org/brief'}),{status:409});
});
test('duplicate primary link is linked for review without creating duplicate work',t=>{
 const {service,work,founder}=fixture(t),link='https://linkareer.com/activity/12345';
 const first=service.submit(founder.p,{requestKey:'first',instruction:'공모전 분석 '+link});
 const duplicate=service.submit(founder.p,{requestKey:'second',instruction:'같은 공모전 다시 확인 '+link});
 assert.equal(duplicate.status,'duplicate_review');assert.equal(duplicate.projectId,first.projectId);
 assert.ok(duplicate.plan.tasks.every(x=>x.taskId===null&&x.status==='not_created_duplicate_check'));
 assert.equal(work.listProjects(founder.p).length,1);assert.equal(work.listTasks(founder.p,first.projectId).length,7);
});
test('rejects insecure URLs and excessive links',t=>{
 const {service,founder}=fixture(t);
 assert.throws(()=>service.submit(founder.p,{requestKey:'http',instruction:'분석 http://example.org'}),{status:400});
 assert.throws(()=>service.submit(founder.p,{requestKey:'credentials',instruction:'',links:['https://user:pass@example.org/']}),{status:400});
 assert.throws(()=>service.submit(founder.p,{requestKey:'many',instruction:'x',links:Array.from({length:11},(_,i)=>'https://example.org/'+i)}),{status:400});
});
test('workspace isolation and permission checks apply to intake and audit',t=>{
 const {service,founder,readOnly,other}=fixture(t),result=service.submit(founder.p,{requestKey:'private',instruction:'내부 지시'});
 assert.throws(()=>service.inspect(other.p,result.id),{status:404});
 assert.deepEqual(service.list(other.p),[]);
 assert.throws(()=>service.submit(readOnly.p,{requestKey:'denied',instruction:'no'}),{status:403});
});
test('HTTP command desk serves UI and exposes authenticated intake endpoints',async t=>{
 const {store,founder}=fixture(t),server=makeServer(store);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const root='http://127.0.0.1:'+server.address().port;
 const page=await fetch(root+'/command');assert.equal(page.status,200);assert.match(await page.text(),/특별 지시/);
 const call=(path,method='GET',body)=>fetch(root+path,{method,headers:{Authorization:'Bearer '+founder.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const created=await call('/api/special-instructions','POST',{requestKey:'api-1',instruction:'개발 요청'});assert.equal(created.status,201);const instruction=await created.json();
 assert.equal((await call('/api/special-instructions/'+instruction.id+'/reconcile','POST',{})).status,200);
 const list=await call('/api/special-instructions');assert.equal(list.status,200);assert.equal((await list.json()).instructions.length,1);
});

test('ready dependency scanner releases approved predecessors without reopening manual blockers or granting execution',t=>{
 const {store,service,work,founder,reviewer,readOnly,other}=fixture(t);
 const order=service.submit(founder.p,{requestKey:'auto-ready',instruction:'공모전 준비 https://example.org/auto-ready'});
 const [first,second,third]=order.plan.tasks;
 const manual=work.listTasks(founder.p,order.projectId).find(x=>x.id===third.taskId);
 const reopened=work.transition(founder.p,manual.id,{expectedVersion:manual.version,status:'open'});
 work.transition(founder.p,manual.id,{expectedVersion:reopened.version,status:'blocked',reason:'Manual security hold'});
 assert.equal(service.reconcileReady(founder.p).ordersChecked,0);
 assert.throws(()=>service.reconcileReady(readOnly.p),{status:403});
 const started=work.transition(founder.p,first.taskId,{expectedVersion:1,status:'in_progress'});
 const submitted=work.transition(founder.p,first.taskId,{expectedVersion:started.version,status:'in_review',evidence:'공식 공고 원문 스냅샷과 확인 시각을 기록함'});
 assert.equal(service.reconcileReady(founder.p).dependenciesReleased,0);
 work.review(reviewer.p,first.taskId,{expectedVersion:submitted.version,decision:'pass',reason:'공식 원문과 근거 확인'});
 assert.equal(service.reconcileReady(other.p).ordersChecked,0);
 const result=service.reconcileReady(founder.p);assert.equal(result.ordersChecked,1);assert.equal(result.dependenciesReleased,1);
 const byId=new Map(work.listTasks(founder.p,order.projectId).map(x=>[x.id,x]));
 assert.equal(byId.get(second.taskId).status,'open');assert.equal(byId.get(third.taskId).blockReason,'Manual security hold');
 assert.equal(service.reconcileReady(founder.p).ordersChecked,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM task_grant').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
});
