import {Academy,academyGate} from './academy.mjs';
import {requiresRevalidation} from './revalidation.mjs';

const STATUS_LABEL={open:'대기',in_progress:'진행 중',blocked:'막힘',in_review:'검수 대기',rework:'보완 필요',completed:'완료',cancelled:'취소'};
const parse=(value)=>{try{return JSON.parse(value);}catch{return {};}};
const safe=(value,max,fallback='')=>typeof value==='string'?value.slice(0,max):fallback;

/** Read-only employee portal projection. A stale task grant may expose recent review history, never task actions. */
export function readV1StaffPortal(store,principal,workspace,{now=Date.now()}={}){
 if(!store?.db||!principal||typeof principal!=='object'||principal.workspace!==workspace||principal.scopes!=='["runtime:worker"]'||!Number.isSafeInteger(now)||now<0)throw Object.assign(Error('invalid employee portal context'),{status:403});
 const db=store.db;
 const employee=db.prepare('SELECT e.id,e.role_slot,e.state,sw.state AS service_state FROM employee e LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE e.workspace=? AND e.principal_id=?').get(workspace,principal.id);
 if(!employee||!['active','service'].includes(employee.state)||(employee.state==='service'&&employee.service_state!=='active'))throw Object.assign(Error('active employee required'),{status:403});
 const academy=new Academy(store).state(principal,employee.id),canAct=employee.state==='active'&&academyGate(db,workspace,employee.id)&&!requiresRevalidation(db,workspace,employee.id);
 const historyCutoff=new Date(now-30*86400000).toISOString();
 const rows=db.prepare("SELECT t.id,t.version,t.status,t.data,t.due_day,t.updated_at,t.project_id,p.version project_version,p.data project_data,g.expires_at,g.task_version grant_task_version FROM task_grant g JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE g.workspace=? AND g.employee_id=? AND g.revoked_at IS NULL AND g.project_version=p.version AND ((g.task_version=t.version AND g.expires_at>? AND t.status NOT IN ('completed','cancelled')) OR (g.task_version=t.version-1 AND t.status IN ('completed','rework') AND t.updated_at>=?)) ORDER BY t.updated_at DESC,t.id LIMIT 50").all(workspace,employee.id,now,historyCutoff);
 const tasks=rows.map(row=>{
  const task=parse(row.data),project=parse(row.project_data);
  if(!['intake','active'].includes(project.status))return null;
  if(employee.state==='active'&&!canAct)return null;
  if(employee.state==='service'&&(project.kind!=='internal'||project.status!=='active'))return null;
  const currentGrant=row.grant_task_version===row.version&&row.expires_at>now&&!['completed','cancelled'].includes(row.status);
  const history=db.prepare("SELECT version,at,data FROM work_history WHERE workspace=? AND entity='task' AND entity_id=? ORDER BY version DESC LIMIT 10").all(workspace,row.id).map(entry=>{
   const snapshot=parse(entry.data),review=snapshot.review&&typeof snapshot.review==='object'?{decision:snapshot.review.decision,reason:safe(snapshot.review.reason,1000),at:snapshot.review.at??null}:null;
   return {version:entry.version,at:entry.at,status:snapshot.status,statusLabel:STATUS_LABEL[snapshot.status]??'상태 기록',evidence:safe(snapshot.evidence,2000),review};
  });
  const reviewFeedback=task.review&&typeof task.review==='object'?{decision:task.review.decision,reason:safe(task.review.reason,1000),at:task.review.at??null}:null;
  return {id:row.id,version:row.version,title:safe(task.title,240,row.id),projectId:row.project_id,projectTitle:safe(project.title,240,row.project_id),projectKind:project.kind??'unknown',status:row.status,statusLabel:STATUS_LABEL[row.status]??'상태 확인 필요',roleSlot:employee.role_slot,dueDay:row.due_day,updatedAt:row.updated_at,grantExpiresAt:row.expires_at,grantCurrent:currentGrant,description:safe(task.description,1800),acceptance:safe(task.acceptance,1000),reviewFeedback,history,canStart:canAct&&currentGrant&&['open','rework'].includes(row.status),canSubmit:canAct&&currentGrant&&row.status==='in_progress',executionAuthorized:false};
 }).filter(Boolean);
 const koreaNow=now+9*60*60*1000,today=new Date(koreaNow).toISOString().slice(0,10),dueSoonThrough=new Date(koreaNow+2*86400000).toISOString().slice(0,10),notifications=[];
 for(const task of tasks){
  if(task.reviewFeedback?.decision==='rework')notifications.push({id:task.id+':review:'+task.version,kind:'review_feedback',severity:'high',taskId:task.id,title:task.title,detail:task.reviewFeedback.reason||'검수자가 보완을 요청했습니다.',at:task.reviewFeedback.at});
  else if(task.status==='in_review')notifications.push({id:task.id+':review_wait:'+task.version,kind:'review_wait',severity:'info',taskId:task.id,title:task.title,detail:'결과 제출이 완료되었습니다. 독립 검수를 기다리고 있습니다.',at:task.updatedAt});
  else if(task.reviewFeedback?.decision==='pass')notifications.push({id:task.id+':review_pass:'+task.version,kind:'review_feedback',severity:'info',taskId:task.id,title:task.title,detail:task.reviewFeedback.reason||'검수자가 결과를 승인했습니다.',at:task.reviewFeedback.at});
  if(task.dueDay&&task.dueDay<today&&!['completed','cancelled'].includes(task.status))notifications.push({id:task.id+':overdue:'+task.dueDay,kind:'overdue',severity:'high',taskId:task.id,title:task.title,detail:'마감일 '+task.dueDay+'이 지났습니다.',at:task.updatedAt});
  else if(task.dueDay&&task.dueDay<=dueSoonThrough&&!['completed','cancelled'].includes(task.status))notifications.push({id:task.id+':due:'+task.dueDay,kind:'due_soon',severity:'warning',taskId:task.id,title:task.title,detail:'마감일 '+task.dueDay+'까지 2일 이내입니다.',at:task.updatedAt});
 }
 const timestamp=value=>typeof value==='number'?value:Date.parse(value??'')||0;notifications.sort((a,b)=>timestamp(b.at)-timestamp(a.at));
 return {roleSlot:employee.role_slot,state:employee.state,passed:academy.passed,nextStage:academy.nextStage,tasks,notifications:notifications.slice(0,30),executionAuthorized:false};
}
