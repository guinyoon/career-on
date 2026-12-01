import {Worker} from 'node:worker_threads';
import {V1_CODE_TOOLS} from './tool-catalog.mjs';
import {Management} from './management.mjs';
import {Ops} from './ops.mjs';
import {LocalTools} from './local-tools.mjs';
import {People} from './people.mjs';
import {GPTHandoffs} from './gpt-handoffs.mjs';
import {advancePipeline} from './pipeline.mjs';
import {DomainError} from './store.mjs';
import {openV1StagingStore} from './v1-staging.mjs';
import {MANAGEMENT_ID} from './v1-company-cycle.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m);};
function compute(plan,signal){
 signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./v1-local-compute-worker.mjs',import.meta.url),{workerData:{tool:plan.tool,version:plan.version,input:plan.input,digest:plan.digest},resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8},execArgv:[],env:{}});
  let done=false;const finish=(err,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);w.terminate().catch(()=>{});err?reject(err):resolve(result);};
  const abort=()=>finish(signal.reason??Error('operation aborted'));const timer=setTimeout(()=>finish(Error('local compute timeout')),10000);
  w.once('message',result=>finish(null,result));w.once('error',finish);w.once('exit',()=>finish(Error('local compute ended before result')));
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 });
}
export async function runV1ParallelManagementCycle(root,{workspace,token,workerTokens=[],clock=Date.now,signal}){
 signal?.throwIfAborted();
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace)&&Array.isArray(workerTokens)&&workerTokens.length<=8&&workerTokens.every(x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x))&&new Set([token,...workerTokens]).size===workerTokens.length+1,'bounded distinct workers required');
 const s=openV1StagingStore(root);
 try{
  check(s.db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace),'existing V1 workspace required');
  check(!s.db.prepare("SELECT 1 FROM project WHERE workspace=? AND json_extract(data,'$.kind') NOT IN ('contest','development','internal','research') LIMIT 1").get(workspace),'V1 workspace only');
  const p=s.authenticate(token);check(p.workspace===workspace&&p.id===MANAGEMENT_ID&&p.scopes==='["management:operate"]','exact management principal required');
  const people=new People(s,{clock}),ops=new Ops(s,{clock}),tools=new LocalTools(s,{clock}),workers=[];
  for(const credential of workerTokens){try{const w=s.authenticate(credential);check(w.workspace===workspace&&w.scopes==='["runtime:worker"]','worker scope mismatch');people.worker(w);if(!workers.some(x=>x.id===w.id))workers.push(w);}catch{}}
  const r=new Management(s,{clock,v1Only:true,localToolNames:V1_CODE_TOOLS,availableWorkerIds:workers.map(w=>w.id),batchLimit:Math.min(2,Math.max(1,workers.length))}).tick(p);
  check(r.externalAuthorized===false&&r.paidBudget===0&&r.business.created===0,'management contract');
  const dispatch={configured:workerTokens.length,available:workers.length,unavailable:workerTokens.length-workers.length,status:r.replayed?'same_cycle':'idle',resultReady:0,artifactCaptured:0,artifactCaptureBlocked:0,claimedTogether:0,parallelWorkers:0};
  const pipeline={...r.pipeline};
  if(!r.replayed){
   const claims=[],shift=Math.floor(clock()/300000)%Math.max(workers.length,1);
   for(let i=0;i<workers.length&&claims.length<2;i++){
    signal?.throwIfAborted();const w=workers[(shift+i)%workers.length];let claim;
    try{claim=ops.claim(w,{toolOnly:true,toolNames:V1_CODE_TOOLS,parallelLocal:true});}catch(e){if(e instanceof DomainError&&[401,403,409].includes(e.status)){dispatch.status='worker_unavailable';continue;}throw e;}
    if(!claim)continue;
    const plan=s.db.prepare('SELECT tool,version,input,digest FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(workspace,claim.run.task_id,claim.run.task_version);
    claims.push({w,claim,plan});
   }
   dispatch.claimedTogether=claims.length;
   const results=await Promise.allSettled(claims.map(async item=>compute(item.plan,signal)));
   signal?.throwIfAborted();
   dispatch.parallelWorkers=new Set(results.filter(x=>x.status==='fulfilled').map(x=>x.value.threadId)).size;
   let needsReconciliation=false;
   for(let i=0;i<claims.length;i++){
    signal?.throwIfAborted();const {w,claim}=claims[i],result=results[i];
    if(result.status!=='fulfilled'){needsReconciliation=true;continue;}
    try{
     const done=tools.execute(w,claim.run.id,{generation:claim.run.generation},result.value.body);
     check(done.status==='result_ready'&&done.externalAuthorized===false,'execution contract');dispatch.resultReady++;
     const captured=ops.tx(()=>advancePipeline(s,p,clock(),{runId:claim.run.id}));
     dispatch.artifactCaptured+=captured.captured;dispatch.artifactCaptureBlocked+=captured.blocked;
     pipeline.captured+=captured.captured;pipeline.blocked+=captured.blocked;
     pipeline.awaitingReview=captured.waiting.filter(x=>!x.reviewed).length;pipeline.awaitingApproval=captured.waiting.filter(x=>x.reviewed).length;
     if(captured.blocked)needsReconciliation=true;
    }catch{needsReconciliation=true;}
   }
   if(needsReconciliation)dispatch.status='reconciliation_required';else if(dispatch.resultReady)dispatch.status='result_ready';
  }
  signal?.throwIfAborted();
  const gptDrafts=r.replayed?{prepared:0,skipped:0,providerMode:'manual_handoff',modelCalled:false,externalAuthorized:false,executionAuthorized:false}:new GPTHandoffs(s,{clock}).prepareGranted(p,{signal});
  return {gptDrafts,workspace,at:clock(),replayed:r.replayed===true,queued:r.queued.length,recovered:r.recovered,openIssues:r.openIssues,pipeline,dispatch,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false};
 }finally{s.close();}
}
