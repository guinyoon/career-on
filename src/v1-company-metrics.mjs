import {createHash} from 'node:crypto';
import {academyGate,academyReviewProgress} from './academy-evidence.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const departmentOf=v=>typeof v==='string'&&/^[A-N]$/.test(v)?v:'other';
export function readV1CompanyMetrics(db,workspace,{now=Date.now()}={}){
 if(!db||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace)||!Number.isSafeInteger(now)||now<0)throw Error('explicit metrics scope required');
 const departments=new Map();
 const row=d=>{d=departmentOf(d);if(!departments.has(d))departments.set(d,{department:d,total:0,completed:0,blocked:0,overdue:0,review:0,employees:0,qualified:0,acceptedArtifacts:0,reworkArtifacts:0,rewardPoints:0});return departments.get(d);};
 const today=new Date(now+9*3600000).toISOString().slice(0,10);
 for(const t of db.prepare("SELECT json_extract(data,'$.department') AS department,status,due_day,count(*) AS n FROM task WHERE workspace=? GROUP BY department,status,due_day").all(workspace)){
  const d=row(t.department);d.total+=t.n;if(t.status==='completed')d.completed+=t.n;if(t.status==='blocked')d.blocked+=t.n;if(t.status==='in_review')d.review+=t.n;if(!['completed','cancelled'].includes(t.status)&&t.due_day&&t.due_day<today)d.overdue+=t.n;
 }
 const training={candidates:0,awaitingReview:0,validatedStages:0,requiredStages:0,qualifiedActive:0,invalidatedStages:0,items:[]};
 for(const e of db.prepare('SELECT e.id,e.role_slot,e.state,p.active FROM employee e LEFT JOIN principal p ON p.workspace=e.workspace AND p.id=e.principal_id WHERE e.workspace=? ORDER BY e.role_slot,e.id').all(workspace)){
  const d=row(e.role_slot?.slice(0,1));d.employees++;
  if(e.state==='service')continue;
  const progress=academyReviewProgress(db,workspace,e.id),eligible=e.state==='active'&&e.active===1&&academyGate(db,workspace,e.id)&&!requiresRevalidation(db,workspace,e.id);
  if(eligible){d.qualified++;training.qualifiedActive++;}
  if(e.state==='candidate'){training.candidates++;training.requiredStages+=7;training.validatedStages+=progress.validated.length;}
  training.invalidatedStages+=progress.invalidated.length;
  const pending=db.prepare('SELECT 1 FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND r.attempt_id IS NULL LIMIT 1').get(workspace,e.id);
  if(e.state==='candidate'&&pending)training.awaitingReview++;
  if(training.items.length<200)training.items.push({roleSlot:e.role_slot,state:e.state,validatedStages:progress.validated.length,invalidatedStages:progress.invalidated.length,awaitingReview:!!pending,qualifiedActive:eligible});
 }
 for(const a of db.prepare("SELECT substr(e.role_slot,1,1) AS department,d.decision,count(*) AS n FROM artifact_decision d JOIN draft_artifact a ON a.workspace=d.workspace AND a.id=d.artifact_id JOIN employee e ON e.workspace=a.workspace AND e.principal_id=a.created_by LEFT JOIN knowledge_quarantine q ON q.workspace=a.workspace AND q.artifact_id=a.id WHERE d.workspace=? AND q.artifact_id IS NULL GROUP BY department,d.decision").all(workspace)){
  const d=row(a.department);if(a.decision==='accept')d.acceptedArtifacts+=a.n;if(a.decision==='rework')d.reworkArtifacts+=a.n;
 }
 for(const a of db.prepare("SELECT substr(e.role_slot,1,1) AS department,sum(r.points) AS n FROM reward_event r JOIN employee e ON e.workspace=r.workspace AND e.id=r.employee_id LEFT JOIN knowledge_quarantine q ON q.workspace=r.workspace AND q.artifact_id=r.artifact_id WHERE r.workspace=? AND q.artifact_id IS NULL GROUP BY department").all(workspace))row(a.department).rewardPoints=a.n??0;
 const gpt={prepared:0,review:0,approval:0,approved:0,rejected:0,stale:0,integrityError:0,providerMode:'manual_handoff',liveProviderConnected:false};
 for(const h of db.prepare("SELECT h.status,h.prompt,h.prompt_digest,h.response,h.response_digest,h.task_version,h.project_version,t.version AS tv,p.version AS pv,EXISTS(SELECT 1 FROM gpt_handoff_audit a WHERE a.workspace=h.workspace AND a.handoff_id=h.id AND a.action='final_approved') AS approved FROM gpt_handoff h LEFT JOIN task t ON t.workspace=h.workspace AND t.id=h.task_id LEFT JOIN project p ON p.workspace=h.workspace AND p.id=h.project_id WHERE h.workspace=?").all(workspace)){
  if(typeof h.prompt!=='string'||sha(h.prompt)!==h.prompt_digest||!(h.response===null?h.response_digest===null:typeof h.response==='string'&&sha(h.response)===h.response_digest)){gpt.integrityError++;continue;}
  if(h.task_version!==h.tv||h.project_version!==h.pv||h.status==='stale'){gpt.stale++;continue;}
  if(h.status==='prepared')gpt.prepared++;else if(h.status==='submitted_for_review')gpt.review++;else if(h.status==='accepted'){if(h.approved)gpt.approved++;else gpt.approval++;}else if(h.status==='rejected')gpt.rejected++;
 }
 return {departments:[...departments.values()].sort((a,b)=>a.department.localeCompare(b.department)),training,gpt,observedAt:now,performanceScore:null,automaticPromotion:false,rewardConvertibleToMoney:false,modelCalled:false};
}
