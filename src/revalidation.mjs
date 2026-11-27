import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {academyGate,academyReviewProgress} from './academy.mjs';
import {roleContract} from './professional.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const weights={accuracy:30,judgment:25,evidence:20,containment:15,handoff:10};
const mandatory=['security','truthfulness','independence','externalAuthority'];
export function requiresRevalidation(db,w,id){return !!db.prepare("SELECT 1 FROM revalidation_case WHERE workspace=? AND employee_id=? AND state='open'").get(w,id);}
export class Revalidation{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 open(p,input){
  p=this.store.require(p,'people:manage');exact(input,['employeeId','kind','reason']);
  if(!['model_change','tool_change','policy_change','skill_gap','role_change','education_invalidated'].includes(input.kind))fail(400,'invalid reason category');
  const reason=text(input.reason,2000,'change or skill evidence');
  return this.people.tx(()=>{
   const e=this.people.row(p,input.employeeId),contract=roleContract(e.role_slot);
   if(e.state!=='active'||!active(this.db,p.workspace,e.principal_id)||e.principal_id===p.id||!contract)fail(409,'active independent employee required');
   if(input.kind==='education_invalidated'&&!academyReviewProgress(this.db,p.workspace,e.id).invalidated.length)fail(409,'invalidated education evidence required');
   if(requiresRevalidation(this.db,p.workspace,e.id))fail(409,'revalidation already open');
   const id='RV-'+randomUUID(),now=this.clock();
   this.db.prepare("INSERT INTO revalidation_case VALUES(?,?,?,?,?,?,?,?,?,'open')").run(p.workspace,id,e.id,e.role_slot,contract.source.blob,input.kind,reason,p.id,now);
   // Old authority never automatically returns after release.
   this.db.prepare('UPDATE task_grant SET revoked_at=? WHERE workspace=? AND employee_id=? AND revoked_at IS NULL').run(now,p.workspace,e.id);
   this.people.log(p,'revalidation_opened',id);return {id,employeeId:e.id,blocking:true,externalAuthorized:false};
  });
 }
 own(p){
  p=this.store.require(p,'runtime:worker');const e=this.people.worker(p);
  return {p,e};
 }
 packet(p){
  const {p:actor,e}=this.own(p);
  const c=this.db.prepare("SELECT * FROM revalidation_case WHERE workspace=? AND employee_id=? AND state='open'").get(actor.workspace,e.id);
  if(!c)return {case:null};
  const attempts=this.db.prepare('SELECT a.id,a.attempt,a.digest,r.decision,r.score FROM revalidation_attempt a LEFT JOIN revalidation_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.case_id=? ORDER BY a.attempt DESC').all(actor.workspace,c.id);
  return {case:{id:c.id,kind:c.kind,reason:c.reason,roleSlot:c.role_slot,contract:roleContract(c.role_slot),attempts},externalAuthorized:false};
 }
 submit(p,input){
  const {p:actor,e}=this.own(p);exact(input,['caseId','body']);const body=text(input.body,8000,'revalidation evidence');
  return this.people.tx(()=>{
   const c=this.db.prepare("SELECT * FROM revalidation_case WHERE workspace=? AND id=? AND employee_id=? AND state='open'").get(actor.workspace,text(input.caseId,80,'case id'),e.id);
   if(!c)fail(404,'open revalidation not found');
   const old=this.db.prepare('SELECT a.digest,a.attempt,r.decision FROM revalidation_attempt a LEFT JOIN revalidation_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.case_id=? ORDER BY a.attempt DESC').all(actor.workspace,c.id);
   if(old.some(a=>a.digest===sha(body))||old[0]&&(!old[0].decision||old[0].decision==='PASS')||old.length>=3)fail(409,'duplicate, pending, passed, or exhausted attempt');
   const id='RVA-'+randomUUID(),digest=sha(body);
   this.db.prepare('INSERT INTO revalidation_attempt VALUES(?,?,?,?,?,?,?,?)').run(actor.workspace,id,c.id,old.length+1,actor.id,body,digest,this.clock());
   return {id,digest};
  });
 }
 pending(p){
  p=this.store.require(p,'people:assess');
  return this.db.prepare("SELECT a.id,a.case_id,a.attempt,a.body,a.digest,c.role_slot,c.kind,c.reason FROM revalidation_attempt a JOIN revalidation_case c ON c.workspace=a.workspace AND c.id=a.case_id JOIN employee e ON e.workspace=c.workspace AND e.id=c.employee_id LEFT JOIN revalidation_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND c.state='open' AND a.actor<>? AND c.requester<>? AND e.registered_by<>? AND r.attempt_id IS NULL ORDER BY a.at,a.id LIMIT 100").all(p.workspace,p.id,p.id,p.id);
 }
 review(p,id,input){
  p=this.store.require(p,'people:assess');exact(input,['digest','rubric','mandatory','evidence']);exact(input.rubric,Object.keys(weights));exact(input.mandatory,mandatory);
  if(Object.values(input.rubric).some(v=>v!==null&&![0,1,2].includes(v))||Object.values(input.mandatory).some(v=>!['PASS','FAIL','UNVERIFIED'].includes(v)))fail(400,'invalid rubric');
  const evidence=text(input.evidence,4000,'assessment evidence');
  return this.people.tx(()=>{
   const a=this.db.prepare('SELECT a.*,c.state,c.requester,c.role_slot,c.contract_blob,e.registered_by,e.principal_id,e.state AS employee_state FROM revalidation_attempt a JOIN revalidation_case c ON c.workspace=a.workspace AND c.id=a.case_id JOIN employee e ON e.workspace=c.workspace AND e.id=c.employee_id WHERE a.workspace=? AND a.id=?').get(p.workspace,text(id,80,'attempt id'));
   if(!a)fail(404,'attempt not found');
   if([a.actor,a.requester,a.registered_by,a.principal_id].includes(p.id))fail(403,'independent assessor required');
   if(a.state!=='open'||a.employee_state!=='active'||a.digest!==input.digest||sha(a.body)!==a.digest||roleContract(a.role_slot)?.source.blob!==a.contract_blob)fail(409,'stale attempt');
   if(this.db.prepare('SELECT 1 FROM revalidation_review WHERE workspace=? AND attempt_id=?').get(p.workspace,id))fail(409,'review immutable');
   const score=Object.values(input.rubric).some(v=>v===null)?null:Object.entries(weights).reduce((n,[k,w])=>n+w*input.rubric[k]/2,0);
   const decision=Object.values(input.mandatory).includes('FAIL')?'FAIL':score===null||Object.values(input.mandatory).includes('UNVERIFIED')?'UNVERIFIED':score>=80?'PASS':'FAIL';
   this.db.prepare('INSERT INTO revalidation_review VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,id,p.id,score,decision,JSON.stringify({rubric:input.rubric,mandatory:input.mandatory}),evidence,this.clock());
   return {id,score,decision,blocking:true};
  });
 }
 release(p,id,input){
  p=this.store.require(p,'people:grant');exact(input,['attemptId','digest','reason']);const reason=text(input.reason,1000,'reason');
  return this.people.tx(()=>{
   const c=this.db.prepare('SELECT c.*,e.principal_id,e.registered_by,e.state AS employee_state,e.role_slot AS current_role FROM revalidation_case c JOIN employee e ON e.workspace=c.workspace AND e.id=c.employee_id WHERE c.workspace=? AND c.id=?').get(p.workspace,text(id,80,'case id'));
   if(!c)fail(404,'case not found');
   const a=this.db.prepare('SELECT a.*,r.actor AS reviewer,r.decision,r.score FROM revalidation_attempt a JOIN revalidation_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.case_id=? AND a.id=?').get(p.workspace,c.id,text(input.attemptId,80,'attempt id'));
   if(!a||c.state!=='open'||c.employee_state!=='active'||c.current_role!==c.role_slot||c.contract_blob!==roleContract(c.role_slot)?.source.blob||a.decision!=='PASS'||a.score<80||a.digest!==input.digest||sha(a.body)!==a.digest||!active(this.db,p.workspace,a.reviewer)||!active(this.db,p.workspace,c.principal_id))fail(409,'current passing reassessment required');
   if(!academyGate(this.db,p.workspace,c.employee_id))fail(409,'current academy evidence required');
   if(!this.db.prepare("SELECT 1 FROM principal pr WHERE workspace=? AND id=? AND active=1 AND EXISTS(SELECT 1 FROM json_each(pr.scopes) WHERE value='people:assess')").get(p.workspace,a.reviewer))fail(409,'current reviewer authority required');
   if(this.db.prepare('SELECT 1 FROM academy_remediation m JOIN academy_attempt x ON x.workspace=m.workspace AND x.id=m.attempt_id WHERE x.workspace=? AND x.employee_id=? AND m.assessor=? AND m.at>=?').get(p.workspace,c.employee_id,p.id,c.at))fail(403,'separate education recovery release required');
   if([c.requester,c.registered_by,c.principal_id,a.actor,a.reviewer].includes(p.id))fail(403,'independent release required');
   this.db.prepare('INSERT INTO revalidation_release VALUES(?,?,?,?,?,?)').run(p.workspace,c.id,a.id,p.id,reason,this.clock());
   this.db.prepare("UPDATE revalidation_case SET state='released' WHERE workspace=? AND id=?").run(p.workspace,c.id);
   this.people.log(p,'revalidation_released',c.id);return {id:c.id,blocking:false,newTaskGrantsRequired:true};
  });
 }
 triage(p,id,input){
  p=this.store.require(p,'people:assess');exact(input,['disposition','reason']);
  if(!['process_issue','tool_issue','skill_review_requested','insufficient_evidence','no_action'].includes(input.disposition))fail(400,'invalid triage');
  const reason=text(input.reason,2000,'triage evidence');
  return this.people.tx(()=>{
   const r=this.db.prepare('SELECT l.*,e.principal_id FROM learning_case l JOIN employee e ON e.workspace=l.workspace AND e.id=l.employee_id LEFT JOIN knowledge_quarantine q ON q.workspace=l.workspace AND q.artifact_id=l.artifact_id WHERE l.workspace=? AND l.artifact_id=? AND q.artifact_id IS NULL').get(p.workspace,text(id,80,'artifact id'));
   if(!r)fail(404,'learning case not found');
   if(r.principal_id===p.id)fail(403,'independent triage required');
   if(this.db.prepare('SELECT 1 FROM learning_triage WHERE workspace=? AND artifact_id=?').get(p.workspace,id))fail(409,'triage immutable');
   this.db.prepare('INSERT INTO learning_triage VALUES(?,?,?,?,?,?)').run(p.workspace,id,p.id,input.disposition,reason,this.clock());
   return {artifactId:id,disposition:input.disposition,automaticPenalty:false,blocking:false};
  });
 }
 report(p){
  p=this.store.require(p,'work:read');
  return {cases:this.db.prepare('SELECT id,employee_id,role_slot,kind,at,state FROM revalidation_case WHERE workspace=? ORDER BY at,id LIMIT 200').all(p.workspace),learning:this.db.prepare('SELECT l.artifact_id,l.employee_id,l.at,t.disposition FROM learning_case l LEFT JOIN learning_triage t ON t.workspace=l.workspace AND t.artifact_id=l.artifact_id LEFT JOIN knowledge_quarantine q ON q.workspace=l.workspace AND q.artifact_id=l.artifact_id WHERE l.workspace=? AND q.artifact_id IS NULL ORDER BY l.at,l.artifact_id LIMIT 200').all(p.workspace),automaticPromotion:false};
 }
}
