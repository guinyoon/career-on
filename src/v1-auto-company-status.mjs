import {createHash} from 'node:crypto';
import {closeSync,existsSync,fstatSync,lstatSync,openSync,readFileSync,realpathSync,readSync} from 'node:fs';
import {join,resolve} from 'node:path';

const ROOT_MARKER='GUINYOON-V1-STAGING',ROOT_VALUE='guinyoon-v1-staging-v1';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=value=>createHash('sha256').update(value).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const plain=(path,maxBytes)=>{
 try{const s=lstatSync(path);return !s.isSymbolicLink()&&s.isFile()&&s.nlink===1&&s.size<=maxBytes&&same(realpathSync(path),path);}catch{return false;}
};
function rootPath(input){
 const root=resolve(input),marker=join(root,ROOT_MARKER);
 check(!(()=>{try{return lstatSync(root).isSymbolicLink()||!lstatSync(root).isDirectory()||!plain(marker,128)||readFileSync(marker,'utf8').trim()!==ROOT_VALUE;}catch{return true;}})(),'explicit V1 staging root required');
 return root;
}
function latestLine(path){
 if(!plain(path,5*1024*1024))return null;
 const fd=openSync(path,'r');
 try{
  const size=fstatSync(fd).size;if(size===0)return null;
  const length=Math.min(size,16384),buffer=Buffer.alloc(length);
  readSync(fd,buffer,0,length,size-length);
  const lines=buffer.toString('utf8').split(/\r?\n/).filter(Boolean);
  if(!lines.length)return null;
  return JSON.parse(lines[lines.length-1]);
 }finally{closeSync(fd);}
}
export function readV1AutoCompanyStatus(input,{now=Date.now()}={}){
 check(Number.isSafeInteger(now)&&now>=0,'valid clock required');
 const root=rootPath(input),dir=join(root,'automation');
 const schedulerPath=join(dir,'scheduler-state.json'),cyclePath=join(dir,'company-cycle.jsonl'),briefPath=join(dir,'daily-brief-latest.md');
 let scheduler=null,last=null,briefDigest=null;
 if(existsSync(schedulerPath)){
  check(plain(schedulerPath,16384),'ordinary bounded scheduler state required');
  scheduler=JSON.parse(readFileSync(schedulerPath,'utf8'));
  check(scheduler.taskName==='GUINYOON-V1-AutoCompany'&&scheduler.scope==='isolated V1 staging / v1-rehearsal'&&scheduler.modelCalled===false&&scheduler.externalModelExecutionAuthorized===false&&scheduler.externalSubmissionAuthorized===false,'scheduler state scope mismatch');
 }
 if(existsSync(cyclePath))last=latestLine(cyclePath);
 if(existsSync(briefPath)){
  check(plain(briefPath,200000),'ordinary bounded brief required');
  briefDigest=sha(readFileSync(briefPath));
 }
 let ageSeconds=null,stale=true;
 if(last&&typeof last.at==='string'){
  const at=Date.parse(last.at);
  if(Number.isFinite(at)){ageSeconds=Math.floor((now-at)/1000);stale=ageSeconds<0||ageSeconds>15*60;}
 }
 let state='NOT_INSTALLED';
 if(scheduler?.enabled===true){
  if(!last)state='WAITING_FOR_FIRST_CYCLE';
  else if(stale)state='STALE_REVIEW_REQUIRED';
  else if(last.status==='failed_review_required')state='FAILED_REVIEW_REQUIRED';
  else if(last.status==='attention_required')state='ATTENTION_REQUIRED';
  else state='ACTIVE_OBSERVED';
 }
 return {
  state,installedAt:scheduler?.installedAt??null,enabledAtInstall:scheduler?.enabled===true,
  intervalMinutes:scheduler?.enabled===true?scheduler.intervalMinutes:null,trigger:scheduler?.enabled===true?scheduler.trigger:'manual_start_only',
  runOnlyWhileLoggedIn:scheduler?.runOnlyWhileLoggedIn??true,acPowerRequired:scheduler?.acPowerRequired??true,
  wakeToRun:scheduler?.wakeToRun??false,startWhenAvailable:scheduler?.startWhenAvailable??false,
  dailyOfficialIntake:scheduler?.enabled===true&&scheduler.dailyOfficialIntake===true,trendCaptureIntervalHours:scheduler?.enabled===true?scheduler.trendCaptureIntervalHours:null,
  opportunityResearchCandidateGeneration:scheduler?.enabled===true&&scheduler.opportunityResearchCandidateGeneration===true,dailyManagementBrief:scheduler?.enabled===true&&scheduler.dailyManagementBrief===true,
  lastCycleAt:last?.at??null,lastCycleAgeSeconds:ageSeconds,lastCycleStatus:last?.status??null,
  queued:last?.queued??0,openIssues:last?.openIssues??0,configuredWorkers:last?.configuredWorkers??0,
  availableWorkers:last?.availableWorkers??0,academyAwaitingReview:last?.academyAwaitingReview??0,
  intakeStatus:last?.intakeStatus??'unknown',intakeReviewCount:last?.intake?.review??0,
  trendStatus:last?.trendStatus??'unknown',trendCandidates:last?.trendCandidates??0,
  opportunityStatus:last?.opportunityStatus??'unknown',opportunitiesCreated:last?.opportunitiesCreated??0,
  briefPath:last?.briefPath??null,briefDigest:briefDigest,
  briefMatchesLastCycle:!!last?.briefDigest&&last.briefDigest===briefDigest,
  modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0,
  productionAuthorized:false,liveTaskStateVerified:false
 };
}
export function readV1AutoCompanyBrief(input){
 const root=rootPath(input),path=join(root,'automation','daily-brief-latest.md');
 if(!existsSync(path))return {available:false,content:''};
 check(plain(path,200000),'ordinary bounded brief required');
 return {available:true,content:readFileSync(path,'utf8')};
}
