import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { selectAdapter } from './adapter-catalog.mjs';
const payload=readFileSync(new URL('../scripts/sandbox-payload.cjs',import.meta.url),'utf8');
// Observed official Node 22 image pulled for this pilot. Changing it requires a new isolation check.
export const PILOT_IMAGE='sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
export function packetFor({task,project}){
 if(project?.kind!=='internal'||project.title!=='SYNTHETIC WORKER PILOT'||task?.title!=='SYNTHETIC PACKET CHECK')throw Error('synthetic packet required');
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(task.id)||!Number.isSafeInteger(task.version)||task.version<1||typeof task.acceptance!=='string'||task.acceptance.length>2000)throw Error('invalid task');
 return {taskId:task.id,version:task.version,acceptance:task.acceptance,taskTitle:task.title,projectTitle:project.title,projectKind:project.kind};
}
export function containerArgs(image,name){
 if(image!==PILOT_IMAGE||!/^guinyoon-pilot-[a-f0-9-]{36}$/.test(name))throw Error('immutable image and generated container name required');
 return ['run','--rm','--pull','never','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','128m','--memory-swap','128m','--cpus','0.5','--user','65534:65534','--entrypoint','node','-i',image,'--permission','-e',payload];
}
// Local Docker CLI is trusted infrastructure; it does not receive worker tokens or task credentials.
export function callDocker(args,{input='',timeout=20000,signal,maxOutput=16384}={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('cancelled'));
  const child=spawn('docker',args,{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let out='',err='',reason=null,settled=false;
  const stop=message=>{if(!reason)reason=message;child.kill();};
  const timer=setTimeout(()=>stop('container timeout'),timeout);
  const abort=()=>stop('container cancelled');
  signal?.addEventListener('abort',abort,{once:true});
  const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
  child.stdout.on('data',b=>{if(reason)return;out+=b.toString();if(Buffer.byteLength(out)>maxOutput)stop('output limit');});
  child.stderr.on('data',b=>{if(reason)return;err+=b.toString();if(Buffer.byteLength(err)>maxOutput)stop('error output limit');});
  child.stdin.on('error',()=>{});
  child.on('error',()=>done(Error('Docker CLI unavailable')));
  child.on('close',code=>done(reason||code!==0?Error(reason??'container exited unsuccessfully'):null,out));
  child.stdin.end(input);
 });
}
export async function runSandbox(packet,{image,signal}={}){
 selectAdapter('synthetic');
 const safe=packetFor(packet),name='guinyoon-pilot-'+randomUUID(),args=containerArgs(image,name);
 let output;
 try{output=await callDocker(args,{input:JSON.stringify(safe),signal});}
 catch(e){
  // A killed CLI may leave a container behind. Only clean up our unique container.
  try{await callDocker(['rm','-f',name],{timeout:5000});}catch{}
  throw e;
 }
 const value=JSON.parse(output);
 if(value.kind!=='synthetic_transport_test'||value.taskId!==safe.taskId||value.version!==safe.version||value.acceptance!==safe.acceptance||value.modelCalled!==false||value.externalActions!==0||!['nonRoot','filesystemDenied','childProcessDenied','networkUnreachable'].every(k=>value.isolation?.[k]===true))throw Error('invalid sandbox evidence');
 return {outcome:'result',result:JSON.stringify(value)};
}
