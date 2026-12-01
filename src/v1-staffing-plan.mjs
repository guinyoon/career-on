import {roleSlot} from './roster.mjs';
import {academyGate} from './academy-evidence.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';

// Operational advice only. A matching role or grant is not an execution release.
export function v1StaffingPlan(db,workspace,now){
 const principals=db.prepare('SELECT id,scopes FROM principal WHERE workspace=? AND active=1').all(workspace);
 const scoped=scope=>principals.filter(p=>JSON.parse(p.scopes).includes(scope));
 const employees=db.prepare('SELECT e.*,pr.active AS identity_active,pr.scopes FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(workspace);
 const dedicated=e=>e.identity_active===1&&e.scopes==='["runtime:worker"]';
 const ready=new Set(employees.filter(e=>dedicated(e)&&e.state==='active'&&!requiresRevalidation(db,workspace,e.id)&&academyGate(db,workspace,e.id)).map(e=>e.id));
 const tasks=db.prepare("SELECT t.id,t.version,t.project_id,t.data,t.status,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.status IN ('open','in_progress','rework') ORDER BY t.id").all(workspace);
 const rows=[];
 for(const t of tasks){
  const task=JSON.parse(t.data),project=JSON.parse(t.pd),slot=roleSlot(task.roleSlot);
  if(['completed','cancelled'].includes(project.status))continue;
  const matching=employees.filter(e=>e.role_slot===task.roleSlot&&dedicated(e));
  const qualified=matching.filter(e=>ready.has(e.id));
  const grantRows=db.prepare("SELECT g.employee_id FROM task_grant g JOIN principal p ON p.workspace=g.workspace AND p.id=g.grantor AND p.active=1 WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND g.project_version=? AND g.revoked_at IS NULL AND g.expires_at>? AND EXISTS(SELECT 1 FROM json_each(p.scopes) WHERE value='people:grant')").all(workspace,t.id,t.version,t.pv,now);
  const currentGrant=grantRows.some(g=>qualified.some(e=>e.id===g.employee_id));
  const held=project.status==='on_hold';
  const action=held?'resolve_project_hold':!slot?'define_role':!matching.length?'recruit_exact_role':!qualified.length?'qualify_exact_role':!currentGrant?'independent_task_grant':'check_workflow_gates';
  rows.push({taskId:t.id,taskVersion:t.version,projectId:t.project_id,projectStatus:project.status,roleSlot:slot?.id??null,department:task.department,matchingIdentities:matching.length,recordedActiveEligible:qualified.length,currentGrant,action,executionAuthorized:false});
 }
 const groups=new Map();
 for(const row of rows){
  if(row.action!=='recruit_exact_role')continue;
  const entry=groups.get(row.roleSlot)??{roleSlot:row.roleSlot,department:row.department,role:roleSlot(row.roleSlot).role,taskCount:0,projectIds:[]};
  entry.taskCount++;if(!entry.projectIds.includes(row.projectId))entry.projectIds.push(row.projectId);
  groups.set(row.roleSlot,entry);
 }
 const pending=db.prepare("SELECT a.id,a.author,e.registered_by,n.enrolled_by FROM academy_attempt a JOIN employee e ON e.workspace=a.workspace AND e.id=a.employee_id JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND e.state='candidate' AND r.attempt_id IS NULL").all(workspace);
 const assessors=scoped('people:assess');
 return {tasks:rows,missingRoles:[...groups.values()].sort((a,b)=>b.taskCount-a.taskCount||a.roleSlot.localeCompare(b.roleSlot)),
  reviewCapacity:{pendingEducationAttempts:pending.length,activeAssessorIdentities:assessors.length,attemptsWithoutEligibleAssessor:pending.filter(a=>!assessors.some(p=>![a.author,a.registered_by,a.enrolled_by].includes(p.id))).length,activeGrantApproverIdentities:scoped('people:grant').length,activeArtifactReviewerIdentities:scoped('work:review').length,activeFinalApproverIdentities:scoped('work:approve').length,actualIndependenceVerified:false},
  recruitmentAuthorized:false,executionAuthorized:false};
}

