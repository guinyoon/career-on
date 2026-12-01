import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Academy} from '../src/academy.mjs';
import {People} from '../src/people.mjs';
import {roleContract} from '../src/professional.mjs';
import {FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
import {roleSlot} from '../src/roster.mjs';

const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2};
const mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
const principal=(store,id,workspace,scope)=>store.authenticate(store.provision({id,workspace,scopes:[scope]}));

test('eight role candidates progress through common training and unlock role practice without activation or authority',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-academy-department-sim-'));
 const store=new Store(join(parent,'simulation.sqlite'),{initialize:true});
 t.after(()=>{store.close();rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const workspace='department-simulation';
 const academy=new Academy(store),people=new People(store);
 const rows=[];
 for(const slot of FIRST_ROLES){
  const manager=principal(store,'manager-'+slot,workspace,'people:manage');
  const assessor=principal(store,'assessor-'+slot,workspace,'people:assess');
  const worker=principal(store,'worker-'+slot,workspace,'runtime:worker');
  const employee=people.register(manager,{roleSlot:slot,principalId:worker.id});
  academy.enroll(manager,employee.id);
  const contract=roleContract(slot);
  assert.ok(contract&&contract.practiceCandidates.length>0,slot+' must have a role-specific practice manual');
  for(let stage=1;stage<=5;stage++){
   const packet=academy.packet(worker);
   assert.equal(packet.nextStage,stage,slot+' stage '+stage);
   if(stage===3){
    const route=contract.departmentStudy.consultations[0];
    const guide=academy.consultation(worker,route.department);
    assert.equal(guide.suggestedRoute,true);
    assert.equal(guide.toolAuthority,false);
    assert.equal(guide.externalAuthorized,false);
    assert.ok(guide.handoff.requestFields.includes('sourceRefs'));
    assert.ok(guide.handoff.responseFields.includes('limitations'));
    assert.throws(()=>academy.practice(worker,contract.practiceCandidates[0].id),{status:404});
   }
   if(stage===5){
    assert.ok(packet.professionalContract);
    assert.ok(packet.exercise);
    assert.equal(packet.professionalContract.verifiedCompetence,false);
   }
   const submission=academy.submit(worker,{stage,body:'Synthetic academy exercise '+slot+' stage '+stage+'; not real employee evidence.'});
   const review=academy.review(assessor,submission.id,{
    digest:submission.digest,rubric,mandatory,
    evidence:'Synthetic fixture review only; not actual model competence or production work.'
   });
   assert.equal(review.decision,'PASS');
  }
  const after=academy.packet(worker);
  assert.equal(after.nextStage,6);
  assert.equal(after.complete,false);
  assert.equal(after.passed.length,5);
  assert.equal(after.roleSlot,slot);
  const manual=academy.practice(worker,contract.practiceCandidates[0].id);
  assert.equal(manual.toolAuthority,false);
  assert.equal(manual.verifiedPractice,false);
  const state=store.db.prepare('SELECT state FROM employee WHERE workspace=? AND id=?').get(workspace,employee.id);
  assert.equal(state.state,'candidate');
  rows.push({roleSlot:slot,role:roleSlot(slot).role,passedStages:5,nextStage:6,practiceId:manual.id,consultationTarget:contract.departmentStudy.consultations[0].department});
 }
 const counts={
  candidates:store.db.prepare('SELECT count(*) AS n FROM employee WHERE workspace=? AND state=?').get(workspace,'candidate').n,
  active:store.db.prepare('SELECT count(*) AS n FROM employee WHERE workspace=? AND state=?').get(workspace,'active').n,
  taskGrants:store.db.prepare('SELECT count(*) AS n FROM task_grant WHERE workspace=?').get(workspace).n,
  toolPlans:store.db.prepare('SELECT count(*) AS n FROM tool_plan WHERE workspace=?').get(workspace).n,
  runs:store.db.prepare('SELECT count(*) AS n FROM run WHERE workspace=?').get(workspace).n,
  providerReservations:store.db.prepare('SELECT count(*) AS n FROM provider_reservation WHERE workspace=?').get(workspace).n
 };
 assert.deepEqual(counts,{candidates:8,active:0,taskGrants:0,toolPlans:0,runs:0,providerReservations:0});
 assert.equal(rows.length,8);
 assert.ok(new Set(rows.map(x=>x.roleSlot[0])).size===8);
 assert.ok(rows.every(x=>x.nextStage===6&&x.passedStages===5));
 assert.equal(academy.report(principal(store,'reader',workspace,'work:read')).length,8);
});
