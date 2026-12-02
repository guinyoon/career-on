import {randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {PAPER_MANDATE} from './paper-investment.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const bounded=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export class Finance{
 // aiUsage: optional AiUsageLedger (P4-C). report() then carries its budgetSummary(); null when absent.
 constructor(store,{clock=()=>Date.now(),aiUsage=null}={}){this.store=store;this.db=store.db;this.clock=clock;this.aiUsage=aiUsage;this.people=new People(store,{clock});}
 record(p,input){
  p=this.store.require(p,'finance:record');exact(input,['projectId','kind','amountKrw','evidenceRef']);
  const project=text(input.projectId,80,'projectId'),evidence=text(input.evidenceRef,160,'evidence reference'),kind=input.kind,amount=input.amountKrw;
  if(!['inflow','outflow','estimate'].includes(kind)||!bounded(amount,1,1000000000)||!/^[A-Za-z0-9:_-]+$/.test(evidence))fail(400,'invalid observation');
  return this.people.tx(()=>{
   if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,project))fail(404,'project not found');
   const old=this.db.prepare('SELECT * FROM finance_entry WHERE workspace=? AND evidence_ref=?').get(p.workspace,evidence);
   if(old){if(old.project_id!==project||old.kind!==kind||old.amount_krw!==amount||old.actor!==p.id)fail(409,'evidence reference conflict');return {id:old.id,replayed:true,paymentAuthorized:false};}
   const id='FIN-'+randomUUID();this.db.prepare('INSERT INTO finance_entry VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,id,project,kind,amount,evidence,p.id,this.clock());
   return {id,paymentAuthorized:false};
  });
 }
 review(p,id,input){
  p=this.store.require(p,'finance:review');exact(input,['decision','reason']);
  const reason=text(input.reason,1000,'reason'),decision=input.decision;
  if(!['PASS','FAIL','UNVERIFIED'].includes(decision))fail(400,'invalid decision');
  return this.people.tx(()=>{
   const row=this.db.prepare('SELECT * FROM finance_entry WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'entry id'));
   if(!row)fail(404,'entry not found');if(row.actor===p.id)fail(403,'independent reviewer required');
   if(this.db.prepare('SELECT 1 FROM finance_review WHERE workspace=? AND entry_id=?').get(p.workspace,id))fail(409,'review immutable');
   this.db.prepare('INSERT INTO finance_review VALUES(?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,reason,this.clock());
   return {id,decision,paymentAuthorized:false};
  });
 }
 report(p){
  p=this.store.require(p,'finance:read');
  const rows=this.db.prepare("SELECT e.kind,r.decision,count(*) AS n,sum(e.amount_krw) AS total FROM finance_entry e LEFT JOIN finance_review r ON r.workspace=e.workspace AND r.entry_id=e.id WHERE e.workspace=? GROUP BY e.kind,r.decision").all(p.workspace);
  const sum=kind=>rows.find(r=>r.kind===kind&&r.decision==='PASS')?.total??null;
  const inflow=sum('inflow'),outflow=sum('outflow');
  return {paperInvestmentMandate:PAPER_MANDATE,reviewedInflowKrw:inflow,reviewedOutflowKrw:outflow,observedNetKrw:inflow===null||outflow===null?null:inflow-outflow,reviewedEstimateKrw:sum('estimate'),pendingOrBlocked:rows.filter(r=>r.decision!=='PASS').reduce((n,r)=>n+r.n,0),evidenceVerifiedBySystem:false,ledgerComplete:false,aiUsage:this.aiUsage?this.aiUsage.budgetSummary():null,additionalSpendAuthorizedKrw:0,paymentAuthorized:false};
 }
 task(p,id,v){
  const row=this.db.prepare('SELECT t.*,pr.version AS pv,pr.data AS pd FROM task t JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,text(id,80,'task id'));
  if(!row)fail(404,'task not found');
  if(!bounded(v,1,1000000000)||row.version!==v||row.status!=='open'||JSON.parse(row.pd).kind!=='internal'||JSON.parse(row.pd).status!=='active'||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,id,v))fail(409,'current unstarted internal task required');
  return row;
 }
 proposePool(p,input){
  p=this.store.require(p,'reward:propose');exact(input,['taskId','taskVersion','points','reason']);
  if(!bounded(input.points,1,100))fail(400,'pilot pool 1-100 C points');
  const reason=text(input.reason,1000,'reason');
  return this.people.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion);
   if(this.db.prepare('SELECT 1 FROM reward_pool WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'pool immutable');
   this.db.prepare('INSERT INTO reward_pool VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,t.id,t.version,t.pv,input.points,p.id,reason,this.clock());
   return {taskId:t.id,taskVersion:t.version,points:input.points,unit:'C',approved:false};
  });
 }
 approvePool(p,input){
  p=this.store.require(p,'reward:approve');exact(input,['taskId','taskVersion']);
  return this.people.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion),pool=this.db.prepare('SELECT * FROM reward_pool WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
   if(!pool||pool.project_version!==t.pv)fail(409,'current pool required');
   if(pool.proposer===p.id)fail(403,'independent pool approver required');
   this.db.prepare('INSERT OR IGNORE INTO reward_approval VALUES(?,?,?,?,?)').run(p.workspace,t.id,t.version,p.id,this.clock());
   return {taskId:t.id,taskVersion:t.version,approved:true,unit:'C',paymentAuthorized:false};
  });
 }
 performance(p){
  p=this.store.require(p,'performance:read');
  const rows=this.db.prepare("SELECT e.id,e.role_slot,(SELECT count(*) FROM reward_event r LEFT JOIN knowledge_quarantine q ON q.workspace=r.workspace AND q.artifact_id=r.artifact_id WHERE r.workspace=e.workspace AND r.employee_id=e.id AND q.artifact_id IS NULL) AS rewarded,(SELECT sum(r.points) FROM reward_event r LEFT JOIN knowledge_quarantine q ON q.workspace=r.workspace AND q.artifact_id=r.artifact_id WHERE r.workspace=e.workspace AND r.employee_id=e.id AND q.artifact_id IS NULL) AS points,(SELECT count(*) FROM learning_case l LEFT JOIN knowledge_quarantine q ON q.workspace=l.workspace AND q.artifact_id=l.artifact_id WHERE l.workspace=e.workspace AND l.employee_id=e.id AND q.artifact_id IS NULL) AS learning_cases FROM employee e WHERE e.workspace=? ORDER BY e.id").all(p.workspace);
  return {employees:rows.map(r=>({...r,points:r.points??0,performanceScore:null,automaticPromotion:false})),unit:'C',convertibleToMoney:false};
 }
}
// Auto-cycle records only source-linked learning cases and preapproved single-worker pilot rewards.
export function settlePerformance(db,w,now){
 const rows=db.prepare("SELECT k.*,a.created_by,a.generation,a.run_id,g.employee_id,g.project_version,r.created_at,r.priority FROM knowledge_record k JOIN draft_artifact a ON a.workspace=k.workspace AND a.id=k.artifact_id JOIN run r ON r.workspace=a.workspace AND r.id=a.run_id JOIN run_authorization ra ON ra.workspace=a.workspace AND ra.run_id=a.run_id AND ra.generation=a.generation JOIN task_grant g ON g.workspace=ra.workspace AND g.id=ra.grant_id JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id AND e.principal_id=a.created_by LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND q.artifact_id IS NULL AND g.task_id=k.task_id AND g.task_version=k.task_version").all(w);
 let rewards=0,learning=0;
 for(const k of rows){
  if(k.final_outcome==='rework'){
   learning+=db.prepare("INSERT OR IGNORE INTO learning_case VALUES(?,?,?,'review_required',?)").run(w,k.artifact_id,k.employee_id,now).changes;continue;
  }
  if(k.final_outcome!=='accept'||k.review_outcome!=='PASS')continue;
  const pool=db.prepare('SELECT p.*,a.actor AS approver,a.at AS approved_at FROM reward_pool p JOIN reward_approval a ON a.workspace=p.workspace AND a.task_id=p.task_id AND a.task_version=p.task_version WHERE p.workspace=? AND p.task_id=? AND p.task_version=? AND p.project_version=?').get(w,k.task_id,k.task_version,k.project_version);
  if(!pool||pool.approved_at>k.created_at||pool.proposer===k.created_by||pool.approver===k.created_by)continue;
  // Pilot allocates only the single verified producing worker; no reviewer/team share invented.
  rewards+=db.prepare('INSERT OR IGNORE INTO reward_event VALUES(?,?,?,?,?)').run(w,k.artifact_id,k.employee_id,pool.points,now).changes;
 }
 return {rewards,learningCases:learning};
}
