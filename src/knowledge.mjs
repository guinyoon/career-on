import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {DomainError,text} from './store.mjs';
import {ResultTrackingError,ResultTrackingStore} from './result-tracking.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
// Automatically index decision provenance, not claims, draft text or personal content.
export function captureKnowledge(db,workspace,now){
 const rows=db.prepare("SELECT a.id,a.body,a.digest,a.task_id,a.task_version,t.project_id,r.decision AS review_outcome,d.decision AS final_outcome,d.digest AS approved_digest,d.task_version AS final_version,h.data AS history_data FROM draft_artifact a JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id JOIN work_history h ON h.workspace=a.workspace AND h.entity='task' AND h.entity_id=a.task_id AND h.version=d.task_version LEFT JOIN knowledge_record k ON k.workspace=a.workspace AND k.artifact_id=a.id WHERE a.workspace=? AND k.artifact_id IS NULL ORDER BY a.created_at,a.id LIMIT 50").all(workspace);
 let captured=0,invalid=0;
 for(const r of rows){
  const history=JSON.parse(r.history_data);
  if(createHash('sha256').update(r.body).digest('hex')!==r.digest||r.approved_digest!==r.digest||r.final_version!==r.task_version+1||history.evidence!=='artifact:'+r.id+' sha256:'+r.digest||!(r.final_outcome==='accept'&&r.review_outcome==='PASS'&&history.status==='completed'||r.final_outcome==='rework'&&history.status==='rework')){invalid++;continue;}
  captured+=db.prepare('INSERT OR IGNORE INTO knowledge_record VALUES(?,?,?,?,?,?,?,?,?)').run(workspace,r.id,r.project_id,r.task_id,r.task_version,r.digest,r.review_outcome,r.final_outcome,now).changes;
 }
 return {captured,invalid};
}
export class Knowledge{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 list(p,projectId){
  p=this.store.require(p,'knowledge:read');projectId=text(projectId,80,'projectId');
  if(!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId))fail(404,'project not found');
  return this.db.prepare("SELECT k.artifact_id,k.project_id,k.task_id,k.task_version,k.digest,k.review_outcome,k.final_outcome,k.recorded_at FROM knowledge_record k LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND k.project_id=? AND q.artifact_id IS NULL ORDER BY k.recorded_at,k.artifact_id LIMIT 200").all(p.workspace,projectId).map(r=>({...r,classification:'CONFIDENTIAL',verifiedClaim:false,reuseAuthorized:false}));
 }
 quarantine(p,id,input){
  p=this.store.require(p,'knowledge:curate');
  if(!input||Object.keys(input).length!==1||!Object.hasOwn(input,'reason'))fail(400,'reason required');
  const reason=text(input.reason,1000,'reason'),artifactId=text(id,80,'artifactId');
  if(!this.db.prepare('SELECT 1 FROM knowledge_record WHERE workspace=? AND artifact_id=?').get(p.workspace,artifactId))fail(404,'record not found');
  const old=this.db.prepare('SELECT * FROM knowledge_quarantine WHERE workspace=? AND artifact_id=?').get(p.workspace,artifactId);
  if(old){if(old.actor!==p.id||old.reason!==reason)fail(409,'quarantine immutable');return {artifactId,quarantined:true};}
  this.db.prepare('INSERT INTO knowledge_quarantine VALUES(?,?,?,?,?)').run(p.workspace,artifactId,p.id,reason,this.clock());
  return {artifactId,quarantined:true};
 }
 report(p){
  p=this.store.require(p,'knowledge:read');
  const grouped=this.db.prepare('SELECT k.final_outcome,count(*) AS n FROM knowledge_record k LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND q.artifact_id IS NULL GROUP BY k.final_outcome').all(p.workspace);
  return {accepted:grouped.find(r=>r.final_outcome==='accept')?.n??0,rework:grouped.find(r=>r.final_outcome==='rework')?.n??0,quarantined:this.db.prepare('SELECT count(*) AS n FROM knowledge_quarantine WHERE workspace=?').get(p.workspace).n,claimValidation:'not_implemented',automaticReuse:false};
 }
}

