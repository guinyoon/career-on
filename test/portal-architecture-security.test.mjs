import test from 'node:test';
import assert from 'node:assert/strict';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';

test('architecture maps and architecture documents require founder authentication',async t=>{
 const admin='A'.repeat(32),worker='B'.repeat(43);
 let technicalReads=0;
 const operation=new ManualOperation({run:()=>({at:Date.now(),queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false})});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({}),readTechnicalStatus:()=>{technicalReads++;return {modelCalled:false,productionAuthorized:false};}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(origin+path,{headers:token?{Authorization:'Bearer '+token}:{}});
 for(const path of ['/api/portal/architecture','/api/portal/architecture/architecture']){
  assert.equal((await get(path)).status,403,path+' anonymous');
  assert.equal((await get(path,worker)).status,403,path+' employee');
 }
 assert.equal(technicalReads,0);
 const response=await get('/api/portal/architecture',admin);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');
 const payload=await response.json();
 assert.ok(payload.blueprints.views.some(v=>v.id==='overview'));
 assert.equal(technicalReads,1);
 const doc=await get('/api/portal/architecture/architecture',admin);
 assert.equal(doc.status,200);
 assert.equal((await doc.json()).id,'architecture');
});
