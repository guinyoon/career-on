import test from 'node:test';
import assert from 'node:assert/strict';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';

test('founder and staff authentication failures are rate limited without blocking valid credentials',async t=>{
 let now=1000;
 const admin='A'.repeat(32),worker='B'.repeat(43);
 const operation=new ManualOperation({run:()=>({at:now,queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false})});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:token=>{if(token!==worker)throw Error('invalid');return {roleSlot:'A-R001'};},authClock:()=>now,maxAuthFailures:3,authWindowMs:2000});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(origin+path,{headers:token?{Authorization:'Bearer '+token}:{}});
 assert.equal((await get('/api/portal/admin','X'.repeat(43))).status,403);
 assert.equal((await get('/api/portal/staff','Y'.repeat(43))).status,403);
 const limited=await get('/api/portal/admin','Z'.repeat(43));
 assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'2');
 // A correct credential is not locked out by previous invalid attempts.
 assert.equal((await get('/api/portal/admin',admin)).status,200);
 assert.equal((await get('/api/portal/staff',worker)).status,200);
 assert.equal((await get('/api/portal/admin','X'.repeat(43))).status,403);
 assert.equal((await get('/api/portal/admin','Y'.repeat(43))).status,403);
 assert.equal((await get('/api/portal/admin','Z'.repeat(43))).status,429);
 now+=2001;
 assert.equal((await get('/api/portal/admin','X'.repeat(43))).status,403);
 assert.equal((await get('/api/portal/admin','Y'.repeat(43))).status,403);
 assert.equal((await get('/api/portal/admin','Z'.repeat(43))).status,429);
 assert.equal((await get('/api/portal/admin',admin)).status,200);
});

test('portal rejects unsafe rate-limit configuration and emits browser isolation headers',async t=>{
 const operation=new ManualOperation({run:()=>({at:1,queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false})});
 assert.throws(()=>makePortal({adminSecret:'A'.repeat(32),operation,readStatus:()=>({}),readStaff:()=>({}),maxAuthFailures:1}));
 const server=makePortal({adminSecret:'A'.repeat(32),operation,readStatus:()=>({}),readStaff:()=>({})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/',{headers:{Authorization:'Bearer '+'A'.repeat(32)}});
 assert.equal(r.status,200);
 assert.equal(r.headers.get('x-frame-options'),'DENY');
 assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.match(r.headers.get('permissions-policy'),/camera=\(\)/);
});
