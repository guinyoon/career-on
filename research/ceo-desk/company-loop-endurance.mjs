import {CompanyLoop} from './company-loop.mjs';
import {researchJobs} from './company-loop-jobs.mjs';
import {mkdirSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
const [label,secondsText='1800',...extra]=process.argv.slice(2);
const seconds=Number(secondsText);
if(extra.length||!label||!/^[a-zA-Z0-9_-]{1,64}$/.test(label)||!Number.isSafeInteger(seconds)||seconds<5||seconds>1800)throw Error('explicit test label and duration 5..1800 seconds required');
const root=fileURLToPath(new URL('../../.ceo-research-state/',import.meta.url));
mkdirSync(root,{recursive:true});
const dir=join(root,label);
mkdirSync(dir,{recursive:false});
const loop=new CompanyLoop({path:join(dir,'run.sqlite'),buildJobs:researchJobs,limit:10});
const startedAt=new Date().toISOString(),start=performance.now(),memoryStart=process.memoryUsage().rss;
let last=start,noActiveWorkMs=0,observedMs=0,maxGapMs=0,peakRss=memoryStart,lastActive=0,samples=0,signal=null,finalized=false,stopReason=null;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
process.once('SIGINT',()=>{signal='SIGINT'});
process.once('SIGTERM',()=>{signal='SIGTERM'});
function sample(){
 const now=performance.now(),gap=now-last;
 observedMs+=gap;if(lastActive===0)noActiveWorkMs+=gap;
 maxGapMs=Math.max(maxGapMs,gap);last=now;
 lastActive=loop.status().active;samples++;peakRss=Math.max(peakRss,process.memoryUsage().rss);
}
function report(final=false,reason=null){
 const s=loop.status(),rows=loop.db.prepare('SELECT seq,job_key,kind,state,started,ended,result FROM cycle_job ORDER BY seq').all();
 const jobs=rows.map(r=>{let v=null;try{v=r.result?JSON.parse(r.result):null}catch{}
  return {seq:r.seq,key:r.job_key,kind:r.kind,state:r.state,startedAt:new Date(r.started).toISOString(),durationMs:r.ended===null?null:r.ended-r.started,title:v?.title??null,url:v?.requestedUrl??null,contentDigest:v?.contentDigest??null,changeDetection:v?.changeDetection??null,discoveryCandidates:v?.discoveryCandidates??[],calendarEvents:v?.events??null,checks:v?.checks??null,improvementQueue:v?.improvementQueue??null,needsModelResearch:v?.needsModelResearch??null,error:v?.error??null};
 });
 const successful=jobs.filter(j=>j.state==='result_received'),byKind={};
 for(const j of jobs){const bucket=byKind[j.kind]??={attempted:0,received:0,failed:0,discarded:0,running:0};bucket.attempted++;if(j.state==='result_received')bucket.received++;else if(j.state==='failed')bucket.failed++;else if(j.state==='discarded')bucket.discarded++;else if(j.state==='running')bucket.running++;}
 const captures=successful.filter(j=>j.kind==='official_source_capture'||j.kind==='opportunity_discovery');
 const durations=jobs.map(j=>j.durationMs).filter(x=>Number.isFinite(x)&&x>=0),sumJobDurationMs=durations.reduce((a,b)=>a+b,0),elapsedMs=Math.max(1,performance.now()-start);
 const noActiveWorkRatio=observedMs?Math.round(noActiveWorkMs/observedMs*1000)/10:null;
 const out={label,scope:'isolated_research_endurance_test',status:final?(s.state==='stopped'?'finished':'incomplete_stop'):'running',startedAt,updatedAt:new Date().toISOString(),targetDurationSeconds:seconds,elapsedSeconds:Math.round(elapsedMs/1000),stopReason:reason,engineState:s.state,active:s.active,peakConcurrency:s.peak,limit:s.limit,totalAttempts:jobs.length,successfulResults:successful.length,uniqueJobKeys:new Set(jobs.map(j=>j.key)).size,uniqueCapturedUrls:new Set(captures.map(j=>j.url).filter(Boolean)).size,uniqueContentDigests:new Set(captures.map(j=>j.contentDigest).filter(Boolean)).size,byKind,observations:{samples,noActiveWorkSeconds:Math.round(noActiveWorkMs/1000),noActiveWorkRatio,estimatedIdleSeconds:Math.round(noActiveWorkMs/1000),estimatedIdleRatio:noActiveWorkRatio,sumJobDurationMs,meanJobDurationMs:durations.length?Math.round(sumJobDurationMs/durations.length):null,longestJobDurationMs:durations.length?Math.max(...durations):null,slotUtilizationPercent:Math.round(sumJobDurationMs/(elapsedMs*Math.max(1,s.limit))*1000)/10,maxSamplingGapMs:Math.round(maxGapMs),peakRssMiB:Math.round(peakRss/1048576),samplingNote:'noActiveWorkRatio is sampled wall-clock time with zero active jobs, not CPU utilization; sumJobDurationMs sums job durations and may include parallel overlap'},modelConnected:false,modelCalls:0,extraSpendKrw:0,externalCalendarChanged:false,independentReview:false,productionDbChanged:false,jobs};
 const tmp=join(dir,'status.tmp');writeFileSync(tmp,JSON.stringify(out,null,2)+'\n','utf8');renameSync(tmp,join(dir,'status.json'));return out;
}
try{
 loop.start();report();console.log(JSON.stringify({started:true,label,startedAt,targetDurationSeconds:seconds,report:join(dir,'status.json'),modelConnected:false}));
 let lastReport=start;
 while(performance.now()-start<seconds*1000&&!signal&&!existsSync(join(dir,'STOP'))&&loop.status().state==='running'){
  await wait(Math.min(1000,Math.max(1,seconds*1000-(performance.now()-start))));sample();
  if(performance.now()-lastReport>=15000){report();lastReport=performance.now()}
 }
 stopReason=signal?'signal':existsSync(join(dir,'STOP'))?'operator_stop_file':loop.status().state!=='running'?'engine_stopped':'duration_elapsed';
 loop.stop(stopReason);
 const grace=performance.now();
 while(loop.status().state!=='stopped'&&performance.now()-grace<30000)await wait(250);
 const final=report(true,stopReason);finalized=true;
 console.log(JSON.stringify({finished:final.status==='finished',label,elapsedSeconds:final.elapsedSeconds,peak:final.peakConcurrency,byKind:final.byKind,stopReason,report:join(dir,'status.json')}));
 if(loop.status().state!=='stopped')process.exit(2);
}catch(e){console.error(String(e?.message??e));try{loop.stop('test_error');report(true,'test_error')}catch{}process.exit(1)}
finally{if(finalized&&loop.status().state==='stopped')await loop.close()}
