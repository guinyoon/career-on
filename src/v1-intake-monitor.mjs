import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,readdirSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {planIntakeResearch} from './v1-intake-research.mjs';
import {NOTICE_CATALOG,captureNoticeToFolder,verifyNoticeCapture} from './notice-capture.mjs';
const marker='GUINYOON-INTAKE-MONITOR',value='guinyoon-intake-monitor-v1';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const plain=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}};
const check=(x,m)=>{if(!x)throw Error(m);};
const kstDay=now=>new Date(now+32400000).toISOString().slice(0,10);
function staging(input){
 const root=resolve(input),p=join(root,'GUINYOON-V1-STAGING');
 check(plain(root,true)&&plain(p,false)&&lstatSync(p).size<=64&&readFileSync(p,'utf8').trim()==='guinyoon-v1-staging-v1','explicit isolated V1 root required');
 return root;
}
function folder(root){
 const dir=join(root,'intake-monitor'),p=join(dir,marker);
 check(plain(dir,true)&&plain(p,false)&&lstatSync(p).size<=64&&readFileSync(p,'utf8').trim()===value,'monitor root required');
 return dir;
}
export function initializeIntakeMonitor(input){
 const root=staging(input),dir=join(root,'intake-monitor');
 mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,marker),value+'\n',{flag:'wx',mode:0o600});
 return {initialized:true,modelCalled:false,submissionAuthorized:false};
}
export function selectMonitorRows(ageBand,now){
 check(Number.isSafeInteger(now),'invalid clock');
 const p=planIntakeResearch({ageBand,day:kstDay(now)}),byUrl=new Map(Object.entries(NOTICE_CATALOG).map(([k,v])=>[v,k]));
 return p.rows.map(row=>{
  const key=byUrl.get(row.officialUrl)??null;
  const active=row.next!=='exclude_under19'&&row.next!=='confirm_age'&&row.next!=='check_closed_or_extension'&&!(row.deadlineKst&&Date.parse(row.deadlineKst)<=now);
  return {...row,sourceKey:key,fetchEligible:active&&!!key};
 });
}
function priorCaptures(root){
 const entries=readdirSync(root,{withFileTypes:true});
 check(entries.length<=1500,'notice history limit; archive review required');
 const byKey=new Map();
 for(const e of entries){
  if(!/^NOTICE-[a-f0-9-]{36}$/.test(e.name))continue;
  // Corrupt or incomplete captures are not silently used as trusted baselines.
  const m=verifyNoticeCapture(root,e.name);
  check(Number.isSafeInteger(m.observedAt),'invalid capture observation');
  if(!byKey.has(m.sourceKey)||byKey.get(m.sourceKey).observedAt<m.observedAt)byKey.set(m.sourceKey,m);
 }
 return byKey;
}
// At most one scheduled attempt per KST day. A failed/incomplete cycle is not auto-replayed.
// Public read-only GET through the existing fixed catalogue, no credentials, no model or DB writes.
export async function runIntakeMonitor(input,{ageBand,clock=Date.now,captureOptions}={}){
 const root=staging(input),dir=folder(root),notices=join(root,'notices'),now=clock(),day=kstDay(now),rows=selectMonitorRows(ageBand,now);
 check(plain(notices,true),'notice folder required');
 const run=join(dir,day),result=join(run,'report.json');
 try{mkdirSync(run,{mode:0o700});}catch(e){
  if(e.code!=='EEXIST'||!plain(run,true))throw e;
  if(!plain(result,false))return {day,status:'interrupted_review_required',modelCalled:false,submissionAuthorized:false};
  check(lstatSync(result).size<=65536,'report limit');
  const old=JSON.parse(readFileSync(result,'utf8'));
  check(old.day===day&&old.ageBand===ageBand&&old.modelCalled===false&&old.submissionAuthorized===false,'report mismatch');
  return {...old,replayed:true};
 }
 const previous=priorCaptures(notices),items=[];
 for(const row of rows){
  const entry={projectId:row.projectId,title:row.title,duplicateIds:row.duplicateIds,deadlineDay:row.deadlineDay,deadlineKst:row.deadlineKst,next:row.next,sourceKey:row.sourceKey};
  if(!row.fetchEligible){items.push({...entry,status:'not_collected',reason:row.next==='exclude_under19'?'age_ineligible':row.next==='confirm_age'?'age_unverified':row.deadlineDay<day||row.deadlineKst&&Date.parse(row.deadlineKst)<=now?'deadline_elapsed':'no_allowlisted_source'});continue;}
  try{
   const m=await captureNoticeToFolder(notices,row.sourceKey,captureOptions),v=verifyNoticeCapture(notices,m.captureId),old=previous.get(row.sourceKey);
   check(v.sourceKey===row.sourceKey,'source mismatch');
   items.push({...entry,status:!old?'new_capture_review':old.rawDigest===v.rawDigest?'unchanged_bytes':'changed_bytes_review',captureId:v.captureId,rawDigest:v.rawDigest,previousCaptureId:old?.captureId??null,observedAt:v.observedAt,bytes:v.bytes});
  }catch{items.push({...entry,status:'collection_unavailable',reason:'public_notice_fetch_or_integrity_failed'});}
 }
 const report={day,ageBand,status:'completed',startedAt:now,completedAt:clock(),items,summary:{collected:items.filter(i=>i.captureId).length,review:items.filter(i=>['new_capture_review','changed_bytes_review','collection_unavailable'].includes(i.status)).length,skipped:items.filter(i=>i.status==='not_collected').length},modelCalled:false,officialFactsVerifiedBySystem:false,productionAuthorized:false,submissionAuthorized:false,additionalSpendAuthorizedKrw:0};
 const tmp=join(run,'report.tmp');writeFileSync(tmp,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,result);
 return report;
}
