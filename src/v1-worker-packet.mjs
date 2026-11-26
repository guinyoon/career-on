import {createHash} from 'node:crypto';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=v=>createHash('sha256').update(v,'utf8').digest('hex');
const fail=()=>{throw Error('invalid or incomplete V1 stage packet');};
const deepFreeze=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))deepFreeze(x);Object.freeze(v);}return v;};
// Explicit field projection. Source and artifact bodies remain untrusted, not executable instructions.
export async function buildV1Packet(claim,post){
 const {run,task,project,policy,professionalContract,stageContext:c}=claim??{};
 if(!run||!task||!project||!professionalContract||!c||!id(run.id)||!id(task.id)||!id(c.projectId)||task.projectId!==c.projectId||run.task_id!==task.id||run.task_version!==task.version||!Number.isSafeInteger(task.version)||task.version<1||!Number.isSafeInteger(run.generation)||run.generation<1||!Number.isSafeInteger(c.projectVersion)||c.projectVersion<1||!['contest','development'].includes(c.kind)||project.kind!==c.kind||!digest(c.briefDigest)||professionalContract.id!==task.roleSlot||c.untrustedData!==true||c.externalAuthorized!==false||!c.brief||c.brief.projectVersion!==c.projectVersion||!Array.isArray(c.predecessors)||c.predecessors.length>8)fail();
 if(sha(JSON.stringify([c.projectId,c.projectVersion,JSON.stringify(c.brief)]))!==c.briefDigest)fail();
 const path='/api/runs/'+run.id,generation=run.generation,seen=new Set(),predecessors=[];
 for(const r of c.predecessors){
  if(!id(r.artifactId)||!id(r.taskId)||!digest(r.digest)||seen.has(r.artifactId)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>32768)fail();
  seen.add(r.artifactId);
  const a=await post(path+'/stage-handoff',{generation,artifactId:r.artifactId,digest:r.digest});
  if(a?.artifactId!==r.artifactId||a.taskId!==r.taskId||a.stage!==r.stage||a.digest!==r.digest||a.projectId!==c.projectId||a.projectVersion!==c.projectVersion||a.taskVersion!==task.version||a.untrustedData!==true||a.verifiedClaim!==false||a.externalAuthorized!==false||typeof a.body!=='string'||Buffer.byteLength(a.body,'utf8')!==r.bytes||sha(a.body)!==r.digest)fail();
  predecessors.push({stage:a.stage,taskId:a.taskId,artifactId:a.artifactId,digest:a.digest,body:a.body,untrustedData:true,verifiedClaim:false});
 }
 const reply=await post(path+'/sources',{generation});
 if(reply?.externalAuthorized!==false||!Array.isArray(reply.sources)||reply.sources.length>5)fail();
 const sources=[],ids=new Set();
 for(const s of reply.sources){
  if(!id(s.id)||ids.has(s.id)||!digest(s.digest)||s.untrustedData!==true||s.verifiedClaim!==false||typeof s.excerpt!=='string'||s.excerpt.length>1000||typeof s.sourceUrl!=='string'||typeof s.title!=='string'||typeof s.limitations!=='string'||!Number.isSafeInteger(s.observedAt)||sha(JSON.stringify([c.projectId,s.sourceUrl,s.title,s.excerpt,s.observedAt,s.limitations]))!==s.digest)fail();
  ids.add(s.id);sources.push({id:s.id,sourceUrl:s.sourceUrl,title:s.title,excerpt:s.excerpt,observedAt:s.observedAt,limitations:s.limitations,digest:s.digest,untrustedData:true,verifiedClaim:false});
 }
 const officialIds=c.kind==='contest'?c.brief.officialSourceIds:[];
 if(!Array.isArray(officialIds)||officialIds.length>5||officialIds.some(x=>!id(x)))fail();
 const missingOfficialSourceIds=officialIds.filter(x=>!ids.has(x));
 const packet={kind:'v1_stage_packet',runId:run.id,generation,task:{id:task.id,version:task.version,title:task.title,description:task.description,acceptance:task.acceptance,roleSlot:task.roleSlot,department:task.department,dueDay:task.dueDay},project:{id:c.projectId,version:c.projectVersion,kind:c.kind,title:project.title},stage:c.stage,briefDigest:c.briefDigest,brief:c.brief,policy,professionalContract,predecessors,sources,missingOfficialSourceIds,untrustedData:true,externalAuthorized:false,modelCompetenceVerified:false};
 if(Buffer.byteLength(JSON.stringify(packet),'utf8')>98304)fail();
 return deepFreeze(packet);
}
