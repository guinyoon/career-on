import {randomUUID} from 'node:crypto';
import {DomainError} from './store.mjs';
import {baseline,roleSlot,roleSlots} from './roster.mjs';
import {toolAdmission} from './tool-catalog.mjs';
import {academyGate} from './academy-evidence.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';
export {ROLE_CAPACITY,roleSlot} from './roster.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
export class Staff {
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 employeeTaskAction(p,taskId,input){
  p=this.store.require(p,'runtime:worker');
  if(p.scopes!=='["runtime:worker"]')fail(403,'dedicated worker required');
  if(typeof taskId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(taskId))fail(400,'invalid task identifier');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['action','expectedVersion','evidence'].includes(k)))fail(400,'invalid task action');
  const action=input.action,expectedVersion=input.expectedVersion;
  if(!['start','submit'].includes(action))fail(400,'invalid task action');
  if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)fail(400,'expected task version required');
  const evidence=action==='submit'?(typeof input.evidence==='string'&&input.evidence.trim().length>=20&&input.evidence.length<=2000?input.evidence.trim():(()=>{fail(400,'evidence must contain 20-2000 characters');})()):null;
  const now=this.clock();if(!Number.isSafeInteger(now)||now<1)fail(500,'valid action clock required');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const employee=this.db.prepare("SELECT e.* FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id AND pr.active=1 WHERE e.workspace=? AND e.principal_id=? AND e.state='active'").get(p.workspace,p.id);
   if(!employee||requiresRevalidation(this.db,p.workspace,employee.id)||!academyGate(this.db,p.workspace,employee.id))fail(403,'active qualified employee required');
   const row=this.db.prepare('SELECT t.*,p.version AS project_version,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,taskId);
   if(!row)fail(404,'task not found');
   if(row.version!==expectedVersion)fail(409,'task version conflict');
   const data=JSON.parse(row.data),project=JSON.parse(row.project_data);
   if(data.roleSlot!==employee.role_slot)fail(403,'task is outside employee role');
   if(['completed','cancelled'].includes(project.status)||!['intake','active','on_hold'].includes(project.status)||project.status==='on_hold'&&taskId!=='INTAKE-'+row.project_id+'-VERIFY')fail(409,'project is not available for employee work');
   const grant=this.db.prepare("SELECT g.id,g.expires_at FROM task_grant g JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 WHERE g.workspace=? AND g.employee_id=? AND g.task_id=? AND g.task_version=? AND g.project_version=? AND g.revoked_at IS NULL AND g.expires_at>?").get(p.workspace,employee.id,taskId,row.version,row.project_version,now);
   if(!grant)fail(403,'current task-scoped grant required');
   if(action==='start'&&!['open','rework'].includes(row.status))fail(409,'task cannot be started from its current status');
   if(action==='submit'&&row.status!=='in_progress')fail(409,'task must be in progress before submission');
   if(action==='submit'&&this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? LIMIT 1').get(p.workspace,taskId))fail(409,'AI run history requires artifact review');
   const status=action==='start'?'in_progress':'in_review',nextVersion=row.version+1;
   data.status=status;data.blockReason=null;data.review=null;
   if(action==='start'){data.submittedBy=null;data.evidence=null;}
   else{data.submittedBy=p.id;data.evidence=evidence;}
   const at=new Date(now).toISOString();
   const changed=this.db.prepare('UPDATE task SET version=?,data=?,status=?,updated_at=? WHERE workspace=? AND id=? AND version=?').run(nextVersion,JSON.stringify(data),status,at,p.workspace,taskId,row.version);
   if(changed.changes!==1)fail(409,'task version conflict');
   this.db.prepare('INSERT INTO work_history VALUES(?,?,?,?,?,?,?)').run(p.workspace,'task',taskId,nextVersion,p.id,at,JSON.stringify(data));
   this.db.prepare('INSERT INTO work_outbox VALUES(?,?,?,?,?,?,?)').run(randomUUID(),p.workspace,'task.transitioned',taskId,nextVersion,JSON.stringify({actor:p.id,entity:'task',id:taskId,version:nextVersion}),at);
   const rebound=this.db.prepare('UPDATE task_grant SET task_version=? WHERE workspace=? AND id=? AND task_version=? AND project_version=? AND revoked_at IS NULL AND expires_at>?').run(nextVersion,p.workspace,grant.id,row.version,row.project_version,now);
   if(rebound.changes!==1)fail(409,'task grant changed during employee action');
   this.db.prepare('INSERT INTO people_audit(workspace,actor,action,resource,at) VALUES(?,?,?,?,?)').run(p.workspace,p.id,action==='start'?'task_started':'task_submitted',taskId,at);
   this.db.exec('COMMIT');
   return {id:taskId,version:nextVersion,status,updatedAt:at,submitted:action==='submit',independentReviewRequired:action==='submit'};
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 list(p){
  p=this.store.require(p,'work:read');
  const active=new Map(this.store.db.prepare("SELECT e.role_slot,e.id FROM employee e JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace WHERE e.workspace=? AND e.state='active' AND pr.active=1").all(p.workspace).map(e=>[e.role_slot,e.id]));
  return {source:baseline.source,blob:baseline.blob,slots:roleSlots().map(s=>({...s,employeeId:active.get(s.id)??null,qualification:active.has(s.id)?academyGate(this.store.db,p.workspace,active.get(s.id))?'recorded_pass':'education_required':'not_assessed',actualRank:null,toolScopes:[],availability:active.has(s.id)?academyGate(this.store.db,p.workspace,active.get(s.id))&&!requiresRevalidation(this.store.db,p.workspace,active.get(s.id))?'active':'blocked':'inactive'}))};
 }
 roster(p){
  p=this.store.require(p,'work:read');
  return this.store.db.prepare('SELECT e.id,e.role_slot,e.state,e.created_at,s.state AS service_state,s.allowed_tools,pr.active AS principal_active FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(p.workspace).map(e=>{
   const slot=roleSlot(e.role_slot),tools=e.allowed_tools?JSON.parse(e.allowed_tools):[];
   return {employeeId:e.id,roleSlot:e.role_slot,department:slot?.department??null,role:slot?.role??null,alias:slot?.alias??null,state:e.state,serviceState:e.service_state,principalActive:e.principal_active===1,allowedToolCount:tools.length,executionAuthorized:false};
  });
 }
 serviceGrantReadiness(p){
  p=this.store.require(p,'work:read');const now=Date.now();
  const workers=this.store.db.prepare("SELECT e.id,e.role_slot,s.allowed_tools FROM employee e JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id WHERE e.workspace=? AND e.state='service' AND s.state='active' AND pr.active=1 AND pr.scopes='[\"runtime:worker\"]'").all(p.workspace).map(w=>({...w,allowedTools:JSON.parse(w.allowed_tools)}));
  const tasks=this.store.db.prepare('SELECT t.id,t.project_id,t.version,t.status,t.data,p.version AS project_version,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.status NOT IN (\'completed\',\'cancelled\') ORDER BY t.id').all(p.workspace);
  return tasks.map(t=>{
   const data=JSON.parse(t.data),project=JSON.parse(t.project_data),slot=roleSlot(data.roleSlot),worker=workers.find(w=>w.role_slot===slot?.id);
   const plan=this.store.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
   const admission=toolAdmission(this.store.db,p.workspace,t.id,t.version),allowlistMatch=!!(worker&&plan&&worker.allowedTools.includes(plan.tool));
   const activeGrant=!!this.store.db.prepare("SELECT 1 FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id AND sw.state='active' JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id AND pr.active=1 AND pr.scopes='[\"runtime:worker\"]' WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND g.project_version=? AND e.state='service' AND g.revoked_at IS NULL AND g.expires_at>?").get(p.workspace,t.id,t.version,t.project_version,now);
   const blockers=[];
   if(!slot)blockers.push('role_slot_missing');else if(!worker)blockers.push('service_worker_unavailable');
   if(!['open','in_progress','rework'].includes(t.status))blockers.push('task_not_open');
   if(project.kind!=='internal'||project.status!=='active')blockers.push('project_not_internal_active');
   if(!plan)blockers.push('tool_plan_missing');else if(admission!==true)blockers.push('tool_plan_not_independently_approved');
   if(plan&&worker&&!allowlistMatch)blockers.push('tool_not_in_worker_allowlist');
   if(activeGrant)blockers.push('active_grant_exists');
   return {taskId:t.id,taskTitle:data.title??t.id,projectId:t.project_id,roleSlot:slot?.id??null,serviceWorkerId:worker?.id??null,tool:plan?.tool??null,toolPlanConfigured:!!plan,toolPlanApproved:admission===true,allowlistMatch,activeGrant,grantReady:blockers.length===0,executionAuthorized:false,blockers};
  });
 }
 assignmentCandidates(p){
  p=this.store.require(p,'work:read');const now=Date.now();
  return this.store.db.prepare("SELECT t.id,t.project_id,t.version,t.status,t.data,p.version AS project_version,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.status NOT IN ('completed','cancelled') ORDER BY t.id").all(p.workspace).map(t=>{
   const v=JSON.parse(t.data),project=JSON.parse(t.project_data),slot=roleSlot(v.roleSlot);
   const qualifiedCandidates=slot?this.store.db.prepare("SELECT e.id FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id WHERE e.workspace=? AND e.role_slot=? AND e.state='active' AND pr.active=1 ORDER BY e.id").all(p.workspace,slot.id).filter(e=>academyGate(this.store.db,p.workspace,e.id)&&!requiresRevalidation(this.store.db,p.workspace,e.id)).map(e=>e.id):[];
   if(!['open','in_progress','rework'].includes(t.status))return {taskId:t.id,taskTitle:v.title??t.id,department:v.department??null,projectId:t.project_id,taskVersion:t.version,roleSlot:slot?.id??null,alias:slot?.alias??null,employeeId:null,status:'unassigned',candidateEmployeeIds:[],candidateCount:0,reason:'task is not open for assignment',executionAuthorized:false};
   const grants=this.store.db.prepare("SELECT g.employee_id,e.role_slot,e.state,e.id,pr.active AS principal_active,pr.scopes,sw.state AS service_state,sw.allowed_tools FROM task_grant g JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND g.project_version=? AND g.revoked_at IS NULL AND g.expires_at>? AND e.role_slot=? ORDER BY g.expires_at DESC").all(p.workspace,t.id,t.version,t.project_version,now,slot?.id??'');
   const granted=grants.find(g=>{
    if(g.principal_active!==1)return false;
    if(g.state==='service'){
     if(g.service_state!=='active'||g.scopes!=='[\"runtime:worker\"]')return false;
     const plan=this.store.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
     return !!(plan&&JSON.parse(g.allowed_tools??'[]').includes(plan.tool)&&toolAdmission(this.store.db,p.workspace,t.id,t.version)===true&&project.kind==='internal'&&project.status==='active');
    }
    return g.state==='active'&&academyGate(this.store.db,p.workspace,g.id)&&!requiresRevalidation(this.store.db,p.workspace,g.id)&&!['completed','cancelled'].includes(project.status)&&(project.status!=='on_hold'||t.id==='INTAKE-'+t.project_id+'-VERIFY');
   });
   const status=granted?'authorized':qualifiedCandidates.length?'grant_required':'unassigned';
   const reason=granted?'active time-limited task grant':qualifiedCandidates.length?'qualified employee candidate exists; task-scoped grant approval is still required':slot?'no current qualified employee with a valid task grant':'no role slot selected';
   return {taskId:t.id,taskTitle:v.title??t.id,department:v.department??null,projectId:t.project_id,taskVersion:t.version,roleSlot:slot?.id??null,alias:slot?.alias??null,employeeId:granted?.employee_id??null,status,candidateEmployeeIds:qualifiedCandidates,candidateCount:qualifiedCandidates.length,reason,executionAuthorized:false};
  });
 }
}
