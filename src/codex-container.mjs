import {randomUUID} from 'node:crypto';
import {callDocker} from './sandbox-runner.mjs';
export const CODEX_LINUX_IMAGE='sha256:06058037059268b00cb5c66105d832e8363875098dc000fd3afb0db88963301f';
export const CODEX_LINUX_ARCHIVE=Object.freeze({version:'0.172.0-linux-x64',url:'https://registry.npmjs.org/@openai/codex/-/codex-0.172.0-linux-x64.tgz',sha512:'YJq6Wz3PFXV5LZ0OQc3/o+gpM3pLmQ/8n8uM2zF/m0O/8zED+uSPT8Ln1KGRrqR8Q6eon9YdWlhueAunVTZ+eg=='});
export function offlineCodexArgs(name,kind){
 if(!/^guinyoon-codex-check-[a-f0-9-]{36}$/.test(name)||!['version','isolation'].includes(kind))throw Error('fixed diagnostic required');
 const common=['--context','desktop-linux','run','--rm','--pull','never','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','256m','--memory-swap','256m','--cpus','0.5','--user','65534:65534','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=16m,mode=1777'];
 if(kind==='version')return [...common,CODEX_LINUX_IMAGE,'--version'];
 const payload="const fs=require('node:fs'),net=require('node:net');if(process.getuid()===0||fs.existsSync('/tmp/codex-home/auth.json')||Object.keys(process.env).some(k=>/TOKEN|SECRET|API_KEY|PASSWORD/i.test(k)))process.exit(2);try{fs.writeFileSync('/opt/codex/canary','x');process.exit(3)}catch(e){if(!['EROFS','EACCES'].includes(e.code))process.exit(4)}const s=net.connect({host:'192.0.2.1',port:443});const t=setTimeout(()=>{s.destroy();process.exit(5)},2000);s.on('connect',()=>process.exit(6));s.on('error',e=>{clearTimeout(t);if(!['ENETUNREACH','EHOSTUNREACH','EACCES','EPERM'].includes(e.code))process.exit(7);console.log('GUINYOON_OFFLINE_CANARY_OK')})";
 return [...common,'--entrypoint','node',CODEX_LINUX_IMAGE,'-e',payload];
}
export async function verifyOfflineCodex(){
 const info=JSON.parse(await callDocker(['--context','desktop-linux','image','inspect',CODEX_LINUX_IMAGE],{timeout:8000,maxOutput:65536}));
 if(info.length!==1||info[0].Id!==CODEX_LINUX_IMAGE||info[0].Os!=='linux'||info[0].Architecture!=='amd64'||info[0].Config?.User!=='65534:65534')throw Error('pinned Linux image unavailable');
 for(const [kind,expected] of [['version','codex-cli 0.172.0'],['isolation','GUINYOON_OFFLINE_CANARY_OK']]){
  const name='guinyoon-codex-check-'+randomUUID();try{const out=await callDocker(offlineCodexArgs(name,kind),{timeout:15000});if(out.trim()!==expected)throw Error('diagnostic mismatch');}catch(e){try{await callDocker(['--context','desktop-linux','rm','-f',name],{timeout:5000});}catch{}throw e;}
 }
 return {version:'0.172.0',image:CODEX_LINUX_IMAGE,offlineRuntimeVerified:true,nonRoot:true,rootFilesystemWriteDenied:true,directNetworkUnreachable:true,hostMountsConfigured:false,credentialsPresent:false,modelCalled:false,providerRuntimeVerified:false,executionAuthorized:false};
}
