import { randomUUID } from 'node:crypto';
import { DomainError,text } from './store.mjs';
import { roleSlot } from './roster.mjs';
import { V1_CODE_TOOLS,roleMayConfigureTool,toolAdmission } from './tool-catalog.mjs';
import { academyGate,CURRICULUM } from './academy-evidence.mjs';
import { requiresRevalidation } from './revalidation-evidence.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const identifier=v=>{if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(v))fail(400,'invalid identifier');return v;};
const fields=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))fail(400,'invalid fields');};
const criteria=['policy','evidence','rolePractice','safety','handoff'];
const serviceSpec=input=>{fields(input,['roleSlot','principalId','allowedTools']);const slot=roleSlot(input.roleSlot),principalId=identifier(input.principalId);if(!slot)fail(400,'unknown role slot');if(!Array.isArray(input.allowedTools)||input.allowedTools.length<1||input.allowedTools.length>10||new Set(input.allowedTools).size!==input.allowedTools.length||input.allowedTools.some(tool=>!V1_CODE_TOOLS.includes(tool)||!roleMayConfigureTool(tool,{department:slot.department,roleSlot:slot.id})))fail(400,'role-bound deterministic tool allowlist required');return {slot,principalId,allowedTools:[...input.allowedTools]};};
export class People {
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 log(p,action,resource){this.db.prepare('INSERT INTO people_audit(workspace,actor,action,resource,at) VALUES(?,?,?,?,?)').run(p.workspace,p.id,action,resource,new Date(this.clock()).toISOString());}
 row(p,id){const r=this.db.prepare('SELECT * FROM employee WHERE workspace=? AND id=?').get(p.workspace,identifier(id));if(!r)fail(404,'employee not found');return r;}
 list(p){p=this.store.require(p,'work:read');return this.db.prepare("SELECT e.id,e.role_slot,e.state,e.created_at,a.decision,a.at AS assessed_at FROM employee e LEFT JOIN employee_assessment a ON a.workspace=e.workspace AND a.employee_id=e.id WHERE e.workspace=? AND e.state<>'service' ORDER BY e.role_slot,e.id").all(p.workspace);}
 qualificationPending(p){
  p=this.store.require(p,'people:assess');
  return this.db.prepare("SELECT e.id,e.role_slot AS roleSlot FROM employee e JOIN principal w ON w.workspace=e.workspace AND w.id=e.principal_id AND w.active=1 WHERE e.workspace=? AND e.state='candidate' AND e.principal_id<>? AND e.registered_by<>? ORDER BY e.role_slot,e.id").all(p.workspace,p.id,p.id).filter(e=>academyGate(this.db,p.workspace,e.id)&&!requiresRevalidation(this.db,p.workspace,e.id));
 }
 activationPending(p){
  p=this.store.require(p,'people:activate');
  return this.db.prepare("SELECT e.id,e.role_slot AS roleSlot FROM employee e JOIN principal w ON w.workspace=e.workspace AND w.id=e.principal_id AND w.active=1 JOIN employee_assessment a ON a.workspace=e.workspace AND a.employee_id=e.id JOIN principal r ON r.workspace=a.workspace AND r.id=a.assessor AND r.active=1 WHERE e.workspace=? AND e.state='qualified' AND a.decision='PASS' AND e.principal_id<>? AND e.registered_by<>? AND a.assessor<>? AND EXISTS(SELECT 1 FROM json_each(r.scopes) WHERE value='people:assess') AND NOT EXISTS(SELECT 1 FROM employee active WHERE active.workspace=e.workspace AND active.role_slot=e.role_slot AND active.state='active') ORDER BY e.role_slot,e.id").all(p.workspace,p.id,p.id,p.id).filter(e=>academyGate(this.db,p.workspace,e.id)&&!requiresRevalidation(this.db,p.workspace,e.id));
 }
 register(p,input){
  p=this.store.require(p,'people:manage');fields(input,['roleSlot','principalId']);
  const slot=roleSlot(input.roleSlot),principalId=identifier(input.principalId);
  if(!slot)fail(400,'unknown role slot');
  return this.tx(()=>this.registerInTransaction(p,{roleSlot:slot.id,principalId}));
 }
 // Trusted local enrollment transaction only; repeats role and authorization validation.
 registerInTransaction(p,input){
  p=this.store.require(p,'people:manage');fields(input,['roleSlot','principalId']);
  const slot=roleSlot(input.roleSlot),principalId=identifier(input.principalId);
  if(!slot)fail(400,'unknown role slot');
   const worker=this.db.prepare('SELECT * FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,principalId);
   if(!worker)fail(404,'worker not found');
   const scopes=JSON.parse(worker.scopes);
   if(scopes.length!==1||scopes[0]!=='runtime:worker'||p.id===principalId)fail(403,'dedicated worker principal required');
   if(this.db.prepare('SELECT 1 FROM employee WHERE principal_id=?').get(principalId))fail(409,'principal already registered');
   const id='EMP-'+randomUUID();
   this.db.prepare("INSERT INTO employee VALUES(?,?,?,?,'candidate',?,?)").run(p.workspace,id,slot.id,principalId,p.id,new Date(this.clock()).toISOString());
   this.db.prepare('INSERT INTO academy_enrollment VALUES(?,?,?,?,?)').run(p.workspace,id,CURRICULUM,p.id,this.clock());
   this.log(p,'registered',id);return {id,roleSlot:slot.id,state:'candidate'};
 }
 registerServiceWorker(p,input){
  p=this.store.require(p,'people:manage');const spec=serviceSpec(input);
  return this.tx(()=>this.registerServiceWorkerInTransaction(p,spec));
 }
 registerServiceWorkerInTransaction(p,spec){
  p=this.store.require(p,'people:manage');
  const worker=this.db.prepare('SELECT * FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,spec.principalId);
  if(!worker)fail(404,'service principal not found');
  const scopes=JSON.parse(worker.scopes);
  if(scopes.length!==1||scopes[0]!=='runtime:worker'||p.id===spec.principalId)fail(403,'dedicated service worker principal required');
  if(this.db.prepare('SELECT 1 FROM employee WHERE principal_id=?').get(spec.principalId))fail(409,'principal already enrolled');
  const id='SVC-'+randomUUID(),at=new Date(this.clock()).toISOString();
  this.db.prepare("INSERT INTO employee VALUES(?,?,?,?,'service',?,?)").run(p.workspace,id,spec.slot.id,spec.principalId,p.id,at);
  this.db.prepare("INSERT INTO service_worker VALUES(?,?,?,'active',?,?)").run(p.workspace,id,JSON.stringify(spec.allowedTools),p.id,at);
  this.log(p,'service_registered',id);
  return {id,roleSlot:spec.slot.id,state:'service',allowedTools:spec.allowedTools,principalId:spec.principalId,executionAuthorized:false};
 }
 provisionServiceWorker(p,input){
  p=this.store.require(p,'people:manage');const spec=serviceSpec(input);
  return this.tx(()=>{
   const token=this.store.provision({workspace:p.workspace,id:spec.principalId,scopes:['runtime:worker']});
   const service=this.registerServiceWorkerInTransaction(p,spec);
   return {...service,token};
  });
 }
 listServiceWorkers(p){
  p=this.store.require(p,'people:manage');
  return this.db.prepare('SELECT e.id,e.role_slot AS roleSlot,e.principal_id AS principalId,s.allowed_tools AS allowedTools,s.state,s.created_at AS createdAt FROM employee e JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(p.workspace).map(x=>({...x,allowedTools:JSON.parse(x.allowedTools),executionAuthorized:false}));
 }
 grantService(p,id,input){
  p=this.store.require(p,'people:grant');fields(input,['taskId','expectedVersion','expiresAt','evidence']);
  const tid=identifier(input.taskId),v=input.expectedVersion,expires=input.expiresAt,evidence=text(input.evidence,2000,'grant evidence');
  if(!Number.isInteger(v)||v<1||!Number.isSafeInteger(expires)||expires<=this.clock()||expires>this.clock()+86400000)fail(400,'version and expiration within 24 hours required');
  return this.tx(()=>{
   const e=this.row(p,id),s=this.db.prepare("SELECT * FROM service_worker WHERE workspace=? AND employee_id=? AND state='active'").get(p.workspace,id);
   if(e.state!=='service'||!s||e.principal_id===p.id)fail(403,'active service worker required');
   const t=this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,tid);
   if(!t)fail(404,'task not found');
   const task=JSON.parse(t.data),project=JSON.parse(t.pd),allowed=JSON.parse(s.allowed_tools);
   if(t.version!==v||task.roleSlot!==e.role_slot||!['open','in_progress','rework'].includes(t.status)||project.kind!=='internal'||project.status!=='active')fail(409,'task version, service role or internal project mismatch');
   if(toolAdmission(this.db,p.workspace,tid,v)!==true)fail(409,'independently approved current deterministic tool plan required');
   const plan=this.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,tid,v);
   if(!plan||!allowed.includes(plan.tool))fail(403,'tool is outside service worker allowlist');
   if(this.db.prepare('SELECT 1 FROM task_grant WHERE workspace=? AND employee_id=? AND task_id=? AND task_version=? AND project_version=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,id,tid,v,t.pv,this.clock()))fail(409,'active service grant already exists');
   const gid='GRANT-'+randomUUID();
   this.db.prepare('INSERT INTO task_grant VALUES(?,?,?,?,?,?,?,?,NULL,?)').run(p.workspace,gid,id,tid,v,t.pv,p.id,expires,evidence);
   this.log(p,'service_granted',gid);
   return {id:gid,serviceWorkerId:id,taskId:tid,taskVersion:v,projectVersion:t.pv,expiresAt:expires,tool:plan.tool};
  });
 }
 assess(p,id,input){
  p=this.store.require(p,'people:assess');fields(input,['criteria','evidence']);
  const c=input.criteria;
  if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==criteria.length||criteria.some(k=>!['PASS','FAIL','UNVERIFIED'].includes(c[k])))fail(400,'all criteria required');
  const evidence=text(input.evidence,4000,'assessment evidence');
  return this.tx(()=>{
   const e=this.row(p,id);
   if(e.principal_id===p.id||e.registered_by===p.id)fail(403,'independent assessor required');
   if(e.state!=='candidate')fail(409,'not a candidate');
   if(!academyGate(this.db,p.workspace,id)||requiresRevalidation(this.db,p.workspace,id)||!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,e.principal_id))fail(409,'current academy and candidate identity required');
   const decision=criteria.every(k=>c[k]==='PASS')?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO employee_assessment VALUES(?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,JSON.stringify(c),evidence,new Date(this.clock()).toISOString());
   this.db.prepare('UPDATE employee SET state=? WHERE workspace=? AND id=?').run(decision==='PASS'?'qualified':'blocked',p.workspace,id);
   this.log(p,'assessed',id);return {id,decision};
  });
 }
 activate(p,id){
  p=this.store.require(p,'people:activate');
  return this.tx(()=>{
   const e=this.row(p,id),a=this.db.prepare('SELECT * FROM employee_assessment WHERE workspace=? AND employee_id=?').get(p.workspace,id);
   if(e.state!=='qualified'||a?.decision!=='PASS'||!academyGate(this.db,p.workspace,id)||requiresRevalidation(this.db,p.workspace,id)||!this.db.prepare("SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1 AND EXISTS(SELECT 1 FROM json_each(scopes) WHERE value='people:assess')").get(p.workspace,a.assessor)||!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,e.principal_id))fail(409,'current qualification required');
   if([e.principal_id,e.registered_by,a.assessor].includes(p.id))fail(403,'independent approver required');
   if(this.db.prepare("SELECT 1 FROM employee WHERE workspace=? AND role_slot=? AND state='active'").get(p.workspace,e.role_slot))fail(409,'slot occupied');
   this.db.prepare("UPDATE employee SET state='active' WHERE workspace=? AND id=?").run(p.workspace,id);
   this.log(p,'activated',id);return {id,state:'active'};
  });
 }
 grant(p,id,input){
  p=this.store.require(p,'people:grant');fields(input,['taskId','expectedVersion','expiresAt','evidence']);
  const tid=identifier(input.taskId),v=input.expectedVersion,expires=input.expiresAt,evidence=text(input.evidence,2000,'grant evidence');
  if(!Number.isInteger(v)||v<1||!Number.isSafeInteger(expires)||expires<=this.clock()||expires>this.clock()+86400000)fail(400,'version and expiration within 24 hours required');
  return this.tx(()=>{
   const e=this.row(p,id);
   if(e.state!=='active'||e.principal_id===p.id)fail(403,'active independent employee required');
   if(requiresRevalidation(this.db,p.workspace,id)||!academyGate(this.db,p.workspace,id))fail(409,'employee education or revalidation required');
   const t=this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,tid);
   if(!t)fail(404,'task not found');
   if(t.version!==v||JSON.parse(t.data).roleSlot!==e.role_slot||!['open','in_progress','rework'].includes(t.status))fail(409,'task version, role or status mismatch');
   const status=JSON.parse(t.pd).status;
   if(['completed','cancelled'].includes(status)||status==='on_hold'&&tid!=='INTAKE-'+t.project_id+'-VERIFY')fail(409,'project blocked');
   if(this.db.prepare('SELECT 1 FROM task_grant WHERE workspace=? AND employee_id=? AND task_id=? AND task_version=? AND project_version=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,id,tid,v,t.pv,this.clock()))fail(409,'active grant already exists');
   const gid='GRANT-'+randomUUID();
   this.db.prepare('INSERT INTO task_grant VALUES(?,?,?,?,?,?,?,?,NULL,?)').run(p.workspace,gid,id,tid,v,t.pv,p.id,expires,evidence);
   this.log(p,'granted',gid);return {id:gid,employeeId:id,taskId:tid,taskVersion:v,projectVersion:t.pv,expiresAt:expires};
  });
 }
 grantMany(p,id,input){
  p=this.store.require(p,'people:grant');fields(input,['taskIds','expectedVersions','expiresAt','evidence']);
  if(!Array.isArray(input.taskIds)||input.taskIds.length<2||input.taskIds.length>5)fail(400,'bulk grant requires 2-5 tasks');
  const taskIds=input.taskIds.map(identifier);
  if(new Set(taskIds).size!==taskIds.length)fail(400,'duplicate task in bulk grant');
  const versions=input.expectedVersions;
  if(!versions||typeof versions!=='object'||Array.isArray(versions)||Object.keys(versions).length!==taskIds.length||Object.keys(versions).some(k=>!taskIds.includes(k))||taskIds.some(k=>!Number.isSafeInteger(versions[k])||versions[k]<1))fail(400,'exact expected task versions required');
  const expires=input.expiresAt,evidence=text(input.evidence,2000,'grant evidence'),now=this.clock();
  if(!Number.isSafeInteger(expires)||expires<=now||expires>now+86400000)fail(400,'expiration within 24 hours required');
  return this.tx(()=>{
   const e=this.row(p,id);
   if(e.state!=='active'||e.principal_id===p.id)fail(403,'active independent employee required');
   if(requiresRevalidation(this.db,p.workspace,id)||!academyGate(this.db,p.workspace,id))fail(409,'employee education or revalidation required');
   const rows=taskIds.map(taskId=>this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,taskId));
   if(rows.some(x=>!x))fail(404,'bulk grant task not found');
   const projectId=rows[0].project_id,projectVersion=rows[0].pv,projectStatus=JSON.parse(rows[0].pd).status;
   if(rows.some(x=>x.project_id!==projectId||x.pv!==projectVersion||JSON.parse(x.pd).status!==projectStatus))fail(400,'bulk grant tasks must share one project revision');
   if(projectStatus==='completed'||projectStatus==='cancelled'||projectStatus==='on_hold'&&!taskIds.every(taskId=>taskId==='INTAKE-'+projectId+'-VERIFY'))fail(409,'project blocked');
   const grants=[];
   for(let i=0;i<rows.length;i++){
    const task=rows[i],taskId=taskIds[i],data=JSON.parse(task.data);
    if(task.version!==versions[taskId]||data.roleSlot!==e.role_slot||!['open','in_progress','rework'].includes(task.status))fail(409,'task version, role or status mismatch: '+taskId);
    if(this.db.prepare('SELECT 1 FROM task_grant WHERE workspace=? AND task_id=? AND task_version=? AND project_version=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,taskId,task.version,task.pv,now))fail(409,'active task grant already exists: '+taskId);
    const grantId='GRANT-'+randomUUID();
    this.db.prepare('INSERT INTO task_grant VALUES(?,?,?,?,?,?,?,?,NULL,?)').run(p.workspace,grantId,id,taskId,task.version,task.pv,p.id,expires,evidence);
    this.log(p,'granted',grantId);
    grants.push({id:grantId,employeeId:id,taskId,taskVersion:task.version,projectVersion:task.pv,expiresAt:expires});
   }
   return {employeeId:id,projectId,grants,grantedCount:grants.length,expiresAt:expires};
  });
 }
 revoke(p,id){
  p=this.store.require(p,'people:grant');return this.tx(()=>{
   const g=this.db.prepare('SELECT * FROM task_grant WHERE workspace=? AND id=?').get(p.workspace,identifier(id));
   if(!g)fail(404,'grant not found');
   if(g.revoked_at===null){this.db.prepare('UPDATE task_grant SET revoked_at=? WHERE workspace=? AND id=?').run(this.clock(),p.workspace,id);this.log(p,'revoked',id);}
   return {id,revoked:true};
  });
 }
 suspend(p,id){
  p=this.store.require(p,'people:grant');return this.tx(()=>{
   const e=this.row(p,id);
   if(e.state!=='suspended'){if(e.state==='service')this.db.prepare("UPDATE service_worker SET state='suspended' WHERE workspace=? AND employee_id=?").run(p.workspace,id);this.db.prepare("UPDATE employee SET state='suspended' WHERE workspace=? AND id=?").run(p.workspace,id);this.db.prepare('UPDATE task_grant SET revoked_at=? WHERE workspace=? AND employee_id=? AND revoked_at IS NULL').run(this.clock(),p.workspace,id);this.log(p,e.state==='service'?'service_suspended':'suspended',id);}
   return {id,state:'suspended'};
  });
 }
 worker(p){
  p=this.store.require(p,'runtime:worker');
  if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated worker required');
  const e=this.db.prepare("SELECT * FROM employee WHERE workspace=? AND principal_id=? AND state='active'").get(p.workspace,p.id);
  if(e)return e;
  const service=this.db.prepare("SELECT e.*,s.allowed_tools FROM employee e JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? AND e.principal_id=? AND e.state='service' AND s.state='active'").get(p.workspace,p.id);
  if(!service)fail(403,'active employee required');
  return {...service,service:true,allowed_tools:JSON.parse(service.allowed_tools)};
 }
 findGrant(p,taskId,version,grantId=null){
  const e=this.worker(p);
  if(e.state==='service'){
   const plan=this.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,taskId,version);
   if(!plan||!e.allowed_tools.includes(plan.tool))return null;
   return this.db.prepare("SELECT g.id FROM task_grant g JOIN service_worker sw ON sw.workspace=g.workspace AND sw.employee_id=g.employee_id AND sw.state='active' JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id WHERE g.workspace=? AND g.employee_id=? AND g.task_id=? AND g.task_version=? AND t.version=g.task_version AND pr.version=g.project_version AND e.state='service' AND g.revoked_at IS NULL AND g.expires_at>? AND json_extract(t.data,'$.roleSlot')=? AND (? IS NULL OR g.id=?) ORDER BY g.expires_at DESC,g.id LIMIT 1").get(p.workspace,e.id,taskId,version,this.clock(),e.role_slot,grantId,grantId)??null;
  }
  if(requiresRevalidation(this.db,p.workspace,e.id)||!academyGate(this.db,p.workspace,e.id))return null;
  return this.db.prepare("SELECT g.id FROM task_grant g JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE g.workspace=? AND g.employee_id=? AND g.task_id=? AND g.task_version=? AND t.version=g.task_version AND pr.version=g.project_version AND g.revoked_at IS NULL AND g.expires_at>? AND json_extract(t.data,'$.roleSlot')=? AND (? IS NULL OR g.id=?) ORDER BY g.expires_at DESC,g.id LIMIT 1").get(p.workspace,e.id,taskId,version,this.clock(),e.role_slot,grantId,grantId)??null;
 }
 bindRun(p,runId,generation,grantId){
  this.db.prepare('INSERT INTO run_authorization VALUES(?,?,?,?)').run(p.workspace,runId,generation,grantId);
 }
 validLease(p,r){
  const binding=this.db.prepare('SELECT grant_id FROM run_authorization WHERE workspace=? AND run_id=? AND generation=?').get(p.workspace,r.id,r.generation);
  return !!binding&&!!this.findGrant(p,r.task_id,r.task_version,binding.grant_id);
 }
}
