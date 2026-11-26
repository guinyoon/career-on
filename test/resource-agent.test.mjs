import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {Resources} from '../src/resources.mjs';
import {agentOptions,monitorResources} from '../src/resource-agent.mjs';
const sample=at=>({at,cpuPercent:6,ramTotalMiB:16000,ramFreeMiB:8000,diskFreeMiB:50000,gpuPercent:null,cpuTempC:null,gpuTempC:null,idleSeconds:10,ac:true,batteryPercent:90});
async function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'resource-agent-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'device',workspace:'A',scopes:['resource:report']}),reader=store.authenticate(store.provision({id:'reader',workspace:'A',scopes:['work:read']}));
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 return {store,reader,config:{origin:'http://127.0.0.1:'+server.address().port,token,intervalMs:5000,maxSamples:2}};
}
test('bounded resource agent posts latest only to local authenticated service without scheduling work',async t=>{
 const f=await fixture(t);let n=0;
 const result=await monitorResources(f.config,{probe:async()=>({sample:sample(Date.now()+n++)}),sleep:async()=>{}});
 assert.equal(result.accepted,2);assert.equal(result.executionAuthorized,false);
 assert.equal(new Resources(f.store).list(f.reader).length,1);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM resource_latest').get().n,1);
});
test('agent rejects non-loopback, unbounded configuration and stops when revoked',async t=>{
 const f=await fixture(t);
 assert.throws(()=>agentOptions({...f.config,origin:'https://example.com/'}));
 assert.throws(()=>agentOptions({...f.config,maxSamples:0}));assert.throws(()=>agentOptions({...f.config,intervalMs:1}));
 f.store.revoke('device');let n=0;
 await assert.rejects(monitorResources(f.config,{probe:async()=>{n++;return {sample:sample(Date.now())};},sleep:async()=>{}}),/authorization lost/);assert.equal(n,1);
});
test('stale or private-field samples are not transmitted',async t=>{
 const f=await fixture(t);let n=0;
 const result=await monitorResources(f.config,{probe:async()=>({sample:n++===0?sample(Date.now()-20000):{...sample(Date.now()),private:'synthetic'}}),sleep:async()=>{}});
 assert.equal(result.accepted,0);assert.equal(result.unavailable,2);
 assert.equal(new Resources(f.store).list(f.reader).length,0);
});

test('real local read-only probe reaches temporary authenticated server',async t=>{
 const f=await fixture(t);
 const result=await monitorResources({...f.config,maxSamples:1});
 assert.equal(result.accepted,1);
 const row=new Resources(f.store).list(f.reader)[0];assert.ok(row.sample.ramTotalMiB>0);assert.equal(row.executionAuthorized,false);
});