// ---- F-5: result retrospectives -> knowledge_record + academy material candidates ----
//
// Rules only (D8): no network, no model calls, no generated summaries. Input is what a person already entered:
//   - the applied record and the latest outcome from ResultTrackingStore (F-11, manual entry only), and
//   - judge feedback (심사평) items typed or pasted by a person, each with where it came from.
// A retrospective knowledge_record keeps:
//   - source: resultId (`result:<opportunityId>`, the key of the F-11 follow-up candidates), opportunity id, the
//     revision the person applied to, the latest known snapshot revision (when a ledger is given), and who recorded
//     the outcome and when;
//   - submitted: what the applied record says was submitted, plus an optional person-entered description;
//   - outcome: the recorded outcome as entered (selected / not_selected; `unknown` is refused);
//   - feedback: each item's text stored exactly as entered (never trimmed, rewritten or invented), its source kind
//     and reference, who entered it and when, and a SHA-256 of the text;
//   - lessonTags: topic tags from a fixed keyword table, each with the keywords and feedback ids that matched. They
//     say a topic was mentioned, not whether the comment was positive or negative;
//   - summary: always null with summaryStatus 'left_for_person'.
// Records are revisioned per (workspace, resultId): repeating the same capture is a no-op (replayed); any change of
// outcome, applied revision, latest snapshot revision, submission or feedback adds revision n+1 and keeps the earlier
// ones. A feedback item already present keeps its original enteredBy / enteredAt.
// Storage: `knowledge/retrospectives.json` under the data root (mode 0600, atomic rename), like the F-11 store, not
// the Enterprise database: the SQLite knowledge_record table is keyed by draft artifacts and stays unchanged. An
// unreadable file fails closed. Academy: a record with a decided outcome and at least one feedback item is a 교재 후보
// (material candidate) that needs a person's review; nothing is published or assigned to a role (D3: additive).
export const RETROSPECTIVE_SCHEMA_VERSION=1;
export const RETROSPECTIVES_FILE=join('knowledge','retrospectives.json');
export const FEEDBACK_SOURCE_KINDS=Object.freeze(['official_notice','judge_sheet','email','oral','other']);
export const MAX_FEEDBACK_ITEMS=20;
export const MAX_FEEDBACK_CHARS=4000;
export const MAX_RETROSPECTIVE_REVISIONS=5000;
// Fixed keyword table (lowercase substring match). Order is the output order of tags.
export const LESSON_RULES=Object.freeze([
 {tag:'feasibility',keywords:['실현 가능','실현가능','구현 가능','실행 가능','현실성','feasib']},
 {tag:'originality',keywords:['독창','참신','창의','차별','새로움','novel','original']},
 {tag:'specificity',keywords:['구체','모호','추상적','막연','specific','vague']},
 {tag:'evidence',keywords:['근거','데이터','통계','검증','실험','evidence']},
 {tag:'impact',keywords:['파급','기대 효과','사회적','임팩트','impact']},
 {tag:'market',keywords:['시장','사업성','수익','고객','비즈니스','market']},
 {tag:'user_experience',keywords:['사용자 경험','사용성','ux','편의성']},
 {tag:'technical_quality',keywords:['기술력','완성도','기술적','아키텍처','technical']},
 {tag:'presentation',keywords:['발표','전달력','시연','presentation','demo']},
 {tag:'document_quality',keywords:['기획서','문서','가독','오탈자','document']},
 {tag:'team',keywords:['팀워크','역할 분담','협업','팀 구성','teamwork']},
 {tag:'requirements',keywords:['요건','규정','분량','제출 서류','자격','requirement']}
].map(r=>Object.freeze({tag:r.tag,keywords:Object.freeze(r.keywords)})));
export class RetrospectiveError extends Error{constructor(code,message){super(message);this.code=code;}}
const rInvalid=field=>{throw new RetrospectiveError('invalid_field','invalid '+field);};
const rIdPattern=/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const rId=(v,field)=>typeof v==='string'&&rIdPattern.test(v)?v:rInvalid(field);
const rOptId=(v,field)=>v===undefined||v===null?null:rId(v,field);
const rIso=/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;
const rTime=(v,field)=>typeof v==='string'&&rIso.test(v)&&Number.isFinite(Date.parse(v))?v:rInvalid(field);
const rDate=(v,field)=>{
 if(v===undefined||v===null)return null;
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)rInvalid(field);
 return v;
};
const rKeys=(input,required,optional,what)=>{
 if(input===null||typeof input!=='object'||Array.isArray(input))rInvalid(what);
 for(const k of Object.keys(input))if(!required.includes(k)&&!optional.includes(k))rInvalid(what+' field '+k);
 for(const k of required)if(input[k]===undefined)rInvalid(what+' field '+k);
};
const sha256=s=>createHash('sha256').update(s,'utf8').digest('hex');
// Verbatim text: kept exactly as entered. Only emptiness, length and control characters other than tab/CR/LF are refused.
function verbatim(v,field,max){
 if(typeof v!=='string'||v.trim()===''||v.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(v))rInvalid(field);
 return v;
}
function shortLabel(v,field,max){
 if(v===undefined||v===null)return null;
 if(typeof v!=='string')rInvalid(field);
 const t=v.replace(/[\u0000-\u001F\u007F]/gu,' ').trim();
 if(t===''||t.length>max)rInvalid(field);
 return t;
}
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);

