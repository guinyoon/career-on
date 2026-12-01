import {randomUUID} from 'node:crypto';
import {DomainError} from './store.mjs';
import {Ops} from './ops.mjs';
import {routeStalledIssues} from './coordination.mjs';
import {captureKnowledge} from './knowledge.mjs';
import {settlePerformance} from './finance.mjs';
import {advanceBusiness,businessProjectGate} from './business.mjs';
import {toolAdmission} from './tool-catalog.mjs';
import {People} from './people.mjs';
import {dependencyGate} from './dependencies.mjs';
import {academyGate} from './academy-evidence.mjs';
import {reconcileResearch} from './research-execution.mjs';
import {advancePipeline} from './pipeline.mjs';
import {dispositionCurrent,unknownCounts} from './reconciliation.mjs';
import {contestStageGate} from './contest-workflow.mjs';
import {developmentStageGate} from './development-workflow.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const PERIOD=300000,MAX_WIP=2;
const executable=new Set(['open','in_progress','rework']);
const held=new Set(['completed','cancelled','on_hold']);
const route=Object.freeze({missing_grant:'M',unknown_outcome:'J',failed_run:'H',verify_deadline:'D',expired_task:'B',creative_limit:'B',tool_blocked:'H',capture_blocked:'J',review_pending:'J',approval_pending:'J',revalidation_required:'M',learning_triage:'M',dependency_blocked:'B',education_required:'M',research_unknown:'J',business_evidence_blocked:'J',contest_stage_blocked:'D',development_stage_blocked:'H'});
export class Management{
 constructor(store,{clock=()=>Date.now(),v1Only=false,localToolNames=null,availableWorkerIds=null,batchLimit=1}={}){this.store=store;this.db=store.db;this.clock=clock;this.v1Only=v1Only===true;this.localToolNames=localToolNames===null?null:new Set(localToolNames);this.availableWorkerIds=availableWorkerIds===null?null:new Set(availableWorkerIds);this.ops=new Ops(store,{clock});if(![1,2].includes(batchLimit)||batchLimit===2&&(!this.v1Only||this.localToolNames===null||this.availableWorkerIds===null))throw Error('invalid code-only batch limit');this.batchLimit=batchLimit;}
 dashboard(p){
  p=this.store.require(p,'work:read');
  const cycles=this.db.prepare('SELECT bucket,at,result FROM management_cycle WHERE workspace=? ORDER BY bucket DESC LIMIT 1').get(p.workspace);
  return {latestCycle:cycles?{bucket:cycles.bucket,at:cycles.at,...JSON.parse(cycles.result)}:null,
   issues:this.db.prepare("SELECT issue_key,department,kind,entity_id,first_at,last_at FROM management_issue WHERE workspace=? AND state='open' ORDER BY department,issue_key").all(p.workspace),
   liveModelsEnabled:false,externalAuthorized:false};
 }
 tick(p){
  p=this.store.require(p,'management:operate');
  if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated management service required');
  return this.ops.tx(()=>{
   const now=this.clock(),bucket=Math.floor(now/PERIOD);
   const old=this.db.prepare('SELECT result FROM management_cycle WHERE workspace=? AND bucket=?').get(p.workspace,bucket);
   if(old)return {...JSON.parse(old.result),replayed:true};
   // Maintenance never waits for a worker to become available.
   const recovered=this.ops.reconcileExpired(p,now);
   const tasks=this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? ORDER BY t.id').all(p.workspace);
   const runs=this.db.prepare('SELECT * FROM run WHERE workspace=? ORDER BY id').all(p.workspace);
   const byTask=new Map(runs.map(r=>[r.task_id+':'+r.task_version,r]));
   const issues=new Map(),add=(kind,entity)=>{const key=kind+':'+entity;issues.set(key,{kind,entity,department:route[kind]});};
   const research=reconcileResearch(this.db,p.workspace,now);for(const j of research.unknown)if(!dispositionCurrent(this.db,p.workspace,'research',j.id))add('research_unknown',j.id);
   const grants=this.db.prepare("SELECT g.task_id,g.task_version,g.project_version,e.role_slot,e.id AS employee_id,pr.id AS principal_id FROM task_grant g JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id WHERE g.workspace=? AND g.revoked_at IS NULL AND g.expires_at>? AND e.state='active' AND NOT EXISTS(SELECT 1 FROM revalidation_case rc WHERE rc.workspace=e.workspace AND rc.employee_id=e.id AND rc.state='open') AND pr.active=1 AND pr.scopes='[\"runtime:worker\"]'").all(p.workspace,now);
   for(const e of this.db.prepare("SELECT id FROM employee WHERE workspace=? AND state='active'").all(p.workspace))if(!academyGate(this.db,p.workspace,e.id))add('education_required',e.id);
   const valid=new Set(grants.filter(g=>(this.availableWorkerIds===null||this.availableWorkerIds.has(g.principal_id))&&academyGate(this.db,p.workspace,g.employee_id)&&(this.localToolNames===null||toolAdmission(this.db,p.workspace,g.task_id,g.task_version,g.principal_id)===true)).map(g=>[g.task_id,g.task_version,g.project_version,g.role_slot].join(':')));
   // Service identities are admitted only into the explicit bounded V1 code-only lane.
   if(this.v1Only&&this.localToolNames!==null){
    const people=new People(this.store,{clock:()=>now});
    const serviceGrants=this.db.prepare("SELECT g.id,g.task_id,g.task_version,g.project_version,e.role_slot,pr.id AS principal_id,pr.scopes FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id AND sw.state='active' JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id AND pr.active=1 JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN tool_plan tp ON tp.workspace=g.workspace AND tp.task_id=g.task_id AND tp.task_version=g.task_version WHERE g.workspace=? AND g.revoked_at IS NULL AND g.expires_at>? AND e.state='service' AND pr.scopes='[\"runtime:worker\"]'").all(p.workspace,now);
    for(const g of serviceGrants){
     if(this.availableWorkerIds!==null&&!this.availableWorkerIds.has(g.principal_id))continue;
     const worker={id:g.principal_id,workspace:p.workspace,scopes:g.scopes};
     const plan=this.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,g.task_id,g.task_version);
     if(!this.localToolNames.has(plan?.tool)||toolAdmission(this.db,p.workspace,g.task_id,g.task_version,worker.id)!==true)continue;
     if(people.findGrant(worker,g.task_id,g.task_version,g.id))valid.add([g.task_id,g.task_version,g.project_version,g.role_slot].join(':'));
    }
   }
   for(const c of this.db.prepare("SELECT id FROM revalidation_case WHERE workspace=? AND state='open'").all(p.workspace))add('revalidation_required',c.id);
   for(const c of this.db.prepare("SELECT l.artifact_id FROM learning_case l LEFT JOIN learning_triage t ON t.workspace=l.workspace AND t.artifact_id=l.artifact_id LEFT JOIN knowledge_quarantine q ON q.workspace=l.workspace AND q.artifact_id=l.artifact_id WHERE l.workspace=? AND t.artifact_id IS NULL AND q.artifact_id IS NULL").all(p.workspace))add('learning_triage',c.artifact_id);
   const activeProjects=new Set(),taskMap=new Map(tasks.map(t=>[t.id,t]));
   for(const r of runs){
    if(['queued','running','retry_wait'].includes(r.status)){
     const t=taskMap.get(r.task_id);if(t)activeProjects.add(t.project_id);
    }
    // Unknown results remain reviewable even after task revision changes.
    if(r.status==='blocked_unknown'&&!dispositionCurrent(this.db,p.workspace,'run',r.id))add('unknown_outcome',r.id);
    if(r.status==='failed')add('failed_run',r.id);
   }
   const pipeline=advancePipeline(this.store,p,now);
   for(const b of pipeline.blocks)add('capture_blocked',b.run_id);
   for(const a of pipeline.waiting){activeProjects.add(a.project_id);add(a.reviewed?'approval_pending':'review_pending',a.id);}
   const day=new Date(now+9*3600000).toISOString().slice(0,10);
   const eligible=[];
   for(const t of tasks){
    const project=JSON.parse(t.pd),data=JSON.parse(t.data);
    if(!executable.has(t.status)||held.has(project.status))continue;
    const key=t.id+':'+t.version;
    const businessGate=businessProjectGate(this.db,p.workspace,t.project_id,now);
    if(businessGate===false)add('business_evidence_blocked',t.project_id);
    const authorized=valid.has([t.id,t.version,t.pv,data.roleSlot].join(':'));
    if(!authorized)add('missing_grant',key);
    if(t.due_day&&t.due_day<day)add('expired_task',key);
    // Deliberately narrow pilot: existing internal, active, current, granted tasks only.
    // No contest direction changes, cross-department grants, external or paid actions.
    const creativeLimit=this.db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,t.id)&&runs.filter(r=>r.task_id===t.id).length>=3;
    if(creativeLimit&&!byTask.has(key))add('creative_limit',key);
    const toolBlocked=toolAdmission(this.db,p.workspace,t.id,t.version)===false;
    if(toolBlocked)add('tool_blocked',key);
    const developmentGate=developmentStageGate(this.db,p.workspace,t.id);
    if(developmentGate===false)add('development_stage_blocked',key);
    const contestGate=contestStageGate(this.db,p.workspace,t.id,now);
    if(contestGate===false)add('contest_stage_blocked',key);
    const dependencyBlocked=dependencyGate(this.db,p.workspace,t.id,t.version)===false;
    if(dependencyBlocked)add('dependency_blocked',key);
    const codePlan=this.localToolNames===null?null:this.db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
    const laneAllowed=this.localToolNames===null||!!codePlan&&this.localToolNames.has(codePlan.tool)&&toolAdmission(this.db,p.workspace,t.id,t.version)===true;
    if(authorized&&laneAllowed&&businessGate!==false&&!dependencyBlocked&&!toolBlocked&&!creativeLimit&&(project.kind==='internal'||project.kind==='contest'&&contestGate===true||project.kind==='development'&&developmentGate===true)&&project.status==='active'&&!byTask.has(key)&&(!t.due_day||t.due_day>=day))eligible.push(t);
   }
   for(const c of this.db.prepare('SELECT id,data FROM calendar WHERE workspace=?').all(p.workspace)){
    const e=JSON.parse(c.data);
    if(e.status==='tentative'&&e.kind==='application_deadline')add('verify_deadline',c.id);
   }
   eligible.sort((a,b)=>(a.due_day??'9999-12-31').localeCompare(b.due_day??'9999-12-31')||a.id.localeCompare(b.id));
   const queued=[];
   // At most two in the explicit local-code lane, otherwise one. Preserve the project WIP cap.
   for(const t of eligible){
    if(activeProjects.size>=MAX_WIP||activeProjects.has(t.project_id))continue;
    const rid='RUN-'+randomUUID();
    this.db.prepare("INSERT INTO run(workspace,id,task_id,task_version,status,priority,available_at,created_at,updated_at) VALUES(?,?,?,?,'queued',?,?,?,?)").run(p.workspace,rid,t.id,t.version,t.due_day===day?80:50,now,now,now);
    this.ops.log(p,rid,'queued','management:existing-grant');queued.push(rid);activeProjects.add(t.project_id);if(queued.length>=this.batchLimit)break;
   }
   for(const [key,v] of issues)this.db.prepare("INSERT INTO management_issue VALUES(?,?,?,?,?,'open',?,?) ON CONFLICT(workspace,issue_key) DO UPDATE SET first_at=CASE WHEN management_issue.state='resolved' THEN excluded.first_at ELSE management_issue.first_at END,state='open',last_at=excluded.last_at").run(p.workspace,key,v.department,v.kind,v.entity,now,now);
   for(const r of this.db.prepare("SELECT issue_key FROM management_issue WHERE workspace=? AND state='open'").all(p.workspace))if(!issues.has(r.issue_key))this.db.prepare("UPDATE management_issue SET state='resolved',last_at=? WHERE workspace=? AND issue_key=?").run(now,p.workspace,r.issue_key);
   const handoffs=routeStalledIssues(this.db,p,now);
   const knowledge=captureKnowledge(this.db,p.workspace,now);
   const performance=settlePerformance(this.db,p.workspace,now);
   const business=this.v1Only?{created:0,reason:"v2_deferred"}:advanceBusiness(this.store,p,now);
   const result={recovered,queued,openIssues:issues.size,handoffs,knowledge,performance,business,research:{recovered:research.recovered,unknown:unknownCounts(this.db,p.workspace,'research').unresolved,unknownTotal:research.unknown.length},pipeline:{captured:pipeline.captured,blocked:pipeline.blocked,awaitingReview:pipeline.waiting.filter(x=>!x.reviewed).length,awaitingApproval:pipeline.waiting.filter(x=>x.reviewed).length},founderNotificationSent:false,externalAuthorized:false,paidBudget:0};
   this.db.prepare('INSERT INTO management_cycle VALUES(?,?,?,?,?)').run(p.workspace,bucket,p.id,now,JSON.stringify(result));
   return result;
  });
 }
}
