import {createHash} from 'node:crypto';
import {stageExecutionPreparation} from './v1-stage-routing.mjs';
import {codexUsageGate} from './codex-pilot-readiness.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
const version=x=>Number.isSafeInteger(x)&&x>=1;
// Pure projection of an already authenticated worker packet. Not an external transport or grant.
export function prepareStageRequest(packet,{usage=null,account=null,now=Date.now()}={}){
 if(packet?.kind!=='v1_stage_packet'||packet.untrustedData!==true||packet.externalAuthorized!==false||!id(packet.runId)||!version(packet.generation)||!id(packet.task?.id)||!version(packet.task?.version)||!id(packet.project?.id)||!version(packet.project?.version)||!digest(packet.briefDigest)||packet.brief?.projectVersion!==packet.project.version||sha(JSON.stringify([packet.project.id,packet.project.version,JSON.stringify(packet.brief)]))!==packet.briefDigest||packet.professionalContract?.id!==packet.task.roleSlot||!Array.isArray(packet.predecessors)||packet.predecessors.length>8||!Array.isArray(packet.sources)||packet.sources.length>5||!Array.isArray(packet.missingOfficialSourceIds))throw Error('current bounded work packet required');
 const route=stageExecutionPreparation(packet.project.kind,packet.stage);if(!route)throw Error('unsupported V1 stage');
 const handoffs=packet.predecessors.map(a=>{if(!id(a.artifactId)||!id(a.taskId)||!digest(a.digest)||typeof a.body!=='string'||Buffer.byteLength(a.body)>32768||sha(a.body)!==a.digest||a.untrustedData!==true||a.verifiedClaim!==false)throw Error('invalid predecessor');return {stage:a.stage,taskId:a.taskId,artifactId:a.artifactId,digest:a.digest};});
 const sources=packet.sources.map(s=>{if(!id(s.id)||!digest(s.digest)||s.untrustedData!==true||s.verifiedClaim!==false||typeof s.excerpt!=='string'||s.excerpt.length>1000||sha(JSON.stringify([packet.project.id,s.sourceUrl,s.title,s.excerpt,s.observedAt,s.limitations]))!==s.digest)throw Error('invalid source');return {id:s.id,digest:s.digest};});
 if(new Set(handoffs.map(a=>a.artifactId)).size!==handoffs.length||new Set(sources.map(s=>s.id)).size!==sources.length)throw Error('duplicate evidence');
 const missing=packet.project.kind==='contest'?packet.brief.officialSourceIds.filter(id=>!sources.some(s=>s.id===id)):[];
 if(JSON.stringify(missing)!==JSON.stringify(packet.missingOfficialSourceIds))throw Error('official source grant mismatch');
 const binding={runId:packet.runId,generation:packet.generation,projectId:packet.project.id,projectVersion:packet.project.version,taskId:packet.task.id,taskVersion:packet.task.version,roleSlot:packet.task.roleSlot,stage:packet.stage,briefDigest:packet.briefDigest,handoffs,sources};
 const blockers=[];
 if(missing.length)blockers.push('official_source_grants_missing');
 if(route.provider==='codex'){
  if(account?.profilePrepared!==true||account?.chatgptLogin!==true||account?.modelCalled!==false||account?.executionAuthorized!==false)blockers.push('container_login_required');
  blockers.push(...codexUsageGate(usage,now).blockers,'independent_provider_runtime_review_required');
 }else blockers.push('gpt_transport_not_enabled');
 return {...binding,requestDigest:sha(JSON.stringify(binding)),preferredProvider:route.provider,toolCandidates:route.toolCandidates,blockers,requestPrepared:true,externalAuthorized:false,executionAuthorized:false,submissionAuthorized:false,additionalSpendAuthorizedKrw:0};
}
