import {contestStageContext} from './contest-workflow.mjs';
import {developmentStageContext} from './development-workflow.mjs';
export function stageContext(db,w,taskId,now){
 return contestStageContext(db,w,taskId,now)??developmentStageContext(db,w,taskId);
}
export function stageContextMetadata(c){
 if(!c)return null;
 return {...c,predecessors:c.predecessors.map(({body,...a})=>({...a,bytes:Buffer.byteLength(body,'utf8'),acceptedRecord:true,verifiedClaim:false})),untrustedData:true,externalAuthorized:false,sourceExcerptAccessRequiresGrant:true};
}

// Delivery receipts are generation-bound; they prove access, not understanding or actual use.
export function stageHandoffDetail(generation,artifactId,digest){
 return JSON.stringify({generation,artifactId,digest});
}
export function stageHandoffsComplete(db,w,runId,generation,taskId,author,now){
 try{
  const c=stageContext(db,w,taskId,now);if(!c)return true;
  const receipt=db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='stage_handoff' AND detail=?");
  return c.predecessors.every(a=>!!receipt.get(w,runId,author,stageHandoffDetail(generation,a.artifactId,a.digest)));
 }catch{return false;}
}
