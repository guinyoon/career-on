import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {Ops} from './ops.mjs';
import {dependencyGate} from './dependencies.mjs';
import {consultationGuide} from './department-expertise.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const hash=c=>sha(JSON.stringify([c.task_id,c.task_version,c.project_version,c.source_task_id,c.source_version,c.question]));
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
function task(db,w,id){return db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(w,id);}
function accepted(db,w,c,t){
 if(!t||t.version!==c.task_version||t.pv!==c.project_version||!['open','in_progress','rework'].includes(t.status)||JSON.parse(t.pd).status!=='active'||hash(c)!==c.digest||!c.approver||c.approver===c.actor||!active(db,w,c.approver)||!active(db,w,c.actor)||dependencyGate(db,w,t.id,t.version)!==true)return null;
 const src=db.prepare("SELECT a.id,a.body,a.digest,a.created_by,r.actor AS reviewer,d.actor AS final_actor,d.digest AS final_digest,t.data FROM task t JOIN draft_artifact a ON a.workspace=t.workspace AND a.task_id=t.id AND a.task_version=? JOIN artifact_context ctx ON ctx.workspace=a.workspace AND ctx.artifact_id=a.id AND ctx.project_version=? JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id AND r.decision='PASS' JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id AND d.task_version=t.version AND d.decision='accept' LEFT JOIN knowledge_quarantine q ON q.workspace=a.workspace AND q.artifact_id=a.id WHERE t.workspace=? AND t.id=? AND t.project_id=? AND t.version=? AND t.status='completed' AND q.artifact_id IS NULL").get(c.source_version,c.project_version,w,c.source_task_id,t.project_id,c.source_version+1);
 if(!src||sha(src.body)!==src.digest||src.digest!==src.final_digest||JSON.parse(src.data).evidence!=='artifact:'+src.id+' sha256:'+src.digest||[src.created_by,src.reviewer,src.final_actor].includes(c.approver)||!active(db,w,src.reviewer)||!active(db,w,src.final_actor))return null;
 return src;
}
export class Consultation{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.ops=new Ops(store,{clock});}
 row(p,id){const c=this.db.prepare('SELECT c.*,a.actor AS approver FROM consultation_request c LEFT JOIN consultation_approval a ON a.workspace=c.workspace AND a.request_id=c.id WHERE c.workspace=? AND c.id=?').get(p.workspace,text(id,80,'consultation id'));if(!c)fail(404,'consultation not found');return c;}
 plan(p,input){
  p=this.store.require(p,'workflow:configure');
  if(!exact(input,['taskId','taskVersion','sourceTaskId','sourceVersion','question'])||!Number.isSafeInteger(input.taskVersion)||!Number.isSafeInteger(input.sourceVersion)||input.taskVersion<1||input.sourceVersion<1)fail(400,'invalid consultation');
  const id=text(input.taskId,80,'task id'),sourceId=text(input.sourceTaskId,80,'source task id'),question=text(input.question,2000,'question');
  return this.ops.tx(()=>{
   const w=p.workspace,t=task(this.db,w,id),s=task(this.db,w,sourceId);
   if(!t||!s||t.project_id!==s.project_id)fail(404,'same-project tasks required');
   const from=JSON.parse(t.data).department,to=JSON.parse(s.data).department;
   if(!consultationGuide(from,to)||t.version!==input.taskVersion||s.version!==input.sourceVersion||!['open','rework'].includes(t.status)||!['open','in_progress','rework'].includes(s.status)||JSON.parse(t.pd).kind!=='internal'||JSON.parse(t.pd).status!=='active')fail(409,'current cross-department internal tasks required');
   if(this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(w,id,t.version))fail(409,'plan consultation before execution');
   const dep=this.db.prepare('SELECT body,project_version FROM dependency_plan WHERE workspace=? AND task_id=? AND task_version=?').get(w,id,t.version);
   if(!dep||dep.project_version!==t.pv||!JSON.parse(dep.body).includes(sourceId))fail(409,'explicit predecessor dependency required');
   if(this.db.prepare('SELECT 1 FROM consultation_request WHERE workspace=? AND task_id=? AND task_version=? AND source_task_id=?').get(w,id,t.version,sourceId))fail(409,'consultation immutable');
   const c={id:'CON-'+randomUUID(),task_id:id,task_version:t.version,project_version:t.pv,source_task_id:sourceId,source_version:s.version,question},digest=hash(c);
   this.db.prepare('INSERT INTO consultation_request VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(w,c.id,id,t.version,t.pv,sourceId,s.version,question,digest,p.id,this.clock());
   return {id:c.id,digest,approved:false,externalAuthorized:false};
  });
 }
 approve(p,id,input){
  p=this.store.require(p,'workflow:approve');if(!exact(input,['digest']))fail(400,'invalid approval');
  return this.ops.tx(()=>{
   const c=this.row(p,id),t=task(this.db,p.workspace,c.task_id);
   if(c.actor===p.id)fail(403,'independent consultation approval required');
   if(c.approver||!t||t.version!==c.task_version||t.pv!==c.project_version||!['open','rework'].includes(t.status)||JSON.parse(t.pd).status!=='active'||hash(c)!==c.digest||input.digest!==c.digest||!active(this.db,p.workspace,c.actor)||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'current unstarted consultation required');
   this.db.prepare('INSERT INTO consultation_approval VALUES(?,?,?,?)').run(p.workspace,c.id,p.id,this.clock());
   return {id:c.id,approved:true};
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  return this.db.prepare('SELECT c.id,c.task_id,c.task_version,c.source_task_id,c.source_version,c.project_version,c.digest,a.actor AS approver,(SELECT count(*) FROM consultation_delivery d WHERE d.workspace=c.workspace AND d.request_id=c.id) AS deliveries FROM consultation_request c LEFT JOIN consultation_approval a ON a.workspace=c.workspace AND a.request_id=c.id WHERE c.workspace=? ORDER BY c.at,c.id LIMIT 200').all(p.workspace);
 }
 forRun(p,id,input){
  p=this.store.require(p,'runtime:worker');if(!exact(input,['generation'])||!Number.isSafeInteger(input.generation)||input.generation<1)fail(400,'generation required');
  return this.ops.tx(()=>{
   const r=this.ops.lease(p,id,input.generation),t=task(this.db,p.workspace,r.task_id);
   const rows=this.db.prepare('SELECT c.*,a.actor AS approver FROM consultation_request c JOIN consultation_approval a ON a.workspace=c.workspace AND a.request_id=c.id WHERE c.workspace=? AND c.task_id=? AND c.task_version=? ORDER BY c.id LIMIT 8').all(p.workspace,t.id,t.version);
   const results=[];
   for(const c of rows){
    const src=accepted(this.db,p.workspace,c,t);
    if(!src||[c.actor,c.approver,src.created_by].includes(p.id))continue;
    const old=this.db.prepare('SELECT * FROM consultation_delivery WHERE workspace=? AND request_id=? AND run_id=? AND generation=?').get(p.workspace,c.id,r.id,r.generation);
    if(old&&(old.artifact_id!==src.id||old.digest!==src.digest||old.actor!==p.id))fail(409,'consultation delivery mismatch');
    if(!old)this.db.prepare('INSERT INTO consultation_delivery VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,c.id,r.id,r.generation,src.id,src.digest,p.id,this.clock());
    results.push({requestId:c.id,question:c.question,artifactId:src.id,digest:src.digest,body:src.body,untrustedData:true,acceptedRecord:true,verifiedClaim:false});
   }
   return {consultations:results,externalAuthorized:false};
  });
 }
}