/** Normalise one person-entered judge feedback item (enteredBy / enteredAt are set by the capture). */
export function normalizeFeedbackInput(input){
 rKeys(input,['text','sourceKind'],['sourceRef','issuedOn'],'feedback');
 if(!FEEDBACK_SOURCE_KINDS.includes(input.sourceKind))rInvalid('feedback sourceKind');
 const text=verbatim(input.text,'feedback text',MAX_FEEDBACK_CHARS);
 return {text,sourceKind:input.sourceKind,sourceRef:rOptId(input.sourceRef,'feedback sourceRef'),issuedOn:rDate(input.issuedOn,'feedback issuedOn')};
}
const feedbackIdOf=f=>'fb-'+sha256(canonical({text:f.text,sourceKind:f.sourceKind,sourceRef:f.sourceRef,issuedOn:f.issuedOn})).slice(0,24);

/** Topic tags from the fixed keyword table. Each tag lists which feedback items and keywords matched. */
export function extractLessonTags(feedback){
 const tags=[];
 for(const rule of LESSON_RULES){
  const matches=[];
  for(const f of feedback){
   const lower=f.text.toLowerCase(),hit=rule.keywords.filter(k=>lower.includes(k));
   if(hit.length)matches.push({feedbackId:f.feedbackId,keywords:hit});
  }
  if(matches.length)tags.push({tag:rule.tag,method:'keyword_rule',meaning:'topic_mentioned',verified:false,matches});
 }
 return tags;
}

/**
 * Build the content of a retrospective knowledge_record (without revision bookkeeping). `application` and `outcome`
 * come from ResultTrackingStore; `previous` is the latest stored revision (or null) so unchanged feedback items keep
 * their original enteredBy / enteredAt.
 */
