import {setTimeout as delay} from 'node:timers/promises';
import {collect} from './resource-monitor.mjs';
import {validateSample,POLICY} from './resource-policy.mjs';
// Explicit foreground monitoring only. Never launches workloads or changes host settings.
export function agentOptions(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='intervalMs,maxSamples,origin,token')throw Error('invalid agent configuration');
 const u=new URL(input.origin);
 if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof input.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.token))throw Error('loopback resource credential required');
 if(!Number.isInteger(input.intervalMs)||input.intervalMs<5000||input.intervalMs>60000||!Number.isInteger(input.maxSamples)||input.maxSamples<1||input.maxSamples>60)throw Error('bounded monitoring configuration required');
 return {...input,origin:u.origin};
}
export async function monitorResources(input,{signal,probe=collect,onReport=()=>{},sleep=delay,clock=Date.now}={}){
 const cfg=agentOptions(input);let accepted=0,unavailable=0;
 for(let i=0;i<cfg.maxSamples&&!signal?.aborted;i++){
  const start=clock();let result;
  try{result=await probe();}catch{unavailable++;onReport({status:'probe_unavailable'});}
  if(result&&!signal?.aborted){
   let sample;
   try{const validated=validateSample(result.sample);if(clock()-validated.at>POLICY.maxAgeMs||validated.at>clock()+1000)throw Error('stale');sample=validated;}catch{unavailable++;onReport({status:'invalid_or_stale_sample'});}
   if(sample&&clock()-sample.at<=POLICY.maxAgeMs&&sample.at<=clock()+1000){
    let response;
    try{response=await fetch(cfg.origin+'/api/resources/sample',{method:'POST',headers:{Authorization:'Bearer '+cfg.token,'Content-Type':'application/json'},body:JSON.stringify(sample),redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000)});}catch{unavailable++;onReport({status:'report_unavailable'});}
    if(response){
     if(response.status===401||response.status===403)throw Error('resource authorization lost');
     if(!response.ok){unavailable++;onReport({status:'sample_rejected'});}
     else {const r=await response.json();if(r.accepted!==true||r.executionAuthorized!==false)throw Error('unexpected server response');accepted++;onReport({status:'accepted',at:sample.at,executionAuthorized:false});}
    }
   }
  }
  if(i+1<cfg.maxSamples&&!signal?.aborted){
   // No catch-up or parallel samples. Minimum one-second rest after slow probes.
   try{await sleep(Math.max(1000,cfg.intervalMs-(clock()-start)),undefined,{signal});}catch(e){if(!signal?.aborted)throw e;}
  }
 }
 return {accepted,unavailable,executionAuthorized:false};
}
