import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {Ops} from './ops.mjs';
import {Evidence} from './evidence.mjs';
import {SOURCE_CATALOG,collectPublicCapture} from './public-research.mjs';
import {captureRecord,captureLineageValid} from './research-lineage.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const hash=j=>sha(JSON.stringify([j.project_id,j.project_version,j.source_key,j.purpose,j.expires_at]));
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const day=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const TIMEOUT=20000;
function current(db,w,j,now){
 const p=db.prepare('SELECT version,data FROM project WHERE workspace=? AND id=?').get(w,j.project_id);
 if(!p||p.version!==j.project_version||j.expires_at<=now||hash(j)!==j.digest||!active(db,w,j.actor))return false;
 const data=JSON.parse(p.data);return ['internal','research'].includes(data.kind)&&data.status==='active';
}
// Called within management transaction. An abandoned GET never silently retries.
export function reconcileResearch(db,w,now){
 const rows=db.prepare("SELECT j.id FROM research_job j JOIN research_execution e ON e.workspace=j.workspace AND e.job_id=j.id WHERE j.workspace=? AND j.status='fetching' AND e.started_at<=?").all(w,now-TIMEOUT);
 for(const r of rows){
  db.prepare("UPDATE research_job SET status='blocked_unknown' WHERE workspace=? AND id=?").run(w,r.id);
  db.prepare('UPDATE research_execution SET finished_at=? WHERE workspace=? AND job_id=? AND finished_at IS NULL').run(now,w,r.id);
 }
 return {recovered:rows.length,unknown:db.prepare("SELECT id FROM research_job WHERE workspace=? AND status='blocked_unknown'").all(w)};
}
export class ResearchExecution{
 constructor(store,{clock=()=>Date.now(),fetcher=fetch}={}){this.store=store;this.db=store.db;this.clock=clock;this.fetcher=fetcher;this.ops=new Ops(store,{clock});}
 row(p,id){
  const j=this.db.prepare('SELECT * FROM research_job WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'job id'));if(!j)fail(404,'research job not found');return j;
 }
 plan(p,input){
  p=this.store.require(p,'research:plan');exact(input,['projectId','projectVersion','sourceKey','purpose','expiresAt']);
  const projectId=text(input.projectId,80,'projectId'),purpose=text(input.purpose,1000,'purpose'),now=this.clock();
  if(typeof input.sourceKey!=='string'||!Object.hasOwn(SOURCE_CATALOG,input.sourceKey)||!Number.isSafeInteger(input.projectVersion)||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=now||input.expiresAt>now+86400000)fail(400,'bounded public source plan required');
  return this.ops.tx(()=>{
   const pr=this.db.prepare('SELECT version,data FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId);
   if(!pr)fail(404,'project not found');
   if(pr.version!==input.projectVersion||!['internal','research'].includes(JSON.parse(pr.data).kind)||JSON.parse(pr.data).status!=='active')fail(409,'current active internal research required');
   if(this.db.prepare("SELECT 1 FROM research_job WHERE workspace=? AND project_id=? AND project_version=? AND source_key=? AND status IN ('proposed','approved','fetching') AND expires_at>?").get(p.workspace,projectId,pr.version,input.sourceKey,now))fail(409,'equivalent pending plan');
   const j={project_id:projectId,project_version:pr.version,source_key:input.sourceKey,purpose,expires_at:input.expiresAt};
   const id='RES-'+randomUUID(),digest=hash(j);
   this.db.prepare("INSERT INTO research_job VALUES(?,?,?,?,?,?,?,?,?,?,'proposed')").run(p.workspace,id,projectId,pr.version,j.source_key,purpose,digest,p.id,now,j.expires_at);
   return {id,digest,status:'proposed',externalAuthorized:false};
  });
 }
 approve(p,id,input){
  p=this.store.require(p,'research:approve');exact(input,['digest']);
  return this.ops.tx(()=>{
   const j=this.row(p,id);
   if(j.actor===p.id)fail(403,'independent approval required');
   if(j.status!=='proposed'||j.digest!==input.digest||!current(this.db,p.workspace,j,this.clock()))fail(409,'current plan required');
   this.db.prepare('INSERT INTO research_approval VALUES(?,?,?,?)').run(p.workspace,j.id,p.id,this.clock());
   this.db.prepare("UPDATE research_job SET status='approved' WHERE workspace=? AND id=?").run(p.workspace,j.id);
   return {id:j.id,status:'approved',externalAuthorized:false};
  });
 }
 list(p){
  p=this.store.require(p,'research:read');
  return {catalog:SOURCE_CATALOG,jobs:this.db.prepare('SELECT j.id,j.project_id,j.project_version,j.source_key,j.status,j.digest,j.created_at,j.expires_at,e.started_at,e.finished_at,a.source_id FROM research_job j LEFT JOIN research_execution e ON e.workspace=j.workspace AND e.job_id=j.id LEFT JOIN research_adoption a ON a.workspace=j.workspace AND a.job_id=j.id WHERE j.workspace=? ORDER BY j.created_at DESC,j.id LIMIT 200').all(p.workspace),externalAuthorized:false};
 }
 inspect(p,id){
  p=this.store.require(p,'research:read');const j=this.row(p,id);
  const c=this.db.prepare('SELECT * FROM research_capture WHERE workspace=? AND job_id=?').get(p.workspace,j.id);
  if(!c||j.status!=='complete')fail(404,'capture not available');
  const verified=captureRecord(this.db,p.workspace,j.id);if(!verified)fail(409,'capture integrity failure');return {id:j.id,projectId:j.project_id,candidate:verified.candidate};
 }
 async executeNext(p){
  p=this.store.require(p,'research:execute');if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated research executor required');
  const reserved=this.ops.tx(()=>{
   const now=this.clock(),w=p.workspace;reconcileResearch(this.db,w,now);
   if(this.db.prepare("SELECT 1 FROM research_job WHERE workspace=? AND status='fetching'").get(w))return null;
   const dayKey=day(now);
   if(this.db.prepare('SELECT count(*) AS n FROM research_execution WHERE workspace=? AND day_kst=?').get(w,dayKey).n>=3||this.db.prepare('SELECT count(*) AS n FROM research_execution WHERE day_kst=?').get(dayKey).n>=12)return null;
   const jobs=this.db.prepare("SELECT j.*,a.actor AS approver FROM research_job j JOIN research_approval a ON a.workspace=j.workspace AND a.job_id=j.id WHERE j.workspace=? AND j.status='approved' ORDER BY a.at,j.id LIMIT 100").all(w);
   for(const j of jobs){
    if(!current(this.db,w,j,now)||!active(this.db,w,j.approver)||j.actor===j.approver){this.db.prepare("UPDATE research_job SET status='stale' WHERE workspace=? AND id=?").run(w,j.id);continue;}
    if([j.actor,j.approver].includes(p.id)||this.db.prepare('SELECT 1 FROM research_execution WHERE workspace=? AND source_key=? AND day_kst=?').get(w,j.source_key,dayKey))continue;
    this.db.prepare('INSERT INTO research_execution VALUES(?,?,?,?,?,?,NULL)').run(w,j.id,j.source_key,dayKey,p.id,now);
    this.db.prepare("UPDATE research_job SET status='fetching' WHERE workspace=? AND id=?").run(w,j.id);
    return {...j,startedAt:now};
   }
   return null;
  });
  if(!reserved)return {status:'idle',externalAuthorized:false};
  // No transaction across network I/O. Failed or ambiguous responses consume the reservation.
  let captured=null;
  try{captured=await collectPublicCapture(reserved.source_key,{clock:this.clock,fetcher:this.fetcher});}catch{}
  return this.ops.tx(()=>{
   const now=this.clock(),j=this.row(p,reserved.id),w=p.workspace;
   if(j.status!=='fetching')return {id:j.id,status:j.status,externalAuthorized:false};
   const ok=captured&&now-reserved.startedAt<TIMEOUT&&captured.candidate.observedAt>=reserved.startedAt&&captured.candidate.observedAt<=now&&current(this.db,w,j,now)&&active(this.db,w,p.id)&&active(this.db,w,reserved.approver);
   if(ok)this.db.prepare('INSERT INTO research_capture VALUES(?,?,?,?,?)').run(w,j.id,captured.candidate.observedAt,captured.raw,captured.candidate.rawDigest);
   const status=ok?'complete':'blocked_unknown';
   this.db.prepare('UPDATE research_job SET status=? WHERE workspace=? AND id=?').run(status,w,j.id);
   this.db.prepare('UPDATE research_execution SET finished_at=? WHERE workspace=? AND job_id=?').run(now,w,j.id);
   return {id:j.id,status,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
  });
 }
 adopt(p,id){
  p=this.store.require(p,'evidence:record');
  return this.ops.tx(()=>{
   const j=this.row(p,id),c=this.db.prepare('SELECT * FROM research_capture WHERE workspace=? AND job_id=?').get(p.workspace,j.id),e=this.db.prepare('SELECT actor FROM research_execution WHERE workspace=? AND job_id=?').get(p.workspace,j.id);
   const prior=this.db.prepare('SELECT source_id,actor FROM research_adoption WHERE workspace=? AND job_id=?').get(p.workspace,j.id);
   if(prior){if(prior.actor!==p.id)fail(409,'already adopted');const s=this.db.prepare('SELECT * FROM evidence_source WHERE workspace=? AND id=?').get(p.workspace,prior.source_id);if(!s||!captureLineageValid(this.db,p.workspace,s,this.clock())||this.db.prepare('SELECT 1 FROM evidence_quarantine WHERE workspace=? AND source_id=?').get(p.workspace,s.id))fail(409,'capture lineage no longer current');return {id:j.id,sourceId:prior.source_id,replayed:true,verifiedClaim:false};}
   // Expiry limits the fetch, not later evidence adoption; project revision still blocks.
   const pr=this.db.prepare('SELECT version,data FROM project WHERE workspace=? AND id=?').get(p.workspace,j.project_id);
   if(!c||!e||j.status!=='complete'||!pr||pr.version!==j.project_version||JSON.parse(pr.data).status!=='active'||hash(j)!==j.digest||e.actor===p.id)fail(409,'current independent capture adoption required');
   const verified=captureRecord(this.db,p.workspace,j.id);if(!verified)fail(409,'capture integrity failure');
   const {row,candidate}=verified;if([row.actor,row.approver,row.executor].includes(p.id)||![row.actor,row.approver,row.executor].every(id=>active(this.db,p.workspace,id)))fail(409,'current independent capture adoption required');
   const source=new Evidence(this.store,{clock:this.clock}).recordInTransaction(p,{projectId:j.project_id,...candidate.evidenceDraft});
   this.db.prepare('INSERT INTO research_adoption VALUES(?,?,?,?,?)').run(p.workspace,j.id,source.id,p.id,this.clock());
   return {id:j.id,sourceId:source.id,verifiedClaim:false};
  });
 }
}
