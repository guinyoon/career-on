import test from 'node:test';
import assert from 'node:assert/strict';
import {MODEL_PILOT,offlineResourceGate,offlineContainerArgs,modelPathForPilot} from '../src/offline-model.mjs';
const now=Date.now(),sample={at:now,cpuPercent:8,ramTotalMiB:16000,ramFreeMiB:8000,diskFreeMiB:40000,gpuPercent:null,cpuTempC:50,gpuTempC:null,idleSeconds:1000,ac:true,batteryPercent:90};
test('offline CPU model gate rejects battery, missing thermal, active user, low resources and stale observations',()=>{
 assert.equal(offlineResourceGate(sample,now).allowed,true);
 for(const patch of [{ac:false},{ac:null},{cpuTempC:null},{cpuTempC:75},{cpuPercent:30},{idleSeconds:1},{ramFreeMiB:4000},{diskFreeMiB:null},{at:now-16000}])assert.equal(offlineResourceGate({...sample,...patch},now).allowed,false);
});
test('pinned model container never downloads and uses a single fixed read-only file and offline CPU limits',()=>{
 const name='guinyoon-model-00000000-0000-0000-0000-000000000000',args=offlineContainerArgs(name,modelPathForPilot());
 assert.ok(args.includes(MODEL_PILOT.image));assert.ok(args.includes('never'));assert.ok(args.includes('none'));assert.ok(args.includes('1536m'));assert.ok(args.includes('0.5'));assert.ok(args.includes('65534:65534'));assert.ok(args.includes('ALL'));
 assert.equal(args.filter(x=>x==='--mount').length,1);assert.match(args[args.indexOf('--mount')+1],/dst=\/models\/model.gguf,readonly$/);
 assert.equal(args[args.indexOf('-ngl')+1],'0');assert.equal(args[args.indexOf('-t')+1],'1');
 assert.throws(()=>offlineContainerArgs(name,'C:\\Users\\user'));assert.throws(()=>offlineContainerArgs('arbitrary',modelPathForPilot()));
});
