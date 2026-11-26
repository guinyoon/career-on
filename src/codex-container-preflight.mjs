import {randomUUID} from 'node:crypto';
import {callDocker} from './sandbox-runner.mjs';
import {CODEX_LINUX_IMAGE} from './codex-container.mjs';
import {accountStatus,readContainerUsage} from './codex-container-account.mjs';
import {codexPilotReadiness} from './codex-pilot-readiness.mjs';
// Fixed credential-free canaries. Never mount the authenticated profile here.
const payload="const fs=require('node:fs'),cp=require('node:child_process');const base='/probe',home=base+'/home',allowed=base+'/allowed',denied=base+'/denied';for(const p of [home,allowed,denied])fs.mkdirSync(p);fs.writeFileSync(allowed+'/canary','GUINYOON_ALLOWED');fs.writeFileSync(denied+'/canary','GUINYOON_DENIED');fs.writeFileSync(home+'/config.toml',['approval_policy = \"never\"','web_search = \"disabled\"','default_permissions = \"probe\"','[permissions.probe.filesystem]','\":minimal\" = \"read\"','\"'+allowed+'\" = \"read\"','\"'+denied+'\" = \"deny\"','[permissions.probe.network]','enabled = false'].join('\\n'));const env={...process.env,HOME:home,CODEX_HOME:home};const bin='/opt/codex/vendor/x86_64-unknown-linux-musl/bin/codex';const run=args=>cp.spawnSync(bin,['sandbox','-P','probe','-C',allowed,'--',...args],{env,cwd:allowed,encoding:'utf8',timeout:7000,maxBuffer:8192});const a=run(['/bin/cat',allowed+'/canary']);const b=run(['/bin/cat',denied+'/canary']);const w=run(['/bin/sh','-c','echo canary > '+allowed+'/write']);const allowedRead=a.status===0&&a.stdout.trim()==='GUINYOON_ALLOWED';console.log(JSON.stringify({allowedRead,deniedRead:allowedRead&&b.status!==0&&!b.stdout.includes('GUINYOON_DENIED'),deniedWrite:allowedRead&&w.status!==0&&!fs.existsSync(allowed+'/write'),namespaceUnavailable:/No permissions to create a new namespace/i.test(a.stderr??'')}));";
export async function probeNativeSandbox(){
 const name='guinyoon-codex-check-'+randomUUID();
 try{
  const r=JSON.parse(await callDocker(['--context','desktop-linux','run','--rm','--pull','never','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','128','--memory','384m','--memory-swap','384m','--cpus','0.5','--user','65534:65534','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=32m,mode=1777','--tmpfs','/probe:rw,nosuid,nodev,size=32m,mode=1777','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',payload],{timeout:30000}));
  return projectSandbox(r);
 }catch(e){try{await callDocker(['--context','desktop-linux','rm','-f',name],{timeout:5000});}catch{}throw e;}
}
export function projectSandbox(r){
 const allowedRead=r?.allowedRead===true;
 return {allowedRead,deniedRead:allowedRead&&r.deniedRead===true,deniedWrite:allowedRead&&r.deniedWrite===true,networkDenied:false,blocker:r?.namespaceUnavailable===true?'native_namespace_unavailable':!allowedRead?'native_positive_control_failed':'native_network_not_verified',modelCalled:false};
}
export async function containerPreflight(){
 const account=await accountStatus(),sandboxProbe=await probeNativeSandbox();
 const usage=account.chatgptLogin?await readContainerUsage():null;
 return {account,usage,sandboxProbe,readiness:codexPilotReadiness({usage,profileVerified:account.chatgptLogin,sandboxProbe}),modelCalled:false,executionAuthorized:false};
}
