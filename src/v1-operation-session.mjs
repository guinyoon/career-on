import {runV1ManagementCycle} from './v1-company-cycle.mjs';
import {prepareAcademyQueue} from './v1-academy-queue.mjs';
import {openV1StagingStore} from './v1-staging.mjs';
import {FIRST_ROLES} from './v1-candidate-enrollment.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const tokenOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function createV1OperationSession(root,{workspace,managementToken,workerTokens=[],candidateRoster=null,clock=Date.now}){
 check(tokenOk(managementToken)&&Array.isArray(workerTokens)&&workerTokens.length<=8&&workerTokens.every(tokenOk)&&new Set([managementToken,...workerTokens]).size===workerTokens.length+1,'invalid operation credentials');
 const s=openV1StagingStore(root);
 try{
  const auth=(token,scope)=>{const p=s.authenticate(token);check(p.workspace===workspace&&p.scopes===JSON.stringify([scope]),'operation scope mismatch');return p;};
  check(auth(managementToken,'management:operate').id==='v1-local-management','management identity mismatch');
  for(const t of workerTokens)auth(t,'runtime:worker');
  if(candidateRoster!==null){
   check(candidateRoster.workspace===workspace&&Array.isArray(candidateRoster.candidates)&&candidateRoster.candidates.length===FIRST_ROLES.length,'invalid candidate roster');
   const seen=new Set();
   for(const c of candidateRoster.candidates){
    const p=auth(c.token,'runtime:worker');
    const e=s.db.prepare('SELECT id,role_slot,principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,c.employeeId);
    check(FIRST_ROLES.includes(c.roleSlot)&&!seen.has(c.roleSlot)&&p.id==='v1-candidate-'+c.roleSlot.toLowerCase()&&p.id===c.principalId&&e?.role_slot===c.roleSlot&&e.principal_id===p.id,'candidate mismatch');
    seen.add(c.roleSlot);
   }
  }
 }finally{s.close();}
 return {configuredWorkers:workerTokens.length,configuredCandidates:candidateRoster?.candidates.length??0,
  run:()=>{
   const result=runV1ManagementCycle(root,{workspace,token:managementToken,workerTokens,clock});
   const education=candidateRoster===null?null:prepareAcademyQueue(root,{workspace,roster:candidateRoster});
   return {...result,education:education===null?null:{ready:education.jobs.length,created:education.created,skipped:education.skipped},modelCalled:false};
  }};
}
