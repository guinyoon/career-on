import {codexUsageGate} from './codex-pilot-readiness.mjs';
import {runWslAccount} from './wsl-account-network.mjs';
const MIN=60000,MAX=300000;
export function nextCodexCheck({account,usage,now=Date.now()}={}){
 const base={modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0,claimAllowed:false};
 if(account?.profilePrepared!==true||account?.chatgptLogin!==true)return {...base,status:'waiting_login',nextCheckAt:now+MAX};
 const review=codexUsageGate(usage,now);
 if(review.eligibleForReview)return {...base,status:'waiting_independent_release',nextCheckAt:now+MAX};
 if(review.blockers.includes('billing_unverified'))return {...base,status:'waiting_billing_verification',nextCheckAt:now+MAX};
 if(review.blockers.includes('usage_unknown')||review.blockers.includes('usage_stale')||review.blockers.includes('invalid_observation'))return {...base,status:'waiting_usage_verification',nextCheckAt:now+MIN};
 if(review.blockers.includes('quota_unavailable')){
  const exhausted=Array.isArray(usage?.windows)?usage.windows.filter(w=>w?.usedPercent>=100&&Number.isSafeInteger(w.resetsAt)):[];
  const reset=exhausted.length?Math.max(...exhausted.map(w=>w.resetsAt*1000)):now+MAX;
  return {...base,status:'waiting_quota',nextCheckAt:Math.max(now+MIN,Math.min(now+MAX,reset+1000))};
 }
 return {...base,status:'waiting_usage_verification',nextCheckAt:now+MIN};
}
// Single-process observation cache. Existing task/run rows remain the durable queue.
// Never claim a job, reserve a provider, buy credits, or call a model here.
export class CodexAvailability{
 constructor({clock=Date.now,read=runWslAccount}={}){this.clock=clock;this.read=read;this.current=null;}
 async check(){
  if(this.current&&this.clock()<this.current.nextCheckAt)return {...this.current,cached:true};
  let account,usage;
  try{
   account=await this.read('status');
   if(account?.chatgptLogin===true)usage=(await this.read('usage'))?.usage;
   this.current=nextCodexCheck({account,usage,now:this.clock()});
  }catch{this.current={status:'waiting_usage_verification',nextCheckAt:this.clock()+MIN,modelCalled:false,executionAuthorized:false,claimAllowed:false,additionalSpendAuthorizedKrw:0};}
  return {...this.current,cached:false};
 }
}
