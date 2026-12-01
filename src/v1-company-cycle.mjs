import {V1_CODE_TOOLS} from './tool-catalog.mjs';
import {Management} from './management.mjs';
import {Ops} from './ops.mjs';
import {LocalTools} from './local-tools.mjs';
import {People} from './people.mjs';
import {advancePipeline} from './pipeline.mjs';
import {DomainError} from './store.mjs';
import {openV1StagingStore,readV1StagingManagementStatus} from './v1-staging.mjs';
export const MANAGEMENT_ID='v1-local-management';
const check=(v,m)=>{if(!v)throw Error(m);};
const workspaceOk=w=>typeof w==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(w);
function checkWorkspace(store,workspace){
 check(workspaceOk(workspace),'explicit workspace required');
 check(store.db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace),'existing V1 workspace required');
 // Research plans are allowed; Management still excludes research from executable lanes.
 // V2 business development remains deferred.
 check(!store.db.prepare("SELECT 1 FROM project WHERE workspace=? AND json_extract(data,'$.kind') NOT IN ('contest','development','internal','research') LIMIT 1").get(workspace),'V1 workspace only');
}
export function provisionV1Management(root,workspace){
 const store=openV1StagingStore(root);
 try{checkWorkspace(store,workspace);return store.provision({workspace,id:MANAGEMENT_ID,scopes:['management:operate']});}
 finally{store.close();}
}

const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function runV1ManagementCycle(root,{workspace,token,workerTokens=[],clock=Date.now,codeOnly=false}){
 check(Array.isArray(workerTokens)&&workerTokens.length<=8&&workerTokens.every(validToken)&&new Set([token,...workerTokens]).size===workerTokens.length+1,'bounded distinct worker roster required');
 const store=openV1StagingStore(root);
 try{
  checkWorkspace(store,workspace);
  const p=store.authenticate(token);
  check(p.id===MANAGEMENT_ID&&p.workspace===workspace&&p.scopes==='["management:operate"]','exact management principal required');
  const people=new People(store,{clock}),ops=new Ops(store,{clock}),tools=new LocalTools(store,{clock}),workers=[];
  let unavailable=0;
  for(const credential of workerTokens){
   try{const w=store.authenticate(credential);check(w.workspace===workspace&&w.scopes==='["runtime:worker"]','worker scope mismatch');people.worker(w);workers.push(w);}
   catch{unavailable++;}
  }
  const r=new Management(store,{clock,v1Only:true,localToolNames:codeOnly?V1_CODE_TOOLS:null,availableWorkerIds:codeOnly?workers.map(w=>w.id):null}).tick(p);
  check(r.externalAuthorized===false&&r.paidBudget===0&&r.business.created===0,'unexpected management contract');
  const dispatch={configured:workerTokens.length,available:workers.length,unavailable,status:r.replayed?'same_cycle':'idle',resultReady:0,artifactCaptured:0,artifactCaptureBlocked:0};
  const pipeline={...r.pipeline};
  if(!r.replayed){
   // Stable rotation avoids permanently preferring the first worker. At most one approved light task per bucket.
   const shift=Math.floor(clock()/300000)%Math.max(workers.length,1);
   for(let i=0;i<workers.length;i++){
    const w=workers[(shift+i)%workers.length];
    let claim;
    try{claim=ops.claim(w,{toolOnly:true,toolNames:V1_CODE_TOOLS});}
    catch(e){if(e instanceof DomainError&&[401,403,409].includes(e.status)){dispatch.status='worker_unavailable';continue;}throw e;}
    if(!claim)continue;
    try{
     const result=tools.execute(w,claim.run.id,{generation:claim.run.generation});
     check(result.status==='result_ready'&&result.externalAuthorized===false,'unexpected result contract');
     dispatch.status='result_ready';dispatch.resultReady=1;
     if(codeOnly){
      const captured=ops.tx(()=>advancePipeline(store,p,clock(),{runId:claim.run.id}));
      dispatch.artifactCaptured=captured.captured;dispatch.artifactCaptureBlocked=captured.blocked;
      pipeline.captured+=captured.captured;pipeline.blocked+=captured.blocked;
      pipeline.awaitingReview=captured.waiting.filter(x=>!x.reviewed).length;pipeline.awaitingApproval=captured.waiting.filter(x=>x.reviewed).length;
      if(captured.blocked)dispatch.status='reconciliation_required';
     }
    }catch{dispatch.status='reconciliation_required';}
    break;
   }
  }
  return {workspace,at:clock(),replayed:r.replayed===true,queued:r.queued.length,recovered:r.recovered,openIssues:r.openIssues,pipeline,dispatch,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false};
 }finally{store.close();}
}
export function readV1CompanyCycle(root,workspace){
 check(workspaceOk(workspace),'explicit workspace required');
 return readV1StagingManagementStatus(root,workspace);
}