export function buildRetrospective({application,outcome,feedback=[],submission=null,latestRevision=null,actor,now,previous=null}){
 if(!application)throw new RetrospectiveError('not_found','no applied record for this result');
 if(!outcome||outcome.outcome==='unknown')throw new RetrospectiveError('outcome_required','record a selected or not_selected outcome first');
 if(outcome.source!=='manual')throw new RetrospectiveError('invalid_field','only manually entered outcomes are used');
 if(outcome.outcome!=='selected'&&outcome.outcome!=='not_selected')rInvalid('outcome');
 actor=rId(actor,'actor');now=rTime(now,'now');
 if(!Array.isArray(feedback)||feedback.length>MAX_FEEDBACK_ITEMS)rInvalid('feedback (0-'+MAX_FEEDBACK_ITEMS+' items)');
 if(latestRevision!==null&&!(Number.isSafeInteger(latestRevision)&&latestRevision>=1))rInvalid('latestRevision');
 let sub={description:null,ref:null};
 if(submission!==null&&submission!==undefined){
  rKeys(submission,[],['description','ref'],'submission');
  sub={description:shortLabel(submission.description,'submission description',1000),ref:rOptId(submission.ref,'submission ref')};
 }
 const prior=new Map((previous?.feedback??[]).map(f=>[f.feedbackId,f]));
 const seen=new Set(),items=[];
 for(const raw of feedback){
  const f=normalizeFeedbackInput(raw),feedbackId=feedbackIdOf(f);
  if(seen.has(feedbackId))rInvalid('feedback (duplicate item)');
  seen.add(feedbackId);
  const old=prior.get(feedbackId);
  items.push({feedbackId,...f,textSha256:sha256(f.text),enteredBy:old?.enteredBy??actor,enteredAt:old?.enteredAt??now});
 }
 const resultId='result:'+application.opportunityId;
 const content={
  kind:'knowledge_record',
  recordType:'result_retrospective',
  resultId,
  source:{
   resultId,opportunityId:application.opportunityId,appliedRevision:application.revision,latestRevision,
   outcomeRecordedBy:outcome.recordedBy,outcomeRecordedAt:outcome.recordedAt,outcomeEvidenceRef:outcome.evidenceRef,
   origin:'result-tracking (F-11, manual entry)'
  },
  submitted:{appliedAt:application.appliedAt,appliedBy:application.appliedBy,basisRef:application.basisRef,description:sub.description,ref:sub.ref},
  outcome:{outcome:outcome.outcome,awardLabel:outcome.awardLabel,note:outcome.note,source:'manual'},
  feedback:items,
  feedbackStatus:items.length?'entered':'none_entered',
  lessonTags:extractLessonTags(items),
  summary:null,summaryStatus:'left_for_person',aiUsed:false,
  classification:'CONFIDENTIAL',reuseAuthorized:false,verifiedClaim:false
 };
 return {...content,contentSha256:sha256(canonical(content))};
}

/** Academy 교재 후보 view of a stored record (ids, tags and counts; the verbatim text stays in the knowledge record). */
export function academyMaterialCandidate(record){
 if(record.feedback.length===0)return null;
 return {
  candidateId:'academy-material:'+record.resultId,resultId:record.resultId,opportunityId:record.source.opportunityId,
  knowledgeRevision:record.revision,outcome:record.outcome.outcome,feedbackCount:record.feedback.length,
  feedbackIds:record.feedback.map(f=>f.feedbackId),lessonTags:record.lessonTags.map(t=>t.tag),
  label:'교재 후보',status:'needs_person_review',published:false,assignedRoles:[],
  reason:record.outcome.outcome==='selected'?'selected result with judge feedback':'not selected result with judge feedback'
 };
}

function storedRevision(e){
 try{
  if(!e||typeof e!=='object'||e.kind!=='knowledge_record'||e.recordType!=='result_retrospective')return null;
  rId(e.workspace,'workspace');rId(e.resultId,'resultId');rTime(e.capturedAt,'capturedAt');rId(e.capturedBy,'capturedBy');
  if(!Number.isSafeInteger(e.revision)||e.revision<1)return null;
  const {workspace:_w,revision:_r,capturedAt:_a,capturedBy:_b,previousSha256:_p,contentSha256,...body}=e;
  if(body.aiUsed!==false||body.summary!==null||!Array.isArray(body.feedback))return null;
  for(const f of body.feedback)if(typeof f?.text!=='string'||f.textSha256!==sha256(f.text))return null;
  if(contentSha256!==sha256(canonical(body)))return null;
  return e;
 }catch{return null;}
}

