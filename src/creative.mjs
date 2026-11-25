import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {validateBrief,preflight,renderPreview,CARD_PROFILE} from './card-preflight.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const weights={briefFit:25,typography:25,layout:20,originality:15,delivery:15};
const mandatory=['visualInspection','contentAccuracy','assetRights','technicalLimits'];
export function creativeGate(db,p,a,t){
 const brief=db.prepare('SELECT * FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,a.task_id);
 if(!brief)return;
 const r=db.prepare('SELECT * FROM creative_review WHERE workspace=? AND artifact_id=?').get(p.workspace,a.id);
 if(JSON.parse(t.data).roleSlot!=='G-R009'||brief.project_version!==t.project_version||!r||r.digest!==a.digest||r.decision!=='PASS'||r.score<90||r.actor===p.id||!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,r.actor))fail(409,'independent creative quality gate not passed');
 let layout;try{layout=JSON.parse(a.body);}catch{fail(409,'invalid creative artifact');}
 if(!preflight(JSON.parse(brief.body),layout).pass)fail(409,'creative preflight failed');
}
export class Creative{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 configure(p,input){
  p=this.store.require(p,'creative:configure');exact(input,['taskId','brief']);
  let b;try{b=validateBrief(input.brief);}catch{fail(400,'invalid brief');}
  return this.people.tx(()=>{
   const t=this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,text(input.taskId,80,'taskId'));
   if(!t)fail(404,'task not found');
   if(t.status!=='open'||t.version!==1||JSON.parse(t.data).roleSlot!=='G-R009'||JSON.parse(t.pd).kind!=='internal'||JSON.parse(t.pd).status!=='active'||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=?').get(p.workspace,t.id))fail(409,'unstarted internal graphics task required');
   if(this.db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=?').get(p.workspace,t.id))fail(409,'tool task cannot also use creative brief');
   if(this.db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,t.id))fail(409,'brief immutable');
   this.db.prepare('INSERT INTO creative_brief VALUES(?,?,?,?,?,?)').run(p.workspace,t.id,t.pv,JSON.stringify(b),p.id,this.clock());
   return {taskId:t.id,profile:CARD_PROFILE,externalAuthorized:false};
  });
 }
 artifact(p,id){
  const a=this.db.prepare('SELECT a.*,b.body AS brief,b.actor AS brief_actor,b.project_version,t.version AS current_version,t.status,p.version AS pv FROM draft_artifact a JOIN creative_brief b ON b.workspace=a.workspace AND b.task_id=a.task_id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE a.workspace=? AND a.id=?').get(p.workspace,text(id,80,'artifact id'));
  if(!a)fail(404,'creative artifact not found');return a;
 }
 inspect(p,id){
  p=this.store.require(p,'creative:review');const a=this.artifact(p,id);
  let layout;try{layout=JSON.parse(a.body);}catch{layout=null;}
  const result=preflight(JSON.parse(a.brief),layout);
  return {id,digest:a.digest,...result,previewSvg:result.pass?renderPreview(JSON.parse(a.brief),layout):null,externalAuthorized:false};
 }
 review(p,id,input){
  p=this.store.require(p,'creative:review');exact(input,['digest','rubric','mandatory','evidence']);exact(input.rubric,Object.keys(weights));exact(input.mandatory,mandatory);
  if(Object.values(input.rubric).some(v=>v!==null&&![0,1,2,3,4].includes(v))||Object.values(input.mandatory).some(v=>!['PASS','FAIL','UNVERIFIED'].includes(v)))fail(400,'invalid criteria');
  const evidence=text(input.evidence,3000,'review evidence');
  return this.people.tx(()=>{
   const a=this.artifact(p,id);
   if([a.created_by,a.brief_actor].includes(p.id)||this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(p.workspace,a.run_id,p.id))fail(403,'independent creative reviewer required');
   if(a.digest!==input.digest||sha(a.body)!==a.digest||a.project_version!==a.pv||a.current_version!==a.task_version||!['open','in_progress','rework'].includes(a.status))fail(409,'stale artifact');
   if(this.db.prepare('SELECT 1 FROM creative_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id))fail(409,'review immutable');
   const result=this.inspect(p,id);
   const score=Object.values(input.rubric).some(v=>v===null)?null:Object.entries(weights).reduce((n,[k,w])=>n+w*input.rubric[k]/4,0);
   const decision=result.pass&&score!==null&&score>=90&&Object.values(input.mandatory).every(v=>v==='PASS')?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO creative_review VALUES(?,?,?,?,?,?,?,?,?)').run(p.workspace,id,p.id,a.digest,score,decision,JSON.stringify({rubric:input.rubric,mandatory:input.mandatory,preflightErrors:result.errors}),evidence,this.clock());
   return {id,score,decision,printReady:false,externalAuthorized:false};
  });
 }
}
