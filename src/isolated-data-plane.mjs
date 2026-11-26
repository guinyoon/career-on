import {randomUUID} from 'node:crypto';
import {callDocker,PILOT_IMAGE,containerArgs} from './sandbox-runner.mjs';
// An isolated synthetic data plane, not a Codex runtime or external provider permission.
export async function checkIsolatedDataPlane(){
 const image=JSON.parse(await callDocker(['--context','desktop-linux','image','inspect',PILOT_IMAGE],{timeout:8000,maxOutput:65536}));
 if(!Array.isArray(image)||image.length!==1||image[0].Id!==PILOT_IMAGE||image[0].Os!=='linux'||image[0].Architecture!=='amd64')throw Error('pinned local image required');
 const name='guinyoon-pilot-'+randomUUID(),packet={taskId:'isolation-canary',version:1,acceptance:'GUINYOON_SYNTHETIC_ONLY',taskTitle:'SYNTHETIC PACKET CHECK',projectTitle:'SYNTHETIC WORKER PILOT',projectKind:'internal'};
 let r;
 try{r=JSON.parse(await callDocker(['--context','desktop-linux',...containerArgs(PILOT_IMAGE,name)],{input:JSON.stringify(packet),timeout:15000}));}
 catch(e){try{await callDocker(['--context','desktop-linux','rm','-f',name],{timeout:5000});}catch{}throw e;}
 return validateIsolationReceipt(r,packet);
}
export function validateIsolationReceipt(r,packet){
 if(r?.kind!=='synthetic_transport_test'||r.taskId!==packet.taskId||r.version!==packet.version||r.acceptance!==packet.acceptance||r.modelCalled!==false||r.externalActions!==0||!['nonRoot','filesystemDenied','childProcessDenied','networkUnreachable'].every(k=>r.isolation?.[k]===true))throw Error('isolation probe failed');
 return {offlineDataPlaneVerified:true,nonRoot:true,filesystemDenied:true,childProcessDenied:true,networkUnreachable:true,hostMountsConfigured:false,providerRuntimeVerified:false,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
}