export class RetrospectiveKnowledgeStore{
 /** `file` null keeps records in memory (tests). */
 constructor({file=null}={}){
  this.file=file;this.revisions=[];this.state='ok';
  if(file&&existsSync(file)){
   try{
    const data=JSON.parse(readFileSync(file,'utf8'));
    if(data?.schemaVersion!==RETROSPECTIVE_SCHEMA_VERSION||!Array.isArray(data.revisions))throw new Error('bad file');
    const revisions=data.revisions.map(storedRevision);
    if(revisions.includes(null))throw new Error('bad entry');
    for(let i=0;i<revisions.length;i++){
     const r=revisions[i],before=revisions.slice(0,i).filter(x=>x.workspace===r.workspace&&x.resultId===r.resultId).at(-1);
     if(r.revision!==(before?.revision??0)+1||r.previousSha256!==(before?.contentSha256??null))throw new Error('broken revision chain');
    }
    this.revisions=revisions;
   }catch{this.state='unreadable';}
  }
 }
 static atDataRoot(dataRoot,options={}){
  if(typeof dataRoot!=='string'||dataRoot==='')throw new TypeError('dataRoot is required');
  return new RetrospectiveKnowledgeStore({file:join(dataRoot,RETROSPECTIVES_FILE),...options});
 }
 #ready(){if(this.state!=='ok')throw new RetrospectiveError('unavailable','retrospective knowledge records are not readable');}
 #save(revisions){
  if(this.file){
   mkdirSync(dirname(this.file),{recursive:true});
   const temp=this.file+'.'+process.pid+'.tmp';
   try{writeFileSync(temp,JSON.stringify({schemaVersion:RETROSPECTIVE_SCHEMA_VERSION,revisions},null,1)+'\n',{encoding:'utf8',mode:0o600});renameSync(temp,this.file);}
   catch(error){rmSync(temp,{force:true});throw error;}
  }
  this.revisions=revisions;
 }
 /** Every revision of one result, oldest first. */
 history(workspace,resultId){this.#ready();return this.revisions.filter(r=>r.workspace===workspace&&r.resultId===resultId);}
 latest(workspace,resultId){return this.history(workspace,resultId).at(-1)??null;}
 /** Latest revision per result of a workspace, ordered by resultId. */
 list(workspace){
  this.#ready();
  const latest=new Map();
  for(const r of this.revisions)if(r.workspace===workspace)latest.set(r.resultId,r);
  return [...latest.values()].sort((a,b)=>a.resultId<b.resultId?-1:a.resultId>b.resultId?1:0);
 }
 /** Store built content as a new revision unless it equals the latest one (then replayed). */
 put(workspace,content,{actor,now}){
  this.#ready();workspace=rId(workspace,'workspace');
  const latest=this.latest(workspace,content.resultId);
  if(latest&&latest.contentSha256===content.contentSha256)return {record:latest,replayed:true};
  if(this.revisions.filter(r=>r.workspace===workspace).length>=MAX_RETROSPECTIVE_REVISIONS)throw new RetrospectiveError('limit','too many retrospective revisions');
  const record={workspace,...content,revision:(latest?.revision??0)+1,previousSha256:latest?.contentSha256??null,capturedAt:rTime(now,'now'),capturedBy:rId(actor,'actor')};
  this.#save([...this.revisions,record]);
  return {record,replayed:false};
 }
 /** Academy 교재 후보 list of a workspace (latest revisions with judge feedback). */
 academyCandidates(workspace){return this.list(workspace).map(academyMaterialCandidate).filter(Boolean);}
}

/**
 * Capture (or revise) the retrospective knowledge_record of one recorded result. `results` is the F-11
 * ResultTrackingStore, `knowledge` a RetrospectiveKnowledgeStore, `ledger` optional (anything with get(id) returning
 * the latest opportunity snapshot) to record the latest known revision.
 */
