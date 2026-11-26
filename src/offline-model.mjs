import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,createReadStream} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {collect} from './resource-monitor.mjs';
import {validateSample,POLICY} from './resource-policy.mjs';
import {callDocker} from './sandbox-runner.mjs';
export const MODEL_PILOT=Object.freeze({
 id:'qwen2.5-0.5b-instruct-q4_k_m',
 modelSource:'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
 license:'Apache-2.0',
 modelDigest:'74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
 image:'ghcr.io/ggml-org/llama.cpp@sha256:0fc3349ac83da856032d882fba3794a198fbf4873909a480622b5789ed19c4d7',
 imageConfig:'sha256:03646dca3e88898b5a843dde45f47c5e128d72e434a9232e20746974e14f29c6',
 platform:'linux/amd64',context:'desktop-linux'
});
const directory=fileURLToPath(new URL('../.enterprise-models/',import.meta.url)).replace(/[\\/]+$/,'');
const path=fileURLToPath(new URL('../.enterprise-models/qwen2.5-0.5b-instruct-q4_k_m.gguf',import.meta.url));
const endpoint='npipe:////./pipe/dockerDesktopLinuxEngine';
const fixedPrompt='Complete the following sequence with one word: red, green, blue,';
export function offlineResourceGate(input,now=Date.now()){
 let s;try{s=validateSample(input);}catch{return {allowed:false,reason:'invalid_telemetry'};}
 const reason=now-s.at>POLICY.maxAgeMs||s.at>now+1000?'stale_telemetry':s.ac!==true?'ac_required':s.cpuTempC===null?'cpu_temperature_unknown':s.cpuTempC>=75?'temperature_limit':s.cpuPercent===null||s.cpuPercent>=30?'cpu_busy':s.ramFreeMiB<4096||s.diskFreeMiB===null||s.diskFreeMiB<5120?'low_capacity':s.idleSeconds===null||s.idleSeconds<POLICY.idleSeconds?'user_active':null;
 return {allowed:reason===null,reason:reason??'bounded_cpu_pilot_only'};
}
function plainFile(p){return existsSync(p)&&lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&realpathSync(p).toLowerCase()===p.toLowerCase();}
function modelPresent(){
 try{return existsSync(directory)&&lstatSync(directory).isDirectory()&&!lstatSync(directory).isSymbolicLink()&&realpathSync(directory).toLowerCase()===directory.toLowerCase()&&plainFile(path)&&lstatSync(path).size>400000000&&lstatSync(path).size<600000000;}catch{return false;}
}
async function localDocker(){
 if(process.platform!=='win32')return false;
 try{return JSON.parse((await callDocker(['context','inspect',MODEL_PILOT.context,'--format','{{json .Endpoints.docker.Host}}'],{timeout:5000})).trim())===endpoint;}catch{return false;}
}
async function imagePresent(){
 if(!await localDocker())return false;
 try{return (await callDocker(['--context',MODEL_PILOT.context,'image','inspect',MODEL_PILOT.image,'--format','{{.Id}}'],{timeout:5000})).trim()===MODEL_PILOT.imageConfig;}catch{return false;}
}
async function verifyModel(){
 if(!modelPresent())return false;const h=createHash('sha256');
 for await(const b of createReadStream(path))h.update(b);
 return h.digest('hex')===MODEL_PILOT.modelDigest&&modelPresent();
}
export function offlineContainerArgs(name,modelPath){
 if(!/^guinyoon-model-[a-f0-9-]{36}$/.test(name)||modelPath!==path||/[,"\r\n]/.test(modelPath))throw Error('fixed model mount required');
 return ['--context',MODEL_PILOT.context,'run','--rm','--pull','never','--platform',MODEL_PILOT.platform,'--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','1536m','--memory-swap','1536m','--cpus','0.5','--user','65534:65534','--mount','type=bind,src='+modelPath+',dst=/models/model.gguf,readonly','--entrypoint','/app/llama-completion',MODEL_PILOT.image,'-m','/models/model.gguf','-n','24','-c','512','-t','1','-tb','1','-ngl','0','-no-cnv','--no-display-prompt','--temp','0','--seed','42','-p',fixedPrompt];
}
export const modelPathForPilot=()=>path;
export async function offlinePreflight(){
 const telemetry=await collect(),resource=offlineResourceGate(telemetry.sample),localImage=await imagePresent(),localModel=modelPresent();
 return {model:MODEL_PILOT.id,localImage,localModel,resource,modelDigestVerified:false,canAttempt:false,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
// Explicit local smoke run only, never invoked by management, provider or user task routes.
export async function runOfflinePilot({signal}={}){
 if(signal?.aborted)throw Error('cancelled');
 const readiness=await offlinePreflight();
 if(!readiness.resource.allowed||!readiness.localImage||!readiness.localModel)throw Error('offline model pilot not ready');
 if(!await verifyModel())throw Error('model digest mismatch');
 if(!offlineResourceGate((await collect()).sample).allowed||!await imagePresent())throw Error('resource or image changed');
 const name='guinyoon-model-'+randomUUID(),controller=new AbortController();
 const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 let done=false;
 const monitor=(async()=>{while(!done&&!controller.signal.aborted){try{await delay(3000,undefined,{signal:controller.signal});if(!done&&!offlineResourceGate((await collect()).sample).allowed)abort();}catch{if(!done)abort();}}})();
 try{
  const output=await callDocker(offlineContainerArgs(name,path),{timeout:25000,signal:controller.signal,maxOutput:32768});
  if(controller.signal.aborted||!output.trim()||output.length>8000)throw Error('invalid or interrupted model output');
  return {model:MODEL_PILOT.id,modelCalled:true,output:output.trim(),untrustedOutput:true,modelCompetenceVerified:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 }catch(e){try{await callDocker(['--context',MODEL_PILOT.context,'rm','-f',name],{timeout:5000});}catch{}throw e;}
 finally{done=true;controller.abort();signal?.removeEventListener('abort',abort);await monitor;}
}
