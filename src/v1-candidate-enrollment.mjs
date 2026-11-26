import {openV1StagingStore} from './v1-staging.mjs';
import {People} from './people.mjs';
import {Academy} from './academy.mjs';
import {roleSlot} from './roster.mjs';
export const FIRST_ROLES=Object.freeze(['A-R001','B-R001','C-R004','D-R008','H-R002','J-R001','M-R001','N-R001']);
const registrar='v1-candidate-enrollment';
const must=(x,m)=>{if(!x)throw Error(m);};
function workspaceCheck(s,w){
 must(typeof w==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(w)&&s.db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(w),'existing V1 workspace required');
 must(!s.db.prepare("SELECT 1 FROM project WHERE workspace=? AND json_extract(data,'$.kind') NOT IN ('internal','contest','development') LIMIT 1").get(w),'V1 only');
}
export function enrollFirstCandidates(root,workspace){
 const s=openV1StagingStore(root);
 try{
  workspaceCheck(s,workspace);
  const people=new People(s),academy=new Academy(s);
  return people.tx(()=>{
   must(!s.db.prepare('SELECT 1 FROM principal WHERE id=?').get(registrar),'one-time enrollment already attempted');
   const r=s.authenticate(s.provision({id:registrar,workspace,scopes:['people:manage']}));
   const candidates=FIRST_ROLES.map(role=>{
    must(!s.db.prepare("SELECT 1 FROM employee WHERE workspace=? AND role_slot=? AND state IN ('candidate','qualified','active')").get(workspace,role),'existing candidate or employee');
    const id='v1-candidate-'+role.toLowerCase(),token=s.provision({id,workspace,scopes:['runtime:worker']});
    const e=people.registerInTransaction(r,{roleSlot:role,principalId:id}),packet=academy.packet(s.authenticate(token));
    must(packet.nextStage===1&&packet.passed.length===0,'unexpected education state');
    return {roleSlot:role,employeeId:e.id,principalId:id,token};
   });
   // Registration authority is one-time. No assessor or activation principal created.
   s.revoke(registrar);
   return {workspace,candidates,modelCalled:false,activeEmployeesCreated:0};
  });
 }finally{s.close();}
}
export function candidateStatus(root,workspace){
 const s=openV1StagingStore(root);
 try{
  workspaceCheck(s,workspace);
  const academy=new Academy(s);
  const rows=s.db.prepare('SELECT id,role_slot,state,principal_id FROM employee WHERE workspace=? ORDER BY role_slot,id LIMIT 163').all(workspace);
  const candidates=rows.map(e=>{
   const a=academy.state({workspace},e.id),slot=roleSlot(e.role_slot);
   const pending=s.db.prepare('SELECT count(*) AS n FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND r.attempt_id IS NULL').get(workspace,e.id).n;
   return {employeeId:e.id,roleSlot:e.role_slot,role:slot?.role??null,state:e.state,passed:a.passed,nextStage:a.nextStage,pendingReviews:pending,credentialActive:!!s.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(workspace,e.principal_id)};
  });
  return {workspace,candidates,active:candidates.filter(x=>x.state==='active').length,modelCalled:false,executionAuthorized:false};
 }finally{s.close();}
}
