// Research-only successor prototype; not loaded by the active endurance process.
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {dependencySatisfied,refinementDecision} from './adaptive-policy-v5.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const req=(ok,m)=>{if(!ok)throw Error(m)};
const bounded=x=>typeof x==='string'&&x.length>0&&x.length<=1000;
function make(kind,target,evidence,mode,priority=50,deps=[]){
 const input={kind,target,evidence,mode,priority,deps};
 return {id:'J-'+hash(input).slice(0,40),...input};
}
export function deriveWork(report){
 req(report?.scope==='isolated_research_endurance_test'&&Array.isArray(report.jobs)&&report.jobs.length<=10000,'endurance snapshot required');
 const jobs=new Map(),add=j=>jobs.set(j.id,j);
 for(const j of report.jobs){
  if(j.state==='result_received'&&['official_source_capture','opportunity_discovery'].includes(j.kind)&&bounded(j.url)&&/^[a-f0-9]{64}$/.test(j.contentDigest??'')){
   const evidence={url:j.url,digest:j.contentDigest,title:String(j.title??'').slice(0,240)};
   const audit=make('inspect_capture',j.url,evidence,'deterministic',70);
   add(audit);add(make('verify_notice_and_rules',j.url,evidence,'gpt',75,[audit.id]));
  }
  if(j.state==='failed'&&bounded(j.key))add(make('diagnose_capture_failure',j.key,{error:String(j.error??'unknown').slice(0,300)},'deterministic',60));
  if(j.state==='result_received'&&j.kind==='quality_audit'&&j.checks){
   for(const id of new Set(j.checks.deadlineUnverified??[]))if(/^CP[0-9]{2}$/.test(id))add(make('verify_deadline',id,{reason:'stored official deadline unverified'},'gpt',95));
   for(const id of new Set(j.checks.blockedTasks??[]))if(/^CP[0-9]{2}-[A-Z0-9]+$/.test(id))add(make('resolve_blocked_task',id,{reason:'research dependency or evidence gap'},'gpt',85));
  }
  if(j.state==='result_received'&&j.kind==='project_evidence_audit'&&j.needsModelResearch===true&&/^audit:CP[0-9]{2}$/.test(j.key))add(make('advance_project_research',j.key.slice(6),{reason:'model research required'},'gpt',65));
  if(j.state==='result_received'&&j.kind==='schedule'&&Array.isArray(j.calendarEvents)){
   for(const e of j.calendarEvents)if(/^CP[0-9]{2}$/.test(e.id))add(make('audit_calendar_event',e.id,{id:e.id,date:e.date??null,startsAt:e.startsAt??null,precision:e.precision??'unknown',verifiedStoredDeadline:e.verifiedStoredDeadline===true,state:e.state},'deterministic',e.state==='due_today'?100:55));
  }
 }
 return [...jobs.values()].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
}
export function evaluateLocal(j){
 const e=j.evidence;
 if(j.kind==='inspect_capture'){
  let safe=false;try{const url=new URL(e.url);safe=url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash}catch{}
  return {outcome:safe?'review_required':'invalid_url',checks:{httpsIdentityShape:safe,contentDigestFormat:/^[a-f0-9]{64}$/.test(e.digest),noticeCurrentVerified:false,eligibilityVerified:false},nextAction:'Verify official content and current rules, not merely HTML capture'};
 }
 if(j.kind==='diagnose_capture_failure')return {outcome:'diagnosed',category:/redirect/i.test(e.error)?'redirect_policy_rejected':'capture_error',nextAction:/redirect/i.test(e.error)?'Review redirect target and source registration; do not bypass network guard':'Review failure and bounded retry policy',retryAutomatically:false};
 if(j.kind==='audit_calendar_event'){
  const validDate=typeof e.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Date.parse(e.date))&&new Date(Date.parse(e.date)).toISOString().slice(0,10)===e.date;
  const exact=e.precision==='instant'&&e.verifiedStoredDeadline===true;
  const validInstant=typeof e.startsAt==='string'&&Number.isFinite(Date.parse(e.startsAt))&&/(Z|[+-]\d{2}:\d{2})$/.test(e.startsAt);
  const consistent=exact?validDate&&validInstant&&new Date(Date.parse(e.startsAt)+9*3600000).toISOString().slice(0,10)===e.date:validDate&&e.startsAt===null;
  return {outcome:consistent?'consistent_snapshot':'needs_correction',checks:{dateValid:validDate,precisionPreserved:consistent,liveOfficialReverified:false},nextAction:!e.verifiedStoredDeadline?'Verify official deadline':!consistent?'Resolve source/date mismatch':'Keep source version and track amendments',externalCalendarChanged:false};
 }
 throw Error('unsupported deterministic task');
}
export class AdaptiveDesk{
 constructor(path){this.db=new DatabaseSync(path);this.db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS work_item(id TEXT PRIMARY KEY, body TEXT NOT NULL, state TEXT NOT NULL, result TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS work_state ON work_item(state);");}
 close(){this.db.close()}
 ingest(report,now=Date.now()){
  const jobs=deriveWork(report);this.db.exec('BEGIN IMMEDIATE');let added=0;
  try{const put=this.db.prepare("INSERT OR IGNORE INTO work_item VALUES(?,?,?,NULL,?,?)");for(const j of jobs)added+=Number(put.run(j.id,JSON.stringify(j),j.mode==='gpt'?'waiting_model':'ready',now,now).changes);this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}
  return {derived:jobs.length,added,replayed:jobs.length-added};
 }
 runLocal(limit=10,now=Date.now()){
  req(Number.isInteger(limit)&&limit>=1&&limit<=10,'batch 1..10 required');
  this.db.exec('BEGIN IMMEDIATE');try{
   const rows=this.db.prepare("SELECT * FROM work_item WHERE state='ready'").all().map(r=>({...r,job:JSON.parse(r.body)})).sort((a,b)=>b.job.priority-a.job.priority||a.id.localeCompare(b.id)).slice(0,limit);
   const out=[];for(const row of rows){const result=evaluateLocal(row.job);this.db.prepare("UPDATE work_item SET state='local_checked',result=?,updated=? WHERE id=? AND state='ready'").run(JSON.stringify(result),now,row.id);out.push({id:row.id,kind:row.job.kind,target:row.job.target,result})}
   this.db.exec('COMMIT');return out;
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 receiveManual(id,input,now=Date.now()){
  req(input&&Object.keys(input).sort().join(',')==='actor,findings,followup,jobId','invalid result fields');
  req(input.actor==='current_chatgpt_manual'&&input.jobId===id,'result binding mismatch');
  req(Array.isArray(input.findings)&&input.findings.length>0&&input.findings.length<=20,'bounded findings required');
  for(const f of input.findings){
   req(f&&Object.keys(f).sort().join(',')==='access,claim,kind,url'&&bounded(f.claim)&&['observation','inference','unknown'].includes(f.kind)&&['official_search_index','direct_official','unavailable'].includes(f.access),'invalid finding');
   const u=new URL(f.url);req(u.protocol==='https:'&&!u.username&&!u.password&&!u.port,'HTTPS evidence required');
   req(f.kind!=='observation'||f.access!=='unavailable','observation requires accessed evidence');
  }
  req(input.followup===null||(typeof input.followup==='string'&&input.followup.trim()&&input.followup.length<=1000),'invalid followup');
  req(!input.findings.some(f=>/\?{3,}/.test(f.claim))&&!(typeof input.followup==='string'&&/\?{3,}/.test(input.followup)),'possible text encoding corruption');
  this.db.exec('BEGIN IMMEDIATE');try{
   const row=this.db.prepare('SELECT * FROM work_item WHERE id=?').get(id);req(row,'unknown job');
   const job=JSON.parse(row.body);req(job.mode==='gpt','model research job required');
   const body=JSON.stringify(input);
   if(row.state==='manual_result_received'){req(row.result===body,'conflicting result');this.db.exec('COMMIT');return {replayed:true,id}}
   req(row.state==='waiting_model'&&job.deps.every(dep=>dependencySatisfied(this.db.prepare('SELECT state,result FROM work_item WHERE id=?').get(dep))),'job not ready');
   const result={...input,independentReview:false,gate:'UNKNOWN',externalActionAuthorized:false};
   this.db.prepare("UPDATE work_item SET state='manual_result_received',result=?,updated=? WHERE id=?").run(body,now,id);
   const decision=refinementDecision(job,input,ancestor=>this.db.prepare('SELECT * FROM work_item WHERE id=?').get(ancestor));
   const next=decision.spawn?make('followup_manual_research',job.target,{priorJobId:id,resultDigest:hash(input),question:input.followup},'gpt',Math.max(1,job.priority-5),[id]):null;
   if(next)this.db.prepare("INSERT OR IGNORE INTO work_item VALUES(?,?,?,NULL,?,?)").run(next.id,JSON.stringify(next),'waiting_model',now,now);
   this.db.exec('COMMIT');return {id,nextId:next?.id??null,refinement:decision,replayed:false,...result};
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 list(){const rows=this.db.prepare('SELECT * FROM work_item ORDER BY id').all();const states=new Map(rows.map(r=>[r.id,r]));return rows.map(r=>{const job=JSON.parse(r.body);return {...job,state:r.state,dependenciesReady:job.deps.every(id=>dependencySatisfied(states.get(id))),result:r.result?JSON.parse(r.result):null}}).sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id))}
 summary(){const rows=this.list();return {total:rows.length,states:rows.reduce((a,r)=>(a[r.state]=(a[r.state]??0)+1,a),{}),waitingModelReady:rows.filter(r=>r.state==='waiting_model'&&r.dependenciesReady).length,modelConnected:false,independentReview:false,productionAuthorized:false,additionalSpendKrw:0}}
}
