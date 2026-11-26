import test from 'node:test';import assert from 'node:assert/strict';
import {OptimizationWatch,WATCH_POLICY} from '../src/optimization-watch.mjs';
test('fast samples update pressure immediately; sustained pressure requests bounded detailed report, never automatic action',async()=>{
 let now=10000,ram=5000,calls=0,resolveDetail;
 const w=new OptimizationWatch({clock:()=>now,probe:async()=>({at:now,cpuPercent:10,ramTotalMiB:16000,ramFreeMiB:ram,diskFreeMiB:50000}),detail:()=>{calls++;return new Promise(r=>{resolveDetail=r;});}});
 w.running=true;
 await w.tick();assert.equal(calls,1);assert.equal(w.snapshot().detailPending,true);
 ram=1000;for(let i=0;i<3;i++){now+=5000;await w.tick();}
 assert.equal(w.snapshot().latest.level,'critical_ram');assert.equal(calls,1);
 resolveDetail({observedAt:now,readOnly:true,automaticDeletion:false,processes:[]});await w.pending;
 now+=120000;await w.tick();assert.equal(calls,2);
 assert.equal(w.snapshot().executionAuthorized,false);assert.equal(w.snapshot().automaticDeletion,false);
 w.stop();resolveDetail({observedAt:now,readOnly:true,automaticDeletion:false});await w.pending;assert.equal(w.snapshot().stale,true);
});
test('bounded history, stale or unavailable sample does not masquerade as current',async()=>{
 let now=1000,bad=false;
 const w=new OptimizationWatch({clock:()=>now,probe:async()=>{if(bad)throw Error();return {at:now,cpuPercent:null,ramTotalMiB:10000,ramFreeMiB:5000,diskFreeMiB:null};},detail:async()=>{throw Error();}});
 w.running=true;
 for(let i=0;i<130;i++){now+=5000;await w.tick();if(w.pending)await w.pending;}
 assert.equal(w.snapshot().history.length,WATCH_POLICY.historyLimit);assert.equal(w.snapshot().latest.level,'telemetry_incomplete');assert.equal(w.snapshot().detailError,true);
 bad=true;await w.tick();assert.equal(w.snapshot().stale,true);now+=20000;assert.equal(w.snapshot().stale,true);w.stop();
});

test('watch HTTP status is read-only, explicit workspace scoped and revoked credentials denied',async t=>{
 const {Store}=await import('../src/store.mjs'),{makeServer}=await import('../src/server.mjs'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const root=mkdtempSync(join(tmpdir(),'optimization-watch-')),store=new Store(join(root,'db'),{initialize:true});
 const now=Date.now(),watch=new OptimizationWatch({clock:()=>now,probe:async()=>({at:now,cpuPercent:10,ramTotalMiB:16000,ramFreeMiB:1000,diskFreeMiB:50000}),detail:async()=>({observedAt:now,readOnly:true,automaticDeletion:false})});
 watch.running=true;await watch.tick();if(watch.pending)await watch.pending;
 const token=store.provision({id:'reader',workspace:'A',scopes:['work:read']}),other=store.provision({id:'other',workspace:'B',scopes:['work:read']}),denied=store.provision({id:'device',workspace:'A',scopes:['resource:report']});
 const server=makeServer(store,{optimizationWatch:watch,optimizationWorkspace:'A'});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{watch.stop();await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const get=credential=>fetch('http://127.0.0.1:'+server.address().port+'/api/resources/optimization',{headers:{Authorization:'Bearer '+credential}});
 const r=await get(token);assert.equal(r.status,200);assert.equal((await r.json()).latest.level,'critical_ram');
 assert.deepEqual(await (await get(other)).json(),{enabled:false,executionAuthorized:false});assert.equal((await get(denied)).status,403);
 store.revoke('reader');assert.equal((await get(token)).status,401);
});
