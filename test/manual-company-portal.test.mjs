import test from 'node:test';
import assert from 'node:assert/strict';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';
const success=at=>({at,queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false});
test('manual operation starts stopped, requires explicit start, stops after gap and never catches up',()=>{
 let now=1000,calls=0;
 const o=new ManualOperation({clock:()=>now,interval:3000,maxGap:2000,maxSession:10000,run:()=>{calls++;return success(now);}});
 o.pulse();assert.equal(calls,0);assert.equal(o.status().state,'stopped');
 o.start();assert.throws(()=>o.start());o.pulse();assert.equal(calls,1);
 now+=1000;o.pulse();now+=1000;o.pulse();assert.equal(calls,1);
 now+=1000;o.pulse();assert.equal(calls,2);
 now+=5000;o.pulse();assert.equal(calls,2);assert.equal(o.status().reason,'clock_or_sleep_gap');
 o.pulse();assert.equal(calls,2);o.start();o.pulse();assert.equal(calls,3);
 o.stop();now+=1000;o.pulse();assert.equal(calls,3);
});
test('unexpected work result, clock rollback and session expiry stop execution',()=>{
 let now=1000;
 const o=new ManualOperation({clock:()=>now,interval:1000,maxGap:2000,maxSession:3000,run:()=>({...success(now),paidBudget:1})});
 o.start();o.pulse();assert.equal(o.status().reason,'cycle_failed');
 const p=new ManualOperation({clock:()=>now,interval:1000,maxGap:2000,maxSession:3000,run:()=>success(now)});
 p.start();now--;p.pulse();assert.equal(p.status().reason,'clock_or_sleep_gap');
 p.start();p.pulse();for(let i=0;i<3;i++){now+=1000;p.pulse();}
 assert.equal(p.status().reason,'session_expired');assert.equal(p.status().cycles,3);
});
test('public page contains no internal data; distinct admin and employee authentication gates',async t=>{
 const admin='A'.repeat(32),worker='B'.repeat(43),other='C'.repeat(43);
 let calls=0;
 const o=new ManualOperation({run:()=>{calls++;return success(Date.now());}});
 const server=makePortal({adminSecret:admin,operation:o,readStatus:()=>({internal:'PRIVATE_FIXTURE'}),readStaff:token=>{if(token!==worker)throw Error('invalid');return {roleSlot:'A-R001',passed:[]};}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(route,token)=>fetch(origin+route,{headers:token?{Authorization:'Bearer '+token}:{}});
 const post=(route,token,src=origin)=>fetch(origin+route,{method:'POST',headers:{Authorization:'Bearer '+token,Origin:src,'Content-Type':'application/json'},body:'{}'});
 const home=await get('/');assert.equal(home.status,200);assert.ok(!(await home.text()).includes('PRIVATE_FIXTURE'));assert.equal(calls,0);
 assert.equal((await get('/api/portal/admin')).status,403);
 assert.equal((await get('/api/portal/admin',worker)).status,403);
 assert.equal((await get('/api/portal/staff',admin)).status,403);
 assert.equal((await get('/api/portal/staff',other)).status,403);
 assert.deepEqual(await (await get('/api/portal/staff',worker)).json(),{roleSlot:'A-R001',passed:[]});
 assert.equal((await post('/api/portal/start',worker)).status,403);
 assert.equal((await post('/api/portal/start',admin,'http://example.invalid')).status,403);
 assert.equal((await get('/api/portal/admin',admin)).status,200);assert.equal(calls,0);
 for(const path of ['/api/portal/architecture','/api/portal/architecture/architecture','/api/portal/architecture/blog-draft']){
  assert.equal((await get(path)).status,403);
  assert.equal((await get(path,worker)).status,403);
  assert.equal((await get(path,other)).status,403);
  const response=await get(path,admin);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();assert.ok(data.moduleCount>100||data.publicationAuthorized===false);
 }
 assert.equal((await get('/api/portal/architecture/auth.json',admin)).status,404);
 assert.equal((await get('/api/portal/architecture/%2e%2e%2fAGENTS.md',admin)).status,404);
 assert.equal(calls,0);

 assert.equal((await post('/api/portal/start',admin)).status,200);assert.equal(calls,0);o.pulse();assert.equal(calls,1);
 assert.equal((await post('/api/portal/start',admin)).status,409);
 assert.equal((await post('/api/portal/stop',admin)).status,200);o.pulse();assert.equal(calls,1);
});
