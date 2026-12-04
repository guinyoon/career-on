import {hash} from './check.mjs';
import {validateActivityBody} from '../../../src/activity-ledger.mjs';
function require(ok){if(!ok)throw Error('backend_request_refused_or_unknown');}
function endpoint(base,suffix,allowLoopback){let url;try{url=new URL(base);}catch{require(false);}require(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/v1'&&(url.protocol==='https:'||(allowLoopback&&url.protocol==='http:'&&url.hostname==='127.0.0.1')));return url.origin+'/v1'+suffix;}
async function exchange(url,token,options,fetchImpl){
 require(typeof token==='string'&&/^[A-Za-z0-9_-]{32,256}$/u.test(token));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);let reader;
 try{
  const response=await fetchImpl(url,{...options,headers:{Accept:'application/json',Authorization:'Bearer '+token,...options.headers},redirect:'error',signal:controller.signal});require(response.status===options.expected&&response.body);
  reader=response.body.getReader();const chunks=[];let size=0;
  while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;require(size<=65536);chunks.push(part.value);}
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));require(!raw.includes(token));return JSON.parse(raw);
 }catch{throw Error('backend_request_refused_or_unknown');}finally{clearTimeout(timer);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}}
}
export async function readEvidence({base,token,projectId,submissionId,fetchImpl=fetch,allowLoopback=false}){
 require(/^[A-Za-z0-9_-]{1,80}$/u.test(projectId)&&/^SUB-[A-Za-z0-9_-]{4,76}$/u.test(submissionId));
 return exchange(endpoint(base,`/projects/${projectId}/ai-usage-evidence?submissionId=${submissionId}`,allowLoopback),token,{method:'GET',expected:200},fetchImpl);
}
export async function recordActivity({base,token,activity,fetchImpl=fetch,allowLoopback=false}){
 validateActivityBody(activity);require(activity.items.length===1&&activity.items[0].source==='github'&&activity.items[0].kind==='ci'&&activity.items[0].aiAssisted===false);
 const body=JSON.stringify(activity),key='x4-'+hash(body);
 const result=await exchange(endpoint(base,'/activity',allowLoopback),token,{method:'POST',expected:202,body,headers:{'Content-Type':'application/json','Idempotency-Key':key}},fetchImpl);
 require(result.schemaVersion===1&&Number.isSafeInteger(result.accepted)&&result.accepted>=0&&Number.isSafeInteger(result.duplicates)&&result.duplicates>=0&&result.accepted+result.duplicates===1&&Array.isArray(result.rejected)&&result.rejected.length===0);
 return {state:'recorded',idempotencyKey:key};
}
