import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
const fields=['allowedRead','fakeAuthDenied','windowsCanaryDenied','deniedWrite','distinctNetworkNamespace','operatorFilesReadOnly'];
function plain(p,dir){try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&realpathSync(p).toLowerCase()===p.toLowerCase();}catch{return false;}}
function wslPath(p){if(!/^[A-Za-z]:\\/.test(p))throw Error('ordinary Windows path required');return '/mnt/'+p[0].toLowerCase()+'/'+p.slice(3).replaceAll('\\','/');}
export function projectDedicatedRuntime(raw){
 if(!raw||Object.keys(raw).sort().join(',')!==[...fields].sort().join(',')||fields.some(k=>![0,1].includes(raw[k])))throw Error('invalid runtime receipt');
 const checks=Object.fromEntries(fields.map(k=>[k,raw.allowedRead===1&&raw[k]===1]));
 return {...checks,dedicatedRuntimeVerified:fields.every(k=>checks[k]),credentialFree:true,outerEgressVerified:false,providerRuntimeVerified:false,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
}
// Explicit pre-authentication diagnostic only, never starts a model session.
export function checkDedicatedRuntime(){
 if(process.platform!=='win32')throw Error('Windows WSL2 only');
 const root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING'),script=resolve('scripts/wsl-dedicated-runtime-check.sh');
 if(!plain(root,true)||!plain(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1'||!plain(script,false))throw Error('dedicated staging required');
 const dir=mkdtempSync(join(root,'wsl-dedicated-check-')),canary=join(dir,'canary.txt');writeFileSync(canary,'GUINYOON_WINDOWS_CANARY',{flag:'wx'});
 const r=spawnSync('wsl.exe',['-d','Ubuntu-24.04','-u','root','--cd','/tmp','--exec','/bin/sh',wslPath(script),wslPath(canary)],{encoding:'utf8',timeout:45000,maxBuffer:16384,windowsHide:true});
 if(r.status!==0||r.error)throw Error('dedicated runtime diagnostic failed');
 return projectDedicatedRuntime(JSON.parse(r.stdout.trim()));
}
