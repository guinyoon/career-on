import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
const exactFlags=['allowedRead','deniedRead','deniedWrite','fakeAuthDenied','windowsCanaryDenied','distinctNetworkNamespace','loopbackConnectionDenied'];
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
function plain(p,dir){try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}}
function wslPath(p){if(!/^[A-Za-z]:\\/.test(p))throw Error('ordinary Windows drive path required');return '/mnt/'+p[0].toLowerCase()+'/'+p.slice(3).replaceAll('\\','/');}
export function projectWslProbe(raw){
 if(!raw||Object.keys(raw).sort().join(',')!==[...exactFlags].sort().join(',')||exactFlags.some(k=>![0,1].includes(raw[k])))throw Error('invalid WSL canary receipt');
 const allowedRead=raw.allowedRead===1;
 const checks=Object.fromEntries(exactFlags.map(k=>[k,allowedRead&&raw[k]===1]));
 return {...checks,credentialFree:true,namespaceAndCanariesVerified:exactFlags.every(k=>checks[k]),providerRuntimeVerified:false,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
}
export function probeWslNativeSandbox(){
 if(process.platform!=='win32')throw Error('Windows WSL2 only');
 const root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING'),archive=join(root,'codex-linux-build-38c18d8abeb5455c994fd077657f32b4','codex-linux.tgz'),script=resolve('scripts/wsl-native-sandbox-probe.sh');
 if(!plain(root,true)||!plain(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1'||!plain(archive,false)||lstatSync(archive).size!==174429086||!plain(script,false))throw Error('dedicated staging and pinned archive required');
 const dir=mkdtempSync(join(root,'wsl-probe-')),canary=join(dir,'windows-canary.txt');writeFileSync(canary,'GUINYOON_WINDOWS_CANARY',{flag:'wx'});
 const r=spawnSync('wsl.exe',['-d','Ubuntu-24.04','-u','root','--cd','/tmp','--exec','setpriv','--reuid=65534','--regid=65534','--clear-groups','--no-new-privs','env','-i','PATH=/usr/bin:/bin','/bin/sh',wslPath(script),wslPath(archive),wslPath(canary)],{encoding:'utf8',timeout:65000,maxBuffer:16384,windowsHide:true});
 if(r.status!==0||r.error)throw Error('WSL probe failed');
 return projectWslProbe(JSON.parse(r.stdout.trim()));
}
