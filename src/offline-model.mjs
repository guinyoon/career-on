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
// Explicit development-only local smoke gate. Unlike production idle scheduling, this
// permits a short interactive test, but keeps hard AC, RAM, disk, CPU and thermal limits.
export function developmentResourceGate(input,now=Date.now()){
 let s;try{s=validateSample(input);}catch{return {allowed:false,reason:'invalid_telemetry',blockers:['invalid_telemetry']};}
 const blockers=[];
 if(!Number.isSafeInteger(now)||now-s.at>POLICY.maxAgeMs||s.at>now+1000)blockers.push('stale_telemetry');
 if(s.ac!==true)blockers.push('ac_required');
 if(s.cpuPercent===null||s.cpuPercent>=35)blockers.push('cpu_busy_or_temperature_unknown');
 if(s.cpuTempC!==null&&s.cpuTempC>=75)blockers.push('temperature_limit');
 if(s.ramFreeMiB<768||s.diskFreeMiB===null||s.diskFreeMiB<5120)blockers.push('low_capacity');
 return {allowed:blockers.length===0,reason:blockers[0]??'bounded_manual_development_test',blockers};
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
export function offlineContainerArgs(name,modelPath,{prompt=fixedPrompt,maxTokens=12,context=256}={}){
 if(!/^guinyoon-model-[a-f0-9-]{36}$/.test(name)||modelPath!==path||/[,"\r\n]/.test(modelPath))throw Error('fixed model mount required');
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>5000||prompt.includes('\0')||!Number.isInteger(maxTokens)||maxTokens<1||maxTokens>160||!Number.isInteger(context)||context<256||context>2048)throw Error('bounded local prompt required');
 return ['--context',MODEL_PILOT.context,'run','--rm','--pull','never','--platform',MODEL_PILOT.platform,'--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','768m','--memory-swap','768m','--cpus','0.25','--user','65534:65534','--mount','type=bind,src='+modelPath+',dst=/models/model.gguf,readonly','--entrypoint','/app/llama-completion',MODEL_PILOT.image,'-m','/models/model.gguf','-n',String(maxTokens),'-c',String(context),'-t','1','-tb','1','-ngl','0','--jinja','--single-turn','--simple-io','--no-display-prompt','--temp','0','--seed','42','-sys','You are a concise and accurate assistant. Follow the user instruction exactly. Return only the requested output. If you cannot determine the answer, say so.','-p',prompt];
}
export const modelPathForPilot=()=>path;
export function summarizeOfflinePreflight({sample,localEngine,localImage,localModel},now=Date.now()){
 const resource=offlineResourceGate(sample,now),developmentResource=developmentResourceGate(sample,now),blockers=[...resource.blockers];
 if(localEngine!==true)blockers.push('local_engine_unavailable');
 if(localImage!==true)blockers.push('pinned_image_unavailable');
 if(localModel!==true)blockers.push('pinned_model_file_unavailable');
 return {model:MODEL_PILOT.id,developmentResource,developmentCanAttempt:developmentResource.allowed&&localEngine===true&&localImage===true&&localModel===true,localEngine:localEngine===true,localImage:localImage===true,localModel:localModel===true,resource,blockers,prerequisitesSatisfied:blockers.length===0,modelDigestVerified:false,canAttempt:false,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
export async function offlinePreflight(){
 const telemetry=await collect(),localEngine=await localDocker(),localImage=localEngine&&await imagePresent(),localModel=modelPresent();
 return summarizeOfflinePreflight({sample:telemetry.sample,localEngine,localImage,localModel});
}
// Explicit local smoke run only, never invoked by management, provider or user task routes.
export async function runOfflineTrainingPrompt(prompt,{signal,maxTokens=128}={}){
 if(signal?.aborted)throw Error('cancelled');
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>5000)throw Error('bounded development prompt required');
 const readiness=await offlinePreflight();
 if(!readiness.developmentResource.allowed||!readiness.localImage||!readiness.localModel)throw Error('offline model pilot not ready: '+JSON.stringify({resource:readiness.developmentResource,localImage:readiness.localImage,localModel:readiness.localModel}));
 if(!await verifyModel())throw Error('model digest mismatch');
 if(!developmentResourceGate((await collect()).sample).allowed||!await imagePresent())throw Error('resource or image changed');
 const name='guinyoon-model-'+randomUUID(),controller=new AbortController(),startedAt=Date.now();let abortReason=null;
 const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 let done=false;
 const monitor=(async()=>{while(!done&&!controller.signal.aborted){try{await delay(3000,undefined,{signal:controller.signal});if(!done){const gate=developmentResourceGate((await collect()).sample);if(!gate.allowed){abortReason=gate.reason;abort();}}}catch{if(!done){abortReason='resource_monitor_failed';abort();}}}})();
 try{
  const output=await callDocker(offlineContainerArgs(name,path,{prompt,maxTokens,context:1024}),{timeout:90000,signal:controller.signal,maxOutput:8192});
  if(controller.signal.aborted||!output.trim()||output.length>8000)throw Error('invalid or interrupted model output');
  return {model:MODEL_PILOT.id,modelDigest:MODEL_PILOT.modelDigest,modelCalled:true,output:output.trim(),durationMs:Date.now()-startedAt,untrustedOutput:true,modelCompetenceVerified:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 }catch(e){
  try{await callDocker(['--context',MODEL_PILOT.context,'rm','-f',name],{timeout:5000});}catch{}
  if(abortReason)throw Error('development pilot stopped by resource guard: '+abortReason);
  throw e;
 }finally{done=true;controller.abort();signal?.removeEventListener('abort',abort);await monitor;}
}
export async function runOfflinePilot({signal}={}){
 const result=await runOfflineTrainingPrompt(fixedPrompt,{signal,maxTokens:12});
 return {...result,modelCompetenceVerified:false};
}
