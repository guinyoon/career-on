import {randomUUID} from 'node:crypto';
import {bodyDigest} from './api-v1/idempotency.mjs';
import {validateContract} from './contract-validate.mjs';
import {approvedPlanningTaskData} from './planning-curriculum.mjs';
import {buildProjectProvisionRequest} from './planning-provision.mjs';
const KINDS=['channel','repository'],APPLICATION_ID=0x43525051;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u.test(x);
// Dedicated queue only. No operational runner or real provider is admitted by this candidate.
export class ProjectProvisionWorker {
 constructor(db,{workspace,loadApprovedTask,executor=null,simulationEnabled=false,clock=Date.now,leaseMs=30_000}={}){
  if(!id(workspace)||typeof loadApprovedTask!=='function'||typeof clock!=='function'||!Number.isSafeInteger(leaseMs)||leaseMs<100||leaseMs>60_000)throw Error('fixed workspace and approved task loader required');
  if(executor!==null&&(executor.mode!=='synthetic'||typeof executor.lookup!=='function'||typeof executor.create!=='function'))throw Error('synthetic executor only; operational adapters require separate implementation and GO-LIVE approval');
  const application=db.prepare('PRAGMA application_id').get().application_id;
  if(application!==APPLICATION_ID&&(application!==0||db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get()))throw Error('dedicated provision queue database required');
  db.exec(`PRAGMA application_id=${APPLICATION_ID}; CREATE TABLE IF NOT EXISTS provision_job (
   workspace TEXT NOT NULL, task_id TEXT NOT NULL, event TEXT NOT NULL, digest TEXT NOT NULL,
   state TEXT NOT NULL CHECK(state IN ('pending','unknown','completed','blocked')),
   steps TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0, last_attempt INTEGER NOT NULL DEFAULT 0, owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
   PRIMARY KEY(workspace,task_id)) STRICT;`);
  Object.assign(this,{db,workspace,loadApprovedTask,executor,simulationEnabled:simulationEnabled===true,clock,leaseMs});
 }
 async snapshot(taskId){
  if(!id(taskId))throw Error('invalid task identifier');
  const task=await this.loadApprovedTask(this.workspace,taskId);
  if(!task||task.id!==taskId)throw Error('current approved task required');
  const event=buildProjectProvisionRequest({workspace:this.workspace,task});
  return {event,digest:bodyDigest(event)};
 }
 async enqueue(taskId){
  const {event,digest}=await this.snapshot(taskId),saved=this.db.prepare('SELECT digest FROM provision_job WHERE workspace=? AND task_id=?').get(this.workspace,taskId);
  if(saved&&saved.digest!==digest)throw Error('approved snapshot changed');
  this.db.prepare("INSERT INTO provision_job(workspace,task_id,event,digest,state,steps) VALUES(?,?,?,?,'pending',?) ON CONFLICT(workspace,task_id) DO NOTHING").run(this.workspace,taskId,JSON.stringify(event),digest,JSON.stringify({channel:{state:'pending'},repository:{state:'pending'}}));
  const current=this.db.prepare('SELECT digest FROM provision_job WHERE workspace=? AND task_id=?').get(this.workspace,taskId);
  if(current.digest!==digest)throw Error('approved snapshot changed');
  return this.status(taskId);
 }
 status(taskId){
  const row=this.db.prepare('SELECT task_id AS taskId,state,steps,generation FROM provision_job WHERE workspace=? AND task_id=?').get(this.workspace,taskId);
  return row?{...row,steps:JSON.parse(row.steps)}:null;
 }
 claim(){
  const now=this.clock();
  if(!Number.isSafeInteger(now)||now<0)throw Error('invalid provision clock');
  return this.db.prepare(`UPDATE provision_job SET generation=generation+1,last_attempt=(SELECT COALESCE(MAX(last_attempt),0)+1 FROM provision_job WHERE workspace=?),owner=?,lease_until=?
   WHERE workspace=? AND task_id=(SELECT task_id FROM provision_job WHERE workspace=?
   AND state IN ('pending','unknown') AND lease_until<=? ORDER BY last_attempt,task_id LIMIT 1) AND lease_until<=?
   RETURNING *`).get(this.workspace,randomUUID(),now+this.leaseMs,this.workspace,this.workspace,now,now)??null;
 }
 save(claim,steps,state,{release=true}={}){
  const result=this.db.prepare('UPDATE provision_job SET steps=?,state=?,lease_until=?,owner=? WHERE workspace=? AND task_id=? AND generation=? AND owner=? AND lease_until>?').run(JSON.stringify(steps),state,release?0:claim.lease_until,release?null:claim.owner,this.workspace,claim.task_id,claim.generation,claim.owner,this.clock());
  return result.changes===1;
 }
 async valid(claim){
  try{return (await this.snapshot(claim.task_id)).digest===claim.digest&&bodyDigest(JSON.parse(claim.event))===claim.digest;}catch{return false;}
 }
 receipt(input,value){
  return value&&Object.keys(value).sort().join(',')==='id,key,kind,taskId,workspace'&&id(value.id)&&value.key===input.key&&value.kind===input.kind&&value.workspace===input.workspace&&value.taskId===input.taskId;
 }
 async tick(){
  if(!this.simulationEnabled||!this.executor)return {state:'disabled'};
  const claim=this.claim();if(!claim)return {state:'idle'};
  const steps=JSON.parse(claim.steps);
  if(!await this.valid(claim))return {state:this.save(claim,steps,'blocked')?'blocked':'fenced'};
  const validSteps=Object.keys(steps).sort().join(',')==='channel,repository'&&KINDS.every(k=>{const step=steps[k],input={workspace:this.workspace,taskId:claim.task_id,kind:k,key:'PROVISION-'+bodyDigest([this.workspace,claim.task_id,k]).slice(7)};return step&&(['pending','unknown'].includes(step.state)?Object.keys(step).join(',')==='state':step.state==='done'&&Object.keys(step).sort().join(',')==='receipt,state'&&this.receipt(input,step.receipt));});
  if(!validSteps)return {state:this.save(claim,steps,'blocked')?'blocked':'fenced'};
  const kind=KINDS.find(k=>steps[k].state!=='done');
  if(!kind)return {state:this.save(claim,steps,'completed')?'completed':'fenced'};
  const input={workspace:this.workspace,taskId:claim.task_id,kind,key:'PROVISION-'+bodyDigest([this.workspace,claim.task_id,kind]).slice(7)};
  let found;
  try{found=await this.executor.lookup(input);}catch{return {state:this.save(claim,steps,steps[kind].state==='unknown'?'unknown':'pending')?(steps[kind].state==='unknown'?'unknown':'pending'):'fenced'};}
  // Recheck both the approval and lease after the asynchronous lookup, before any create.
  if(!await this.valid(claim))return {state:this.save(claim,steps,'blocked')?'blocked':'fenced'};
  let outcome;
  if(found?.state==='found')outcome={state:'created',receipt:found.receipt};
  else if(found?.state==='absent'&&steps[kind].state==='pending'){
   steps[kind]={state:'unknown'};
   if(!this.save(claim,steps,'unknown',{release:false}))return {state:'fenced'};
   try{outcome=await this.executor.create(input);}catch{outcome={state:'unknown'};}
  }else outcome={state:'unknown'};
  if(outcome?.state==='created'&&this.receipt(input,outcome.receipt))steps[kind]={state:'done',receipt:outcome.receipt};
  else if(outcome?.state==='rejected')steps[kind]={state:'pending'};
  else steps[kind]={state:'unknown'};
  const state=KINDS.every(k=>steps[k].state==='done')?'completed':steps[kind].state==='unknown'?'unknown':'pending';
  return {state:this.save(claim,steps,state)?state:'fenced'};
 }
}

