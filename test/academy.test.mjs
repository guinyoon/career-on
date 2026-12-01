import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {allCriteria} from '../test-support/queue-fixture.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'academy-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const manager=p('manager',['people:manage','people:assess']),assessor=p('assessor',['people:assess']),approver=p('approver',['people:activate']),worker=p('worker',['runtime:worker']),other=p('other',['people:assess'],'B'),reader=p('reader',['work:read']);
 const people=new People(store),a=new Academy(store),e=people.register(manager,{roleSlot:'H-R002',principalId:worker.id});
 a.enroll(manager,e.id);return {store,people,a,e,manager,assessor,approver,worker,other,reader};
}
const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
const review=(r,patch={})=>({digest:r.digest,rubric,mandatory,evidence:'Synthetic exercise review only',...patch});
test('academy stage sequence and independent evidence gate preserve qualification and activation separation',t=>{
 const f=fixture(t);
 assert.equal(f.a.packet(f.worker).nextStage,1);
 assert.throws(()=>f.people.assess(f.assessor,f.e.id,{criteria:allCriteria,evidence:'Synthetic'}),{status:409});
 assert.throws(()=>f.a.submit(f.worker,{stage:2,body:'Skipped'}),{status:409});
 for(let stage=1;stage<=7;stage++){
  const p=f.a.packet(f.worker);assert.equal(p.nextStage,stage);if(stage===6)assert.ok(p.exercise);
  const r=f.a.submit(f.worker,{stage,body:'Synthetic submission '+stage});
  assert.equal(f.a.pending(f.assessor).length,1);assert.equal(f.a.pending(f.other).length,0);
  assert.equal(f.a.pending(f.manager).length,0);
  assert.throws(()=>f.a.submit(f.worker,{stage,body:'duplicate'}),{status:409});
  assert.throws(()=>f.a.review(f.manager,r.id,review(r)),{status:403});
  assert.throws(()=>f.a.review(f.other,r.id,review(r)),{status:404});
  assert.equal(f.a.review(f.assessor,r.id,review(r)).decision,'PASS');
 }
 assert.equal(f.a.packet(f.worker).complete,true);assert.equal(f.a.report(f.reader)[0].actualRank,null);
 f.people.assess(f.assessor,f.e.id,{criteria:allCriteria,evidence:'Synthetic assessment'});
 assert.equal(f.people.activate(f.approver,f.e.id).state,'active');
 assert.throws(()=>f.a.packet(f.worker),{status:403});
});
test('academy mandatory failure overrides perfect score and missing evidence has no score; retry bounded',t=>{
 const f=fixture(t);
 let r=f.a.submit(f.worker,{stage:1,body:'one'});
 assert.deepEqual(f.a.review(f.assessor,r.id,review(r,{mandatory:{...mandatory,security:'FAIL'}})).decision,'FAIL');
 assert.throws(()=>f.a.submit(f.worker,{stage:1,body:'one'}),{status:409});
 r=f.a.submit(f.worker,{stage:1,body:'two'});
 const unknown=f.a.review(f.assessor,r.id,review(r,{rubric:{...rubric,accuracy:null}}));
 assert.equal(unknown.score,null);assert.equal(unknown.decision,'UNVERIFIED');
 r=f.a.submit(f.worker,{stage:1,body:'three'});
 const low=f.a.review(f.assessor,r.id,review(r,{rubric:{...rubric,accuracy:0}}));assert.equal(low.score,70);assert.equal(low.decision,'FAIL');
 assert.throws(()=>f.a.submit(f.worker,{stage:1,body:'four'}),{status:409});
 assert.equal(f.a.packet(f.worker).nextStage,1);
});

test('candidate remediation preserves original review and requires a fresh independent assessor',t=>{
 const f=fixture(t),replacement=f.store.authenticate(f.store.provision({id:'replacement',workspace:'A',scopes:['people:assess']}));
 const r=f.a.submit(f.worker,{stage:1,body:'Synthetic original work'});
 f.a.review(f.assessor,r.id,review(r));
 assert.equal(f.a.remediationPending(replacement).length,0);
 assert.throws(()=>f.a.remediate(replacement,r.id,review(r)),{status:409});
 const original=f.store.db.prepare('SELECT * FROM academy_review WHERE attempt_id=?').get(r.id);
 const later=f.a.submit(f.worker,{stage:2,body:'Synthetic next work'});
 f.store.revoke(f.assessor.id);
 assert.throws(()=>f.a.submit(f.worker,{stage:1,body:'Replacement work'}),{status:409});
 assert.throws(()=>f.a.review(replacement,later.id,review(later)),{status:409});
 assert.equal(f.a.remediationPending(replacement).length,1);
 assert.equal(f.a.remediationPending(f.other).length,0);
 assert.equal(f.a.remediationPending(f.manager).length,0);
 assert.throws(()=>f.a.remediate(f.worker,r.id,review(r)),{status:403});
 assert.throws(()=>f.a.remediate(f.manager,r.id,review(r)),{status:403});
 assert.throws(()=>f.a.remediate(f.other,r.id,review(r)),{status:404});
 assert.throws(()=>f.a.remediate(replacement,r.id,review(r,{digest:'0'.repeat(64)})),{status:409});
 assert.equal(f.a.remediate(replacement,r.id,review(r)).decision,'PASS');
 assert.deepEqual(f.store.db.prepare('SELECT * FROM academy_review WHERE attempt_id=?').get(r.id),original);
 assert.equal(f.a.packet(f.worker).nextStage,2);
 assert.equal(f.a.remediationPending(replacement).length,0);
 assert.throws(()=>f.a.remediate(replacement,r.id,review(r)),{status:409});
 assert.equal(f.a.review(replacement,later.id,review(later)).decision,'PASS');
 assert.equal(f.a.packet(f.worker).nextStage,3);
 assert.throws(()=>f.people.assess(replacement,f.e.id,{criteria:allCriteria,evidence:'Synthetic'}),{status:409});
 f.store.revoke(replacement.id);
 assert.equal(f.a.packet(f.worker).nextStage,1);
});
test('negative remediation blocks subsequent replacement and altered content cannot be restored',t=>{
 const f=fixture(t),replacement=f.store.authenticate(f.store.provision({id:'replacement',workspace:'A',scopes:['people:assess']})),third=f.store.authenticate(f.store.provision({id:'third',workspace:'A',scopes:['people:assess']}));
 const r=f.a.submit(f.worker,{stage:1,body:'Synthetic original'});
 f.a.review(f.assessor,r.id,review(r));f.store.revoke(f.assessor.id);
 f.store.db.prepare('UPDATE academy_attempt SET body=? WHERE id=?').run('Tampered',r.id);
 assert.equal(f.a.remediationPending(replacement).length,0);
 assert.throws(()=>f.a.remediate(replacement,r.id,review(r)),{status:409});
 f.store.db.prepare('UPDATE academy_attempt SET body=? WHERE id=?').run('Synthetic original',r.id);
 assert.equal(f.a.remediate(replacement,r.id,review(r,{mandatory:{...mandatory,security:'FAIL'}})).decision,'FAIL');
 assert.equal(f.a.packet(f.worker).nextStage,1);
 assert.equal(f.a.remediationPending(third).length,0);
 assert.throws(()=>f.a.remediate(third,r.id,review(r)),{status:409});
});
