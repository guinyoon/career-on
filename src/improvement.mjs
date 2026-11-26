import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const digest=p=>sha(JSON.stringify([p.baseline_id,p.task_id,p.target_version,p.project_version,p.change_plan]));
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
function artifact(db,w,id){
 const a=db.prepare("SELECT k.*,a.body,a.created_by,a.run_id,a.generation,c.project_version,r.actor AS reviewer,r.checks,d.actor AS final_actor,d.digest AS decision_digest,d.task_version AS final_version,h.data AS original_data FROM knowledge_record k JOIN draft_artifact a ON a.workspace=k.workspace AND a.id=k.artifact_id JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id JOIN work_history h ON h.workspace=k.workspace AND h.entity='task' AND h.entity_id=k.task_id AND h.version=k.task_version LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND k.artifact_id=? AND q.artifact_id IS NULL").get(w,id);
 if(!a||sha(a.body)!==a.digest||a.decision_digest!==a.digest||a.final_version!==a.task_version+1||!active(db,w,a.reviewer)||!active(db,w,a.final_actor)||new Set([a.created_by,a.reviewer,a.final_actor]).size!==3)return null;
 return a;
}
const comparable=(a,b)=>['title','acceptance','department','roleSlot'].every(k=>JSON.parse(a)[k]===JSON.parse(b)[k]);
function duration(db,w,a){
 const rows=db.prepare("SELECT seq,actor,action,at FROM run_log WHERE workspace=? AND run_id=? AND action IN ('claimed','result_ready') ORDER BY seq").all(w,a.run_id);
 if(rows.length!==2||rows[0].action!=='claimed'||rows[1].action!=='result_ready'||rows.some(r=>r.actor!==a.created_by)||!rows.every(r=>Number.isSafeInteger(r.at))||rows[1].at<rows[0].at)return null;
 return rows[1].at-rows[0].at;
}
export class Improvement{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 plan(p,id,input){
  p=this.store.require(p,'people:assess');if(!exact(input,['changePlan']))fail(400,'change plan required');
  const baselineId=text(id,80,'baseline artifact'),change=text(input.changePlan,2000,'change plan');
  return this.people.tx(()=>{
   const w=p.workspace,a=artifact(this.db,w,baselineId),triage=this.db.prepare("SELECT l.disposition FROM learning_triage l JOIN learning_case c ON c.workspace=l.workspace AND c.artifact_id=l.artifact_id WHERE l.workspace=? AND l.artifact_id=?").get(w,baselineId);
   if(!a||a.final_outcome!=='rework'||!triage||!['process_issue','tool_issue','skill_review_requested'].includes(triage.disposition))fail(409,'triaged rework required');
   if(a.created_by===p.id)fail(403,'independent plan required');
   const t=this.db.prepare('SELECT t.*,pr.version AS pv,pr.data AS pd FROM task t JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE t.workspace=? AND t.id=?').get(w,a.task_id);
   if(!t||t.version!==a.final_version||t.status!=='rework'||t.pv!==a.project_version||JSON.parse(t.pd).kind!=='internal'||JSON.parse(t.pd).status!=='active'||!comparable(a.original_data,t.data)||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(w,t.id,t.version))fail(409,'plan before comparable rework execution');
   if(this.db.prepare('SELECT 1 FROM improvement_plan WHERE workspace=? AND baseline_id=?').get(w,baselineId))fail(409,'immutable improvement plan');
   const x={baseline_id:baselineId,task_id:t.id,target_version:t.version,project_version:t.pv,change_plan:change};
   const d=digest(x);
   this.db.prepare('INSERT INTO improvement_plan VALUES(?,?,?,?,?,?,?,?,?)').run(w,baselineId,t.id,t.version,t.pv,p.id,change,d,this.clock());
   return {baselineId,targetVersion:t.version,digest:d,measuredEffect:null};
  });
 }
 review(p,id,input){
  p=this.store.require(p,'people:assess');if(!exact(input,['candidateId','digest','decision','reason'])||!['CONFIRMED_CHANGE','UNVERIFIED','REJECTED'].includes(input.decision))fail(400,'invalid review');
  const reason=text(input.reason,2000,'review reason'),candidateId=text(input.candidateId,80,'candidate artifact'),baselineId=text(id,80,'baseline artifact');
  return this.people.tx(()=>{
   const w=p.workspace,x=this.db.prepare('SELECT * FROM improvement_plan WHERE workspace=? AND baseline_id=?').get(w,baselineId);
   if(!x)fail(404,'improvement plan not found');
   const a=artifact(this.db,w,baselineId),b=artifact(this.db,w,candidateId);
   if(!a||!b||!active(this.db,w,x.actor)||digest(x)!==x.digest||input.digest!==x.digest||b.task_id!==x.task_id||b.task_version!==x.target_version||b.project_version!==x.project_version||b.final_outcome!=='accept'||b.review_outcome!=='PASS'||!comparable(a.original_data,b.original_data))fail(409,'comparable independently accepted correction required');
   if([x.actor,a.created_by,b.created_by,a.reviewer,a.final_actor,b.reviewer,b.final_actor].includes(p.id))fail(403,'separate improvement reviewer required');
   if(this.db.prepare('SELECT 1 FROM improvement_review WHERE workspace=? AND baseline_id=?').get(w,baselineId))fail(409,'immutable improvement review');
   const t=this.db.prepare('SELECT version,status FROM task WHERE workspace=? AND id=?').get(w,x.task_id);
   if(!t||t.version!==b.final_version||t.status!=='completed')fail(409,'current accepted correction required');
   const before=duration(this.db,w,a),after=duration(this.db,w,b);
   const comparison={baselineOutcome:a.review_outcome,candidateOutcome:b.review_outcome,baselineExecutionMs:before,candidateExecutionMs:after,executionDeltaMs:before===null||after===null?null:after-before,causalImprovementVerified:null,samplePairs:1};
   this.db.prepare('INSERT INTO improvement_review VALUES(?,?,?,?,?,?,?,?)').run(w,baselineId,candidateId,p.id,input.decision,reason,JSON.stringify(comparison),this.clock());
   return {baselineId,candidateId,decision:input.decision,comparison,actualCompetenceVerified:false};
  });
 }
 report(p){
  p=this.store.require(p,'work:read');
  const rows=this.db.prepare('SELECT p.baseline_id,p.task_id,p.target_version,p.digest,p.at,r.candidate_id,r.decision,r.comparison FROM improvement_plan p LEFT JOIN improvement_review r ON r.workspace=p.workspace AND r.baseline_id=p.baseline_id WHERE p.workspace=? ORDER BY p.at DESC,p.baseline_id LIMIT 200').all(p.workspace);
  const cases=rows.map(r=>({...r,comparison:r.comparison?JSON.parse(r.comparison):null,currentlySupported:!!(r.candidate_id&&artifact(this.db,p.workspace,r.baseline_id)&&artifact(this.db,p.workspace,r.candidate_id))}));
  return {cases,causalImprovementVerified:null,actualCompetenceVerified:false};
 }
}
