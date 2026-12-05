import { randomUUID, createHash } from 'node:crypto';
import { DomainError, text, choice, day, url, normalizeEvent } from './store.mjs';
import {approvedPlanningTaskData} from './planning-curriculum.mjs';

const bad=m=>{throw new DomainError(400,m);};
const conflict=m=>{throw new DomainError(409,m);};
const notFound=()=>{throw new DomainError(404,'not found');};
// v2.10/v3.1 approved role-slot design; these are positions, not active employees.
const roleCapacity={A:2,B:8,C:15,D:14,E:14,F:17,G:20,H:18,I:6,J:8,K:12,L:8,M:8,N:13};
const departments=Object.keys(roleCapacity);
const preparationTracks = new Map([
  ['scholarship', ['eligibility', 'documents', 'recommendation_and_essay', 'submission_readiness']],
  ['practice', ['practice_plan', 'practice_attempt', 'practice_review']],
]);
const projectStates=['intake','active','on_hold','completed','cancelled'];
const terminal=['completed','cancelled'];
const taskStates=['open','in_progress','blocked','in_review','rework','completed','cancelled'];
export const TASK_TRANSITIONS=Object.freeze({open:Object.freeze(['in_progress','blocked','cancelled']),in_progress:Object.freeze(['blocked','in_review','cancelled']),blocked:Object.freeze(['open','cancelled']),rework:Object.freeze(['in_progress','blocked','cancelled']),in_review:Object.freeze([]),completed:Object.freeze([]),cancelled:Object.freeze([])});
const key=v=>{if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(v))bad('invalid identifier');return v;};
const version=v=>{if(!Number.isInteger(v)||v<1)bad('expected version required');return v;};
const fields=(x,allowed)=>{if(!x||typeof x!=='object'||Array.isArray(x))bad('object required');for(const k of Object.keys(x))if(!allowed.includes(k))bad('unknown field '+k);return x;};
const asObject=r=>({id:r.id,version:r.version,updatedAt:r.updated_at,...JSON.parse(r.data)});
const now=()=>new Date().toISOString();
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Canonical JSON (sorted object keys, array order kept, undefined members dropped as JSON.stringify does) for order-independent batch digests.
const canonicalJson=v=>Array.isArray(v)?'['+v.map(x=>x===undefined?'null':canonicalJson(x)).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonicalJson(v[k])).join(',')+'}':JSON.stringify(v);

