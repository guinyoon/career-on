import {setTimeout as delay} from 'node:timers/promises';
import {WorkerClient} from './worker-client.mjs';
import {executeResearchOnce} from './research-worker.mjs';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function normalizeSupervisor(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!['intervalMs,managementToken,maxCycles,origin,workerTokens','intervalMs,managementToken,maxCycles,origin,researchToken,workerTokens'].includes(Object.keys(input).sort().join(',')))throw Error('invalid supervisor configuration');
 const u=new URL(input.origin);
 if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('loopback origin required');
 if(!token(input.managementToken)||!Array.isArray(input.workerTokens)||input.workerTokens.length<1||input.workerTokens.length>8||!input.workerTokens.every(token)||new Set([input.managementToken,...input.workerTokens]).size!==input.workerTokens.length+1)throw Error('distinct scoped credentials required');
 if(Object.hasOwn(input,'researchToken')&&(!token(input.researchToken)||[input.managementToken,...input.workerTokens].includes(input.researchToken)))throw Error('distinct research credential required');
 if(!Number.isInteger(input.intervalMs)||input.intervalMs<5000||input.intervalMs>300000||!Number.isInteger(input.maxCycles)||input.maxCycles<1||input.maxCycles>60)throw Error('bounded cycles required');
 return {...input,origin:u.origin,workerTokens:[...input.workerTokens]};
}
// Explicit foreground controller, no arbitrary adapter, external provider or service install.
export async function runLocalSupervisor(input,{signal,onCycle=()=>{},sleep=delay,clock=Date.now}={}){
 const cfg=normalizeSupervisor(input),workers=cfg.workerTokens.map(token=>new WorkerClient({origin:cfg.origin,token}));
 let completed=0,results=0,issues=0,replays=0,cursor=0,researchResults=0;
 for(let i=0;i<cfg.maxCycles&&!signal?.aborted;i++){
  const start=clock();
  const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000);
  let r;
  try{r=await fetch(cfg.origin+'/api/management/tick',{method:'POST',headers:{Authorization:'Bearer '+cfg.managementToken,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:requestSignal});}catch{if(signal?.aborted)break;throw Error('management unavailable; stopped without retry');}
  if(!r.ok)throw Error('management request rejected; stopped');
  const management=await r.json();
  if(management.externalAuthorized!==false||management.paidBudget!==0||!Array.isArray(management.queued)||!Number.isInteger(management.openIssues))throw Error('unexpected management contract');
  if(management.replayed)replays++;
  let executed=false;
  // Round robin across dedicated employee identities, at most one actual result per cycle.
  for(let j=0;j<workers.length&&!signal?.aborted;j++){
   const idx=(cursor+j)%workers.length;
   let output;try{output=await workers[idx].runToolOnce();}catch{throw Error('worker request failed; stopped for reconciliation');}
   if(output.status==='idle')continue;
   if(output.status!=='result_ready'||output.externalAuthorized!==false)throw Error('unexpected worker outcome; stopped');
   results++;executed=true;cursor=(idx+1)%workers.length;break;
  }
  let researchStatus=null;
  if(cfg.researchToken&&!signal?.aborted){
   let outcome;try{outcome=await executeResearchOnce({origin:cfg.origin,token:cfg.researchToken},{signal});}catch{throw Error('research request failed; stopped for reconciliation');}
   researchStatus=outcome.status;
   if(researchStatus==='blocked_unknown')throw Error('research outcome unknown; stopped for reconciliation');
   if(researchStatus==='complete')researchResults++;
  }
  completed++;issues=management.openIssues;
  await onCycle({cycle:i+1,queued:management.queued.length,executed,openIssues:issues,replayed:management.replayed===true,...(cfg.researchToken?{researchStatus}:{}),externalAuthorized:false});
  if(i+1<cfg.maxCycles&&!signal?.aborted)try{await sleep(Math.max(1000,cfg.intervalMs-(clock()-start)),undefined,{signal});}catch(e){if(!signal?.aborted)throw e;}
 }
 return {cycles:completed,results,openIssues:issues,replays,...(cfg.researchToken?{researchResults}:{}),externalAuthorized:false,paidBudget:0};
}
