import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text,url} from './store.mjs';
import {Ops} from './ops.mjs';
import {captureLineageValid} from './research-lineage.mjs';
import {officialSourceAccessDetail} from './official-source-access.mjs';
import {rankEvidence} from './rag-retrieval.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const hash=r=>sha(JSON.stringify([r.project_id,r.source_url,r.title,r.excerpt,r.observed_at,r.limitations]));
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const checks=['provenance','usageRights','privacy'];
const validReview=r=>r?.decision==='PASS'&&checks.every(k=>JSON.parse(r.checks)[k]==='PASS');
export class Evidence{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.ops=new Ops(store,{clock});}
 source(p,id){const r=this.db.prepare('SELECT * FROM evidence_source WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'source id'));if(!r)fail(404,'source not found');return r;}
 record(p,input){return this.ops.tx(()=>this.recordInTransaction(p,input));}
 recordInTransaction(p,input){
  p=this.store.require(p,'evidence:record');exact(input,['projectId','sourceUrl','title','excerpt','observedAt','limitations']);
  const now=this.clock(),sourceUrl=url(input.sourceUrl);
  // Pilot accepts plain public reference URLs only. No signed/query-bearing URLs, private account data or fetching.
  if(!sourceUrl||new URL(sourceUrl).search||new URL(sourceUrl).hash||!Number.isSafeInteger(input.observedAt)||input.observedAt<0||input.observedAt>now)fail(400,'plain source URL and observation time required');
  const value={project_id:text(input.projectId,80,'projectId'),source_url:sourceUrl,title:text(input.title,200,'title'),excerpt:text(input.excerpt,1000,'excerpt'),observed_at:input.observedAt,limitations:text(input.limitations,1000,'limitations')};
   if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,value.project_id))fail(404,'project not found');
   const digest=hash(value),old=this.db.prepare('SELECT id,actor FROM evidence_source WHERE workspace=? AND project_id=? AND source_url=? AND digest=?').get(p.workspace,value.project_id,value.source_url,digest);
   if(old){if(old.actor!==p.id)fail(409,'source already recorded');return {id:old.id,digest,replayed:true,verifiedClaim:false};}
   const id='SRC-'+randomUUID();
   this.db.prepare('INSERT INTO evidence_source VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(p.workspace,id,value.project_id,value.source_url,value.title,value.excerpt,value.observed_at,value.limitations,digest,p.id,now);
   return {id,digest,verifiedClaim:false};
 }
 review(p,id,input){
  p=this.store.require(p,'evidence:review');exact(input,['digest','checks','reason']);exact(input.checks,checks);
  if(Object.values(input.checks).some(v=>!['PASS','FAIL','UNVERIFIED'].includes(v)))fail(400,'invalid checks');
  const reason=text(input.reason,2000,'reason');
  return this.ops.tx(()=>{
   const r=this.source(p,id);
   if(r.actor===p.id||this.db.prepare('SELECT 1 FROM research_adoption a JOIN research_job j ON j.workspace=a.workspace AND j.id=a.job_id JOIN research_approval ap ON ap.workspace=j.workspace AND ap.job_id=j.id JOIN research_execution e ON e.workspace=j.workspace AND e.job_id=j.id WHERE a.workspace=? AND a.source_id=? AND ? IN (j.actor,ap.actor,e.actor)').get(p.workspace,id,p.id))fail(403,'independent source reviewer required');
   if(r.digest!==input.digest||hash(r)!==r.digest||!captureLineageValid(this.db,p.workspace,r,this.clock())||this.db.prepare('SELECT 1 FROM evidence_quarantine WHERE workspace=? AND source_id=?').get(p.workspace,id))fail(409,'source integrity or quarantine');
   if(this.db.prepare('SELECT 1 FROM evidence_review WHERE workspace=? AND source_id=?').get(p.workspace,id))fail(409,'immutable review');
   const decision=checks.every(k=>input.checks[k]==='PASS')?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO evidence_review VALUES(?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,JSON.stringify(input.checks),reason,this.clock());
   return {id,decision,verifiedClaim:false};
  });
 }
 list(p,projectId){
  p=this.store.require(p,'evidence:read');projectId=text(projectId,80,'projectId');
  if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId))fail(404,'project not found');
  return this.db.prepare("SELECT s.id,s.title,s.source_url,s.observed_at,s.digest,r.decision AS review_decision,CASE WHEN q.source_id IS NULL THEN 0 ELSE 1 END AS quarantined FROM evidence_source s LEFT JOIN evidence_review r ON r.workspace=s.workspace AND r.source_id=s.id LEFT JOIN evidence_quarantine q ON q.workspace=s.workspace AND q.source_id=s.id WHERE s.workspace=? AND s.project_id=? ORDER BY s.at,s.id LIMIT 200").all(p.workspace,projectId).map(r=>({...r,verifiedClaim:false}));
 }
 inspect(p,id){
  p=this.store.require(p,'evidence:review');const r=this.source(p,id);
  // Quarantine hides excerpt from routine inspection, not the audit record.
  if(this.db.prepare('SELECT 1 FROM evidence_quarantine WHERE workspace=? AND source_id=?').get(p.workspace,id))fail(409,'source quarantined');
  if(hash(r)!==r.digest||!captureLineageValid(this.db,p.workspace,r,this.clock()))fail(409,'source integrity mismatch');
  return {id:r.id,projectId:r.project_id,sourceUrl:r.source_url,title:r.title,observedAt:r.observed_at,excerpt:r.excerpt,limitations:r.limitations,digest:r.digest,untrustedData:true,verifiedClaim:false};
 }
 grant(p,input){
  p=this.store.require(p,'evidence:grant');exact(input,['sourceId','taskGrantId','expiresAt','reason']);
  const reason=text(input.reason,1000,'reason'),now=this.clock();
  if(!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=now||input.expiresAt>now+86400000)fail(400,'expiry within 24 hours required');
  return this.ops.tx(()=>{
   const s=this.source(p,input.sourceId),r=this.db.prepare('SELECT * FROM evidence_review WHERE workspace=? AND source_id=?').get(p.workspace,s.id);
   if(!validReview(r)||!active(this.db,p.workspace,r.actor)||hash(s)!==s.digest||!captureLineageValid(this.db,p.workspace,s,now)||this.db.prepare('SELECT 1 FROM evidence_quarantine WHERE workspace=? AND source_id=?').get(p.workspace,s.id))fail(409,'current reviewed source required');
   const g=this.db.prepare('SELECT g.*,e.principal_id,e.state,t.project_id,t.version AS tv,pr.version AS pv FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE g.workspace=? AND g.id=?').get(p.workspace,text(input.taskGrantId,80,'task grant'));
   if(!g)fail(404,'task grant not found');
   if(g.project_id!==s.project_id||g.revoked_at!==null||g.expires_at<input.expiresAt||g.task_version!==g.tv||g.project_version!==g.pv||g.state!=='active'||!active(this.db,p.workspace,g.principal_id)||[s.actor,r.actor,g.principal_id].includes(p.id))fail(403,'independent same-project current grant required');
   if(this.db.prepare('SELECT 1 FROM evidence_grant WHERE workspace=? AND source_id=? AND task_grant_id=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,s.id,g.id,now))fail(409,'active source grant exists');
   if(this.db.prepare('SELECT count(*) AS n FROM evidence_grant WHERE workspace=? AND task_grant_id=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,g.id,now).n>=5)fail(409,'five source grant pilot limit');
   const id='EGR-'+randomUUID();this.db.prepare('INSERT INTO evidence_grant VALUES(?,?,?,?,?,?,NULL,?,?)').run(p.workspace,id,s.id,g.id,p.id,input.expiresAt,reason,now);
   return {id,expiresAt:input.expiresAt,externalAuthorized:false};
  });
 }
 searchForRun(p,runId,input){
  p=this.store.require(p,'runtime:worker');
  if(!input||typeof input!=='object'||Array.isArray(input)||!['generation,query','generation,query,topK'].includes(Object.keys(input).sort().join(',')))fail(400,'generation, query and optional topK required');
  if(!Number.isSafeInteger(input.generation)||input.generation<1)fail(400,'generation required');
  const query=text(input.query,500,'query'),topK=input.topK??5;
  if(!Number.isInteger(topK)||topK<1||topK>5)fail(400,'topK must be 1..5');
  const access=this.forRun(p,runId,{generation:input.generation});
  const results=rankEvidence(query,access.sources,{topK});
  const queryDigest=sha(query);
  this.ops.log(p,runId,'evidence_retrieval',JSON.stringify({
   generation:input.generation,
   queryDigest,
   topK,
   resultIds:results.map(result=>result.id)
  }));
  return {
   retrievalMethod:'bm25',
   queryDigest,
   authorizedSourceCount:access.sources.length,
   resultCount:results.length,
   results,
   externalAuthorized:false,
   executionAuthorized:false
  };
 }
 revoke(p,id){
  p=this.store.require(p,'evidence:grant');return this.ops.tx(()=>{
   const r=this.db.prepare('SELECT * FROM evidence_grant WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'grant id'));if(!r)fail(404,'grant not found');
   if(r.revoked_at===null)this.db.prepare('UPDATE evidence_grant SET revoked_at=? WHERE workspace=? AND id=?').run(this.clock(),p.workspace,id);
   return {id,revoked:true};
  });
 }
 quarantine(p,id,input){
  p=this.store.require(p,'evidence:review');exact(input,['reason']);const reason=text(input.reason,1000,'reason');
  return this.ops.tx(()=>{this.source(p,id);this.db.prepare('INSERT OR IGNORE INTO evidence_quarantine VALUES(?,?,?,?,?)').run(p.workspace,id,p.id,reason,this.clock());return {id,quarantined:true};});
 }
 forRun(p,runId,input){
  p=this.store.require(p,'runtime:worker');exact(input,['generation']);
  if(!Number.isSafeInteger(input.generation)||input.generation<1)fail(400,'generation required');
  return this.ops.tx(()=>{
   const run=this.ops.lease(p,runId,input.generation),now=this.clock();
   const binding=this.db.prepare('SELECT grant_id FROM run_authorization WHERE workspace=? AND run_id=? AND generation=?').get(p.workspace,run.id,run.generation);
   if(!binding)fail(409,'run grant missing');
   const rows=this.db.prepare("SELECT s.*,g.id AS evidence_grant_id,g.grantor,r.actor AS reviewer,r.decision,r.checks FROM evidence_grant g JOIN evidence_source s ON s.workspace=g.workspace AND s.id=g.source_id JOIN evidence_review r ON r.workspace=s.workspace AND r.source_id=s.id LEFT JOIN evidence_quarantine q ON q.workspace=s.workspace AND q.source_id=s.id WHERE g.workspace=? AND g.task_grant_id=? AND g.revoked_at IS NULL AND g.expires_at>? AND q.source_id IS NULL ORDER BY s.id LIMIT 5").all(p.workspace,binding.grant_id,now);
   const visible=rows.filter(r=>validReview(r)&&active(this.db,p.workspace,r.reviewer)&&active(this.db,p.workspace,r.grantor)&&hash(r)===r.digest&&captureLineageValid(this.db,p.workspace,r,now));
   const stage=this.db.prepare("SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=? AND stage='research'").get(p.workspace,run.task_id);
   if(stage)for(const r of visible){const detail=officialSourceAccessDetail(run.generation,r.id,r.digest,r.evidence_grant_id);if(!this.db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='official_source_access' AND detail=?").get(p.workspace,run.id,p.id,detail))this.ops.log(p,run.id,'official_source_access',detail);}
   return {sources:visible.map(r=>({id:r.id,sourceUrl:r.source_url,title:r.title,excerpt:r.excerpt,observedAt:r.observed_at,limitations:r.limitations,digest:r.digest,untrustedData:true,verifiedClaim:false})),externalAuthorized:false};
  });
 }
}
