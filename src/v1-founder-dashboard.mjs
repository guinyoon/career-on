import {academyGate} from './academy-evidence.mjs';
import {readV1CompanyMetrics} from './v1-company-metrics.mjs';
import {readV1FounderReadiness} from './v1-founder-readiness.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';
import {toolAdmission} from './tool-catalog.mjs';
import {TASK_TRANSITIONS} from './work.mjs';
import {buildV1ReviewHandoffSummary} from './v1-review-handoff.mjs';
// Founder-facing, read-only dashboard projection. Never returns credentials or raw database rows.
const TASK_STATES=new Set(['open','in_progress','blocked','in_review','rework','completed','cancelled']);
const safeText=(v,fallback='')=>typeof v==='string'?v.slice(0,240):fallback;
const parse=(v)=>{try{return JSON.parse(v);}catch{return {};}};
const parseArray=(v)=>{try{const x=JSON.parse(v??'[]');return Array.isArray(x)?x:null;}catch{return null;}};
const count=(db,sql,...args)=>db.prepare(sql).get(...args)?.n??0;
const stateLabel={open:'대기',in_progress:'진행 중',blocked:'막힘',in_review:'검수 대기',rework:'보완 필요',completed:'완료',cancelled:'취소'};
const kindLabel={contest:'공모전',development:'개발',research:'조사',business:'사업 기획',internal:'내부 업무'};
const runActionLabel={queued:'작업 대기열 등록',started:'작업 시작',leased:'작업 배정',checkpoint:'작업 진행 기록',completed:'작업 완료',accepted:'검수 통과',rejected:'검수 반려',failed:'작업 실패',retry_wait:'재시도 대기'};
function activity(at,type,title,detail,status='info'){
 return {at:Number(at)||0,type,title:safeText(title,'활동 기록'),detail:safeText(detail),status};
}
export function readV1FounderDashboard(db,workspace,{now=Date.now()}={}){
 if(!db||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace)||!Number.isSafeInteger(now)||now<0)throw Error('explicit founder dashboard scope required');
 const projectRows=db.prepare('SELECT id,data,source_url,updated_at FROM project WHERE workspace=? ORDER BY updated_at DESC,id LIMIT 50').all(workspace);
 const projects=projectRows.map(row=>{const d=parse(row.data);return {id:row.id,title:safeText(d.title,row.id),kind:kindLabel[d.kind]??'기타',kindCode:d.kind??'unknown',status:safeText(d.status,'unknown'),sourceUrl:safeText(row.source_url??'', ''),updatedAt:row.updated_at,executionAuthorized:false};});
 const projectById=new Map(projects.map(p=>[p.id,p]));
 const taskRows=db.prepare('SELECT id,project_id,data,due_day,status,updated_at,version FROM task WHERE workspace=? ORDER BY updated_at DESC,id LIMIT 200').all(workspace);
 const statusRows=db.prepare('SELECT status,count(*) AS n FROM task WHERE workspace=? GROUP BY status').all(workspace),taskCounts={total:statusRows.reduce((n,x)=>n+x.n,0),waiting:0,inProgress:0,blocked:0,review:0,rework:0,completed:0,cancelled:0};
 for(const row of statusRows){if(row.status==='open')taskCounts.waiting=row.n;else if(row.status==='in_progress')taskCounts.inProgress=row.n;else if(row.status==='blocked')taskCounts.blocked=row.n;else if(row.status==='in_review')taskCounts.review=row.n;else if(row.status==='rework')taskCounts.rework=row.n;else if(row.status==='completed')taskCounts.completed=row.n;else if(row.status==='cancelled')taskCounts.cancelled=row.n;}
 const taskLabels={open:'대기',in_progress:'진행 중',blocked:'막힘',in_review:'검수 대기',rework:'보완 필요',completed:'완료',cancelled:'취소'};
 const grants=db.prepare("SELECT g.task_id,g.employee_id,g.task_version,g.project_version,e.role_slot,e.state,sw.state AS service_state,sw.allowed_tools,employeePrincipal.active AS employee_principal_active,t.version AS current_task_version,p.version AS current_project_version,p.data AS project_data FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN principal employeePrincipal ON employeePrincipal.workspace=e.workspace AND employeePrincipal.id=e.principal_id JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE g.workspace=? AND g.revoked_at IS NULL AND g.expires_at>? ORDER BY g.expires_at DESC,g.id").all(workspace,now);
 const validGrants=grants.filter(g=>{
  if(g.employee_principal_active!==1||g.task_version!==g.current_task_version||g.project_version!==g.current_project_version)return false;
  if(g.state==='active')return academyGate(db,workspace,g.employee_id)&&!requiresRevalidation(db,workspace,g.employee_id);
  if(g.state==='service'){
   const project=parse(g.project_data),plan=db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(workspace,g.task_id,g.current_task_version),allowed=parseArray(g.allowed_tools);
   return g.service_state==='active'&&project.kind==='internal'&&project.status==='active'&&!!plan&&!!allowed&&allowed.includes(plan.tool)&&toolAdmission(db,workspace,g.task_id,g.current_task_version)===true;
  }
  return false;
 });
 const grantByTask=new Map(validGrants.map(g=>[g.task_id,g]));
 const tasks=taskRows.map(row=>{
  const d=parse(row.data),state=TASK_STATES.has(row.status)?row.status:'unknown',p=projectById.get(row.project_id),g=grantByTask.get(row.id);
  return {id:row.id,title:safeText(d.title,row.id),projectId:row.project_id,projectTitle:p?.title??row.project_id,projectKind:p?.kind??'기타',status:state,statusLabel:taskLabels[state]??'상태 확인 필요',department:safeText(d.department,'-'),roleSlot:safeText(d.roleSlot,'-'),dueDay:row.due_day,updatedAt:row.updated_at,version:row.version,assignedRole:g?.role_slot??null,assignedEmployeeActive:['active','service'].includes(g?.state),hasActiveGrant:!!g};
 });
 const koreaNow=now+9*60*60*1000,today=new Date(koreaNow).toISOString().slice(0,10),dueSoonThrough=new Date(koreaNow+2*86400000).toISOString().slice(0,10);
 const alerts=[];
 for(const task of tasks){
  if(['completed','cancelled'].includes(task.status))continue;
  let kind,severity,title,detail;
  if(task.status==='in_review'){kind='review_required';severity='high';title='독립 검수 필요';detail='직원이 결과를 제출했습니다. 근거와 완료 기준을 확인해 주세요.';}
  else if(task.status==='blocked'){kind='blocked';severity='high';title='차단된 업무';detail='차단 사유와 선행 조건을 확인해 주세요.';}
  else if(task.dueDay&&task.dueDay<today){kind='overdue';severity='high';title='마감일 초과';detail='마감일 '+task.dueDay+'이 지났습니다. 일정과 우선순위를 확인해 주세요.';}
  else if(task.dueDay&&task.dueDay<=dueSoonThrough){kind='due_soon';severity='warning';title='마감 임박';detail='마감일 '+task.dueDay+'까지 2일 이내입니다.';}
  else if(task.status==='open'&&!task.hasActiveGrant){kind='unassigned';severity='info';title='직원 배정 대기';detail='적격 직원과 업무별 권한을 확인해 주세요.';}
  if(kind)alerts.push({id:task.id+':'+kind,kind,severity,title,detail,taskId:task.id,projectId:task.projectId,taskTitle:task.title,status:task.status,dueDay:task.dueDay,updatedAt:task.updatedAt});
 }
 const alertPriority={high:0,warning:1,info:2};
 alerts.sort((a,b)=>alertPriority[a.severity]-alertPriority[b.severity]||(a.dueDay??'9999-99-99').localeCompare(b.dueDay??'9999-99-99')||a.updatedAt.localeCompare(b.updatedAt));
 const alertCounts={total:alerts.length,reviewRequired:alerts.filter(x=>x.kind==='review_required').length,overdue:alerts.filter(x=>x.kind==='overdue').length,dueSoon:alerts.filter(x=>x.kind==='due_soon').length,blocked:alerts.filter(x=>x.kind==='blocked').length,unassigned:alerts.filter(x=>x.kind==='unassigned').length};
 const runRows=db.prepare("SELECT r.id,r.task_id,r.task_version,t.version AS current_task_version,r.status,r.priority,r.attempts,r.created_at,r.updated_at,r.lease_until,t.data task_data,t.project_id,p.data project_data FROM run r JOIN task t ON t.workspace=r.workspace AND t.id=r.task_id JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE r.workspace=? ORDER BY r.updated_at DESC LIMIT 50").all(workspace);
 const runs=runRows.map(r=>{const t=parse(r.task_data),p=parse(r.project_data);return {id:r.id,taskId:r.task_id,taskTitle:safeText(t.title,r.task_id),projectTitle:safeText(p.title,t.project_id),status:r.status,priority:r.priority,attempts:r.attempts,createdAt:r.created_at,updatedAt:r.updated_at,leaseUntil:r.lease_until,active:r.status==='running'&&r.task_version===r.current_task_version&&Number.isSafeInteger(r.lease_until)&&r.lease_until>now};});
 const runStatusRows=db.prepare('SELECT status,count(*) AS n FROM run WHERE workspace=? GROUP BY status').all(workspace),rawRunCounts=Object.fromEntries(runStatusRows.map(x=>[x.status,x.n]));
 const activeRunCount=count(db,"SELECT count(*) AS n FROM run r JOIN task t ON t.workspace=r.workspace AND t.id=r.task_id AND t.version=r.task_version WHERE r.workspace=? AND r.status='running' AND r.lease_until>?",workspace,now),runCounts={queued:(rawRunCounts.queued??0)+(rawRunCounts.retry_wait??0),running:activeRunCount,staleRunning:Math.max(0,(rawRunCounts.running??0)-activeRunCount),completed:(rawRunCounts.completed??0)+(rawRunCounts.accepted??0),failed:(rawRunCounts.failed??0)+(rawRunCounts.abandoned??0),resultReady:rawRunCounts.result_ready??0,unknownOutcome:rawRunCounts.blocked_unknown??0,stale:rawRunCounts.stale??0,other:runStatusRows.filter(x=>!['queued','retry_wait','running','completed','accepted','failed','abandoned','result_ready','blocked_unknown','stale'].includes(x.status)).reduce((n,x)=>n+x.n,0)};
 const employeeRows=db.prepare("SELECT e.id,e.role_slot,e.state,e.created_at,sw.state service_state FROM employee e LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE e.workspace=? ORDER BY e.role_slot").all(workspace);
 const employees=employeeRows.map(e=>({roleSlot:e.role_slot,department:e.role_slot?.slice(0,1)??'-',state:e.state,serviceActive:e.state==='service'&&e.service_state==='active',activeGrants:validGrants.filter(g=>g.employee_id===e.id).length,createdAt:e.created_at,actualExecutionAuthorized:false}));
 const employeeCounts={registered:employees.length,candidates:employees.filter(e=>e.state==='candidate').length,qualified:employees.filter(e=>e.state==='qualified').length,active:employees.filter(e=>e.state==='active'||e.serviceActive).length,withTaskGrant:employees.filter(e=>e.activeGrants>0).length};
 const activities=[];
 for(const row of db.prepare('SELECT at,result FROM management_cycle WHERE workspace=? ORDER BY at DESC LIMIT 8').all(workspace)){
  const result=parse(row.result),queued=Array.isArray(result.queued)?result.queued.length:Number(result.queued)||0;
  activities.push(activity(row.at,'management','회사 운영 점검 완료','새로 배정된 작업 '+queued+'건 · 미해결 문제 '+(Number(result.openIssues)||0)+'건'));
 }
 for(const row of db.prepare('SELECT l.at,l.action,l.detail,t.data task_data,p.data project_data FROM run_log l JOIN run r ON r.workspace=l.workspace AND r.id=l.run_id JOIN task t ON t.workspace=r.workspace AND t.id=r.task_id JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE l.workspace=? ORDER BY l.at DESC LIMIT 12').all(workspace)){
  const t=parse(row.task_data),p=parse(row.project_data),detail=parse(row.detail);
  activities.push(activity(row.at,'task',runActionLabel[row.action]??'작업 기록',safeText(t.title,'업무')+' · '+safeText(p.title,'프로젝트')+(detail?.message?' · '+safeText(detail.message):''),row.action==='failed'?'warning':'info'));
 }
 for(const row of db.prepare('SELECT a.at,a.action,s.work_order_no,s.title,s.classification FROM special_instruction_audit a JOIN special_instruction s ON s.workspace=a.workspace AND s.id=a.instruction_id WHERE a.workspace=? ORDER BY a.at DESC LIMIT 12').all(workspace)){
  const title=row.action==='received'?'새 업무 요청 접수':row.action==='updated'?'업무 요청 변경':'업무 요청 기록';
  activities.push(activity(row.at,'instruction',title,row.work_order_no+' · '+safeText(row.title)+' · '+(kindLabel[row.classification]??'업무')));
 }
 for(const row of db.prepare('SELECT at,action,resource FROM people_audit WHERE workspace=? ORDER BY at DESC LIMIT 8').all(workspace)){
  activities.push(activity(Date.parse(row.at)||0,'people','직원 정보 변경',safeText(row.action)+' · '+safeText(row.resource)));
 }
 activities.sort((a,b)=>b.at-a.at);
 const latestCycle=db.prepare('SELECT at FROM management_cycle WHERE workspace=? ORDER BY at DESC LIMIT 1').get(workspace)?.at??null;
 const completedCycles=count(db,'SELECT count(*) AS n FROM management_cycle WHERE workspace=?',workspace);
 const latestWork=db.prepare('SELECT max(at) AS at FROM run_log WHERE workspace=?').get(workspace)?.at??null;
 const latestRequest=db.prepare('SELECT max(at) AS at FROM special_instruction_audit WHERE workspace=?').get(workspace)?.at??null;
 const latestActivity=[latestCycle,latestWork,latestRequest].filter(Number.isFinite).sort((a,b)=>b-a)[0]??null;
 return {
  observedAt:now,
  metrics:readV1CompanyMetrics(db,workspace,{now}),
  readiness:readV1FounderReadiness(db,workspace,{now}),
  work:{counts:taskCounts,tasks:tasks.slice(0,60),alerts:alerts.slice(0,30),alertCounts,projects:projects.slice(0,40),runs:runs.slice(0,20),runCounts,activeRuns:runs.filter(r=>r.active),completedCycles,latestCycleAt:latestCycle,latestWorkAt:latestWork,latestActivityAt:latestActivity},
  employees:{counts:employeeCounts,items:employees},
  activity:activities.slice(0,20),
  truth:{databaseReadOnlyProjection:true,taskStatusSource:'task.status',executionSource:'run.status',employeeActivitySource:'employee + service_worker + active task grants',modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0}
 };
}

