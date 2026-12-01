import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {isIPv4} from 'node:net';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {callDocker,PILOT_IMAGE} from './sandbox-runner.mjs';
import {CODEX_LINUX_IMAGE} from './codex-container.mjs';
import {summarizeUsage} from './codex-usage.mjs';
import {CODEX_RESEARCH_ARGS,CODEX_RESEARCH_SCHEMA_JSON,CODEX_RESEARCH_SCHEMA_PATH} from './codex-research-executor.mjs';
export const PROFILE_VOLUME='guinyoon-codex-v1-auth';
const LABEL='com.guinyoon.purpose',VALUE='v1-codex-auth-v1';
const CONFIG='forced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nsandbox_mode = "read-only"\nweb_search = "disabled"\n';
const cmd=(args,opts={})=>callDocker(['--context','desktop-linux',...args],{timeout:15000,maxOutput:65536,...opts});
const common=['--pull','never','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','256m','--memory-swap','256m','--cpus','0.5','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=32m,mode=1777'];
const user=['--user','65534:65534','--env','HOME=/profile/home','--env','CODEX_HOME=/profile/home'];
const marker='guinyoon-codex-auth-v1';
const profileId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
export function validateAccountRelayTopology({inner,outer,relay,innerNetworks,outerNetworks,relayInspect}){
 const fail=()=>{throw Error('isolated relay topology rejected')};
 if(!/^guinyoon-account-in-[a-f0-9-]{36}$/.test(inner)||!/^guinyoon-account-out-[a-f0-9-]{36}$/.test(outer)||!/^guinyoon-account-relay-[a-f0-9-]{36}$/.test(relay))fail();
 const network=(rows,name)=>Array.isArray(rows)&&rows.length===1&&rows[0]?.Name===name&&rows[0]?.Driver==='bridge'?rows[0]:null;
 const a=network(innerNetworks,inner),b=network(outerNetworks,outer);
 if(!a||!b||a.Internal!==true||a.Options?.['com.docker.network.bridge.gateway_mode_ipv4']!=='isolated'||b.Internal!==false)fail();
 const onlyRelay=n=>{const rows=Object.values(n.Containers??{});return rows.length===1&&rows[0]?.Name===relay};
 if(!onlyRelay(a)||!onlyRelay(b)||!Array.isArray(relayInspect)||relayInspect.length!==1)fail();
 const c=relayInspect[0],hc=c?.HostConfig,ns=c?.NetworkSettings?.Networks??{},names=Object.keys(ns).sort();
 if(c?.Name!=='/'+relay||c?.Config?.Image!==PILOT_IMAGE||c?.State?.Running!==true||c?.Config?.User!=='65534:65534'||
  hc?.ReadonlyRootfs!==true||!hc?.CapDrop?.includes('ALL')||!hc?.SecurityOpt?.some(x=>String(x).includes('no-new-privileges'))||
  hc?.PidsLimit!==32||hc?.Memory!==268435456||hc?.NanoCpus!==500000000||hc?.NetworkMode!==outer||
  !String(hc?.Tmpfs?.['/tmp']??'').includes('noexec')||!Array.isArray(c.Mounts)||c.Mounts.length!==0||
  names.join(',')!==[inner,outer].sort().join(',')||!isIPv4(ns[inner]?.IPAddress)||!isIPv4(ns[outer]?.IPAddress))fail();
 return {relayIp:ns[inner].IPAddress,validated:true,relayUid:'65534:65534',readOnlyRootFs:true,hostMounts:0,innerNetworkIsolated:true,outerNetworkContainsOnlyRelay:true};
}
export function profileVolume(profile='default'){
 if(profile==='default')return PROFILE_VOLUME;
 if(!profileId(profile))throw Error('invalid agent profile id');
 const digest=createHash('sha256').update(profile).digest('hex').slice(0,24);
 return PROFILE_VOLUME+'-'+digest;
}
const nativeWrapper="const fs=require('node:fs'),tls=require('node:tls'),cp=require('node:child_process');const bundle='/tmp/guinyoon-ca.pem';if(tls.rootCertificates.length<50)process.exit(2);fs.writeFileSync(bundle,tls.rootCertificates.join('\\n')+'\\n',{flag:'wx',mode:384});const env={...process.env,SSL_CERT_FILE:bundle,CODEX_CA_CERTIFICATE:bundle};const c=cp.spawn('/opt/codex/vendor/x86_64-unknown-linux-musl/bin/codex',process.argv.slice(1),{env,stdio:'inherit'});c.on('error',()=>{process.exitCode=1});c.on('exit',code=>{process.exitCode=code??1});";
const researchWrapper="const fs=require('node:fs'),tls=require('node:tls'),cp=require('node:child_process');const bundle='/tmp/guinyoon-ca.pem';if(tls.rootCertificates.length<50)process.exit(2);fs.writeFileSync(bundle,tls.rootCertificates.join('\\n')+'\\n',{flag:'wx',mode:384});const schemaPath="+JSON.stringify(CODEX_RESEARCH_SCHEMA_PATH)+";fs.writeFileSync(schemaPath,"+JSON.stringify(CODEX_RESEARCH_SCHEMA_JSON)+",{flag:'wx',mode:384});const args=process.argv.slice(1);if(args[args.indexOf('--output-schema')+1]!==schemaPath)process.exit(3);const env={...process.env,SSL_CERT_FILE:bundle,CODEX_CA_CERTIFICATE:bundle};const c=cp.spawn('/opt/codex/vendor/x86_64-unknown-linux-musl/bin/codex',args,{env,stdio:'inherit',cwd:'/tmp'});c.on('error',()=>{process.exitCode=1});c.on('exit',code=>{process.exitCode=code??1});";
const initCode="const fs=require('node:fs');if(fs.readdirSync('/profile').length)throw Error('nonempty volume');fs.mkdirSync('/profile/home',{mode:448});fs.writeFileSync('/profile/home/config.toml',"+JSON.stringify(CONFIG)+",{flag:'wx',mode:384});fs.chownSync('/profile/home/config.toml',65534,65534);fs.chownSync('/profile/home',65534,65534);fs.writeFileSync('/profile/GUINYOON_AUTH',"+JSON.stringify(marker)+",{flag:'wx',mode:292});console.log('PREPARED')";
const checkCode="const fs=require('node:fs');const p='/profile/home/config.toml';if(fs.readFileSync('/profile/GUINYOON_AUTH','utf8')!=="+JSON.stringify(marker)+"||fs.lstatSync('/profile/home').isSymbolicLink()||fs.lstatSync(p).isSymbolicLink()||fs.statSync('/profile/home').uid!==65534||fs.statSync('/profile/home').mode%512!==448||fs.readFileSync(p,'utf8')!=="+JSON.stringify(CONFIG)+")process.exit(2);console.log('PROFILE_OK')";
const statusCode="const cp=require('node:child_process');const r=cp.spawnSync('/opt/codex/vendor/x86_64-unknown-linux-musl/bin/codex',['login','status'],{encoding:'utf8',timeout:8000,maxBuffer:8192});console.log(JSON.stringify({profilePrepared:true,chatgptLogin:r.status===0&&/logged in using ChatGPT/i.test((r.stdout??'')+(r.stderr??'')),credentialsPrinted:false,modelCalled:false,executionAuthorized:false}))";
async function inspectVolume(volume=PROFILE_VOLUME){
 const list=JSON.parse(await cmd(['volume','inspect',volume]));
 if(list.length!==1||list[0].Name!==volume||list[0].Driver!=='local'||list[0].Labels?.[LABEL]!==VALUE||Object.keys(list[0].Options??{}).length)throw Error('unexpected credential volume');
}
async function checkVolume(volume=PROFILE_VOLUME){
 await inspectVolume(volume);
 const r=await cmd(['run','--rm',...common,'--network','none',...user,'--mount','type=volume,src='+volume+',dst=/profile,volume-nocopy','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',checkCode]);
 if(r.trim()!=='PROFILE_OK')throw Error('profile configuration changed');
}
export async function prepareAccount({profileId='default'}={}){
 const volume=profileVolume(profileId);
 const names=(await cmd(['volume','ls','--format','{{.Name}}'])).trim().split(/\r?\n/);
 if(!names.includes(volume)){
  await cmd(['volume','create','--label',LABEL+'='+VALUE,volume]);
  await inspectVolume(volume);
  const r=await cmd(['run','--rm',...common,'--network','none','--user','0:0','--cap-add','CHOWN','--mount','type=volume,src='+volume+',dst=/profile,volume-nocopy','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',initCode]);
  if(r.trim()!=='PREPARED')throw Error('initialization incomplete; do not overwrite');
 }
 return accountStatus({profileId});
}
export async function accountStatus({profileId='default'}={}){
 const volume=profileVolume(profileId);
 await checkVolume(volume);
 const r=JSON.parse(await cmd(['run','--rm',...common,'--network','none',...user,'--mount','type=volume,src='+volume+',dst=/profile,volume-nocopy','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',statusCode]));
 return {profilePrepared:true,chatgptLogin:r.chatgptLogin===true,credentialsPrinted:false,modelCalled:false,executionAuthorized:false};
}
export function accountRunArgs({mode,name,network,proxy,profileId='default'}){
 if(!['login','usage','diagnose','research'].includes(mode)||!/^guinyoon-account-[a-f0-9-]{36}$/.test(name)||!/^guinyoon-account-in-[a-f0-9-]{36}$/.test(network)||!/^http:\/\/(?:\d{1,3}\.){3}\d{1,3}:8080$/.test(proxy))throw Error('fixed account operation required');
 const volume=profileVolume(profileId);
 const mount=['--mount','type=volume,src='+volume+',dst=/profile,volume-nocopy'];
 return ['--context','desktop-linux','run','--rm',...(mode==='login'?['-it']:['-i']),'--name',name,...common,'--network',network,'--dns','127.0.0.1',...user,...mount,...['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy'].flatMap(k=>['--env',k+'='+proxy]),'--env','NO_PROXY=','--env','no_proxy=','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',mode==='research'?researchWrapper:nativeWrapper,...(mode==='login'?['login','--device-auth']:mode==='diagnose'?['doctor','--network-only','--json']:mode==='research'?[...CODEX_RESEARCH_ARGS]:['app-server','--listen','stdio://'])];
}
async function accountSession(mode,operation,profile='default'){
 await checkVolume(profileVolume(profile));
 const id=randomUUID(),inner='guinyoon-account-in-'+id,outer='guinyoon-account-out-'+id,relay='guinyoon-account-relay-'+id,name='guinyoon-account-'+id,cleanup=[];
 const relaySource=readFileSync(new URL('./codex-egress-relay.mjs',import.meta.url),'utf8')+'\nconst r=makeRelay();r.server.listen(8080,"0.0.0.0");setTimeout(()=>r.stop(),660000);';
 try{
  await cmd(['network','create','--internal','--driver','bridge','--opt','com.docker.network.bridge.gateway_mode_ipv4=isolated',inner]);cleanup.push(['network','rm',inner]);
  await cmd(['network','create','--driver','bridge',outer]);cleanup.push(['network','rm',outer]);
  await cmd(['run','-d','--name',relay,...common,'--user','65534:65534','--network',outer,'--entrypoint','node',PILOT_IMAGE,'--input-type=module','-e',relaySource]);cleanup.push(['rm','-f',relay]);
  await cmd(['network','connect',inner,relay]);
  const [innerNetworks,outerNetworks,relayInspect]=await Promise.all([cmd(['network','inspect',inner]),cmd(['network','inspect',outer]),cmd(['inspect',relay])].map(async p=>JSON.parse(await p)));
  const topology=validateAccountRelayTopology({inner,outer,relay,innerNetworks,outerNetworks,relayInspect});
  return await operation(accountRunArgs({mode,name,network:inner,proxy:'http://'+topology.relayIp+':8080',profileId:profile}));
 }finally{for(const args of [['rm','-f',name],...cleanup.reverse()])try{await cmd(args,{timeout:5000});}catch{}}
}
const profileFrom=options=>typeof options==='string'?options:options?.profileId??'default';
export async function loginInteractive(options={}){
 const profile=profileFrom(options);
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('run directly in local interactive PowerShell');
 if((await prepareAccount({profileId:profile})).chatgptLogin)return accountStatus({profileId:profile});
 await accountSession('login',args=>new Promise((ok,fail)=>{
  const c=spawn('docker',args,{stdio:'inherit',shell:false,windowsHide:false});
  const timer=setTimeout(()=>c.kill(),600000);
  c.on('error',()=>{clearTimeout(timer);fail(Error('login interrupted'));});c.on('close',code=>{clearTimeout(timer);code===0?ok():fail(Error('login not completed'));});
 }),profile);
 return accountStatus({profileId:profile});
}
export async function readContainerUsage(options={}){
 const profile=profileFrom(options);
 if(!(await accountStatus({profileId:profile})).chatgptLogin)throw Error('interactive account login required');
 return accountSession('usage',args=>new Promise((ok,fail)=>{
  const c=spawn('docker',args,{stdio:['pipe','pipe','pipe'],shell:false,windowsHide:true}),lines=createInterface({input:c.stdout,crlfDelay:Infinity});
  let state=0,bytes=0,err=0,done=false;
  const timer=setTimeout(()=>finish(Error('usage timeout')),20000);
  function finish(e,r){if(done)return;done=true;clearTimeout(timer);lines.close();c.stdin.destroy();c.kill();e?fail(e):ok(r);}
  function send(x){c.stdin.write(JSON.stringify(x)+'\n');}
  c.stdout.on('data',b=>{bytes+=b.length;if(bytes>262144)finish(Error('output limit'));});c.stderr.on('data',b=>{err+=b.length;if(err>65536)finish(Error('error limit'));});
  c.stdin.on('error',()=>finish(Error('input interrupted')));c.on('error',()=>finish(Error('Docker failed')));c.on('close',()=>finish(Error('CLI closed')));
  lines.on('line',s=>{if(done)return;try{const r=JSON.parse(s);if(r.id===1&&state===0&&r.result&&!r.error){state=1;send({method:'initialized'});send({id:2,method:'account/read',params:{refreshToken:false}});}else if(r.id===2&&state===1&&r.result?.account?.type==='chatgpt'&&!r.error){state=2;send({id:3,method:'account/rateLimits/read'});}else if(r.id===3&&state===2&&r.result&&!r.error)finish(null,summarizeUsage(r.result));else if(r.id!==undefined)finish(Error('unexpected response metadata '+JSON.stringify({id:typeof r.id==='string'||Number.isSafeInteger(r.id)?r.id:'non_scalar',method:typeof r.method==='string'?r.method:null,state,keys:Object.keys(r).sort()})));}catch{finish(Error('invalid response'));}});
  send({id:1,method:'initialize',params:{clientInfo:{name:'guinyoon-local-account',version:'0.1.0'},capabilities:{experimentalApi:false}}});
 }),profile);
}
export async function diagnoseContainerNetwork(options={}){
 const profile=profileFrom(options);
 return accountSession('diagnose',async args=>{const raw=await callDocker(args,{timeout:35000,maxOutput:65536});const r=JSON.parse(raw),c=r.checks??{};return {codexVersion:r.codexVersion,configLoaded:c['config.load']?.status==='ok',networkEnvironmentOk:c['network.env']?.status==='ok',providerHttpsReachable:c['network.provider_reachability']?.status==='ok',websocketReachable:c['network.websocket_reachability']?.status==='ok',deviceLoginVerified:false,modelCalled:false,executionAuthorized:false};},profile);
}
export async function destroyAccountProfile({profileId='default'}={}){
 const volume=profileVolume(profileId),names=(await cmd(['volume','ls','--format','{{.Name}}'])).trim().split(/\r?\n/);
 if(!names.includes(volume))return {removed:false,alreadyMissing:true,credentialsPrinted:false};
 await inspectVolume(volume);
 await cmd(['volume','rm',volume],{timeout:15000});
 return {removed:true,alreadyMissing:false,credentialsPrinted:false};
}
