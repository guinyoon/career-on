import test from 'node:test';
import assert from 'node:assert/strict';
import {MODEL_PILOT,MODEL_PROFILES,offlineResourceGate,offlineContainerArgs,modelPathForPilot,developmentResourceGate} from '../src/offline-model.mjs';
const now=Date.now(),sample={at:now,cpuPercent:8,ramTotalMiB:16000,ramFreeMiB:8000,diskFreeMiB:40000,gpuPercent:null,cpuTempC:50,gpuTempC:null,idleSeconds:1000,ac:true,batteryPercent:90};
test('offline CPU model gate rejects battery, missing thermal, active user, low resources and stale observations',()=>{
 assert.equal(offlineResourceGate(sample,now).allowed,true);
 for(const patch of [{ac:false},{ac:null},{cpuTempC:null},{cpuTempC:75},{cpuPercent:30},{idleSeconds:1},{ramFreeMiB:4000},{diskFreeMiB:null},{at:now-16000}])assert.equal(offlineResourceGate({...sample,...patch},now).allowed,false);
});
test('pinned model container never downloads and uses a single fixed read-only file and offline CPU limits',()=>{
 const name='guinyoon-model-00000000-0000-0000-0000-000000000000',args=offlineContainerArgs(name,modelPathForPilot());
 assert.ok(args.includes(MODEL_PILOT.image));assert.ok(args.includes('never'));assert.ok(args.includes('none'));assert.ok(args.includes('768m'));assert.ok(args.includes('0.25'));assert.ok(args.includes('65534:65534'));assert.ok(args.includes('ALL'));assert.ok(args.includes('--jinja'));assert.ok(args.includes('--single-turn'));assert.ok(args.includes('--simple-io'));assert.ok(!args.includes('-no-cnv'));assert.ok(args.includes('-sys'));
 assert.equal(args.filter(x=>x==='--mount').length,1);assert.match(args[args.indexOf('--mount')+1],/dst=\/models\/model.gguf,readonly$/);
 assert.equal(args[args.indexOf('-ngl')+1],'0');assert.equal(args[args.indexOf('-t')+1],'1');
 const training=offlineContainerArgs(name,modelPathForPilot(),{prompt:'Answer exactly: 4',maxTokens:128,context:1024});assert.equal(training[training.indexOf('-p')+1],'Answer exactly: 4');assert.equal(training[training.indexOf('-n')+1],'128');assert.throws(()=>offlineContainerArgs(name,modelPathForPilot(),{prompt:'x'.repeat(5001)}));assert.throws(()=>offlineContainerArgs(name,modelPathForPilot(),{prompt:'x',maxTokens:161}));
 assert.throws(()=>offlineContainerArgs(name,'C:\\Users\\user'));assert.throws(()=>offlineContainerArgs('arbitrary',modelPathForPilot()));
});

test('offline preflight reports simultaneous resource and asset blockers, never authorizes inference',async()=>{
 const {summarizeOfflinePreflight}=await import('../src/offline-model.mjs');
 const r=summarizeOfflinePreflight({sample:{...sample,ac:false,cpuTempC:null,idleSeconds:0,ramFreeMiB:100},localEngine:false,localImage:false,localModel:false},now);
 assert.deepEqual(r.blockers,['ac_required','cpu_temperature_unknown','low_capacity','user_active','local_engine_unavailable','pinned_image_unavailable','pinned_model_file_unavailable']);
 assert.equal(r.prerequisitesSatisfied,false);assert.equal(r.canAttempt,false);assert.equal(r.modelCalled,false);
 const good=summarizeOfflinePreflight({sample,localEngine:true,localImage:true,localModel:true},now);
 assert.deepEqual(good.blockers,[]);assert.equal(good.prerequisitesSatisfied,true);assert.equal(good.modelDigestVerified,false);assert.equal(good.canAttempt,false);
 assert.equal(offlineResourceGate(sample,NaN).allowed,false);
});

test('pinned image accepts classic config identity or exact containerd manifest identity only',async()=>{
 const {pinnedImageMatches}=await import('../src/offline-model.mjs'),manifest=MODEL_PILOT.image.split('@')[1];
 const base={os:'linux',architecture:'amd64',repoDigests:[MODEL_PILOT.image]};
 assert.equal(pinnedImageMatches({...base,id:MODEL_PILOT.imageConfig,descriptor:null}),true);
 const image={...base,id:manifest,descriptor:{digest:manifest,mediaType:'application/vnd.oci.image.manifest.v1+json'}};
 assert.equal(pinnedImageMatches(image),true);
 for(const x of [{...image,descriptor:null},{...image,architecture:'arm64'},{...image,repoDigests:[]},{...image,id:'sha256:'+'0'.repeat(64)},{...image,descriptor:{...image.descriptor,digest:'sha256:'+'0'.repeat(64)}}])assert.equal(pinnedImageMatches(x),false);
});

test('manual run treats unknown temperature, active use, CPU load and recommended capacity as warnings',()=>{
 const r=developmentResourceGate({...sample,cpuTempC:null,cpuPercent:90,idleSeconds:0,ramFreeMiB:435,diskFreeMiB:1000},now);
 assert.equal(r.allowed,true);
 assert.deepEqual(r.warnings,['cpu_busy_or_unknown','cpu_temperature_unknown','below_recommended_model_ram','below_recommended_disk_or_unknown']);
 for(const patch of [{ac:false},{cpuTempC:75},{ramFreeMiB:255},{diskFreeMiB:255},{at:now-16000}])assert.equal(developmentResourceGate({...sample,...patch},now).allowed,false);
 assert.equal(offlineResourceGate({...sample,cpuTempC:null,cpuPercent:90,ramFreeMiB:435,idleSeconds:0},now).allowed,false);
});
test('1.5B local candidate remains pinned with advisory model RAM recommendation',()=>{
 const id='qwen2.5-1.5b-instruct-q4_k_m',profile=MODEL_PROFILES[id];
 assert.ok(profile);assert.equal(profile.meta.license,'Apache-2.0');assert.equal(profile.meta.modelDigest,'6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e');
 assert.equal(profile.containerMemoryMiB,2048);assert.equal(profile.minFreeRamMiB,4096);
 const name='guinyoon-model-00000000-0000-0000-0000-000000000000';
 const args=offlineContainerArgs(name,modelPathForPilot(id),{modelId:id,prompt:'Answer exactly: 42',maxTokens:32,context:1024});
 assert.ok(args.includes('2048m'));assert.ok(args.includes('0.5'));assert.ok(args.includes(profile.meta.image));assert.ok(args.includes('never'));assert.ok(args.includes('none'));
 assert.throws(()=>offlineContainerArgs(name,modelPathForPilot(),{modelId:id}));
 assert.throws(()=>offlineContainerArgs(name,modelPathForPilot(id),{modelId:id,prompt:'x'.repeat(5001)}));
 assert.ok(developmentResourceGate({...sample,ramFreeMiB:3072},now,{minRamFreeMiB:profile.minFreeRamMiB}).warnings.includes('below_recommended_model_ram'));
 assert.equal(developmentResourceGate({...sample,cpuTempC:null,ramFreeMiB:4096},now,{minRamFreeMiB:profile.minFreeRamMiB}).allowed,true);
 assert.equal(developmentResourceGate({...sample,ramFreeMiB:4096},now,{minRamFreeMiB:profile.minFreeRamMiB}).allowed,true);
});
