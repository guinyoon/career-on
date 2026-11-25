import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text,url} from './store.mjs';
import {People} from './people.mjs';
import {WorkStore,projectData} from './work.mjs';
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
   if(h.actor===p.id||sources.some(s=>s.actor===p.id))fail(403,'independent research reviewer required');
   if(sha(h.body)!==input.digest)fail(409,'hypothesis digest mismatch');
   if(this.db.prepare('SELECT 1 FROM business_review WHERE workspace=? AND hypothesis_id=?').get(p.workspace,id))fail(409,'review immutable');
   const decision=criteria.every(k=>input.checks[k]==='PASS')?'PASS':'BLOCKED';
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
   if([h.actor,r.actor,...sources.map(s=>s.actor)].includes(p.id))fail(403,'independent portfolio approver required');
   if(sha(h.body)!==input.digest)fail(409,'hypothesis digest mismatch');
   if(input.decision==='experiment'&&(r.decision!=='PASS'||!active(this.db,p.workspace,r.actor)))fail(409,'current passing review required');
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
  return this.db.prepare('SELECT id,source_url,source_kind,observed_at,claim,limitations FROM market_signal WHERE workspace=? ORDER BY recorded_at DESC,id LIMIT 200').all(p.workspace).map(r=>({...r,verified:false}));
 }
}
// Existing management transaction only. Creates one bounded intake project, not execution or external effects.
export function advanceBusiness(store,p,now){
 const db=store.db,work=new WorkStore(store);
 const open=db.prepare("SELECT count(*) AS n FROM project WHERE workspace=? AND json_extract(data,'$.kind')='business' AND json_extract(data,'$.status') IN ('intake','active','on_hold')").get(p.workspace).n;
 if(open>=2)return {created:0,reason:'business_wip_limit'};
 const candidates=db.prepare("SELECT h.*,r.actor AS reviewer,r.at AS reviewed_at,a.actor AS approver,a.at AS approved_at FROM business_hypothesis h JOIN business_review r ON r.workspace=h.workspace AND r.hypothesis_id=h.id AND r.decision='PASS' JOIN business_approval a ON a.workspace=h.workspace AND a.hypothesis_id=h.id AND a.decision='experiment' LEFT JOIN business_intake i ON i.workspace=h.workspace AND i.hypothesis_id=h.id WHERE h.workspace=? AND i.hypothesis_id IS NULL ORDER BY a.at,h.id LIMIT 50").all(p.workspace);
 for(const h of candidates){
  if(now-h.approved_at>FRESH||now-h.reviewed_at>FRESH||!active(db,p.workspace,h.actor)||!active(db,p.workspace,h.reviewer)||!active(db,p.workspace,h.approver))continue;
  const b=JSON.parse(h.body);let sources;
  try{sources=freshSignals(db,p.workspace,b.signalIds,now);}catch(e){if(e.status===409)continue;throw e;}
  if(b.additionalSpendKrw!==0||sources.some(s=>!active(db,p.workspace,s.actor)))continue;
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
