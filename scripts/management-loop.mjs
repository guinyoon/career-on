// Explicit operator-started, local-only maintenance loop. Never launches models or tasks.
import {setTimeout as wait} from 'node:timers/promises';
const stop=new AbortController();
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop.abort());
let input='';
try{
 for await(const chunk of process.stdin){input+=chunk;if(input.length>2048)throw Error('input too large');}
 const {origin,token}=JSON.parse(input),u=new URL(origin);
 if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('invalid loop credentials');
 while(!stop.signal.aborted){
  try{
   const res=await fetch(u.origin+'/api/management/tick',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.any([stop.signal,AbortSignal.timeout(5000)])});
   if(res.status===401||res.status===403)throw Object.assign(Error('authorization lost'),{fatal:true});
   if(!res.ok)throw Error('cycle failed');
   const r=await res.json();console.log(JSON.stringify({at:new Date().toISOString(),queued:r.queued?.length??0,openIssues:r.openIssues,replayed:r.replayed??false}));
  }catch(e){if(e.fatal)throw e;if(!stop.signal.aborted)console.error('Management cycle unavailable; no catch-up or automatic external action');}
  try{await wait(300000,undefined,{signal:stop.signal});}catch{break;}
 }
}catch{console.error('Management loop stopped; operator review required');process.exitCode=1;}
