import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text,url} from './store.mjs';
import {People} from './people.mjs';
import {WorkStore,projectData} from './work.mjs';
import {captureLineageValid} from './research-lineage.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const DAY=86400000,FRESH=14*DAY;
const criteria=['problemEvidence','competition','customerValue','feasibility','zeroAdditionalSpend','legalSafety'];
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
function freshSignals(db,w,ids,now){
 const rows=ids.map(id=>db.prepare('SELECT * FROM market_signal WHERE workspace=? AND id=?').get(w,id));
 if(rows.some(r=>!r||r.observed_at>now||now-r.observed_at>FRESH))fail(409,'fresh source references required');
 if(new Set(rows.map(r=>new URL(r.source_url).hostname.replace(/^www\./,''))).size<2)fail(409,'at least two distinct source hosts required');
 return rows;
}
const sourceHash=s=>sha(JSON.stringify([s.project_id,s.source_url,s.title,s.excerpt,s.observed_at,s.limitations]));
function sourceRecord(db,w,id,now){
 const s=db.prepare("SELECT s.*,r.actor AS reviewer,r.decision,r.checks,r.at AS reviewed_at,p.version AS project_version,p.data AS project_data FROM evidence_source s JOIN evidence_review r ON r.workspace=s.workspace AND r.source_id=s.id JOIN project p ON p.workspace=s.workspace AND p.id=s.project_id LEFT JOIN evidence_quarantine q ON q.workspace=s.workspace AND q.source_id=s.id WHERE s.workspace=? AND s.id=? AND q.source_id IS NULL").get(w,id);
 if(!s||s.decision!=='PASS'||s.actor===s.reviewer||!active(db,w,s.actor)||!active(db,w,s.reviewer)||s.observed_at<0||s.observed_at>now||now-s.observed_at>FRESH||s.reviewed_at>now||sourceHash(s)!==s.digest||!captureLineageValid(db,w,s,now))return null;
 try{const p=JSON.parse(s.project_data),checks=JSON.parse(s.checks),u=new URL(s.source_url);if(!['internal','research'].includes(p.kind)||p.status!=='active'||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!['provenance','usageRights','privacy'].every(k=>checks[k]==='PASS'))return null;}catch{return null;}
 return s;
}
function signalLineage(db,w,s,now){
 const l=db.prepare('SELECT * FROM business_signal_source WHERE workspace=? AND signal_id=?').get(w,s.id);
 if(!l||l.actor!==s.actor||!active(db,w,l.actor))return null;
 const source=sourceRecord(db,w,l.source_id,now);
 if(!source||source.digest!==l.source_digest||source.project_version!==l.project_version||source.source_url!==s.source_url||source.observed_at!==s.observed_at||source.excerpt!==s.claim||source.limitations!==s.limitations||[source.actor,source.reviewer].includes(l.actor))return null;
 return {sourceId:source.id,sourceDigest:source.digest,actors:[source.actor,source.reviewer,l.actor]};
}
function lineageFor(db,w,rows,now){return rows.map(s=>signalLineage(db,w,s,now));}
function eligibleBusiness(db,w,h,now){
 try{
  if(!h||h.approved_at>now||h.reviewed_at>now||now-h.approved_at>FRESH||now-h.reviewed_at>FRESH||new Set([h.actor,h.reviewer,h.approver]).size!==3||![h.actor,h.reviewer,h.approver].every(id=>active(db,w,id)))return false;
  const b=JSON.parse(h.body),checks=JSON.parse(h.review_checks);
  if(b.additionalSpendKrw!==0||!criteria.every(k=>checks[k]==='PASS')||!Array.isArray(b.signalIds)||b.signalIds.length<2||b.signalIds.length>8||new Set(b.signalIds).size!==b.signalIds.length)return false;
  const sources=freshSignals(db,w,b.signalIds,now),lineage=lineageFor(db,w,sources,now);
  return lineage.every(l=>l&&!l.actors.includes(h.reviewer)&&!l.actors.includes(h.approver));
 }catch{return false;}
}
const candidateSelect="SELECT h.*,r.actor AS reviewer,r.at AS reviewed_at,r.checks AS review_checks,a.actor AS approver,a.at AS approved_at FROM business_hypothesis h JOIN business_review r ON r.workspace=h.workspace AND r.hypothesis_id=h.id AND r.decision='PASS' JOIN business_approval a ON a.workspace=h.workspace AND a.hypothesis_id=h.id AND a.decision='experiment'";
export function businessProjectGate(db,w,projectId,now){
 const i=db.prepare('SELECT hypothesis_id FROM business_intake WHERE workspace=? AND project_id=?').get(w,projectId);
 if(!i)return null;
 const h=db.prepare(candidateSelect+' WHERE h.workspace=? AND h.id=?').get(w,i.hypothesis_id);
 return eligibleBusiness(db,w,h,now);
}
export class Business{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 signal(p,input){
  p=this.store.require(p,'business:research');exact(input,['sourceUrl','sourceKind','observedAt','claim','limitations']);
  const source=url(input.sourceUrl),kind=input.sourceKind,observed=input.observedAt,now=this.clock();
  if(!source||!['official','research','market','community'].includes(kind)||!Number.isSafeInteger(observed)||observed>now||now-observed>FRESH)fail(400,'current HTTPS source observation required');
  const claim=text(input.claim,1000,'claim'),limitations=text(input.limitations,1000,'limitations');
  return this.people.tx(()=>{
   const old=this.db.prepare('SELECT * FROM market_signal WHERE workspace=? AND source_url=? AND claim=?').get(p.workspace,source,claim);
   if(old){if(old.source_kind!==kind||old.observed_at!==observed||old.limitations!==limitations||old.actor!==p.id)fail(409,'signal immutable');return {id:old.id,replayed:true,verified:false};}
   const id='SIG-'+randomUUID();this.db.prepare('INSERT INTO market_signal VALUES(?,?,?,?,?,?,?,?,?)').run(p.workspace,id,source,kind,observed,now,claim,limitations,p.id);
   return {id,verified:false};
  });
 }
 signalFromEvidence(p,input){
  p=this.store.require(p,'business:research');this.store.require(p,'evidence:read');exact(input,['sourceId','digest','sourceKind']);
  const id=text(input.sourceId,80,'source id');
  if(!['official','research','market','community'].includes(input.sourceKind))fail(400,'invalid source kind');
  return this.people.tx(()=>{
   const w=p.workspace,now=this.clock(),s=sourceRecord(this.db,w,id,now);
   if(!s||s.digest!==input.digest)fail(409,'current reviewed evidence required');
   if([s.actor,s.reviewer].includes(p.id))fail(403,'independent evidence adoption required');
   const prior=this.db.prepare('SELECT l.*,s.source_kind FROM business_signal_source l JOIN market_signal s ON s.workspace=l.workspace AND s.id=l.signal_id WHERE l.workspace=? AND l.source_id=?').get(w,id);
   if(prior){if(prior.actor!==p.id||prior.source_kind!==input.sourceKind||prior.source_digest!==s.digest||prior.project_version!==s.project_version)fail(409,'source adoption immutable');return {id:prior.signal_id,replayed:true,verified:false,lineageRecorded:true};}
   if(this.db.prepare('SELECT 1 FROM market_signal WHERE workspace=? AND source_url=? AND claim=?').get(w,s.source_url,s.excerpt))fail(409,'existing signal cannot be silently promoted');
   const signalId='SIG-'+randomUUID();
   this.db.prepare('INSERT INTO market_signal VALUES(?,?,?,?,?,?,?,?,?)').run(w,signalId,s.source_url,input.sourceKind,s.observed_at,now,s.excerpt,s.limitations,p.id);
   this.db.prepare('INSERT INTO business_signal_source VALUES(?,?,?,?,?,?,?)').run(w,signalId,s.id,s.digest,s.project_version,p.id,now);
   return {id:signalId,verified:false,lineageRecorded:true};
  });
 }
 propose(p,input){
  p=this.store.require(p,'business:propose');exact(input,['title','problem','customer','existingAlternative','hypothesis','experiment','successCriterion','stopCriterion','signalIds','additionalSpendKrw']);
  if(input.additionalSpendKrw!==0||!Array.isArray(input.signalIds)||input.signalIds.length<2||input.signalIds.length>8||new Set(input.signalIds).size!==input.signalIds.length||input.signalIds.some(x=>typeof x!=='string'||!/^SIG-[a-f0-9-]{36}$/.test(x)))fail(400,'zero-spend evidence-linked experiment required');
  const body={title:text(input.title,160,'title'),problem:text(input.problem,1000,'problem'),customer:text(input.customer,500,'customer'),existingAlternative:text(input.existingAlternative,1000,'existingAlternative'),hypothesis:text(input.hypothesis,1000,'hypothesis'),experiment:text(input.experiment,1000,'experiment'),successCriterion:text(input.successCriterion,500,'successCriterion'),stopCriterion:text(input.stopCriterion,500,'stopCriterion'),signalIds:[...input.signalIds].sort(),additionalSpendKrw:0};
  const fingerprint=sha(JSON.stringify([norm(body.problem),norm(body.customer)]));
  return this.people.tx(()=>{
   freshSignals(this.db,p.workspace,body.signalIds,this.clock());
   if(this.db.prepare('SELECT 1 FROM business_hypothesis WHERE workspace=? AND fingerprint=?').get(p.workspace,fingerprint))fail(409,'similar exact problem/customer already registered');
   const id='BIZ-'+randomUUID(),serialized=JSON.stringify(body);
   this.db.prepare('INSERT INTO business_hypothesis VALUES(?,?,?,?,?,?)').run(p.workspace,id,fingerprint,serialized,p.id,this.clock());
   return {id,digest:sha(serialized),state:'proposed',externalAuthorized:false};
  });
 }
 row(p,id){const h=this.db.prepare('SELECT * FROM business_hypothesis WHERE workspace=? AND id=?').get(p.workspace,text(id,80,'hypothesis id'));if(!h)fail(404,'hypothesis not found');return h;}
 review(p,id,input){
  p=this.store.require(p,'business:review');exact(input,['digest','checks','evidence']);exact(input.checks,criteria);
  if(Object.values(input.checks).some(x=>!['PASS','FAIL','UNVERIFIED'].includes(x)))fail(400,'invalid criteria');
  const evidence=text(input.evidence,3000,'review evidence');
  return this.people.tx(()=>{
   const h=this.row(p,id),body=JSON.parse(h.body),sources=freshSignals(this.db,p.workspace,body.signalIds,this.clock());
   const lineage=lineageFor(this.db,p.workspace,sources,this.clock());
   if(h.actor===p.id||sources.some(s=>s.actor===p.id)||lineage.some(l=>l?.actors.includes(p.id)))fail(403,'independent research reviewer required');
   if(sha(h.body)!==input.digest)fail(409,'hypothesis digest mismatch');
   if(this.db.prepare('SELECT 1 FROM business_review WHERE workspace=? AND hypothesis_id=?').get(p.workspace,id))fail(409,'review immutable');
   const decision=criteria.every(k=>input.checks[k]==='PASS')&&lineage.every(Boolean)?'PASS':'BLOCKED';
   this.db.prepare('INSERT INTO business_review VALUES(?,?,?,?,?,?,?)').run(p.workspace,id,p.id,decision,JSON.stringify(input.checks),evidence,this.clock());
   return {id,decision,externalAuthorized:false};
  });
 }
 approve(p,id,input){
  p=this.store.require(p,'business:approve');exact(input,['digest','decision','reason']);
  const reason=text(input.reason,1000,'reason');if(!['experiment','hold','reject'].includes(input.decision))fail(400,'invalid decision');
  return this.people.tx(()=>{
   const h=this.row(p,id),r=this.db.prepare('SELECT * FROM business_review WHERE workspace=? AND hypothesis_id=?').get(p.workspace,id),sources=freshSignals(this.db,p.workspace,JSON.parse(h.body).signalIds,this.clock());
   if(!r)fail(409,'review required');
   const lineage=lineageFor(this.db,p.workspace,sources,this.clock());
   if([h.actor,r.actor,...sources.map(s=>s.actor),...lineage.flatMap(l=>l?.actors??[])].includes(p.id))fail(403,'independent portfolio approver required');
   if(sha(h.body)!==input.digest)fail(409,'hypothesis digest mismatch');
   if(input.decision==='experiment'&&(r.decision!=='PASS'||!active(this.db,p.workspace,r.actor)||!lineage.every(Boolean)||!active(this.db,p.workspace,h.actor)))fail(409,'current passing review required');
   if(this.db.prepare('SELECT 1 FROM business_approval WHERE workspace=? AND hypothesis_id=?').get(p.workspace,id))fail(409,'approval immutable');
   this.db.prepare('INSERT INTO business_approval VALUES(?,?,?,?,?,?)').run(p.workspace,id,p.id,input.decision,reason,this.clock());
   return {id,decision:input.decision,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
  });
 }
 list(p){
  p=this.store.require(p,'business:read');
  return this.db.prepare('SELECT h.id,h.body,h.at,r.decision AS review_decision,a.decision AS approval_decision,i.project_id FROM business_hypothesis h LEFT JOIN business_review r ON r.workspace=h.workspace AND r.hypothesis_id=h.id LEFT JOIN business_approval a ON a.workspace=h.workspace AND a.hypothesis_id=h.id LEFT JOIN business_intake i ON i.workspace=h.workspace AND i.hypothesis_id=h.id WHERE h.workspace=? ORDER BY h.at,h.id LIMIT 200').all(p.workspace).map(h=>({id:h.id,...JSON.parse(h.body),digest:sha(h.body),at:h.at,reviewDecision:h.review_decision??null,approvalDecision:h.approval_decision??null,projectId:h.project_id??null,marketValidated:false}));
 }
 signals(p){
  p=this.store.require(p,'business:read');
  return this.db.prepare('SELECT * FROM market_signal WHERE workspace=? ORDER BY recorded_at DESC,id LIMIT 200').all(p.workspace).map(r=>{const l=signalLineage(this.db,p.workspace,r,this.clock()),linked=!!this.db.prepare('SELECT 1 FROM business_signal_source WHERE workspace=? AND signal_id=?').get(p.workspace,r.id);return {id:r.id,source_url:linked&&!l?null:r.source_url,source_kind:r.source_kind,observed_at:r.observed_at,claim:linked&&!l?null:r.claim,limitations:linked&&!l?null:r.limitations,verified:false,lineageCurrent:!!l,sourceId:l?.sourceId??null};});
 }
}
// Existing management transaction only. Creates one bounded intake project, not execution or external effects.
export function advanceBusiness(store,p,now){
 const db=store.db,work=new WorkStore(store);
 const open=db.prepare("SELECT count(*) AS n FROM project WHERE workspace=? AND json_extract(data,'$.kind')='business' AND json_extract(data,'$.status') IN ('intake','active','on_hold')").get(p.workspace).n;
 if(open>=2)return {created:0,reason:'business_wip_limit'};
 const filter=" LEFT JOIN business_intake i ON i.workspace=h.workspace AND i.hypothesis_id=h.id WHERE h.workspace=? AND i.hypothesis_id IS NULL AND a.at BETWEEN ? AND ? AND r.at BETWEEN ? AND ?";
 const args=[p.workspace,now-FRESH,now,now-FRESH,now];
 const n=db.prepare('SELECT count(*) AS n FROM ('+candidateSelect+filter+')').get(...args).n;
 // Rotating bounded windows prevent permanently invalid first-page candidates starving later ones.
 const page=Math.floor(now/300000)%Math.max(1,Math.ceil(n/50));
 const candidates=db.prepare(candidateSelect+filter+' ORDER BY a.at,h.id LIMIT 50 OFFSET ?').all(...args,page*50);
 for(const h of candidates){
  if(!eligibleBusiness(db,p.workspace,h,now))continue;
  const b=JSON.parse(h.body);
  const id='PRJ-'+randomUUID();
  work.insertProject(p,id,projectData({title:b.title,kind:'business',department:'F',status:'intake',notes:'Internal hypothesis validation only; source '+h.id+'; no external effects or spending.'}));
  const task=(title,department,roleSlot,description,acceptance)=>work.insertTask(p,'TASK-'+randomUUID(),id,{title,department,roleSlot,description,acceptance,dueDay:null,status:'open',blockReason:null,submittedBy:null,evidence:null,review:null});
  task('Verify market evidence','C','C-R004','Review source references of '+h.id,'Independent source verification, limitations and alternative explanations documented.');
  task('Validate customer problem','F','F-R002','Desk research only; no outreach. Hypothesis '+h.id,'Problem, target user and competing alternatives supported or rejected with evidence.');
  task('Assess zero-spend experiment','I','I-R006','Evaluate resource and cost assumptions of '+h.id,'Cost uncertainty, resource needs and stop criterion documented; no expenditure authorized.');
  db.prepare('INSERT INTO business_intake VALUES(?,?,?,?)').run(p.workspace,h.id,id,now);
  return {created:1,projectId:id,hypothesisId:h.id,externalAuthorized:false};
 }
 return {created:0,reason:'no_eligible_hypothesis'};
}
