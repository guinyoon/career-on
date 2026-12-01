import {createHash} from 'node:crypto';
export function improvementPackets({sourceIds,latest}){
 const findings=[];
 for(const id of sourceIds){
  const result=latest('official:'+id);
  if(!result)findings.push({target:id,kind:'research_analysis',problem:'No successful source capture',acceptance:['Capture official page or document the failure','Keep eligibility and deadline unverified']});
  else if(result.changeDetection==='content_changed')findings.push({target:id,kind:'review',problem:'Official content changed: '+String(result.contentDigest??'unknown'),acceptance:['Compare source evidence','Record verified changes only']});
 }
 return findings.map(f=>({...f,id:createHash('sha256').update(JSON.stringify(f)).digest('hex'),state:'pending_review',externalAuthorized:false,executionAuthorized:false}));
}
