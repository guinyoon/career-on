import test from 'node:test';
import assert from 'node:assert/strict';
import {accountRunArgs,PROFILE_VOLUME,profileVolume,validateAccountRelayTopology} from '../src/codex-container-account.mjs';
import {PILOT_IMAGE} from '../src/sandbox-runner.mjs';
import {CODEX_RESEARCH_SCHEMA_PATH,CODEX_RESEARCH_DISABLED_FEATURES} from '../src/codex-research-executor.mjs';

const identity={name:'guinyoon-account-12345678-1234-1234-1234-123456789abc',network:'guinyoon-account-in-12345678-1234-1234-1234-123456789abc',proxy:'http://172.20.0.2:8080'};
const topology=()=>{
 const inner='guinyoon-account-in-12345678-1234-1234-1234-123456789abc',outer='guinyoon-account-out-12345678-1234-1234-1234-123456789abc',relay='guinyoon-account-relay-12345678-1234-1234-1234-123456789abc';
 const member={Name:relay};
 return {inner,outer,relay,
  innerNetworks:[{Name:inner,Driver:'bridge',Internal:true,Options:{'com.docker.network.bridge.gateway_mode_ipv4':'isolated'},Containers:{abc:member}}],
  outerNetworks:[{Name:outer,Driver:'bridge',Internal:false,Options:{},Containers:{abc:member}}],
  relayInspect:[{Name:'/'+relay,Config:{Image:PILOT_IMAGE,User:'65534:65534'},State:{Running:true},HostConfig:{ReadonlyRootfs:true,CapDrop:['ALL'],SecurityOpt:['no-new-privileges:true'],PidsLimit:32,Memory:268435456,NanoCpus:500000000,NetworkMode:outer,Tmpfs:{'/tmp':'rw,nosuid,nodev,noexec,size=32m,mode=1777'}},Mounts:[],NetworkSettings:{Networks:{[inner]:{IPAddress:'172.18.0.2'},[outer]:{IPAddress:'172.19.0.2'}}}}]};
};

test('account runtime only permits fixed login, usage, diagnosis and research modes',()=>{
 for(const mode of ['login','usage','diagnose','research']){
  const args=accountRunArgs({...identity,mode}),networkIndex=args.indexOf('--network');
  assert.ok(args.includes('--read-only'));assert.ok(args.includes('--cap-drop'));assert.equal(args[networkIndex+1],identity.network);
  assert.ok(args.includes('type=volume,src='+PROFILE_VOLUME+',dst=/profile,volume-nocopy'));
  assert.ok(!args.includes('--privileged'));assert.ok(!args.includes('--with-api-key'));
 }
 assert.throws(()=>accountRunArgs({...identity,mode:'exec'}));
 assert.throws(()=>accountRunArgs({...identity,mode:'login',proxy:'http://example.org:8080'}));
});

test('per-employee profiles use deterministic opaque volume names and never share the default volume',()=>{
 const a=profileVolume('EMP-A'),b=profileVolume('EMP-B');
 assert.match(a,/^guinyoon-codex-v1-auth-[a-f0-9]{24}$/);
 assert.notEqual(a,b);assert.notEqual(a,PROFILE_VOLUME);assert.equal(profileVolume('EMP-A'),a);
 assert.throws(()=>profileVolume('../founder'));
 const args=accountRunArgs({...identity,mode:'login',profileId:'EMP-A'});
 assert.ok(args.includes('type=volume,src='+a+',dst=/profile,volume-nocopy'));
 assert.ok(!args.includes('src='+PROFILE_VOLUME+',dst=/profile,volume-nocopy'));
});

test('login and native doctor receive a valid newline-separated trusted CA bundle wrapper',()=>{
 for(const mode of ['login','usage','diagnose']){
  const args=accountRunArgs({...identity,mode}),code=args[args.indexOf('-e')+1];
  assert.ok(code.includes('tls.rootCertificates.length<50'));
  assert.ok(code.includes('rootCertificates.join('));assert.ok(code.includes('fs.writeFileSync(bundle'));
  assert.ok(code.includes('SSL_CERT_FILE:bundle'));assert.ok(code.includes('CODEX_CA_CERTIFICATE:bundle'));
  assert.ok(!code.includes('NODE_TLS_REJECT_UNAUTHORIZED'));
 }
 assert.deepEqual(accountRunArgs({...identity,mode:'diagnose'}).slice(-3),['doctor','--network-only','--json']);
});

test('research runtime is live-search-only, ephemeral, schema-bound and has no shell or connector tools',()=>{
 const args=accountRunArgs({...identity,mode:'research'}),code=args[args.indexOf('-e')+1];
 assert.ok(args.includes('--search'));assert.ok(args.includes('--ephemeral'));assert.ok(args.includes('--json'));
 assert.ok(args.includes('--sandbox'));assert.equal(args[args.indexOf('--sandbox')+1],'read-only');
 assert.ok(args.includes('--output-schema'));assert.equal(args[args.indexOf('--output-schema')+1],CODEX_RESEARCH_SCHEMA_PATH);
 assert.ok(!args.includes('--yolo'));assert.ok(code.includes('fs.writeFileSync(schemaPath'));
 assert.ok(code.includes("cwd:'/tmp'"));assert.ok(code.includes('stdio:\'inherit\''));
 for(const feature of CODEX_RESEARCH_DISABLED_FEATURES){const i=args.indexOf('--disable');assert.ok(args.includes(feature));}
 assert.ok(!code.includes('NODE_TLS_REJECT_UNAUTHORIZED'));
});

test('account relay validates Docker inspect arrays, isolated topology and non-root hardening',()=>{
 const fixture=topology(),result=validateAccountRelayTopology(fixture);
 assert.equal(result.validated,true);assert.equal(result.relayIp,'172.18.0.2');assert.equal(result.hostMounts,0);
 for(const mutate of [
  x=>{x.innerNetworks[0].Internal=false},
  x=>{x.innerNetworks[0].Options={}},
  x=>{x.innerNetworks[0].Containers={}},
  x=>{x.outerNetworks[0].Containers={}},
  x=>{x.relayInspect[0].Config.User='0:0'},
  x=>{x.relayInspect[0].HostConfig.ReadonlyRootfs=false},
  x=>{x.relayInspect[0].HostConfig.CapDrop=[]},
  x=>{x.relayInspect[0].HostConfig.SecurityOpt=[]},
  x=>{x.relayInspect[0].Mounts=[{Type:'bind'}]},
  x=>{x.relayInspect[0].Config.Image='untrusted:latest'},
  x=>{x.relayInspect[0].NetworkSettings.Networks.extra={IPAddress:'172.19.0.3'}},
  x=>{x.relayInspect[0].State.Running=false},
  x=>{x.innerNetworks=[{...x.innerNetworks[0]},{...x.innerNetworks[0]}]}
 ]){const bad=structuredClone(fixture);mutate(bad);assert.throws(()=>validateAccountRelayTopology(bad));}
 assert.throws(()=>validateAccountRelayTopology({...fixture,innerNetworks:fixture.innerNetworks[0]}));
});
