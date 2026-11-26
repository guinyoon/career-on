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
 let s;try{s=validateSample(input);}catch{return {allowed:false,reason:'invalid_telemetry',blockers:['invalid_telemetry']};}
 const blockers=[];
 if(!Number.isSafeInteger(now)||now-s.at>POLICY.maxAgeMs||s.at>now+1000)blockers.push('stale_telemetry');
 if(s.ac!==true)blockers.push('ac_required');
 if(s.cpuTempC===null)blockers.push('cpu_temperature_unknown');else if(s.cpuTempC>=75)blockers.push('temperature_limit');
 if(s.cpuPercent===null||s.cpuPercent>=30)blockers.push('cpu_busy');
 if(s.ramFreeMiB<4096||s.diskFreeMiB===null||s.diskFreeMiB<5120)blockers.push('low_capacity');
 if(s.idleSeconds===null||s.idleSeconds<POLICY.idleSeconds)blockers.push('user_active');
 return {allowed:blockers.length===0,reason:blockers[0]??'bounded_cpu_pilot_only',blockers};
}
function plainFile(p){return existsSync(p)&&lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&realpathSync(p).toLowerCase()===p.toLowerCase();}
function modelPresent(){
 try{return existsSync(directory)&&lstatSync(directory).isDirectory()&&!lstatSync(directory).isSymbolicLink()&&realpathSync(directory).toLowerCase()===directory.toLowerCase()&&plainFile(path)&&lstatSync(path).size>400000000&&lstatSync(path).size<600000000;}catch{return false;}
}
async function localDocker(){
 if(process.platform!=='win32')return false;
 try{return JSON.parse((await callDocker(['context','inspect',MODEL_PILOT.context,'--format','{{json .Endpoints.docker.Host}}'],{timeout:5000})).trim())===endpoint;}catch{return false;}
}
// Classic Docker image store reports config ID; containerd store can report manifest ID.
export function pinnedImageMatches(image){
 const manifest=MODEL_PILOT.image.split('@')[1],descriptor=image?.descriptor;
 if(image?.os!=='linux'||image.architecture!=='amd64'||!Array.isArray(image.repoDigests)||!image.repoDigests.includes(MODEL_PILOT.image))return false;
 if(descriptor!=null&&descriptor.digest!==manifest)return false;
 if(image.id===MODEL_PILOT.imageConfig)return true;
 return image.id===manifest&&descriptor?.digest===manifest&&['application/vnd.oci.image.manifest.v1+json','application/vnd.docker.distribution.manifest.v2+json'].includes(descriptor.mediaType);
}
async function imagePresent(){
 if(!await localDocker())return false;
 try{
  const format='{"id":{{json .Id}},"os":{{json .Os}},"architecture":{{json .Architecture}},"repoDigests":{{json .RepoDigests}},"descriptor":{{json .Descriptor}}}';
  const raw=await callDocker(['--context',MODEL_PILOT.context,'image','inspect',MODEL_PILOT.image,'--format',format],{timeout:5000});
  return pinnedImageMatches(JSON.parse(raw.trim()));
 }catch{return false;}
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
export function summarizeOfflinePreflight({sample,localEngine,localImage,localModel},now=Date.now()){
 const resource=offlineResourceGate(sample,now),blockers=[...resource.blockers];
 if(localEngine!==true)blockers.push('local_engine_unavailable');
 if(localImage!==true)blockers.push('pinned_image_unavailable');
 if(localModel!==true)blockers.push('pinned_model_file_unavailable');
 return {model:MODEL_PILOT.id,localEngine:localEngine===true,localImage:localImage===true,localModel:localModel===true,resource,blockers,prerequisitesSatisfied:blockers.length===0,modelDigestVerified:false,canAttempt:false,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
export async function offlinePreflight(){
 const telemetry=await collect(),localEngine=await localDocker(),localImage=localEngine&&await imagePresent(),localModel=modelPresent();
 return summarizeOfflinePreflight({sample:telemetry.sample,localEngine,localImage,localModel});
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
