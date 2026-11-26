import {spawnSync} from 'node:child_process';
import {codexUsageGate} from './codex-pilot-readiness.mjs';
const keys=['directDenied','unlistedDenied','apiDenied','authTls','chatgptTls','nativeReadVerified','nativeProfileDenied','nativeRelayDenied','nativeHttpsReachable','onlyLoopbackInterface','nonRoot'];
export function projectWslAccountProbe(r){
 if(!r||!keys.every(k=>r[k]===true)||r.modelCalled!==false||r.executionAuthorized!==false)throw Error('WSL account boundary not verified');
 return {...Object.fromEntries(keys.map(k=>[k,true])),combinedBoundaryObserved:true,providerRuntimeVerified:false,modelCalled:false,executionAuthorized:false};
}
export function wslAccountArgs(mode){
 if(!['probe','status','usage','login'].includes(mode))throw Error('account operations only');
 return ['-d','Ubuntu-24.04','-u','root','--cd','/tmp','--exec','/usr/bin/python3','-I','-B','/opt/guinyoon-v1/account-network.py',mode];
}
export function runWslAccount(mode){
 if(process.platform!=='win32')throw Error('WSL only');
 const args=wslAccountArgs(mode);
 if(mode==='login'){
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('run locally in an interactive PowerShell');
  const r=spawnSync('wsl.exe',args,{stdio:'inherit',timeout:630000,windowsHide:false});if(r.status!==0||r.error)throw Error('login not completed');return {loginProcessCompleted:true,modelCalled:false,executionAuthorized:false};
 }
 const r=spawnSync('wsl.exe',args,{encoding:'utf8',timeout:100000,maxBuffer:32768,windowsHide:true});if(r.status!==0||r.error)throw Error('WSL account operation stopped');
 const data=JSON.parse(r.stdout.trim());
 if(mode==='probe')return projectWslAccountProbe(data);
 if(mode==='usage')return {usage:data,review:codexUsageGate(data),executionAuthorized:false};
 if(data.profilePrepared!==true||typeof data.chatgptLogin!=='boolean'||data.credentialsPrinted!==false||data.modelCalled!==false||data.executionAuthorized!==false)throw Error('invalid status');
 return {profilePrepared:true,chatgptLogin:data.chatgptLogin,credentialsPrinted:false,modelCalled:false,executionAuthorized:false};
}
