import { createHash, randomUUID } from 'node:crypto';
import { DomainError, text } from './store.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const checks=['acceptance','evidence','safety'];
const digest=v=>createHash('sha256').update(v,'utf8').digest('hex');
export class Quality {
 constructor(store){this.store=store;this.db=store.db;}
 tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 current(p,a){
  const t=this.db.prepare('SELECT t.version,t.status,t.project_id,p.data FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,a.task_id);
  if(!t||t.version!==a.task_version||!['open','in_progress','rework'].includes(t.status))fail(409,'stale task or project');
  const status=JSON.parse(t.data).status;
  if(['completed','cancelled'].includes(status)||status==='on_hold'&&a.task_id!=='INTAKE-'+t.project_id+'-VERIFY')fail(409,'stale task or project');
 }
 artifact(p,id){const a=this.db.prepare('SELECT * FROM draft_artifact WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'artifactId'));if(!a)fail(404,'artifact not found');return a;}
 capture(p,runId){
  p=this.store.require(p,'work:write');
  return this.tx(()=>{
   const r=this.db.prepare('SELECT * FROM run WHERE workspace=? AND id=?').get(p.workspace,text(runId,80,'runId'));
   if(!r)fail(404,'run not found');
   if(r.status!=='result_ready'||typeof r.result!=='string')fail(409,'run result not ready');
   this.current(p,r);
   const old=this.db.prepare('SELECT * FROM draft_artifact WHERE workspace=? AND run_id=?').get(p.workspace,r.id);
   if(old)return old;
   const author=this.db.prepare("SELECT actor FROM run_log WHERE workspace=? AND run_id=? AND action='claimed' ORDER BY seq DESC LIMIT 1").get(p.workspace,r.id);
   if(!author)fail(409,'missing run author evidence');
   const id='ART-'+randomUUID();
   this.db.prepare('INSERT INTO draft_artifact VALUES(?,?,?,?,?,?,?,?,?,?)').run(p.workspace,id,r.id,r.task_id,r.task_version,r.generation,digest(r.result),r.result,author.actor,new Date().toISOString());
   return this.artifact(p,id);
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  return this.db.prepare('SELECT a.id,a.run_id,a.task_id,a.task_version,a.digest,a.created_by,a.created_at,r.decision,r.actor AS reviewer,r.at AS reviewed_at FROM draft_artifact a LEFT JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id WHERE a.workspace=? ORDER BY a.created_at,a.id').all(p.workspace);
 }
 get(p,id){p=this.store.require(p,'work:read');const a=this.artifact(p,id);const review=this.db.prepare('SELECT * FROM artifact_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id);return {...a,review:review?{...review,checks:JSON.parse(review.checks)}:null};}
 review(p,id,input){
  p=this.store.require(p,'work:review');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['digest','checks','reason'].includes(k)))fail(400,'invalid review');
  const c=input.checks;
  if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==checks.length||checks.some(k=>!['PASS','FAIL','UNVERIFIED'].includes(c[k])))fail(400,'all mandatory checks required');
  const reason=text(input.reason,2000,'reason');
  return this.tx(()=>{
   const a=this.artifact(p,id);this.current(p,a);
   if(a.created_by===p.id||this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(p.workspace,a.run_id,p.id))fail(403,'self review forbidden');
   if(input.digest!==a.digest||digest(a.body)!==a.digest)fail(409,'artifact digest mismatch');
   if(this.db.prepare('SELECT 1 FROM artifact_review WHERE workspace=? AND artifact_id=?').get(p.workspace,id))fail(409,'immutable review already recorded');
   const decision=checks.every(k=>c[k]==='PASS')?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO artifact_review VALUES(?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,JSON.stringify(c),reason,new Date().toISOString());
   return {id,decision,checks:c,externalAuthorized:false};
  });
 }
}