export function projectData(input){
 fields(input,['title','kind','department','sourceUrl','notes','duplicateCandidate','status']);
 const kind=choice(input.kind,['development','contest','business','research','internal',...preparationTracks.keys()],'kind');
 const sourceUrl=url(input.sourceUrl);
 if(kind==='contest'&&!sourceUrl)bad('contest source URL required');
 const duplicateCandidate=input.duplicateCandidate==null||input.duplicateCandidate===''?null:key(input.duplicateCandidate);
 const status=choice(input.status??'intake',projectStates,'status');
 if(duplicateCandidate&&status!=='on_hold')bad('duplicate candidate must remain on hold');
 return {title:text(input.title,200,'title'),kind,department:choice(input.department,departments,'department'),sourceUrl,notes:text(input.notes,2000,'notes',true),duplicateCandidate,status};
}
function taskData(input){
 fields(input,['title','department','roleSlot','dueDay','description','acceptance']);
 const department=choice(input.department,departments,'department');
 const roleSlot=text(input.roleSlot,20,'roleSlot',true);
 if(roleSlot&&(!/^[A-N]-R\d{3}$/.test(roleSlot)||roleSlot[0]!==department||Number(roleSlot.slice(3))<1||Number(roleSlot.slice(3))>roleCapacity[department]))bad('invalid role slot for department');
 return {title:text(input.title,200,'title'),department,roleSlot,dueDay:input.dueDay==null||input.dueDay===''?null:day(input.dueDay),description:text(input.description,3000,'description',true),acceptance:text(input.acceptance,2000,'acceptance'),status:'open',blockReason:null,submittedBy:null,evidence:null,review:null};
}
export class WorkStore {
 constructor(store){this.store=store;this.db=store.db;}
 transaction(fn){
  this.db.exec('BEGIN IMMEDIATE');
  try{const value=fn();this.db.exec('COMMIT');return value;}catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 require(p,scope){return this.store.require(p,scope);}
 row(p,entity,id){
  // Only these two table names are selected by trusted server code.
  const table=entity==='project'?'project':'task';
  const r=this.db.prepare('SELECT * FROM '+table+' WHERE workspace=? AND id=?').get(p.workspace,key(id));
  if(!r)notFound();return r;
 }
 getProject(p,id){p=this.require(p,'work:read');return asObject(this.row(p,'project',id));}
 listProjects(p){p=this.require(p,'work:read');return this.db.prepare('SELECT * FROM project WHERE workspace=? ORDER BY id').all(p.workspace).map(asObject);}
 listTasks(p,projectId){p=this.require(p,'work:read');this.row(p,'project',projectId);return this.db.prepare('SELECT * FROM task WHERE workspace=? AND project_id=? ORDER BY updated_at,id').all(p.workspace,projectId).map(r=>({...asObject(r),projectId:r.project_id}));}
 history(p,entity,id){p=this.require(p,'work:read');this.row(p,entity,id);return this.db.prepare('SELECT version,actor,at,data FROM work_history WHERE workspace=? AND entity=? AND entity_id=? ORDER BY version').all(p.workspace,entity,id).map(r=>({...r,data:JSON.parse(r.data)}));}
 record(p,entity,id,v,data,topic,at){
  const serialized=JSON.stringify(data);
  this.db.prepare('INSERT INTO work_history VALUES(?,?,?,?,?,?,?)').run(p.workspace,entity,id,v,p.id,at,serialized);
  // Outbox is durable evidence, not a dispatched message or an active worker.
  this.db.prepare('INSERT INTO work_outbox VALUES(?,?,?,?,?,?,?)').run(randomUUID(),p.workspace,topic,id,v,JSON.stringify({actor:p.id,entity,id,version:v}),at);
 }
 idempotent(p,operation,requestKey,input,fn){
  const k=key(requestKey),h=digest(input);
  return this.transaction(()=>{
   const old=this.db.prepare('SELECT request_hash,result FROM work_request WHERE workspace=? AND actor=? AND operation=? AND request_key=?').get(p.workspace,p.id,operation,k);
   if(old){if(old.request_hash!==h)conflict('request key already used with different data');return JSON.parse(old.result);}
   const result=fn();
   this.db.prepare('INSERT INTO work_request VALUES(?,?,?,?,?,?)').run(p.workspace,p.id,operation,k,h,JSON.stringify(result));
   return result;
  });
 }
 insertProject(p,id,data){
  const at=now();
  if(this.db.prepare('SELECT id FROM project WHERE workspace=? AND (id=? OR (source_url IS NOT NULL AND source_url=?))').get(p.workspace,id,data.sourceUrl))conflict('project or source already registered');
  this.db.prepare('INSERT INTO project VALUES(?,?,?,?,?,?)').run(p.workspace,id,1,JSON.stringify(data),data.sourceUrl,at);
  this.record(p,'project',id,1,data,'project.created',at);
  return {id,version:1,updatedAt:at,...data};
 }
 createProject(p,input){
  p=this.require(p,'work:write');fields(input,['requestKey','project']);
  const data=projectData(input.project);
  if(data.duplicateCandidate)this.row(p,'project',data.duplicateCandidate);
  if(!['intake','active','on_hold'].includes(data.status))bad('invalid initial project status');
  return this.idempotent(p,'project.create',input.requestKey,data,()=>this.insertProject(p,'PRJ-'+randomUUID(),data));
 }
 preparationGates(p, projectId, kind){
  const gates=preparationTracks.get(kind);
  if(!gates)return null;
  const tasks=this.db.prepare('SELECT data,status FROM task WHERE workspace=? AND project_id=?').all(p.workspace,projectId)
    .map(row=>({gate:JSON.parse(row.data).preparationGate,status:row.status}));
  const next=gates.find(gate=>!tasks.some(task=>task.gate===gate&&task.status==='completed'));
  return {next, active:tasks.some(task=>task.gate===next&&task.status!=='cancelled')};
 }
 updateProject(p,id,v,input){
  p=this.require(p,'work:write');version(v);const data=projectData(input);
  return this.transaction(()=>{
   const old=this.row(p,'project',id),previous=asObject(old);
   if(old.version!==v)conflict('version conflict');
   if(terminal.includes(previous.status))conflict('terminal project');
   if(data.kind!==previous.kind||data.sourceUrl!==previous.sourceUrl)bad('kind and source are immutable');
   if(data.duplicateCandidate){if(data.duplicateCandidate===id)bad('self duplicate');this.row(p,'project',data.duplicateCandidate);}
   if(previous.duplicateCandidate&&!data.duplicateCandidate&&(!data.notes||data.notes===previous.notes))bad('duplicate resolution evidence required in notes');
   if(data.status==='completed'&&this.preparationGates(p,id,data.kind)?.next)conflict('preparation gates remain');
   if(terminal.includes(data.status)&&this.db.prepare("SELECT 1 FROM task WHERE workspace=? AND project_id=? AND status NOT IN ('completed','cancelled') LIMIT 1").get(p.workspace,id))conflict('open tasks remain');
   const at=now();this.db.prepare('UPDATE project SET version=?,data=?,updated_at=? WHERE workspace=? AND id=?').run(v+1,JSON.stringify(data),at,p.workspace,id);
   this.record(p,'project',id,v+1,data,'project.updated',at);
   if(data.kind==='contest'&&data.status==='completed')this.db.prepare('INSERT INTO work_outbox VALUES(?,?,?,?,?,?,?)').run('PC-'+digest([p.workspace,id,v+1]).slice(0,48),p.workspace,'project.completed',id,v+1,JSON.stringify({schemaVersion:1}),at);
   return {id,version:v+1,updatedAt:at,...data};
  });
 }
 insertTask(p,id,projectId,data){
  const at=now();
  this.db.prepare('INSERT INTO task VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,id,projectId,1,JSON.stringify(data),data.dueDay,data.status,at);
  this.record(p,'task',id,1,data,'task.created',at);
  return {id,projectId,version:1,updatedAt:at,...data};
 }
 createTask(p,projectId,input,approvedPlanning=null){
  p=this.require(p,'work:write');fields(input,['requestKey','task']);const data={...taskData(input.task),...(approvedPlanning?approvedPlanningTaskData(approvedPlanning):{})};
  return this.idempotent(p,'task.create',input.requestKey,{projectId,data},()=>{
   const project=asObject(this.row(p,'project',projectId));if(terminal.includes(project.status))conflict('terminal project');
   const preparation=this.preparationGates(p,projectId,project.kind);
   if(preparation&&(!preparation.next||preparation.active))conflict('next preparation gate is unavailable');
   const planned=preparation?{...data,preparationGate:preparation.next}:data;
   return this.insertTask(p,'TASK-'+randomUUID(),projectId,planned);
  });
 }
 saveTask(p,old,data,topic){
  const at=now(),v=old.version+1;
  this.db.prepare('UPDATE task SET version=?,data=?,due_day=?,status=?,updated_at=? WHERE workspace=? AND id=?').run(v,JSON.stringify(data),data.dueDay,data.status,at,p.workspace,old.id);
  this.record(p,'task',old.id,v,data,topic,at);
  return {id:old.id,projectId:old.project_id,version:v,updatedAt:at,...data};
 }
 updateTask(p,id,v,input){
  p=this.require(p,'work:write');version(v);const editable=taskData(input);
  return this.transaction(()=>{
   const old=this.row(p,'task',id),data=JSON.parse(old.data);
   if(old.version!==v)conflict('version conflict');
   if(terminal.includes(data.status)||data.status==='in_review')conflict('task not editable');
   const {status,blockReason,submittedBy,evidence,review,preparationGate}=data;
   const planned=preparationGate?{...editable,preparationGate}:editable;
   const immutable=data.planningApproval?{planningApproval:data.planningApproval,developmentCurriculum:data.developmentCurriculum,curriculumProgress:data.curriculumProgress}:{};
   return this.saveTask(p,old,{...planned,...immutable,status,blockReason,submittedBy,evidence,review},'task.updated');
  });
 }
 transition(p,id,input){
  p=this.require(p,'work:write');fields(input,['expectedVersion','status','reason','evidence']);
  const v=version(input.expectedVersion),target=choice(input.status,taskStates,'status');
  return this.transaction(()=>{
   const old=this.row(p,'task',id),data=JSON.parse(old.data),project=asObject(this.row(p,'project',old.project_id));
   if(old.version!==v)conflict('version conflict');
   if(!TASK_TRANSITIONS[data.status].includes(target))conflict('invalid state transition');
   // A duplicate candidate may be investigated but not prepared for submission.
   if(project.status==='on_hold'&&target==='in_progress'&&id!=='INTAKE-'+project.id+'-VERIFY')conflict('resolve project hold first');
   if(terminal.includes(project.status))conflict('terminal project');
   const reason=text(input.reason,1000,'reason',true);
   if(['blocked','cancelled'].includes(target)&&!reason)bad('reason required');
   if(target==='in_review'&&this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? LIMIT 1').get(p.workspace,id))conflict('queued task requires artifact review');
   if(target==='in_review'){data.evidence=text(input.evidence,2000,'evidence');data.submittedBy=p.id;data.review=null;}
   data.status=target;data.blockReason=target==='blocked'||target==='cancelled'?reason:null;
   return this.saveTask(p,old,data,'task.transitioned');
  });
 }
 review(p,id,input){
  p=this.require(p,'work:review');fields(input,['expectedVersion','decision','reason']);
  const v=version(input.expectedVersion),decision=choice(input.decision,['pass','rework'],'decision'),reason=text(input.reason,2000,'reason');
  return this.transaction(()=>{
   const old=this.row(p,'task',id),data=JSON.parse(old.data);
   if(old.version!==v)conflict('version conflict');
   if(data.status!=='in_review')conflict('not awaiting review');
   if(decision==='pass'&&(this.db.prepare('SELECT 1 FROM development_stage WHERE workspace=? AND task_id=?').get(p.workspace,id)||this.db.prepare('SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=?').get(p.workspace,id)||this.db.prepare('SELECT 1 FROM business_intake WHERE workspace=? AND project_id=?').get(p.workspace,old.project_id)||this.db.prepare('SELECT 1 FROM dependency_plan WHERE workspace=? AND task_id=?').get(p.workspace,id)||this.db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=?').get(p.workspace,id)||this.db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,id)||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? LIMIT 1').get(p.workspace,id)))conflict('queued task requires artifact approval');
   if(data.submittedBy===p.id)throw new DomainError(403,'self review forbidden');
   data.status=decision==='pass'?'completed':'rework';data.review={actor:p.id,decision,reason,at:now()};
   return this.saveTask(p,old,data,'task.reviewed');
  });
 }
 deadlines(p,month){
  p=this.require(p,'work:read');
  // Month has already been validated by the calendar service.
  return this.db.prepare("SELECT * FROM task WHERE workspace=? AND substr(due_day,1,7)=? AND status NOT IN ('completed','cancelled') ORDER BY due_day,id").all(p.workspace,month).map(r=>{
   const d=JSON.parse(r.data);
   return {id:r.id,projectId:r.project_id,version:r.version,title:d.title,kind:'internal_deadline',dateKind:'day',start:d.dueDay,end:d.dueDay,startDay:d.dueDay,endDay:d.dueDay,sourceType:'internal',condition:'none',attendance:'not_required',status:'confirmed',origin:'task',taskStatus:d.status,department:d.department};
  });
 }
 importIntake(p,batch){
  p=this.require(p,'work:write');this.require(p,'calendar:write');
  return this.transaction(()=>{
   const batchId=key(batch.id),payloadDigest=createHash('sha256').update(canonicalJson(batch)).digest('hex');
   const receipt=this.db.prepare('SELECT d.payload_digest AS digest FROM intake_receipt r LEFT JOIN intake_receipt_digest d ON d.workspace=r.workspace AND d.batch_id=r.batch_id WHERE r.workspace=? AND r.batch_id=?').get(p.workspace,batchId);
   if(receipt){
    // Legacy (pre-v13) receipts carry no digest, so a resend cannot be proven identical: fail closed, never assume a match.
    if(receipt.digest==null)conflict('intake batch receipt has no payload digest; manual reconciliation required');
    if(receipt.digest!==payloadDigest)conflict('intake batch already imported with a different payload');
    return {alreadyImported:true,projects:0,tasks:0,events:0};
   }
   let tasks=0,events=0;
   // Insert projects first so every linked schedule and task has a parent.
   for(const item of batch.items)this.insertProject(p,key(item.id),projectData(item.project));
   for(const item of batch.items){
    const task=taskData(item.task);this.insertTask(p,'INTAKE-'+item.id+'-VERIFY',item.id,task);tasks++;
    if(item.event){
     const d=normalizeEvent({...item.event,projectId:item.id}),id=randomUUID(),at=now(),value=JSON.stringify(d);
     this.db.prepare('INSERT INTO calendar VALUES(?,?,?,?,?,?,?)').run(id,p.workspace,1,value,d.startDay,d.endDay,at);
     this.db.prepare('INSERT INTO calendar_history VALUES(?,?,?,?,?,?)').run(id,p.workspace,1,p.id,at,value);events++;
    }
   }
   this.db.prepare('INSERT INTO intake_receipt VALUES(?,?,?)').run(p.workspace,batchId,now());
   this.db.prepare('INSERT INTO intake_receipt_digest VALUES(?,?,?)').run(p.workspace,batchId,payloadDigest);
   return {alreadyImported:false,projects:batch.items.length,tasks,events};
  });
 }
}
