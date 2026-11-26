import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {readWatchSnapshot} from '../src/resource-watch-snapshot.mjs';import {routeModel} from '../src/model-routing.mjs';
test('standalone watch snapshot is bounded, fresh, whitelisted, never grants execution',t=>{
 const root=mkdtempSync(join(tmpdir(),'watch-snapshot-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const now=Date.now(),path=join(root,'resource-watch-status.json');
 const fixture={enabled:true,running:true,stale:false,executionAuthorized:false,automaticDeletion:false,automaticProcessTermination:false,snapshotIntervalMs:15000,observedAt:now,latest:{at:now-1000,cpuPercent:5,ramTotalMiB:16000,ramFreeMiB:1500,diskFreeMiB:50000,level:'critical_ram',cpuTempC:60,cpuPackageC:58,coreMaxC:60,sensorAt:now-1000,secret:'never export'},events:[],detail:{private:'not exported'}};
 writeFileSync(path,JSON.stringify(fixture));const r=readWatchSnapshot(root,now);assert.equal(r.stale,false);assert.equal(r.latest.cpuTempC,60);assert.equal(r.latest.secret,undefined);assert.equal(r.detail,null);assert.equal(r.executionAuthorized,false);
 assert.equal(readWatchSnapshot(root,now+26000).stale,true);
 writeFileSync(path,JSON.stringify({...fixture,executionAuthorized:true}));assert.equal(readWatchSnapshot(root,now).stale,true);
});
test('GPT-first routing never spends or automatically executes, unknown quota and exhausted quota stop',()=>{
 assert.equal(routeModel({kind:'development'}).provider,'codex');assert.equal(routeModel({kind:'planning'}).provider,'gpt');assert.equal(routeModel({kind:'writing',remainingIncluded:0}).status,'waiting_quota');assert.equal(routeModel({kind:'research',remainingIncluded:1}).status,'waiting_readiness');
 assert.equal(routeModel({kind:'development',remainingIncluded:1,isolatedCredentials:true,independentApproval:true,billingVerified:true}).executionAuthorized,false);
});

test('staging snapshot endpoint requires explicit workspace, no second monitor',async t=>{
 const {initializeV1Staging,openV1Staging}=await import('../src/v1-staging.mjs');
 const parent=mkdtempSync(join(tmpdir(),'snapshot-http-')),root=join(parent,'stage');initializeV1Staging(root);
 const {store,server,watch}=openV1Staging(root,{watchWorkspace:'A',watchMode:'snapshot'});
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(parent,{recursive:true,force:true});});
 const a=store.provision({id:'a',workspace:'A',scopes:['work:read']}),b=store.provision({id:'b',workspace:'B',scopes:['work:read']});
 assert.equal(typeof watch.start,'undefined');
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const get=async(token)=>fetch(base+'/api/resources/optimization',{headers:{Authorization:'Bearer '+token}});
 assert.equal((await (await get(a)).json()).stale,true);
 assert.equal((await (await get(b)).json()).enabled,false);
 assert.equal((await fetch(base+'/api/resources/optimization')).status,401);
 const now=Date.now();
 writeFileSync(join(root,'resource-watch-status.json'),JSON.stringify({enabled:true,running:true,stale:false,executionAuthorized:false,automaticDeletion:false,automaticProcessTermination:false,snapshotIntervalMs:15000,observedAt:now,latest:{at:now,cpuPercent:4,ramTotalMiB:16000,ramFreeMiB:1000,diskFreeMiB:45000,level:'critical_ram'}}));
 assert.equal((await (await get(a)).json()).latest.level,'critical_ram');
});
