import {contestStageGate} from './contest-workflow.mjs';
import {developmentStageGate} from './development-workflow.mjs';
import {intakeCandidate} from './v1-intake-candidates.mjs';
import {stageExecutionPreparation} from './v1-stage-routing.mjs';
// Bounded read-only workspace view. Never expose credentials, source bodies or local paths.
export function v1Readiness(db,w,now){
 const filter="workspace=? AND json_extract(data,'$.kind') IN ('contest','development')";
 const total=db.prepare('SELECT count(*) AS n FROM project WHERE '+filter).get(w).n;
 const projects=db.prepare('SELECT id,version,data FROM project WHERE '+filter+" ORDER BY CASE json_extract(data,'$.status') WHEN 'active' THEN 0 WHEN 'intake' THEN 1 ELSE 2 END,id LIMIT 100").all(w);
 const entries=projects.map(p=>{
  const d=JSON.parse(p.data),contest=d.kind==='contest',briefTable=contest?'contest_brief':'development_brief',approvalTable=contest?'contest_brief_approval':'development_approval',stageTable=contest?'contest_stage':'development_stage';
  const brief=db.prepare('SELECT b.body,b.digest,a.actor AS approver FROM '+briefTable+' b LEFT JOIN '+approvalTable+' a ON a.workspace=b.workspace AND a.project_id=b.project_id AND a.project_version=b.project_version WHERE b.workspace=? AND b.project_id=? AND b.project_version=?').get(w,p.id,p.version);
  const stages=db.prepare('SELECT s.stage,s.task_id,t.status FROM '+stageTable+' s JOIN task t ON t.workspace=s.workspace AND t.id=s.task_id WHERE s.workspace=? AND s.project_id=? AND s.project_version=? ORDER BY s.stage').all(w,p.id,p.version);
  const first=stages.find(t=>t.stage===(contest?'research':'baseline'));
  const gate=t=>{try{return (contest?contestStageGate(db,w,t.task_id,now):developmentStageGate(db,w,t.task_id))===true;}catch{return false;}};
  const current=!!brief?.approver&&!!first&&gate(first);
  const briefBody=contest&&brief?JSON.parse(brief.body):null;
  const deadlineKst=briefBody?.deadlineKst??null;
  const release=contest&&brief?db.prepare('SELECT 1 FROM contest_plan_release WHERE workspace=? AND project_id=? AND project_version=?').get(w,p.id,p.version):null;
  const ready=current?stages.filter(t=>['open','rework'].includes(t.status)&&gate(t)):[];
  const counts={total:stages.length,completed:stages.filter(t=>t.status==='completed').length,ready:ready.length};
  let next;
  if(d.status==='completed'||d.status==='cancelled')next='closed';
  else if(d.duplicateCandidate)next='resolve_duplicate';
  else if(d.status==='on_hold')next='review_hold';
  else if(d.status!=='active')next='verify_intake';
  else if(!brief)next='prepare_brief';
  else if(contest&&!['application_allowed','application_allowed_with_limits'].includes(briefBody?.productionPolicy?.aiUse))next='verify_ai_permission';
  else if(!brief.approver)next='independent_scope_approval';
  else if(!current)next='recheck_approved_scope';
  else if(counts.total>0&&counts.completed===counts.total)next='independent_delivery_review';
  else if(contest&&!release&&stages.some(t=>t.stage==='plan'&&t.status==='completed'))next='founder_plan_release';
  else if(ready.length)next='assign_or_execute';
  else next='inspect_work_or_dependencies';
  return {id:p.id,version:p.version,title:d.title,kind:d.kind,status:d.status,deadlineKst,intakeCandidate:contest?intakeCandidate(p.id,d.sourceUrl):null,briefApproved:!!brief?.approver,current,counts,readyStages:ready.map(t=>t.stage),executionPreparation:ready.map(t=>stageExecutionPreparation(d.kind,t.stage)).filter(Boolean),next};
 });
 return {release:'V1',scope:['software_development','contest_delivery'],v2Deferred:true,projectCount:total,displayed:entries.length,truncated:total>entries.length,projects:entries,actualModelExecutionVerified:false,externalAuthorized:false,productionReady:false};
}
