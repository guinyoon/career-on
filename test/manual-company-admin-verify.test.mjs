import test from 'node:test';
import assert from 'node:assert/strict';
import {makePortal} from '../src/manual-company-portal.mjs';

test('founder admin credential verification and training transport do not heartbeat or start a manual company cycle',async t=>{
 const adminSecret='A'.repeat(32);let heartbeats=0;const calls=[];
 const operation={heartbeat(){heartbeats++;},status(){return {state:'stopped',busy:false};}};
 const server=makePortal({
  adminSecret,operation,readStatus:()=>({}),readStaff:()=>({}),
  trainingRequest:(token,action,args)=>{calls.push({token,action,args});return {action,ok:true};}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const verify=await fetch(origin+'/api/portal/admin/verify',{headers:{Authorization:'Bearer '+adminSecret}});
 assert.equal(verify.status,200);assert.deepEqual(await verify.json(),{authorized:true,heartbeatTriggered:false});assert.equal(heartbeats,0);
 const denied=await fetch(origin+'/api/portal/admin/verify',{headers:{Authorization:'Bearer '+'B'.repeat(32)}});
 assert.equal(denied.status,403);assert.equal(heartbeats,0);
 const unauthenticated=await fetch(origin+'/api/portal/training/candidates');
 assert.equal(unauthenticated.status,403);assert.equal(heartbeats,0);assert.equal(calls.length,0);
 const candidates=await fetch(origin+'/api/portal/training/candidates',{headers:{Authorization:'Bearer '+adminSecret}});
 assert.equal(candidates.status,200);assert.deepEqual(await candidates.json(),{action:'candidates',ok:true});assert.equal(heartbeats,0);
 const badOrigin=await fetch(origin+'/api/portal/training/prepare',{method:'POST',headers:{Authorization:'Bearer '+adminSecret,Origin:'http://evil.invalid','Content-Type':'application/json'},body:'{}'});
 assert.equal(badOrigin.status,403);assert.equal(heartbeats,0);
 const prepare=await fetch(origin+'/api/portal/training/prepare',{method:'POST',headers:{Authorization:'Bearer '+adminSecret,Origin:origin,'Content-Type':'application/json'},body:'{}'});
 assert.equal(prepare.status,200);assert.deepEqual(await prepare.json(),{action:'prepare',ok:true});assert.equal(heartbeats,0);
 assert.equal(calls.length,2);assert.equal(calls[1].action,'prepare');assert.deepEqual(calls[1].args.input,{});
 const admin=await fetch(origin+'/api/portal/admin',{headers:{Authorization:'Bearer '+adminSecret}});
 assert.equal(admin.status,200);assert.equal(heartbeats,1);
});
