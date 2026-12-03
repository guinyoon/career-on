import { randomUUID, createHash } from 'node:crypto';
import { DomainError, day, text } from './store.mjs';
import { People } from './people.mjs';
import {toolAdmission,V1_CODE_TOOLS} from './tool-catalog.mjs';
import {dependencyGate} from './dependencies.mjs';
import {businessProjectGate} from './business.mjs';
import {contestStageGate} from './contest-workflow.mjs';
import {developmentStageGate} from './development-workflow.mjs';
import {roleContract} from './professional.mjs';
import {stageContext,stageContextMetadata,stageHandoffDetail,stageHandoffsComplete} from './stage-handoff.mjs';
import { readFileSync } from 'node:fs';
import {officialResearchAccessComplete} from './official-source-access.mjs';
const contestPolicy=readFileSync(new URL('../docs/contest-research-policy.md',import.meta.url),'utf8');
const bad=m=>{throw new DomainError(400,m);};
const conflict=m=>{throw new DomainError(409,m);};
const nf=()=>{throw new DomainError(404,'not found');};
const DAY=86400000;
const asDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const digest=s=>createHash('sha256').update(s).digest('hex');
const version=v=>{if(!Number.isInteger(v)||v<1)bad('expected version required');return v;};
const id=v=>{if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(v))bad('invalid identifier');return v;};
const safe=(v,allowed)=>{if(!v||typeof v!=='object'||Array.isArray(v))bad('object required');for(const k of Object.keys(v))if(!allowed.includes(k))bad('unknown field '+k);};
export class Ops {
 constructor(store,{clock=()=>Date.now(),authorization=null}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=authorization??new People(store,{clock});}
 require(p,s){return this.store.require(p,s);}
 tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 reminders(p){
  p=this.require(p,'calendar:read');const now=this.clock(),today=asDay(now),out=[];
  const add=(origin,row,d,when)=>{
   const days=when==null?null:(Date.parse(when+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/DAY;
   if(days!==null&&days>7)return;
   const bucket=days===null?'verify_date':days<0?'past':days===0?'today':days===1?'D-1':days<=3?'D-3':'D-7';
   const key=digest([origin,row.id,row.version,bucket].join(':'));
   const ack=this.db.prepare('SELECT acknowledged_at FROM reminder_ack WHERE workspace=? AND actor=? AND reminder_key=?').get(p.workspace,p.id,key);
   if(d.status==='cancelled'||d.attendance==='declined'||d.attendance==='attended')return;
   out.push({key,origin,id:row.id,projectId:d.projectId??row.project_id,title:d.title,kind:d.kind??'internal_deadline',day:when,days,bucket,precision:d.dateKind??'day',status:d.status,condition:d.condition??'none',sourceType:d.sourceType??'internal',sourceUrl:d.sourceUrl??null,acknowledgedAt:ack?.acknowledged_at??null});
  };
  for(const r of this.db.prepare('SELECT * FROM calendar WHERE workspace=?').all(p.workspace)){
   const d=JSON.parse(r.data);if(d.status==='cancelled')continue;
   // For deadlines use the end date, otherwise start date. A day-only event never implies midnight cutoff.
   const when=['application_deadline','presentation_deadline','internal_deadline'].includes(d.kind)?r.end_day:r.start_day;
   add('calendar',r,d,when);
  }
  let allowed=false;try{this.require(p,'work:read');allowed=true;}catch(e){if(e.status!==403)throw e;}
  if(allowed)for(const r of this.db.prepare("SELECT * FROM task WHERE workspace=? AND due_day IS NOT NULL AND status NOT IN ('completed','cancelled')").all(p.workspace))add('task',r,JSON.parse(r.data),r.due_day);
  return out.sort((a,b)=>(a.acknowledgedAt?1:0)-(b.acknowledgedAt?1:0)||(a.days??999)-(b.days??999)||a.title.localeCompare(b.title));
 }
 acknowledge(p,key){
  p=this.require(p,'calendar:read');if(typeof key!=='string'||! /^[a-f0-9]{64}$/.test(key))bad('invalid reminder key');
  if(!this.reminders(p).some(x=>x.key===key))nf();
  this.db.prepare('INSERT OR IGNORE INTO reminder_ack VALUES(?,?,?,?)').run(p.workspace,p.id,key,new Date(this.clock()).toISOString());
  return {acknowledged:true};
 }
 observations(p,projectId){
  p=this.require(p,'work:read');if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,id(projectId)))nf();
  return this.db.prepare('SELECT observation_id,observed_day,data FROM schedule_observation WHERE workspace=? AND project_id=? ORDER BY observed_day,observation_id').all(p.workspace,projectId).map(r=>({id:r.observation_id,observedDay:r.observed_day,...JSON.parse(r.data)}));
 }
 importObservations(p,items){
  p=this.require(p,'work:write');
  return this.tx(()=>{
   let inserted=0;
   for(const item of items){
    if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,id(item.projectId)))nf();
    day(item.observedDay);id(item.id);
    const serialized=JSON.stringify(item.data);
    const old=this.db.prepare('SELECT data,observed_day FROM schedule_observation WHERE workspace=? AND project_id=? AND observation_id=?').get(p.workspace,item.projectId,item.id);
    if(old){if(old.data!==serialized||old.observed_day!==item.observedDay)conflict('observation immutable');continue;}
    this.db.prepare('INSERT INTO schedule_observation VALUES(?,?,?,?,?)').run(p.workspace,item.projectId,item.id,item.observedDay,serialized);inserted++;
   }
   return {inserted};
  });
 }
 runRow(p,rid){const r=this.db.prepare('SELECT * FROM run WHERE workspace=? AND id=?').get(p.workspace,id(rid));if(!r)nf();return r;}
 log(p,rid,action,detail=null){
  const seq=this.db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM run_log WHERE workspace=? AND run_id=?').get(p.workspace,rid).n;
  this.db.prepare('INSERT INTO run_log VALUES(?,?,?,?,?,?,?)').run(p.workspace,rid,seq,p.id,action,this.clock(),detail);
 }
 enqueue(p,input){
  p=this.require(p,'work:write');safe(input,['taskId','expectedVersion','priority']);
  const tid=id(input.taskId),v=version(input.expectedVersion),priority=input.priority??50;
  if(!Number.isInteger(priority)||priority<0||priority>100)bad('priority 0-100 required');
  return this.tx(()=>{
   const task=this.db.prepare('SELECT t.*,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,tid);
   if(!task)nf();if(task.version!==v)conflict('task version conflict');
   if(!['open','in_progress','rework'].includes(task.status))conflict('task not executable');
   if(JSON.parse(task.data).preparationGate)conflict('preparation gates require manual work');
   const project=JSON.parse(task.project_data);
   if(['completed','cancelled'].includes(project.status)||project.status==='on_hold'&&tid!=='INTAKE-'+task.project_id+'-VERIFY')conflict('project blocked');
   const old=this.db.prepare('SELECT * FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,tid,v);if(old)return old;
   const businessGate=businessProjectGate(this.db,p.workspace,task.project_id,this.clock());
    if(businessGate===false||businessGate===true&&project.status!=='active')conflict('business evidence or activation required');
    if(developmentStageGate(this.db,p.workspace,tid)===false)conflict('development stage prerequisites not ready');
    if(contestStageGate(this.db,p.workspace,tid,this.clock())===false)conflict('contest requirements or stage prerequisites not ready');
    if(dependencyGate(this.db,p.workspace,tid,v)===false)conflict('workflow dependency not ready');
   if(toolAdmission(this.db,p.workspace,tid,v)===false)conflict('tool plan not approved or stale');
   if(this.db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,tid)&&this.db.prepare('SELECT count(*) AS n FROM run WHERE workspace=? AND task_id=?').get(p.workspace,tid).n>=3)conflict('creative iteration limit; independent planning review required');
   const rid='RUN-'+randomUUID(),n=this.clock();
   this.db.prepare("INSERT INTO run(workspace,id,task_id,task_version,status,priority,available_at,created_at,updated_at) VALUES(?,?,?,?,'queued',?,?,?,?)").run(p.workspace,rid,tid,v,priority,n,n,n);
   this.log(p,rid,'queued');return this.runRow(p,rid);
  });
 }
 listRuns(p){p=this.require(p,'work:read');return this.db.prepare('SELECT id,task_id,task_version,status,priority,attempts,generation,lease_until,available_at,created_at,updated_at,checkpoint,result,last_error FROM run WHERE workspace=? ORDER BY created_at,id').all(p.workspace);}
 reconcileExpired(p,n){
   let count=0;
   for(const r of this.db.prepare("SELECT * FROM run WHERE workspace=? AND status='running' AND lease_until<=?").all(p.workspace,n)){
    count++;
    const reserved=this.db.prepare("SELECT 1 FROM provider_reservation WHERE workspace=? AND run_id=? AND generation=? AND state='reserved'").get(p.workspace,r.id,r.generation);
    const status=reserved?'blocked_unknown':r.attempts>=3?'failed':'retry_wait';
    if(reserved)this.db.prepare("UPDATE provider_reservation SET state='unknown',settled_at=? WHERE workspace=? AND run_id=? AND generation=?").run(n,p.workspace,r.id,r.generation);
    this.db.prepare('UPDATE run SET status=?,lease_actor=NULL,lease_until=NULL,available_at=?,updated_at=?,last_error=? WHERE workspace=? AND id=?').run(status,n+30000,n,'lease expired',p.workspace,r.id);this.log(p,r.id,'lease_expired');
   }
   return count;
 }
 // Worker credentials are separate; the founder's default credential cannot claim.
 claim(p,{syntheticOnly=false,toolOnly=false,v1Only=false,baselineTaskId=null,packageTaskId=null,toolNames=null,parallelLocal=false}={}){
  if(toolNames!==null&&(!toolOnly||!Array.isArray(toolNames)||!toolNames.length||toolNames.some(n=>!V1_CODE_TOOLS.includes(n))))bad('invalid automatic tool selection');
  if(typeof parallelLocal!=='boolean'||parallelLocal&&(!toolOnly||!toolNames||v1Only||syntheticOnly||baselineTaskId!==null||packageTaskId!==null))bad('invalid local parallel claim');
  p=this.require(p,'runtime:worker');return this.tx(()=>{
   this.people.worker(p);
   const n=this.clock();
   this.reconcileExpired(p,n);
   const running=this.db.prepare("SELECT r.*,t.project_id,tp.tool FROM run r JOIN task t ON t.workspace=r.workspace AND t.id=r.task_id LEFT JOIN tool_plan tp ON tp.workspace=r.workspace AND tp.task_id=r.task_id AND tp.task_version=r.task_version WHERE r.workspace=? AND r.status='running'").all(p.workspace);
   if(running.length&&(!parallelLocal||running.length>=2||running.some(r=>r.lease_actor===p.id||!toolNames.includes(r.tool)||this.db.prepare('SELECT 1 FROM provider_reservation WHERE workspace=? AND run_id=? AND generation=?').get(p.workspace,r.id,r.generation))))return null;
   const candidates=this.db.prepare("SELECT * FROM run WHERE workspace=? AND status IN ('queued','retry_wait') AND available_at<=? ORDER BY priority DESC,created_at,id").all(p.workspace,n);
   for(const r of candidates){
    const t=this.db.prepare('SELECT t.*,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,r.task_id);
    const project=t?JSON.parse(t.project_data):null;
    if(parallelLocal&&running.some(x=>x.project_id===t?.project_id))continue;
    const toolPlan=toolAdmission(this.db,p.workspace,r.task_id,r.task_version,p.id);
      if(toolOnly!==(toolPlan!==null)||toolPlan===false)continue;
      if(toolNames!==null&&!toolNames.includes(this.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,r.task_id,r.task_version)?.tool))continue;
      if(baselineTaskId!==null&&(r.task_id!==id(baselineTaskId)||!this.db.prepare("SELECT 1 FROM development_stage WHERE workspace=? AND task_id=? AND stage='baseline'").get(p.workspace,r.task_id)))continue;
      if(packageTaskId!==null&&(r.task_id!==id(packageTaskId)||!this.db.prepare("SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=? AND stage='package'").get(p.workspace,r.task_id)))continue;
      if(v1Only&&(!t||!['contest','development'].includes(project?.kind)||!this.db.prepare('SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=? UNION ALL SELECT 1 FROM development_stage WHERE workspace=? AND task_id=?').get(p.workspace,r.task_id,p.workspace,r.task_id)))continue;
      if(syntheticOnly&&(!t||project?.kind!=='internal'||project.title!=='SYNTHETIC WORKER PILOT'||JSON.parse(t.data).title!=='SYNTHETIC PACKET CHECK'))continue;
    if(!t||t.version!==r.task_version||!['open','in_progress','rework'].includes(t.status)||['completed','cancelled'].includes(project.status)||project.status==='on_hold'&&t.id!=='INTAKE-'+t.project_id+'-VERIFY'){
     this.db.prepare("UPDATE run SET status='stale',updated_at=?,last_error='task or project changed' WHERE workspace=? AND id=?").run(n,p.workspace,r.id);this.log(p,r.id,'stale');continue;
    }
    const businessGate=businessProjectGate(this.db,p.workspace,t.project_id,n);
     if(businessGate===false||businessGate===true&&project.status!=='active')continue;
     if(developmentStageGate(this.db,p.workspace,r.task_id)===false)continue;
     if(contestStageGate(this.db,p.workspace,r.task_id,n)===false)continue;
     if(dependencyGate(this.db,p.workspace,r.task_id,r.task_version)===false)continue;
    const grant=this.people.findGrant(p,r.task_id,r.task_version);if(!grant)continue;
    this.db.prepare("UPDATE run SET status='running',attempts=attempts+1,generation=generation+1,lease_actor=?,lease_until=?,updated_at=? WHERE workspace=? AND id=?").run(p.id,n+60000,n,p.workspace,r.id);this.log(p,r.id,'claimed');
    this.people.bindRun(p,r.id,r.generation+1,grant.id);
    return {run:this.runRow(p,r.id),task:{id:t.id,projectId:t.project_id,version:t.version,...JSON.parse(t.data)},project,policy:project.kind==='contest'?contestPolicy:null,professionalContract:roleContract(JSON.parse(t.data).roleSlot),stageContext:stageContextMetadata(stageContext(this.db,p.workspace,t.id,n))};
   }
   return null;
  });
 }
 lease(p,rid,g){
  const r=this.runRow(p,rid);
  if(r.status!=='running'||r.lease_actor!==p.id||r.generation!==g||r.lease_until<=this.clock())conflict('lease invalid or expired');
  const t=this.db.prepare('SELECT t.version,t.status,t.project_id,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,r.task_id);
  const project=t?JSON.parse(t.project_data):null;
  if(!t||t.version!==r.task_version||!['open','in_progress','rework'].includes(t.status)||['completed','cancelled'].includes(project.status)||project.status==='on_hold'&&r.task_id!=='INTAKE-'+t.project_id+'-VERIFY')conflict('task or project changed');
  const businessGate=businessProjectGate(this.db,p.workspace,t.project_id,this.clock());
   if(businessGate===false||businessGate===true&&project.status!=='active')conflict('business evidence or activation required');
   if(developmentStageGate(this.db,p.workspace,r.task_id)===false)conflict('development stage prerequisites not ready');
   if(contestStageGate(this.db,p.workspace,r.task_id,this.clock())===false)conflict('contest requirements or stage prerequisites not ready');
   if(dependencyGate(this.db,p.workspace,r.task_id,r.task_version)===false)conflict('workflow dependency not ready');
  if(toolAdmission(this.db,p.workspace,r.task_id,r.task_version,p.id)===false)conflict('tool plan not approved or stale');
   if(!this.people.validLease(p,r))conflict('worker authorization revoked, expired or stale');
  return r;
 }
 stageHandoff(p,rid,input){
  p=this.require(p,'runtime:worker');safe(input,['generation','artifactId','digest']);
  const g=version(input.generation),artifactId=id(input.artifactId);
  if(typeof input.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.digest))bad('artifact digest required');
  return this.tx(()=>{
   const r=this.lease(p,rid,g),c=stageContext(this.db,p.workspace,r.task_id,this.clock());
   const a=c?.predecessors.find(x=>x.artifactId===artifactId&&x.digest===input.digest);
   if(!a)nf();
   if(typeof a.body!=='string'||Buffer.byteLength(a.body,'utf8')>32768)conflict('handoff size limit');
   const detail=stageHandoffDetail(g,a.artifactId,a.digest);
   if(!this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='stage_handoff' AND detail=?").get(p.workspace,r.id,p.id,detail))this.log(p,r.id,'stage_handoff',detail);
   return {...a,projectId:c.projectId,projectVersion:c.projectVersion,taskVersion:r.task_version,untrustedData:true,acceptedRecord:true,verifiedClaim:false,externalAuthorized:false};
  });
 }
 heartbeat(p,rid,input){
  p=this.require(p,'runtime:worker');safe(input,['generation','checkpoint']);const g=version(input.generation),checkpoint=text(input.checkpoint,4000,'checkpoint',true);
  return this.tx(()=>{this.lease(p,rid,g);const n=this.clock();this.db.prepare('UPDATE run SET lease_until=?,updated_at=?,checkpoint=COALESCE(?,checkpoint) WHERE workspace=? AND id=?').run(n+60000,n,checkpoint,p.workspace,rid);this.log(p,rid,'heartbeat');return {leaseUntil:n+60000};});
 }
 finish(p,rid,input){
  p=this.require(p,'runtime:worker');safe(input,['generation','outcome','result']);
  const g=version(input.generation),outcome=input.outcome;if(!['result','retry','failed','unknown'].includes(outcome))bad('invalid outcome');
  const result=text(input.result,8000,'result');
  return this.tx(()=>{
   const r=this.lease(p,rid,g),n=this.clock();
   if(outcome==='result'&&!officialResearchAccessComplete(this.db,p.workspace,r.id,g,r.task_id,p.id,n))conflict('required official source access missing or stale');
     if(outcome==='result'&&!stageHandoffsComplete(this.db,p.workspace,r.id,g,r.task_id,p.id,n))conflict('required predecessor handoffs missing or stale');
   if(outcome==='result'&&this.db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,r.task_id,r.task_version))conflict('configured tool requires server-generated receipt');
     // A result is a draft artifact, never a task approval or external action receipt.
   const reserved=this.db.prepare("SELECT 1 FROM provider_reservation WHERE workspace=? AND run_id=? AND generation=? AND state='reserved'").get(p.workspace,rid,g);
   const status=outcome==='result'?'result_ready':outcome==='unknown'||(reserved&&outcome==='retry')?'blocked_unknown':outcome==='retry'&&r.attempts<3?'retry_wait':'failed';
   this.db.prepare('UPDATE run SET status=?,lease_actor=NULL,lease_until=NULL,available_at=?,updated_at=?,result=?,last_error=? WHERE workspace=? AND id=?').run(status,n+30000,n,outcome==='result'?result:null,outcome==='result'?null:result,p.workspace,rid);
   this.db.prepare("UPDATE provider_reservation SET state=?,settled_at=? WHERE workspace=? AND run_id=? AND generation=? AND state='reserved'").run(outcome==='result'?'completed':outcome==='failed'?'failed':'unknown',n,p.workspace,rid,g);
   this.log(p,rid,status);return this.runRow(p,rid);
  });
 }
}
