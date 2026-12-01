import {DomainError} from './store.mjs';
import {Quality} from './quality.mjs';
// Called only by dedicated management service inside its transaction. No auto-review/approval.
export function advancePipeline(store,p,now,{runId=null}={}){
 p=store.require(p,'management:operate');
 if(JSON.parse(p.scopes).length!==1)throw new DomainError(403,'dedicated management service required');
 const db=store.db,q=new Quality(store,{clock:()=>now});
 const pending=db.prepare("SELECT r.id FROM run r JOIN task t ON t.workspace=r.workspace AND t.id=r.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id LEFT JOIN draft_artifact a ON a.workspace=r.workspace AND a.run_id=r.id LEFT JOIN pipeline_block b ON b.workspace=r.workspace AND b.run_id=r.id WHERE r.workspace=? AND (? IS NULL OR r.id=?) AND r.status='result_ready' AND a.id IS NULL AND b.run_id IS NULL AND (json_extract(pr.data,'$.kind')='internal' OR EXISTS(SELECT 1 FROM contest_stage s WHERE s.workspace=t.workspace AND s.task_id=t.id) OR EXISTS(SELECT 1 FROM development_stage s WHERE s.workspace=t.workspace AND s.task_id=t.id)) AND json_extract(pr.data,'$.status')='active' ORDER BY r.updated_at,r.id LIMIT 20").all(p.workspace,runId,runId);
 let captured=0,blocked=0;
 for(const {id} of pending){
  db.exec('SAVEPOINT pipeline_capture');
  try{
   q.captureInTransaction(p,id);
   db.exec('RELEASE pipeline_capture');captured++;
  }catch(e){
   db.exec('ROLLBACK TO pipeline_capture');db.exec('RELEASE pipeline_capture');
   // Domain conflicts are durable incidents; unexpected DB errors abort entire cycle.
   if(!(e instanceof DomainError)||![404,409].includes(e.status))throw e;
   db.prepare('INSERT INTO pipeline_block VALUES(?,?,?,?,?)').run(p.workspace,id,p.id,'capture_conflict',now);blocked++;
  }
 }
 const blocks=db.prepare("SELECT b.run_id FROM pipeline_block b JOIN run r ON r.workspace=b.workspace AND r.id=b.run_id LEFT JOIN draft_artifact a ON a.workspace=r.workspace AND a.run_id=r.id WHERE b.workspace=? AND a.id IS NULL AND r.status='result_ready' ORDER BY b.run_id").all(p.workspace);
 const waiting=db.prepare("SELECT a.id,t.project_id,r.decision AS review_decision,CASE WHEN r.actor IS NOT NULL THEN 1 ELSE 0 END AS reviewed FROM draft_artifact a JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id AND t.version=a.task_version JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id AND pr.version=c.project_version LEFT JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND d.artifact_id IS NULL AND t.status IN ('open','in_progress','rework') AND json_extract(pr.data,'$.status')='active' ORDER BY a.id").all(p.workspace);
 return {captured,blocked,blocks,waiting};
}
export class ReviewInbox{
 constructor(store){this.store=store;this.db=store.db;}
 list(p,stage){
  if(!['review','approve'].includes(stage))throw new DomainError(400,'invalid review stage');
  p=this.store.require(p,stage==='review'?'work:review':'work:approve');
  return this.db.prepare("SELECT a.id,a.digest,a.task_id,a.task_version,t.project_id,a.created_at,r.decision AS review_decision FROM draft_artifact a JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id AND t.version=a.task_version JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id AND pr.version=c.project_version LEFT JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND d.artifact_id IS NULL AND t.status IN ('open','in_progress','rework') AND json_extract(pr.data,'$.status') NOT IN ('completed','cancelled','on_hold') AND a.created_by<>? AND NOT EXISTS(SELECT 1 FROM run_log l WHERE l.workspace=a.workspace AND l.run_id=a.run_id AND l.actor=? AND l.action='claimed') AND ((?='review' AND r.actor IS NULL) OR (?='approve' AND r.actor IS NOT NULL AND r.actor<>?)) ORDER BY a.created_at,a.id LIMIT 100").all(p.workspace,p.id,p.id,stage,stage,p.id);
 } summary(p){
  p=this.store.require(p,'work:read');
  const row=this.db.prepare("SELECT SUM(CASE WHEN r.actor IS NULL THEN 1 ELSE 0 END) AS reviewPending,SUM(CASE WHEN r.actor IS NOT NULL AND r.actor<>? THEN 1 ELSE 0 END) AS approvalPending FROM draft_artifact a JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id AND t.version=a.task_version JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id AND pr.version=c.project_version LEFT JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND d.artifact_id IS NULL AND t.status IN ('open','in_progress','rework') AND json_extract(pr.data,'$.status') NOT IN ('completed','cancelled','on_hold') AND a.created_by<>? AND NOT EXISTS(SELECT 1 FROM run_log l WHERE l.workspace=a.workspace AND l.run_id=a.run_id AND l.actor=? AND l.action='claimed')").get(p.id,p.workspace,p.id,p.id);
  return {reviewPending:row.reviewPending??0,approvalPending:row.approvalPending??0,externalAuthorized:false};
 }

}