const safeLongText=(v,max=3000)=>typeof v==='string'?v.slice(0,max):'';
const runEventLabel={queued:'실행 대기열 등록',started:'실제 실행 시작',leased:'직원에게 실행 배정',checkpoint:'진행 상황 저장',completed:'실행 완료',accepted:'검수 통과',rejected:'검수 반려',failed:'실행 실패',retry_wait:'재시도 대기'};
const runStatusLabel={queued:'실행 대기',retry_wait:'재시도 대기',running:'실제 실행 중',completed:'실행 완료',accepted:'검수 통과',failed:'실행 실패',abandoned:'중단',result_ready:'결과 생성 · 검수 필요',blocked_unknown:'실행 결과 불명 · 확인 필요',stale:'업무 변경으로 무효화됨'};
export function readV1FounderTaskDetail(db,workspace,taskId,{now=Date.now(),reviewActorId=null}={}){
 if(!db||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace)||typeof taskId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(taskId)||!Number.isSafeInteger(now)||now<0)throw Error('explicit founder task scope required');
 const row=db.prepare('SELECT t.id,t.project_id,t.version,t.data,t.due_day,t.status,t.updated_at,p.version AS project_version,p.data AS project_data,p.source_url FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(workspace,taskId);
 if(!row)return null;
 const d=parse(row.data),p=parse(row.project_data),createdAt=db.prepare("SELECT min(at) AS at FROM work_history WHERE workspace=? AND entity='task' AND entity_id=?").get(workspace,taskId)?.at??row.updated_at;
 const grantRows=db.prepare("SELECT g.id,g.employee_id,g.expires_at,e.role_slot,e.state,sw.state AS service_state,sw.allowed_tools,pr.active AS employee_principal_active FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND g.project_version=? AND g.revoked_at IS NULL AND g.expires_at>? ORDER BY g.expires_at DESC,g.id").all(workspace,taskId,row.version,row.project_version,now);
 const grant=grantRows.find(g=>{if(g.employee_principal_active!==1)return false;if(g.state==='active')return academyGate(db,workspace,g.employee_id)&&!requiresRevalidation(db,workspace,g.employee_id);if(g.state==='service'){const plan=db.prepare('SELECT tool FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(workspace,taskId,row.version),allowed=parseArray(g.allowed_tools);return !!(g.service_state==='active'&&plan&&allowed&&allowed.includes(plan.tool)&&toolAdmission(db,workspace,taskId,row.version)===true&&p.kind==='internal'&&p.status==='active');}return false;})??null;
 const candidateEmployees=db.prepare("SELECT e.id,e.role_slot,e.created_at FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id WHERE e.workspace=? AND e.role_slot=? AND e.state='active' AND pr.active=1 ORDER BY e.id").all(workspace,d.roleSlot??'').filter(e=>academyGate(db,workspace,e.id)&&!requiresRevalidation(db,workspace,e.id)).map(e=>({employeeId:e.id,roleSlot:e.role_slot,createdAt:e.created_at}));
 const canGrant=['open','in_progress','rework'].includes(row.status)&&['intake','active','on_hold'].includes(p.status)&&!(p.status==='on_hold'&&taskId!=='INTAKE-'+row.project_id+'-VERIFY')&&!grant&&candidateEmployees.length>0;
 const bulkGrantCandidates=canGrant?db.prepare("SELECT t.id,t.version,t.data,t.due_day,t.status FROM task t WHERE t.workspace=? AND t.project_id=? AND t.id<>? AND t.status IN ('open','in_progress','rework') AND json_extract(t.data,'$.roleSlot')=? AND NOT EXISTS(SELECT 1 FROM task_grant g WHERE g.workspace=t.workspace AND g.task_id=t.id AND g.task_version=t.version AND g.project_version=? AND g.revoked_at IS NULL AND g.expires_at>?) ORDER BY CASE WHEN t.due_day IS NULL THEN 1 ELSE 0 END,t.due_day,t.id LIMIT 4").all(workspace,row.project_id,taskId,d.roleSlot??'',row.project_version,now).map(t=>{const value=parse(t.data);return {id:t.id,version:t.version,title:safeText(value.title,t.id),status:t.status,dueDay:t.due_day,roleSlot:safeText(value.roleSlot,'-')};}):[];
 const runs=db.prepare('SELECT id,task_version,status,priority,attempts,created_at,updated_at,lease_until FROM run WHERE workspace=? AND task_id=? ORDER BY created_at DESC LIMIT 20').all(workspace,taskId).map(r=>{const leaseLive=Number.isSafeInteger(r.lease_until)&&r.lease_until>now,versionCurrent=r.task_version===row.version,active=r.status==='running'&&leaseLive&&versionCurrent;return {id:r.id,taskVersion:r.task_version,status:r.status,statusLabel:r.status==='running'?(!versionCurrent?'업무 변경으로 무효화됨':active?'실제 실행 중':'임대 만료 · 확인 필요'):(runStatusLabel[r.status]??r.status),priority:r.priority,attempts:r.attempts,createdAt:r.created_at,updatedAt:r.updated_at,active,leaseExpired:r.status==='running'&&!leaseLive,versionStale:r.status==='running'&&!versionCurrent};});
 const events=db.prepare('SELECT l.action,l.at,l.detail FROM run_log l JOIN run r ON r.workspace=l.workspace AND r.id=l.run_id WHERE l.workspace=? AND r.task_id=? ORDER BY l.at DESC,l.seq DESC LIMIT 30').all(workspace,taskId).map(e=>{const detail=parse(e.detail);return {action:e.action,label:runEventLabel[e.action]??'실행 기록',at:e.at,detail:safeLongText(detail.message,600)};});
 const history=db.prepare("SELECT version,at,data FROM work_history WHERE workspace=? AND entity='task' AND entity_id=? ORDER BY version DESC LIMIT 30").all(workspace,taskId).map(h=>{
  const snapshot=parse(h.data),snapshotState=TASK_STATES.has(snapshot.status)?snapshot.status:'unknown';
  return {version:h.version,at:h.at,title:safeText(snapshot.title,row.id),status:snapshotState,statusLabel:stateLabel[snapshotState]??'상태 기록',roleSlot:safeText(snapshot.roleSlot,'-'),summary:h.version===1?'최초 등록':'변경 기록'};
 });
 const state=TASK_STATES.has(row.status)?row.status:'unknown',reviewBlockers=[];
 const allowedTransitions=(TASK_TRANSITIONS[state]??[]).filter(target=>!['completed','cancelled'].includes(p.status)&&!(p.status==='on_hold'&&target==='in_progress'&&taskId!=='INTAKE-'+row.project_id+'-VERIFY')&&!(target==='in_review'&&db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? LIMIT 1').get(workspace,taskId)));
 if(db.prepare('SELECT 1 FROM development_stage WHERE workspace=? AND task_id=?').get(workspace,taskId))reviewBlockers.push('개발 단계 전용 검수 경로 필요');
 if(db.prepare('SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=?').get(workspace,taskId))reviewBlockers.push('공모전 단계 전용 검수 경로 필요');
 if(db.prepare('SELECT 1 FROM business_intake WHERE workspace=? AND project_id=?').get(workspace,row.project_id))reviewBlockers.push('사업 기획 전용 검수 경로 필요');
 if(db.prepare('SELECT 1 FROM dependency_plan WHERE workspace=? AND task_id=?').get(workspace,taskId))reviewBlockers.push('의존성 계획 전용 검수 경로 필요');
 if(db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=?').get(workspace,taskId))reviewBlockers.push('도구 실행 영수증 검수 경로 필요');
 if(db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(workspace,taskId))reviewBlockers.push('창작 산출물 전용 검수 경로 필요');
 if(runs.length)reviewBlockers.push('AI 실행 결과 산출물 검수 경로 필요');
 const canReview=state==='in_review'&&typeof reviewActorId==='string'&&reviewActorId.length>0&&d.submittedBy!==reviewActorId;
 return {
  id:row.id,title:safeText(d.title,row.id),projectId:row.project_id,projectTitle:safeText(p.title,row.project_id),projectKind:kindLabel[p.kind]??'기타',projectSourceUrl:safeText(row.source_url??'', ''),
  status:state,statusLabel:stateLabel[state]??'상태 확인 필요',department:safeText(d.department,'-'),roleSlot:safeText(d.roleSlot,'-'),dueDay:row.due_day,createdAt,updatedAt:row.updated_at,version:row.version,
  description:safeLongText(d.description),acceptance:safeLongText(d.acceptance,2000),blockReason:safeLongText(d.blockReason,1000),evidence:safeLongText(d.evidence,2000),
  review:d.review&&typeof d.review==='object'?{decision:safeText(d.review.decision),reason:safeLongText(d.review.reason,1000),at:d.review.at??null}:null,
  submitted:Boolean(d.submittedBy),assignedRole:grant?.role_slot??null,assignedEmployeeActive:['active','service'].includes(grant?.state),hasActiveGrant:Boolean(grant),activeGrant:grant?{id:grant.id,employeeId:grant.employee_id,roleSlot:grant.role_slot,state:grant.state,expiresAt:grant.expires_at}:null,candidateEmployees,bulkGrantCandidates,canGrant,canRevoke:Boolean(grant),canReview,canApprove:canReview&&reviewBlockers.length===0,canRequestRework:canReview,allowedTransitions,canTransition:allowedTransitions.length>0,reviewBlockers,runs,events,history,
  reviewHandoff:state==='in_review'?buildV1ReviewHandoffSummary({id:row.id,version:row.version,status:state,statusLabel:stateLabel[state]??'상태 확인 필요',projectTitle:safeText(p.title,row.project_id),projectKind:kindLabel[p.kind]??'기타',projectSourceUrl:safeText(row.source_url??'', ''),roleSlot:safeText(d.roleSlot,'-'),dueDay:row.due_day,submitted:Boolean(d.submittedBy),description:safeLongText(d.description),acceptance:safeLongText(d.acceptance,2000),blockReason:safeLongText(d.blockReason,1000),evidence:safeLongText(d.evidence,2000),reviewBlockers,runs,events,history},{generatedAt:now}):null,
  truth:{taskStatusSource:'task.status',executionSource:'run.status + live lease',databaseReadOnlyProjection:true}
 };
}


const projectStateLabel={intake:'접수 단계',active:'진행 중',on_hold:'보류',completed:'완료',cancelled:'취소'};
export function readV1FounderProjectDetail(db,workspace,projectId,{now=Date.now()}={}){
 if(!db||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace)||typeof projectId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(projectId)||!Number.isSafeInteger(now)||now<0)throw Error('explicit founder project scope required');
 const row=db.prepare('SELECT id,version,data,source_url,updated_at FROM project WHERE workspace=? AND id=?').get(workspace,projectId);
 if(!row)return null;
 const d=parse(row.data),createdAt=db.prepare("SELECT min(at) AS at FROM work_history WHERE workspace=? AND entity='project' AND entity_id=?").get(workspace,projectId)?.at??row.updated_at;
 const grants=db.prepare("SELECT g.task_id,e.role_slot,e.state FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id WHERE g.workspace=? AND g.revoked_at IS NULL AND g.expires_at>?").all(workspace,now),grantByTask=new Map(grants.map(g=>[g.task_id,g]));
 const taskRows=db.prepare('SELECT id,version,data,due_day,status,updated_at FROM task WHERE workspace=? AND project_id=? ORDER BY updated_at DESC,id LIMIT 100').all(workspace,projectId);
 let dependencySpecs=[];
 const instruction=db.prepare('SELECT plan_json FROM special_instruction WHERE workspace=? AND project_id=?').get(workspace,projectId);
 if(instruction){try{dependencySpecs=parse(instruction.plan_json).tasks??[];}catch{dependencySpecs=[];}}
 else{
  const dependencyLine=String(d.notes??'').split('\n').find(x=>x.startsWith('taskDependencies='));
  if(dependencyLine){try{dependencySpecs=JSON.parse(dependencyLine.slice('taskDependencies='.length));}catch{dependencySpecs=[];}}
 }
 const specByKey=new Map(dependencySpecs.filter(x=>x&&typeof x.key==='string').map(x=>[x.key,x])),specByTaskId=new Map(dependencySpecs.filter(x=>x&&typeof x.taskId==='string').map(x=>[x.taskId,x])),taskById=new Map(taskRows.map(t=>[t.id,t]));
 const tasks=taskRows.map(t=>{
  const value=parse(t.data),state=TASK_STATES.has(t.status)?t.status:'unknown',grant=grantByTask.get(t.id),spec=specByTaskId.get(t.id);
  const prerequisites=(Array.isArray(spec?.dependsOn)?spec.dependsOn:[]).filter(key=>typeof key==='string').map(key=>{const predecessorSpec=specByKey.get(key),predecessor=predecessorSpec?.taskId?taskById.get(predecessorSpec.taskId):null,predecessorData=predecessor?parse(predecessor.data):null;return {key,title:safeText(predecessorSpec?.title??predecessorData?.title,key),taskId:predecessorSpec?.taskId??null,status:predecessor?.status??'not_created'};});
  const dependenciesReady=prerequisites.every(x=>x.status==='completed');
  return {id:t.id,title:safeText(value.title,t.id),status:state,statusLabel:stateLabel[state]??'상태 확인 필요',department:safeText(value.department,'-'),roleSlot:safeText(value.roleSlot,'-'),dueDay:t.due_day,updatedAt:t.updated_at,version:t.version,hasActiveGrant:Boolean(grant),assignedEmployeeActive:['active','service'].includes(grant?.state),prerequisites,dependencyStatus:prerequisites.length?(dependenciesReady?'satisfied':'waiting'):'none'};
 });
 const counts={total:tasks.length,waiting:0,inProgress:0,blocked:0,review:0,completed:0,cancelled:0};
 for(const task of tasks){if(task.status==='open')counts.waiting++;else if(task.status==='in_progress')counts.inProgress++;else if(task.status==='blocked')counts.blocked++;else if(task.status==='in_review'||task.status==='rework')counts.review++;else if(task.status==='completed')counts.completed++;else if(task.status==='cancelled')counts.cancelled++;}
 const history=db.prepare("SELECT version,at,data FROM work_history WHERE workspace=? AND entity='project' AND entity_id=? ORDER BY version DESC LIMIT 30").all(workspace,projectId).map(h=>{
  const snapshot=parse(h.data),state=projectStateLabel[snapshot.status]??'상태 기록';
  return {version:h.version,at:h.at,title:safeText(snapshot.title,row.id),status:state,summary:h.version===1?'프로젝트 등록':'프로젝트 정보 변경'};
 });
 return {
  id:row.id,title:safeText(d.title,row.id),kind:kindLabel[d.kind]??'기타',kindCode:safeText(d.kind,'unknown'),status:safeText(d.status,'unknown'),statusLabel:projectStateLabel[d.status]??'상태 확인 필요',
  department:safeText(d.department,'-'),sourceUrl:safeLongText(row.source_url??'',2048),notes:safeLongText(d.notes,3000),createdAt,updatedAt:row.updated_at,version:row.version,
  tasks,counts,history,truth:{databaseReadOnlyProjection:true,taskStatusSource:'task.status',projectStatusSource:'project.data.status',executionAuthorized:false}
 };
}
