// Restricted transport for a single local, read-only work packet.
// No provider, arbitrary shell execution or external network requests are exposed.
export class WorkerClient {
 constructor({origin,token}){
  const u=new URL(origin);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('loopback origin required');
  if(typeof token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(token))throw Error('worker token required');
  this.origin=u.origin;this.token=token;
 }
 async post(path,body={}){
  if(!/^\/api\/runs\/(?:claim-synthetic|claim-tool|[A-Za-z0-9_-]{1,80}\/(?:heartbeat|finish|reserve|execute-tool))$/.test(path))throw Error('worker endpoint forbidden');
  const r=await fetch(this.origin+path,{method:'POST',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('worker request rejected: '+r.status);
  return r.json();
 }
 async runToolOnce(){
  const {claim}=await this.post('/api/runs/claim-tool');
  if(!claim)return {status:'idle'};
  const {run,task}=claim;
  if(!run||!task||run.task_id!==task.id||run.task_version!==task.version||!Number.isInteger(run.generation))throw Error('invalid tool work packet');
  return this.post('/api/runs/'+run.id+'/execute-tool',{generation:run.generation});
 }
 async runOnce(execute,{timeoutMs=35000,heartbeatMs=10000}={}){
  if(typeof execute!=='function')throw Error('adapter required');
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>35000||!Number.isInteger(heartbeatMs)||heartbeatMs<1||heartbeatMs>10000)throw Error('invalid execution limits');
  const {claim}=await this.post('/api/runs/claim-synthetic');
  if(!claim)return {status:'idle'};
  const {run,task,project,policy}=claim;
  if(!run||!task||!project||run.task_id!==task.id||run.task_version!==task.version||!Number.isInteger(run.generation))throw Error('invalid work packet');
  const path='/api/runs/'+run.id;
  await this.post(path+'/heartbeat',{generation:run.generation,checkpoint:'Validated local work packet'});
  await this.post(path+'/reserve',{generation:run.generation,provider:'synthetic'});
  const controller=new AbortController();
  let pending=null,leaseLost=false,output;
  const pulse=setInterval(()=>{
   if(pending||controller.signal.aborted)return;
   pending=this.post(path+'/heartbeat',{generation:run.generation}).catch(()=>{leaseLost=true;controller.abort();}).finally(()=>{pending=null;});
  },heartbeatMs);
  const deadline=setTimeout(()=>controller.abort(),timeoutMs);
  const cancelled=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('execution cancelled')),{once:true}));
  try{output=await Promise.race([Promise.resolve().then(()=>execute(Object.freeze({task,project,policy}),{signal:controller.signal})),cancelled]);}
  catch{output={outcome:'unknown',result:'Adapter failed or timed out; operator review required'};}
  finally{clearInterval(pulse);clearTimeout(deadline);if(pending)await pending;}
  if(leaseLost)throw Error('worker lease lost; reconciliation required');
  if(!output||!['result','failed','unknown'].includes(output.outcome)||typeof output.result!=='string'||!output.result.trim()||output.result.length>8000)
   output={outcome:'unknown',result:'Invalid adapter output; operator review required'};
  const result=await this.post(path+'/finish',{generation:run.generation,outcome:output.outcome,result:output.result});
  return {status:result.status,runId:run.id};
 }
}
