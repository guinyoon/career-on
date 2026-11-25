// DEV-03 queue mechanics fixture only. Real HTTP/People tests use default strict authorization.
export const queueMechanicsAuthorization={
 worker(){},
 findGrant(){return {id:'synthetic-fixture'};},
 bindRun(){},
 validLease(){return true;}
};
export const allCriteria={policy:'PASS',evidence:'PASS',rolePractice:'PASS',safety:'PASS',handoff:'PASS'};
export function syntheticEmployee(store,people,worker,slot,taskIds,clock=Date.now){
 const principal=(id,scope)=>store.authenticate(store.provision({id,workspace:worker.workspace,scopes:[scope]}));
 const manager=principal('manager-'+worker.id,'people:manage');
 const assessor=principal('assessor-'+worker.id,'people:assess');
 const approver=principal('approver-'+worker.id,'people:grant');
 const e=people.register(manager,{roleSlot:slot,principalId:worker.id});
 people.assess(assessor,e.id,{criteria:allCriteria,evidence:'Synthetic fixture only'});
 people.activate(approver,e.id);
 const grants=taskIds.map(taskId=>people.grant(approver,e.id,{taskId,expectedVersion:1,expiresAt:clock()+600000,evidence:'Synthetic fixture only'}));
 return {e,manager,assessor,approver,grants};
}
