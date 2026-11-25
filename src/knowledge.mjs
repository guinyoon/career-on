import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
// Automatically index decision provenance, not claims, draft text or personal content.
export function captureKnowledge(db,workspace,now){
 const rows=db.prepare("SELECT a.id,a.body,a.digest,a.task_id,a.task_version,t.project_id,r.decision AS review_outcome,d.decision AS final_outcome,d.digest AS approved_digest,d.task_version AS final_version,h.data AS history_data FROM draft_artifact a JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id JOIN work_history h ON h.workspace=a.workspace AND h.entity='task' AND h.entity_id=a.task_id AND h.version=d.task_version LEFT JOIN knowledge_record k ON k.workspace=a.workspace AND k.artifact_id=a.id WHERE a.workspace=? AND k.artifact_id IS NULL ORDER BY a.created_at,a.id LIMIT 50").all(workspace);
 let captured=0,invalid=0;
 for(const r of rows){
  const history=JSON.parse(r.history_data);
  if(createHash('sha256').update(r.body).digest('hex')!==r.digest||r.approved_digest!==r.digest||r.final_version!==r.task_version+1||history.evidence!=='artifact:'+r.id+' sha256:'+r.digest||!(r.final_outcome==='accept'&&r.review_outcome==='PASS'&&history.status==='completed'||r.final_outcome==='rework'&&history.status==='rework')){invalid++;continue;}
  captured+=db.prepare('INSERT OR IGNORE INTO knowledge_record VALUES(?,?,?,?,?,?,?,?,?)').run(workspace,r.id,r.project_id,r.task_id,r.task_version,r.digest,r.review_outcome,r.final_outcome,now).changes;
 }
 return {captured,invalid};
}
export class Knowledge{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 list(p,projectId){
  p=this.store.require(p,'knowledge:read');projectId=text(projectId,80,'projectId');
  if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId))fail(404,'project not found');
  return this.db.prepare("SELECT k.artifact_id,k.project_id,k.task_id,k.task_version,k.digest,k.review_outcome,k.final_outcome,k.recorded_at FROM knowledge_record k LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND k.project_id=? AND q.artifact_id IS NULL ORDER BY k.recorded_at,k.artifact_id LIMIT 200").all(p.workspace,projectId).map(r=>({...r,classification:'CONFIDENTIAL',verifiedClaim:false,reuseAuthorized:false}));
 }
 quarantine(p,id,input){
  p=this.store.require(p,'knowledge:curate');
  if(!input||Object.keys(input).length!==1||!Object.hasOwn(input,'reason'))fail(400,'reason required');
  const reason=text(input.reason,1000,'reason'),artifactId=text(id,80,'artifactId');
  if(!this.db.prepare('SELECT 1 FROM knowledge_record WHERE workspace=? AND artifact_id=?').get(p.workspace,artifactId))fail(404,'record not found');
  const old=this.db.prepare('SELECT * FROM knowledge_quarantine WHERE workspace=? AND artifact_id=?').get(p.workspace,artifactId);
  if(old){if(old.actor!==p.id||old.reason!==reason)fail(409,'quarantine immutable');return {artifactId,quarantined:true};}
  this.db.prepare('INSERT INTO knowledge_quarantine VALUES(?,?,?,?,?)').run(p.workspace,artifactId,p.id,reason,this.clock());
  return {artifactId,quarantined:true};
 }
 report(p){
  p=this.store.require(p,'knowledge:read');
  const grouped=this.db.prepare('SELECT k.final_outcome,count(*) AS n FROM knowledge_record k LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND q.artifact_id IS NULL GROUP BY k.final_outcome').all(p.workspace);
  return {accepted:grouped.find(r=>r.final_outcome==='accept')?.n??0,rework:grouped.find(r=>r.final_outcome==='rework')?.n??0,quarantined:this.db.prepare('SELECT count(*) AS n FROM knowledge_quarantine WHERE workspace=?').get(p.workspace).n,claimValidation:'not_implemented',automaticReuse:false};
 }
}
