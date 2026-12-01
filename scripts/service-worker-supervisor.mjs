import {spawn} from 'node:child_process';
import {resolve,join} from 'node:path';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {getPrincipalToken} from '../src/windows-credential-vault.mjs';

const origin=process.env.GUINYOON_ORIGIN??'http://127.0.0.1:5186';
const u=new URL(origin);
if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('loopback server origin required');
const root=resolve('.enterprise-data'),store=new Store(root);
const workerScript=join(resolve('scripts'),'local-tool-worker.mjs');
const run=({employeeId,roleSlot,principalId},token)=>{
 return new Promise((resolveResult,reject)=>{
  const child=spawn(process.execPath,[workerScript],{cwd:process.cwd(),stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});
  let stdout='',stderr='',done=false;
  const timer=setTimeout(()=>finish(Error('worker timeout')),25000);
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);child.stdin.destroy();if(child.exitCode===null)child.kill();error?reject(error):resolveResult({employeeId,roleSlot,principalId,...result});};
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.length>16384)finish(Error('worker output limit'));});
  child.stderr.on('data',chunk=>{stderr+=chunk;if(stderr.length>4096)finish(Error('worker error limit'));});
  child.on('error',()=>finish(Error('worker process unavailable')));
  child.stdin.on('error',()=>finish(Error('worker input failed')));
  child.on('close',code=>{
   if(done)return;
   if(code!==0)return finish(Error('worker returned non-zero status'));
   try{const result=JSON.parse(stdout.trim());finish(null,{status:result.status??'unknown',runId:result.runId??null,toolResult:result.tool??null});}
   catch{finish(Error('worker returned invalid JSON'));}
  });
  child.stdin.end(JSON.stringify({origin:u.origin,token}));
 });
};
try{
 const adminToken=await getPrincipalToken('local-founder-admin');
 if(!adminToken)throw Error('local admin Credential Manager entry missing');
 const admin=store.authenticate(adminToken),workers=new People(store).listServiceWorkers(admin);
 if(workers.length!==14)throw Error('expected 14 active service leads');
 const health=await fetch(u.origin+'/messenger',{redirect:'error',signal:AbortSignal.timeout(3000)});
 if(!health.ok)throw Error('local company server unavailable');
 const credentials=[];
 for(const worker of workers){
  const token=await getPrincipalToken(worker.principalId);
  if(!token)throw Error('missing Windows Credential Manager token for '+worker.roleSlot);
  const principal=store.authenticate(token);
  if(principal.id!==worker.principalId||JSON.parse(principal.scopes).length!==1||JSON.parse(principal.scopes)[0]!=='runtime:worker')throw Error('worker credential identity mismatch for '+worker.roleSlot);
  credentials.push({worker,token});
 }
 const results=[],failures=[];
 for(let i=0;i<credentials.length;i+=4){
  const batch=credentials.slice(i,i+4);
  const settled=await Promise.allSettled(batch.map(x=>run({employeeId:x.worker.id,roleSlot:x.worker.roleSlot,principalId:x.worker.principalId},x.token)));
  for(let j=0;j<settled.length;j++){
   const r=settled[j];
   if(r.status==='fulfilled')results.push(r.value);
   else failures.push({employeeId:batch[j].worker.id,roleSlot:batch[j].worker.roleSlot,error:'worker unavailable'});
  }
 }
 console.log(JSON.stringify({status:failures.length?'partial':'completed',workerCount:workers.length,results,failures,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0,automaticRetry:false},null,2));
 if(failures.length)process.exitCode=1;
}finally{store.close();}
