import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {Management} from '../src/management.mjs';
import {Quality} from '../src/quality.mjs';
import {Revalidation} from '../src/revalidation.mjs';
import {Academy,academyGate} from '../src/academy.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-revalidate-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.now(),clock=()=>now;
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner',['work:read','work:write','work:review','people:manage','people:assess']),worker=p('worker',['runtime:worker']),manager=p('manager',['management:operate']),assessor=p('assessor',['people:assess','people:grant']),release=p('release',['people:grant','work:approve']),other=p('other',['people:manage','people:assess','people:grant','work:read'],'B');
 const work=new WorkStore(store),people=new People(store,{clock}),ops=new Ops(store,{clock}),rv=new Revalidation(store,{clock}),m=new Management(store,{clock}),quality=new Quality(store);
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic professional case',kind:'internal',department:'H',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'t',task:{title:'Synthetic design review',department:'H',roleSlot:'H-R002',acceptance:'Synthetic fixture'}});
 const h=syntheticEmployee(store,people,worker,'H-R002',[task.id],clock);
 return {store,clock,advance:ms=>now+=ms,owner,worker,manager,assessor,release,other,work,people,ops,rv,m,quality,project,task,h};
}
const review=(a,patch={})=>({digest:a.digest,rubric,mandatory,evidence:'Synthetic reassessment only',...patch});
test('revalidation invalidates outstanding grants and running leases; independent passing release requires new grants',t=>{
 const f=fixture(t),r=f.ops.enqueue(f.owner,{taskId:f.task.id,expectedVersion:1}),claim=f.ops.claim(f.worker);
 const input={employeeId:f.h.e.id,kind:'tool_change',reason:'Synthetic version change'};
 assert.throws(()=>f.rv.open(f.other,input),{status:404});
 const c=f.rv.open(f.owner,input);
 assert.throws(()=>f.rv.open(f.owner,input),{status:409});
 assert.throws(()=>f.ops.heartbeat(f.worker,r.id,{generation:claim.run.generation}),{status:409});
 const grant={taskId:f.task.id,expectedVersion:1,expiresAt:f.clock()+600000,evidence:'Synthetic'};
 assert.throws(()=>f.people.grant(f.h.approver,f.h.e.id,grant),{status:409});
 assert.equal(f.rv.packet(f.worker).case.contract.id,'H-R002');
 const a=f.rv.submit(f.worker,{caseId:c.id,body:'Synthetic reassessment'});
 assert.equal(f.rv.pending(f.assessor).length,1);assert.equal(f.rv.pending(f.other).length,0);
 assert.throws(()=>f.rv.review(f.owner,a.id,review(a)),{status:403});
 assert.equal(f.rv.review(f.assessor,a.id,review(a)).decision,'PASS');
 assert.throws(()=>f.rv.release(f.assessor,c.id,{attemptId:a.id,digest:a.digest,reason:'self'}),{status:403});
 assert.equal(f.rv.release(f.release,c.id,{attemptId:a.id,digest:a.digest,reason:'Synthetic independent release'}).newTaskGrantsRequired,true);
 assert.equal(f.rv.packet(f.worker).case,null);assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
 assert.throws(()=>f.ops.finish(f.worker,r.id,{generation:claim.run.generation,outcome:'result',result:'stale'}),{status:409});
 assert.ok(f.people.grant(f.h.approver,f.h.e.id,grant).id);
});
test('failed and unknown reassessment cannot restore access; three attempts bounded, management flags case',t=>{
 const f=fixture(t),c=f.rv.open(f.owner,{employeeId:f.h.e.id,kind:'policy_change',reason:'Synthetic'});
 f.m.tick(f.manager);assert.ok(f.m.dashboard(f.owner).issues.some(x=>x.kind==='revalidation_required'));
 for(let i=0;i<3;i++){
  const a=f.rv.submit(f.worker,{caseId:c.id,body:'Synthetic evidence '+i});
  const result=f.rv.review(f.assessor,a.id,review(a,i===0?{mandatory:{...mandatory,security:'FAIL'}}:i===1?{rubric:{...rubric,accuracy:null}}:{rubric:{...rubric,accuracy:0}}));
  assert.notEqual(result.decision,'PASS');assert.throws(()=>f.rv.release(f.release,c.id,{attemptId:a.id,digest:a.digest,reason:'blocked'}),{status:409});
 }
 assert.throws(()=>f.rv.submit(f.worker,{caseId:c.id,body:'fourth'}),{status:409});
 assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
});
test('rework triggers triage, not automatic penalty or revalidation',t=>{
 const f=fixture(t),run=f.ops.enqueue(f.owner,{taskId:f.task.id,expectedVersion:1}),claim=f.ops.claim(f.worker);
 f.ops.finish(f.worker,run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic incomplete evidence'});
 const a=f.quality.capture(f.owner,run.id);
 f.quality.review(f.owner,a.id,{digest:a.digest,checks:{acceptance:'FAIL',evidence:'PASS',safety:'PASS'},reason:'Synthetic'});
 f.quality.decide(f.release,a.id,{digest:a.digest,expectedVersion:1,decision:'rework',reason:'Synthetic'});
 f.m.tick(f.manager);f.advance(300001);f.m.tick(f.manager);
 assert.ok(f.m.dashboard(f.owner).issues.some(x=>x.kind==='learning_triage'));
 const result=f.rv.triage(f.assessor,a.id,{disposition:'tool_issue',reason:'Synthetic tool failure, not employee fault'});
 assert.equal(result.automaticPenalty,false);assert.equal(f.rv.packet(f.worker).case,null);
 f.advance(300001);f.m.tick(f.manager);
 assert.equal(f.m.dashboard(f.owner).issues.some(x=>x.kind==='learning_triage'),false);
});

test('active employee education recovery fences previous grants and requires independent release',t=>{
 const f=fixture(t),academy=new Academy(f.store,{clock:f.clock});
 const separateReviewer=f.store.authenticate(f.store.provision({id:'separate-recovery-reviewer',workspace:'A',scopes:['people:assess']}));
 const original=f.store.db.prepare('SELECT id,digest,stage FROM academy_attempt WHERE workspace=? AND employee_id=? ORDER BY stage').all('A',f.h.e.id);
 const run=f.ops.enqueue(f.owner,{taskId:f.task.id,expectedVersion:1}),claim=f.ops.claim(f.worker);
 f.store.revoke(f.h.assessor.id);
 assert.equal(academyGate(f.store.db,'A',f.h.e.id),false);
 assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
 assert.throws(()=>academy.remediate(f.assessor,original[0].id,review(original[0])),{status:409});
 assert.equal(academy.remediationPending(f.assessor).length,0);
 const c=f.rv.open(f.owner,{employeeId:f.h.e.id,kind:'education_invalidated',reason:'Synthetic invalidated education'});
 assert.throws(()=>academy.remediate(f.owner,original[0].id,review(original[0])),{status:409});
 const a=f.rv.submit(f.worker,{caseId:c.id,body:'Synthetic fresh reassessment'});
 f.rv.review(separateReviewer,a.id,review(a));
 const release={attemptId:a.id,digest:a.digest,reason:'Synthetic independent release'};
 assert.throws(()=>f.rv.release(f.release,c.id,release),{status:409});
 for(const item of original){
  assert.equal(academy.remediationPending(f.assessor)[0].stage,item.stage);
  assert.equal(academy.remediate(f.assessor,item.id,review(item)).decision,'PASS');
 }
 assert.equal(academyGate(f.store.db,'A',f.h.e.id),true);
 assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
 assert.throws(()=>f.rv.release(f.assessor,c.id,release),{status:403});
 assert.equal(f.rv.release(f.release,c.id,release).newTaskGrantsRequired,true);
 assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
 assert.throws(()=>f.ops.heartbeat(f.worker,run.id,{generation:claim.run.generation}),{status:409});
 const g=f.people.grant(f.h.approver,f.h.e.id,{taskId:f.task.id,expectedVersion:1,expiresAt:f.clock()+600000,evidence:'Synthetic new authority'});
 assert.notEqual(g.id,f.h.grants[0].id);
 f.store.revoke(f.assessor.id);
 assert.equal(f.people.findGrant(f.worker,f.task.id,1),null);
});
test('an existing open revalidation can recover newly invalidated education without deadlock',t=>{
 const f=fixture(t),academy=new Academy(f.store,{clock:f.clock});
 const c=f.rv.open(f.owner,{employeeId:f.h.e.id,kind:'tool_change',reason:'Synthetic tool change'});
 f.store.revoke(f.h.assessor.id);
 const rows=f.store.db.prepare('SELECT id,digest FROM academy_attempt WHERE workspace=? AND employee_id=? ORDER BY stage').all('A',f.h.e.id);
 for(const item of rows)academy.remediate(f.assessor,item.id,review(item));
 const a=f.rv.submit(f.worker,{caseId:c.id,body:'Synthetic reassessment'});f.rv.review(f.assessor,a.id,review(a));
 assert.equal(f.rv.release(f.release,c.id,{attemptId:a.id,digest:a.digest,reason:'Synthetic independent release'}).newTaskGrantsRequired,true);
});
