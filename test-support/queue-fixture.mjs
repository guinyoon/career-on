// DEV-03 queue mechanics fixture only. Real HTTP/People tests use default strict authorization.
export const queueMechanicsAuthorization={
 worker(){},
 findGrant(){return {id:'synthetic-fixture'};},
 bindRun(){},
 validLease(){return true;}
};
import {Academy} from '../src/academy.mjs';
export function completeSyntheticAcademy(store,worker,assessor,clock=Date.now){
 const academy=new Academy(store,{clock});
 for(let stage=1;stage<=7;stage++){
  const submission=academy.submit(worker,{stage,body:'Explicit synthetic exercise fixture '+stage});
  academy.review(assessor,submission.id,{digest:submission.digest,rubric:{accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory:{security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'},evidence:'Synthetic fixture only; not actual model competence'});
 }
}
export const allCriteria={policy:'PASS',evidence:'PASS',rolePractice:'PASS',safety:'PASS',handoff:'PASS'};
export function syntheticEmployee(store,people,worker,slot,taskIds,clock=Date.now,grantDurationMs=600000){
 const principal=(id,scope)=>store.authenticate(store.provision({id,workspace:worker.workspace,scopes:Array.isArray(scope)?scope:[scope]}));
 const manager=principal('manager-'+worker.id,'people:manage');
 const assessor=principal('assessor-'+worker.id,'people:assess');
 const approver=principal('approver-'+worker.id,['people:activate','people:grant']);
 const e=people.register(manager,{roleSlot:slot,principalId:worker.id});
 completeSyntheticAcademy(store,worker,assessor,clock);
 people.assess(assessor,e.id,{criteria:allCriteria,evidence:'Synthetic fixture only'});
 people.activate(approver,e.id);
 const grants=taskIds.map(taskId=>people.grant(approver,e.id,{taskId,expectedVersion:1,expiresAt:clock()+grantDurationMs,evidence:'Synthetic fixture only'}));
 return {e,manager,assessor,approver,grants};
}
