import {DomainError} from './store.mjs';
import {roleSlot} from './roster.mjs';
import {academyGate} from './academy-evidence.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';

const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);

export class AIAssignments{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 list(p){
  p=this.store.require(p,'agent-account:read');
  return this.db.prepare('SELECT e.id AS employeeId,e.role_slot AS roleSlot,e.state,s.state AS serviceState,pr.active AS principalActive,a.provider,a.model,a.mode,a.status,a.updated_at AS updatedAt FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id LEFT JOIN employee_ai_assignment a ON a.workspace=e.workspace AND a.employee_id=e.id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(p.workspace).map(x=>({
   employeeId:x.employeeId,roleSlot:x.roleSlot,department:roleSlot(x.roleSlot)?.department??null,
   alias:roleSlot(x.roleSlot)?.alias??null,employeeState:x.state,principalActive:x.principalActive===1,
   provider:x.provider??'unassigned',model:x.model??null,mode:x.mode??'none',
   status:x.status??'disabled',updatedAt:x.updatedAt??null,
   selectable:x.principalActive===1&&x.state==='active'&&academyGate(this.db,p.workspace,x.employeeId)&&!requiresRevalidation(this.db,p.workspace,x.employeeId),
   eligibilityReason:x.principalActive!==1?'identity_inactive':x.state!=='active'?'employee_not_activated':requiresRevalidation(this.db,p.workspace,x.employeeId)?'revalidation_required':!academyGate(this.db,p.workspace,x.employeeId)?'academy_incomplete':null
  }));
 }
 history(p,employeeId){
  p=this.store.require(p,'agent-account:read');if(!id(employeeId))fail(400,'invalid employee id');
  if(!this.db.prepare('SELECT 1 FROM employee WHERE workspace=? AND id=?').get(p.workspace,employeeId))fail(404,'employee not found');
  return this.db.prepare('SELECT id,actor,action,at,detail FROM employee_ai_assignment_audit WHERE workspace=? AND employee_id=? ORDER BY at DESC,id DESC LIMIT 100').all(p.workspace,employeeId).map(x=>({...x,detail:JSON.parse(x.detail)}));
 }
 set(p,input){
  p=this.store.require(p,'agent-account:manage');
  if(!exact(input,['employeeId','provider','model']))fail(400,'invalid AI assignment fields');
  if(!id(input.employeeId))fail(400,'invalid employee id');
  const employee=this.db.prepare('SELECT e.id,e.state,pr.active AS principal_active,s.state AS service_state FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? AND e.id=?').get(p.workspace,input.employeeId);
  if(!employee)fail(404,'employee not found');
  if(employee.principal_active!==1||employee.state!=='active'||!academyGate(this.db,p.workspace,employee.id)||requiresRevalidation(this.db,p.workspace,employee.id))fail(409,'currently qualified active employee required');
  let model=null,mode='none',status='disabled';
  if(input.provider==='chatgpt_manual'){
   if(input.model!=='chatgpt-selected-in-chat')fail(400,'ChatGPT Plus model is selected inside ChatGPT');
   model=input.model;mode='manual_handoff';status='active';
  }else if(input.provider==='unassigned'){
   if(input.model!==null)fail(400,'unassigned model must be null');
  }else if(input.provider==='openai_api'){
   fail(409,'OpenAI API uses separate billing and is locked at 0 KRW; ChatGPT Plus manual handoff is available');
  }else if(input.provider==='codex'||input.provider==='claude'){
   fail(409,'provider is reserved for the next integration phase');
  }else fail(400,'unsupported AI provider');
  const old=this.db.prepare('SELECT provider,model,mode,status FROM employee_ai_assignment WHERE workspace=? AND employee_id=?').get(p.workspace,employee.id);
  const next={provider:input.provider,model,mode,status};
  if(old&&old.provider===next.provider&&old.model===next.model&&old.mode===next.mode&&old.status===next.status)return {employeeId:employee.id,...next,replayed:true,updatedAt:this.db.prepare('SELECT updated_at FROM employee_ai_assignment WHERE workspace=? AND employee_id=?').get(p.workspace,employee.id).updated_at};
  const now=this.clock();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.db.prepare('INSERT INTO employee_ai_assignment(workspace,employee_id,provider,model,mode,status,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(workspace,employee_id) DO UPDATE SET provider=excluded.provider,model=excluded.model,mode=excluded.mode,status=excluded.status,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
    .run(p.workspace,employee.id,next.provider,next.model,next.mode,next.status,p.id,now);
   this.db.prepare('INSERT INTO employee_ai_assignment_audit(workspace,employee_id,actor,action,at,detail) VALUES(?,?,?,?,?,?)')
    .run(p.workspace,employee.id,p.id,'assignment_changed',now,JSON.stringify({previous:old??null,next}));
   this.db.exec('COMMIT');
  }catch(e){this.db.exec('ROLLBACK');throw e;}
  return {employeeId:employee.id,...next,replayed:false,updatedAt:now,executionAuthorized:false};
 }
}
