import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {callDocker,PILOT_IMAGE} from './sandbox-runner.mjs';
import {CODEX_LINUX_IMAGE} from './codex-container.mjs';
const proxySource=readFileSync(new URL('./codex-egress-relay.mjs',import.meta.url),'utf8')+'\nconst relay=makeRelay();relay.server.listen(8080,"0.0.0.0");setTimeout(()=>relay.stop(),90000);';
const client="const net=require('node:net'),tls=require('node:tls'),http=require('node:http');const proxy=process.argv[1];const direct=()=>new Promise(resolve=>{const s=net.connect({host:'1.1.1.1',port:443});let done=false;const finish=v=>{if(done)return;done=true;s.destroy();resolve(v)};s.setTimeout(1800,()=>finish(true));s.once('error',()=>finish(true));s.once('connect',()=>finish(false))});function connect(authority,verify){return new Promise(resolve=>{const req=http.request({host:proxy,port:8080,method:'CONNECT',path:authority,headers:{host:authority},timeout:8000});let done=false;const finish=v=>{if(done)return;done=true;req.destroy();resolve(v)};req.once('timeout',()=>finish(false));req.once('error',()=>finish(false));req.once('connect',(res,s)=>{if(!verify){const ok=res.statusCode===403;s.destroy();return finish(ok)}if(res.statusCode!==200){s.destroy();return finish(false)}const secure=tls.connect({socket:s,servername:authority.slice(0,-4),rejectUnauthorized:true});secure.setTimeout(5000,()=>{secure.destroy();finish(false)});secure.once('error',()=>{secure.destroy();finish(false)});secure.once('secureConnect',()=>{const ok=secure.authorized;secure.end();finish(ok)})});req.end()})} (async()=>console.log(JSON.stringify({directPublicDenied:await direct(),unlistedDenied:await connect('example.com:443',false),ipDenied:await connect('127.0.0.1:443',false),apiDenied:await connect('api.openai.com:443',false),authTls:await connect('auth.openai.com:443',true),chatgptTls:await connect('chatgpt.com:443',true)})))().catch(()=>process.exitCode=1);";
export async function verifyEgress(){
 const id=randomUUID(),inner='guinyoon-egress-in-'+id,outer='guinyoon-egress-out-'+id,relay='guinyoon-egress-relay-'+id,probe='guinyoon-egress-probe-'+id;
 const cmd=(args,opts={})=>callDocker(['--context','desktop-linux',...args],{timeout:15000,maxOutput:65536,...opts});
 const common=['--pull','never','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','256m','--memory-swap','256m','--cpus','0.5','--user','65534:65534'];
 const made=[];
 try{
  await cmd(['network','create','--internal','--driver','bridge','--opt','com.docker.network.bridge.gateway_mode_ipv4=isolated',inner]);made.push(['network','rm',inner]);
  await cmd(['network','create','--driver','bridge',outer]);made.push(['network','rm',outer]);
  await cmd(['run','-d','--name',relay,...common,'--network',outer,'--entrypoint','node',PILOT_IMAGE,'--input-type=module','-e',proxySource]);made.push(['rm','-f',relay]);
  await cmd(['network','connect',inner,relay]);
  const networks=JSON.parse(await cmd(['network','inspect',inner]));
  if(networks.length!==1||networks[0].Internal!==true||networks[0].Options?.['com.docker.network.bridge.gateway_mode_ipv4']!=='isolated')throw Error('internal network required');
  const result=JSON.parse(await cmd(['run','--rm','--name',probe,...common,'--network',inner,'--dns','127.0.0.1','--entrypoint','node',CODEX_LINUX_IMAGE,'-e',client,JSON.parse(await cmd(['inspect',relay]))[0].NetworkSettings.Networks[inner].IPAddress],{timeout:40000}));
  if(result.directPublicDenied!==true||result.unlistedDenied!==true||result.ipDenied!==true||result.apiDenied!==true||result.authTls!==true||result.chatgptTls!==true)throw Error('egress canary failed');
  return {...result,syntheticOnly:true,providerRuntimeVerified:false,credentialsUsed:false,modelCalled:false,executionAuthorized:false};
 }finally{
  // Only names generated within this run; no other resources touched.
  for(const args of [['rm','-f',probe],...made.reverse()])try{await cmd(args,{timeout:5000});}catch{}
 }
}
