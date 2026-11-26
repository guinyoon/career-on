import {createHash} from 'node:crypto';
const sha=s=>createHash('sha256').update(s).digest('hex');
export function officialSourceAccessDetail(generation,sourceId,digest,grantId){return JSON.stringify({generation,sourceId,digest,grantId});}
// Exact generation and source grant receipt, not proof of comprehension or truth.
export function officialResearchAccessComplete(db,w,runId,generation,taskId,actor,now,{historical=false}={}){
 try{
  const s=db.prepare("SELECT * FROM contest_stage WHERE workspace=? AND task_id=? AND stage='research'").get(w,taskId);if(!s)return true;
  const b=db.prepare('SELECT body,digest FROM contest_brief WHERE workspace=? AND project_id=? AND project_version=?').get(w,s.project_id,s.project_version);
  if(!b||sha(JSON.stringify([s.project_id,s.project_version,b.body]))!==b.digest)return false;
  const ids=JSON.parse(b.body).officialSourceIds;if(!Array.isArray(ids)||!ids.length||ids.length>5)return false;
  const run=db.prepare('SELECT task_id,generation,status FROM run WHERE workspace=? AND id=?').get(w,runId);
  if(!run||run.task_id!==taskId||run.generation!==generation||run.status!==(historical?'result_ready':'running'))return false;
  const claim=db.prepare("SELECT seq,actor,at FROM run_log WHERE workspace=? AND run_id=? AND action='claimed' ORDER BY seq DESC LIMIT 1").get(w,runId);
  if(!claim||claim.actor!==actor)return false;
  const finished=historical?db.prepare("SELECT seq,at FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='result_ready' AND seq>? ORDER BY seq LIMIT 1").get(w,runId,actor,claim.seq):{seq:Number.MAX_SAFE_INTEGER,at:now};
  if(!finished||finished.at<claim.at||finished.at>now)return false;
  const binding=db.prepare('SELECT grant_id FROM run_authorization WHERE workspace=? AND run_id=? AND generation=?').get(w,runId,generation);
  if(!binding)return false;
  return ids.every(id=>{
   const src=db.prepare('SELECT * FROM evidence_source WHERE workspace=? AND project_id=? AND id=?').get(w,s.project_id,id);
   if(!src||sha(JSON.stringify([src.project_id,src.source_url,src.title,src.excerpt,src.observed_at,src.limitations]))!==src.digest)return false;
   const grants=db.prepare('SELECT id,at,expires_at,revoked_at,grantor FROM evidence_grant WHERE workspace=? AND source_id=? AND task_grant_id=? AND at<=? AND expires_at>? AND (revoked_at IS NULL OR revoked_at>?)').all(w,id,binding.grant_id,finished.at,finished.at,finished.at);
   return grants.some(g=>(historical||!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,g.grantor))&&!!db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='official_source_access' AND detail=? AND seq>? AND seq<? AND at>=? AND at<=?").get(w,runId,actor,officialSourceAccessDetail(generation,id,src.digest,g.id),claim.seq,finished.seq,Math.max(claim.at,g.at),finished.at));
  });
 }catch{return false;}
}
