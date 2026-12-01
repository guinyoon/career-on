import {academyGate,CURRICULUM,academyReviewProgress} from './academy-evidence.mjs';
import {ROLE_CAPACITY} from './roster.mjs';
import {FIRST_CALL_UNRESOLVED_GATES} from './codex-pilot-readiness.mjs';
import {v1Readiness} from './v1-readiness.mjs';
import {v1StaffingPlan} from './v1-staffing-plan.mjs';
import {v1ProviderPlan} from './v1-model-plan.mjs';
// Candidate dates are informational only. Do not synthesize an exact deadline
// for a date-only source or automatically schedule/approve a submission.
function intakeTriage(project,now){
 const c=project.intakeCandidate;
 if(!c)return null;
 const day=new Date(now+9*3600000).toISOString().slice(0,10);
 const days=Math.round((Date.parse(c.deadlineDay)-Date.parse(day))/86400000);
 const exact=c.deadlineKst===null?null:Date.parse(c.deadlineKst);
 const duplicate=project.next==='resolve_duplicate';
 const closed=['completed','cancelled'].includes(project.status);
 const timing=days<0||exact!==null&&exact<=now?'candidate_elapsed':days===0?'candidate_today':days<=3?'candidate_within_3_days':'candidate_later';
 const priority=closed?'closed':duplicate?'duplicate_review':timing;
 return {sourceObservedDay:c.observedDay,candidateTitle:c.title,candidateDeadlineDay:c.deadlineDay,candidateDeadlineKst:c.deadlineKst,reportedTime:c.reportedTime??null,daysUntilCandidateDay:days,priority,missing:[...c.missing],officialUrls:[...c.officialUrls],reviewStatus:c.reviewStatus,deadlineApproved:false,eligibilityVerified:false,submissionAuthorized:false};
}
// Read-only projection of recorded facts. Never a credential, execution or approval.
export function companyNextActions(db,workspace,now=Date.now()){
 if(typeof workspace!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(workspace)||!Number.isSafeInteger(now)||now<0||now>8640000000000000-9*3600000)throw Error('explicit workspace and clock required');
 if(!db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace))throw Error('existing V1 workspace required');
 const count=(sql,...args)=>db.prepare(sql).get(workspace,...args).n;
 const employees=db.prepare('SELECT e.id,e.role_slot,e.state,pr.active AS identity_active,n.curriculum,EXISTS(SELECT 1 FROM revalidation_case c WHERE c.workspace=e.workspace AND c.employee_id=e.id AND c.state=\'open\') AS revalidation FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(workspace);
 const staff=employees.map(e=>{
  const progress=academyReviewProgress(db,workspace,e.id),passed=progress.validated;
  const next=[1,2,3,4,5,6,7].find(n=>!passed.includes(n))??null;
  const attempts=next===null?[]:db.prepare('SELECT a.attempt,r.decision FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.stage=? ORDER BY a.attempt DESC').all(workspace,e.id,next);
  const activeReady=e.state==='active'&&e.identity_active===1&&!e.revalidation&&academyGate(db,workspace,e.id);
  let action='inspect_employee_state';
  if(e.identity_active!==1)action='identity_inactive';
  else if(e.revalidation)action='revalidation_required';
  else if(e.curriculum!==CURRICULUM)action='curriculum_missing_or_stale';
  else if(progress.invalidated.length)action='education_review_invalidated';
  else if(e.state==='candidate')action=next===null?'independent_assessment':attempts[0]&&!attempts[0].decision?'independent_education_review':attempts.length>=3?'remediation_review':'await_released_training_transport';
  else if(e.state==='qualified')action='independent_activation';
  else if(activeReady)action='check_current_task_grants';
  return {roleSlot:e.role_slot,state:e.state,recordedPassedStages:progress.recorded.length,validatedPassedStages:passed.length,invalidatedStages:progress.invalidated,nextStage:next,nextAttempt:progress.invalidated.length||e.identity_active!==1||e.revalidation||e.curriculum!==CURRICULUM||next===null||attempts.length>=3||attempts[0]&&!attempts[0].decision?null:attempts.length+1,action,recordedActiveEligible:activeReady,actualCompetenceVerified:false,executionAuthorized:false};
 });
 const departments=Object.entries(ROLE_CAPACITY).map(([department,slots])=>{
  const rows=staff.filter(x=>x.roleSlot[0]===department);
  return {department,slots,registered:rows.length,recordedActiveEligible:rows.filter(x=>x.recordedActiveEligible).length,
   openTasks:count("SELECT count(*) AS n FROM task WHERE workspace=? AND json_extract(data,'$.department')=? AND status IN ('open','in_progress','rework')",department),
   openIssues:count("SELECT count(*) AS n FROM management_issue WHERE workspace=? AND department=? AND state='open'",department)};
 });
 const v1=v1Readiness(db,workspace,now);
 const projects=v1.projects.map(p=>({id:p.id,kind:p.kind,status:p.status,deadlineKst:p.deadlineKst,next:p.next,stageCounts:p.counts,readyStages:p.readyStages,intakeTriage:intakeTriage(p,now),executionAuthorized:false}));
 const rank={candidate_today:0,candidate_within_3_days:1,candidate_elapsed:2,candidate_later:3,duplicate_review:4,closed:5};
 const intakeReview=projects.filter(p=>p.intakeTriage).sort((a,b)=>rank[a.intakeTriage.priority]-rank[b.intakeTriage.priority]||a.intakeTriage.candidateDeadlineDay.localeCompare(b.intakeTriage.candidateDeadlineDay)||a.id.localeCompare(b.id)).map(p=>({id:p.id,...p.intakeTriage}));

 const last=db.prepare('SELECT at FROM management_cycle WHERE workspace=? ORDER BY at DESC LIMIT 1').get(workspace);
 return {workspace,observedAt:now,release:'V1',security:{noGo:true,unresolved:[...FIRST_CALL_UNRESOLVED_GATES],independentReviewRequired:true},staff,departments,staffing:v1StaffingPlan(db,workspace,now),modelPlan:v1ProviderPlan(),
  operations:{lastCycleAt:last?.at??null,recentCycleObserved:!!last&&last.at<=now&&now-last.at<=600000,queued:count("SELECT count(*) AS n FROM run WHERE workspace=? AND status IN ('queued','retry_wait')"),running:count("SELECT count(*) AS n FROM run WHERE workspace=? AND status='running'"),accepted:count("SELECT count(*) AS n FROM artifact_decision WHERE workspace=? AND decision='accept'"),openIssues:count("SELECT count(*) AS n FROM management_issue WHERE workspace=? AND state='open'")},
  delivery:{projectCount:v1.projectCount,truncated:v1.truncated,projects,intakeReview},
  business:{state:'V2_DEFERRED',recordedSignals:count('SELECT count(*) AS n FROM market_signal WHERE workspace=?'),recordedHypotheses:count('SELECT count(*) AS n FROM business_hypothesis WHERE workspace=?'),recordedIntakes:count('SELECT count(*) AS n FROM business_intake WHERE workspace=?'),marketValidated:false},
  modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0,externalAuthorized:false,productionAuthorized:false};
}