export function captureResultKnowledge({workspace,results,knowledge,ledger=null,opportunityId,feedback=[],submission=null,actor,now}){
 if(!(results instanceof ResultTrackingStore))throw new TypeError('captureResultKnowledge needs a ResultTrackingStore');
 if(!(knowledge instanceof RetrospectiveKnowledgeStore))throw new TypeError('captureResultKnowledge needs a RetrospectiveKnowledgeStore');
 workspace=rId(workspace,'workspace');opportunityId=rId(opportunityId,'opportunityId');
 const application=results.applications(workspace).find(a=>a.opportunityId===opportunityId)??null;
 if(!application)throw new RetrospectiveError('not_found','no applied record for this opportunity');
 const outcome=results.latestOutcome(workspace,opportunityId);
 const snapshot=ledger?.get?.(opportunityId)??null;
 const latestRevision=Number.isSafeInteger(snapshot?.revision)&&snapshot.revision>=1?snapshot.revision:null;
 const content=buildRetrospective({application,outcome,feedback,submission,latestRevision,actor,now,previous:knowledge.latest(workspace,'result:'+opportunityId)});
 return knowledge.put(workspace,content,{actor,now});
}

/** Read view of a stored revision; `outcomeChangedSinceCapture` is true when F-11 holds a newer outcome entry. */
export function retrospectiveView(record,results=null){
 const {workspace:_w,...rest}=record;
 let changed=null;
 if(results){const latest=results.latestOutcome(record.workspace,record.source.opportunityId);changed=!latest||latest.recordedAt!==record.source.outcomeRecordedAt;}
 return {...rest,outcomeChangedSinceCapture:changed};
}

const retroStatus={invalid_field:400,not_found:404,outcome_required:409,conflict:409,limit:409,unavailable:503};
/**
 * /api adapter (Store principals). Reads need knowledge:read, captures knowledge:curate; the workspace and the
 * entering person come from the authenticated principal, never from the body. Without stores every route answers 503
 * after the scope check (fail closed).
 */
export class ResultRetrospectives{
 constructor(store,{results=null,knowledge=null,ledger=null,clock=()=>Date.now()}={}){
  if(results!==null&&!(results instanceof ResultTrackingStore))throw new TypeError('results must be a ResultTrackingStore or null');
  if(knowledge!==null&&!(knowledge instanceof RetrospectiveKnowledgeStore))throw new TypeError('knowledge must be a RetrospectiveKnowledgeStore or null');
  if((results===null)!==(knowledge===null))throw new TypeError('results and knowledge are configured together');
  this.store=store;this.results=results;this.knowledge=knowledge;this.ledger=ledger;this.clock=clock;
 }
 #run(p,scope,fn){
  p=this.store.require(p,scope);
  if(!this.knowledge)fail(503,'retrospective knowledge is not configured');
  try{return fn(p);}catch(e){if((e instanceof RetrospectiveError||e instanceof ResultTrackingError)&&retroStatus[e.code])fail(retroStatus[e.code],e.message);throw e;}
 }
 list(p){return this.#run(p,'knowledge:read',p=>({records:this.knowledge.list(p.workspace).map(r=>retrospectiveView(r,this.results))}));}
 get(p,opportunityId){
  return this.#run(p,'knowledge:read',p=>{
   const resultId='result:'+rId(opportunityId,'opportunityId'),history=this.knowledge.history(p.workspace,resultId);
   if(!history.length)fail(404,'retrospective not found');
   return {record:retrospectiveView(history.at(-1),this.results),revisions:history.map(r=>({revision:r.revision,contentSha256:r.contentSha256,previousSha256:r.previousSha256,capturedAt:r.capturedAt,capturedBy:r.capturedBy}))};
  });
 }
 capture(p,input){
  return this.#run(p,'knowledge:curate',p=>{
   rKeys(input,['opportunityId'],['feedback','submission'],'retrospective');
   const {record,replayed}=captureResultKnowledge({workspace:p.workspace,results:this.results,knowledge:this.knowledge,ledger:this.ledger,
    opportunityId:input.opportunityId,feedback:input.feedback??[],submission:input.submission??null,actor:p.id,now:new Date(this.clock()).toISOString()});
   return {record:retrospectiveView(record,this.results),replayed};
  });
 }
 academyCandidates(p){return this.#run(p,'knowledge:read',p=>({candidates:this.knowledge.academyCandidates(p.workspace)}));}
}
