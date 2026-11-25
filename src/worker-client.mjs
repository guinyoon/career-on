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
  if(!/^\/api\/runs\/(?:claim|[A-Za-z0-9_-]{1,80}\/(?:heartbeat|finish|reserve))$/.test(path))throw Error('worker endpoint forbidden');
  const r=await fetch(this.origin+path,{method:'POST',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('worker request rejected: '+r.status);
  return r.json();
 }
 async runOnce(execute){
  if(typeof execute!=='function')throw Error('adapter required');
  const {claim}=await this.post('/api/runs/claim');
  if(!claim)return {status:'idle'};
  const {run,task,project,policy}=claim;
  if(!run||!task||!project||run.task_id!==task.id||run.task_version!==task.version||!Number.isInteger(run.generation))throw Error('invalid work packet');
  const path='/api/runs/'+run.id;
  await this.post(path+'/heartbeat',{generation:run.generation,checkpoint:'Validated local work packet'});
  await this.post(path+'/reserve',{generation:run.generation,provider:'synthetic'});
  let output;
  try{output=await execute(Object.freeze({task,project,policy}));}
  catch{output={outcome:'unknown',result:'Adapter failed; operator review required'};}
  if(!output||!['result','failed','unknown'].includes(output.outcome)||typeof output.result!=='string'||!output.result.trim()||output.result.length>8000)
   output={outcome:'unknown',result:'Invalid adapter output; operator review required'};
  const result=await this.post(path+'/finish',{generation:run.generation,outcome:output.outcome,result:output.result});
  return {status:result.status,runId:run.id};
 }
}