// Trusted operator binding: re-read real scoped ledgers; packet fields alone grant no authority.
// The caller supplies isolated, already-open stores. This helper never opens files or provisions identities.
export function createApprovedProvisionTaskLoader({store,principal,projectId,preparationDb}){
 const actor={id:principal?.id,workspace:principal?.workspace};
 store.require(actor,'work:read');if(!id(projectId))throw Error('fixed provision project required');
 return async(workspace,taskId)=>{
  try{
   const p=store.require(actor,'work:read');if(p.workspace!==workspace)return null;
   const row=store.db.prepare('SELECT id,project_id,status,data FROM task WHERE workspace=? AND id=? AND project_id=?').get(workspace,taskId,projectId);
   const project=store.db.prepare('SELECT data FROM project WHERE workspace=? AND id=?').get(workspace,projectId);
   if(!row||!['open','in_progress'].includes(row.status)||!project||['completed','cancelled','on_hold'].includes(JSON.parse(project.data).status))return null;
   const data=JSON.parse(row.data),projectData=JSON.parse(project.data),a=data.planningApproval;
   if(data.status!==row.status||!['contest','development'].includes(projectData.kind)||!a)return null;
   const d=preparationDb.prepare('SELECT * FROM prep_decision WHERE workspace=? AND decision_id=?').get(workspace,a.decisionId);
   if(!d||d.decision!=='approve'||d.scope!=='development'||d.proposal_id!==a.proposalId||d.version!==a.proposalVersion||d.proposal_digest!==a.proposalDigest||d.created_at!==a.approvedAt)return null;
   const delivered=preparationDb.prepare('SELECT 1 FROM prep_work_delivery w JOIN prep_pending_work i ON w.workspace=i.workspace AND w.intent_id=i.intent_id WHERE w.workspace=? AND w.task_id=? AND i.decision_id=?').get(workspace,taskId,d.decision_id);
   if(!delivered)return null;
   const base=preparationDb.prepare('SELECT p.document,r.opportunity_id,r.opportunity_revision FROM prep_proposal p JOIN prep_request r ON p.workspace=r.workspace AND p.request_id=r.request_id WHERE p.workspace=? AND p.proposal_id=?').get(workspace,d.proposal_id);
   const latest=preparationDb.prepare('SELECT MAX(version) AS n FROM prep_proposal_revision WHERE workspace=? AND proposal_id=?').get(workspace,d.proposal_id);
   const revision=preparationDb.prepare('SELECT MAX(revision) AS n FROM opportunity_revision_entry WHERE workspace=? AND opportunity_id=?').get(workspace,base?.opportunity_id??'');
   if(!base||Math.max(1,latest.n??1)!==d.version||revision.n!==base.opportunity_revision)return null;
   const raw=d.version===1?base.document:preparationDb.prepare('SELECT document FROM prep_proposal_revision WHERE workspace=? AND proposal_id=? AND version=?').get(workspace,d.proposal_id,d.version)?.document;
   const document=JSON.parse(raw),{digest,...unsigned}=document;
   if(!validateContract('proposal',document)||document.proposalId!==d.proposal_id||document.version!==d.version||document.opportunityRevision!==base.opportunity_revision||digest!==bodyDigest(unsigned)||digest!==d.proposal_digest)return null;
   const expected=approvedPlanningTaskData({proposalId:d.proposal_id,version:d.version,digest,decisionId:d.decision_id,approvedAt:d.created_at,planningKit:document.planningKit});
   if(bodyDigest(expected.planningApproval)!==bodyDigest(data.planningApproval)||bodyDigest(expected.developmentCurriculum)!==bodyDigest(data.developmentCurriculum))return null;
   return {id:row.id,...data};
  }catch{return null;}
 };
}
