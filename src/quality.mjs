import { createHash, randomUUID } from 'node:crypto';
import { DomainError, text } from './store.mjs';
import { WorkStore } from './work.mjs';
import { creativeGate } from './creative.mjs';
import {dependencyGate} from './dependencies.mjs';
import {businessProjectGate} from './business.mjs';
import {contestStageGate} from './contest-workflow.mjs';
import {developmentStageGate} from './development-workflow.mjs';
import {verifyToolResult} from './tool-catalog.mjs';
import {stageHandoffsComplete} from './stage-handoff.mjs';
import {officialResearchAccessComplete} from './official-source-access.mjs';
import {inspectPackageArtifact,packageInspectionCurrent} from './package-inspection.mjs';
import {inspectRepositoryArtifact,repositoryInspectionCurrent} from './repository-inspection.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const checks=['acceptance','evidence','safety'];
const digest=v=>createHash('sha256').update(v,'utf8').digest('hex');
export class Quality {
 constructor(store,{clock=Date.now,inspectionRoot=null,repositoryRoot=null}={}){this.store=store;this.db=store.db;this.clock=clock;this.inspectionRoot=inspectionRoot;this.repositoryRoot=repositoryRoot;}
 tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 current(p,a){
  const t=this.db.prepare('SELECT t.*,p.version AS project_version,p.data AS project_data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,a.task_id);
  if(!t||t.version!==a.task_version||!['open','in_progress','rework'].includes(t.status))fail(409,'stale task or project');
  const status=JSON.parse(t.project_data).status;
  if(['completed','cancelled'].includes(status)||status==='on_hold'&&a.task_id!=='INTAKE-'+t.project_id+'-VERIFY')fail(409,'stale task or project');
  return t;
 }
 artifact(p,id){const a=this.db.prepare('SELECT * FROM draft_artifact WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'artifactId'));if(!a)fail(404,'artifact not found');return a;}
 capture(p,runId){
  p=this.store.require(p,'work:write');
  return this.tx(()=>this.captureInTransaction(p,runId));
 }
 // Trusted service-only helper; HTTP capture still checks work:write above.
 captureInTransaction(p,runId){
   const r=this.db.prepare('SELECT * FROM run WHERE workspace=? AND id=?').get(p.workspace,text(runId,80,'runId'));
   if(!r)fail(404,'run not found');
   if(r.status!=='result_ready'||typeof r.result!=='string')fail(409,'run result not ready');
   const task=this.current(p,r);

   const binding=this.db.prepare('SELECT g.id,g.project_version FROM run_authorization ra JOIN task_grant g ON g.workspace=ra.workspace AND g.id=ra.grant_id WHERE ra.workspace=? AND ra.run_id=? AND ra.generation=? AND g.task_id=? AND g.task_version=?').get(p.workspace,r.id,r.generation,r.task_id,r.task_version);
   if(!binding||binding.project_version!==task.project_version)fail(409,'missing or stale execution authorization');
   const old=this.db.prepare('SELECT * FROM draft_artifact WHERE workspace=? AND run_id=?').get(p.workspace,r.id);

   const author=this.db.prepare("SELECT actor FROM run_log WHERE workspace=? AND run_id=? AND action='claimed' ORDER BY seq DESC LIMIT 1").get(p.workspace,r.id);
   if(!author)fail(409,'missing run author evidence');
   if(!officialResearchAccessComplete(this.db,p.workspace,r.id,r.generation,r.task_id,author.actor,this.clock(),{historical:true}))fail(409,'required official source access missing or stale');
   if(!stageHandoffsComplete(this.db,p.workspace,r.id,r.generation,r.task_id,author.actor,this.clock()))fail(409,'required predecessor handoffs missing or stale');
   if(!verifyToolResult(this.db,p.workspace,r.id,r.generation,r.task_id,r.task_version,r.result,author.actor))fail(409,'missing or mismatched deterministic tool receipt');
   if(old){if(old.body!==r.result||old.digest!==digest(r.result)||old.created_by!==author.actor)fail(409,'stored artifact mismatch');return old;}
   const id='ART-'+randomUUID();
   this.db.prepare('INSERT INTO draft_artifact VALUES(?,?,?,?,?,?,?,?,?,?)').run(p.workspace,id,r.id,r.task_id,r.task_version,r.generation,digest(r.result),r.result,author.actor,new Date().toISOString());
   this.db.prepare('INSERT INTO artifact_context VALUES(?,?,?,?)').run(p.workspace,id,binding.id,binding.project_version);
   return this.artifact(p,id);
 }
 boundCurrent(p,a){
  const task=this.current(p,a),ctx=this.db.prepare('SELECT * FROM artifact_context WHERE workspace=? AND artifact_id=?').get(p.workspace,a.id);
  if(!ctx||ctx.project_version!==task.project_version)fail(409,'missing or stale artifact context');
  return task;
 }
 list(p){
  p=this.store.require(p,'work:read');
  return this.db.prepare('SELECT a.id,a.run_id,a.task_id,a.task_version,a.digest,a.created_by,a.created_at,r.decision,r.actor AS reviewer,r.at AS reviewed_at,d.decision AS final_decision FROM draft_artifact a LEFT JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? ORDER BY a.created_at,a.id').all(p.workspace);
 }
 get(p,id){p=this.store.require(p,'work:read');const a=this.artifact(p,id);const review=this.db.prepare('SELECT * FROM artifact_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id);const decision=this.db.prepare('SELECT * FROM artifact_decision WHERE workspace=? AND artifact_id=?').get(p.workspace,id);return {...a,review:review?{...review,checks:JSON.parse(review.checks)}:null,decision:decision??null};}
 inspectPackage(p,id,input){
  p=this.store.require(p,'delivery:inspect');this.store.require(p,'work:review');
  if(!input||typeof input!=='object'||Object.keys(input).length!==1||typeof input.digest!=='string')fail(400,'artifact digest required');
  return this.tx(()=>{
   const a=this.artifact(p,id);this.boundCurrent(p,a);
   if(a.digest!==input.digest||!stageHandoffsComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock()))fail(409,'current artifact required');
   return inspectPackageArtifact(this.db,p.workspace,a,p.id,this.inspectionRoot,this.clock());
  });
 }
 inspectRepository(p,id,input){
  p=this.store.require(p,'development:inspect');this.store.require(p,'work:review');
  if(!input||typeof input!=='object'||Object.keys(input).length!==1||typeof input.digest!=='string')fail(400,'artifact digest required');
  return this.tx(()=>{
   const a=this.artifact(p,id);this.boundCurrent(p,a);
   if(a.digest!==input.digest||!stageHandoffsComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock()))fail(409,'current artifact required');
   return inspectRepositoryArtifact(this.db,p.workspace,a,p.id,this.repositoryRoot,this.clock());
  });
 }
 decide(p,id,input){
  p=this.store.require(p,'work:approve');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['digest','expectedVersion','decision','reason'].includes(k)))fail(400,'invalid decision');
  const reason=text(input.reason,2000,'decision reason'),decision=input.decision;
  if(!['accept','rework'].includes(decision)||!Number.isInteger(input.expectedVersion))fail(400,'invalid decision or version');
  return this.tx(()=>{
   const a=this.artifact(p,id);
   const r=this.db.prepare('SELECT * FROM artifact_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id);
   if(!r)fail(409,'review required');
   if([r.actor,a.created_by].includes(p.id)||this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(p.workspace,a.run_id,p.id))fail(403,'independent final approver required');
   if(input.digest!==a.digest||digest(a.body)!==a.digest||input.expectedVersion!==a.task_version)fail(409,'artifact digest or version mismatch');
   const prior=this.db.prepare('SELECT * FROM artifact_decision WHERE workspace=? AND artifact_id=?').get(p.workspace,id);
   if(prior){if(prior.actor!==p.id||prior.decision!==decision||prior.reason!==reason)fail(409,'decision immutable');return {id,decision,taskVersion:prior.task_version,externalAuthorized:false};}
   const t=this.boundCurrent(p,a);
   if(decision==='accept'&&(r.decision!=='PASS'||!checks.every(k=>JSON.parse(r.checks)[k]==='PASS')))fail(409,'mandatory review not passed');
   if(decision==='accept'&&!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,r.actor))fail(409,'reviewer no longer active');
   if(decision==='accept'&&!officialResearchAccessComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock(),{historical:true}))fail(409,'required official source access missing or stale');
   if(decision==='accept'&&!stageHandoffsComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock()))fail(409,'required predecessor handoffs missing or stale');
   if(decision==='accept'&&developmentStageGate(this.db,p.workspace,a.task_id)===false)fail(409,'development stage prerequisites not ready');
   if(decision==='accept'&&contestStageGate(this.db,p.workspace,a.task_id,this.clock())===false)fail(409,'contest requirements or stage prerequisites not ready');
   if(decision==='accept'&&dependencyGate(this.db,p.workspace,a.task_id,a.task_version)===false)fail(409,'workflow dependency not ready');
   if(decision==='accept'){const gate=businessProjectGate(this.db,p.workspace,t.project_id,this.clock());if(gate===false||gate===true&&JSON.parse(t.project_data).status!=='active')fail(409,'business evidence or activation required');}
    if(decision==='accept'&&!verifyToolResult(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.task_version,a.body,a.created_by))fail(409,'deterministic tool evidence no longer valid');
   if(decision==='accept'&&!packageInspectionCurrent(this.db,p.workspace,a,this.inspectionRoot,{finalActor:p.id,now:this.clock()}))fail(409,'current independent package inspection required');
   if(decision==='accept'&&!repositoryInspectionCurrent(this.db,p.workspace,a,this.repositoryRoot,{finalActor:p.id,now:this.clock()}))fail(409,'current independent repository inspection required');
   if(decision==='accept')creativeGate(this.db,p,a,t);
   const at=new Date().toISOString(),data=JSON.parse(t.data);
   data.status=decision==='accept'?'completed':'rework';
   data.evidence='artifact:'+a.id+' sha256:'+a.digest;data.submittedBy=a.created_by;data.blockReason=null;
   data.review={actor:r.actor,decision:r.decision,reason:r.reason,at:r.at};
   const saved=new WorkStore(this.store).saveTask(p,t,data,'task.artifact_decided');
   this.db.prepare('INSERT INTO artifact_decision VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,reason,a.digest,saved.version,at);
   return {id,decision,taskVersion:saved.version,externalAuthorized:false};
  });
 }
 review(p,id,input){
  p=this.store.require(p,'work:review');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['digest','checks','reason'].includes(k)))fail(400,'invalid review');
  const c=input.checks;
  if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==checks.length||checks.some(k=>!['PASS','FAIL','UNVERIFIED'].includes(c[k])))fail(400,'all mandatory checks required');
  const reason=text(input.reason,2000,'reason');
  return this.tx(()=>{
   const a=this.artifact(p,id);this.boundCurrent(p,a);
   if(a.created_by===p.id||this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(p.workspace,a.run_id,p.id))fail(403,'self review forbidden');
   if(input.digest!==a.digest||digest(a.body)!==a.digest)fail(409,'artifact digest mismatch');
   if(this.db.prepare('SELECT 1 FROM artifact_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id))fail(409,'immutable review already recorded');
   if(checks.every(k=>c[k]==='PASS')&&!packageInspectionCurrent(this.db,p.workspace,a,this.inspectionRoot,{now:this.clock()}))fail(409,'current independent package inspection required');
   if(checks.every(k=>c[k]==='PASS')&&!repositoryInspectionCurrent(this.db,p.workspace,a,this.repositoryRoot,{now:this.clock()}))fail(409,'current independent repository inspection required');
   const decision=checks.every(k=>c[k]==='PASS')&&officialResearchAccessComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock(),{historical:true})&&stageHandoffsComplete(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.created_by,this.clock())&&verifyToolResult(this.db,p.workspace,a.run_id,a.generation,a.task_id,a.task_version,a.body,a.created_by)?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO artifact_review VALUES(?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,JSON.stringify(c),reason,new Date().toISOString());
   return {id,decision,checks:c,externalAuthorized:false};
  });
 }
}
