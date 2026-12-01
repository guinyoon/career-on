import test from 'node:test';
import assert from 'node:assert/strict';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';

const success=()=>({queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false});

test('V1 reviewer console routes expose separate read, review and final approval authority',async t=>{
 const admin='A'.repeat(32),reviewer='R'.repeat(43),approver='P'.repeat(43),worker='W'.repeat(43);
 const handoffId='GHT-11111111-1111-4111-8111-111111111111';
 const server=makePortal({
  adminSecret:admin,operation:new ManualOperation({run:success}),readStatus:()=>({}),readStaff:()=>({}),
  aiRequest:(token,action,args)=>{
   assert.equal(token,admin);
   if(action==='listHandoffs')return {handoffs:[{id:handoffId,status:'submitted_for_review'}]};
   if(action==='inspectHandoff')return {id:args.handoffId,status:'submitted_for_review'};
   if(action==='handoffAudit')return {history:[]};
   if(action==='reviewHandoff'||action==='approveHandoff')throw Object.assign(Error('separate authority required'),{status:403});
   throw Object.assign(Error('unsupported'),{status:404});
  },
  reviewerRequest:(token,action,args)=>{
   if(token===reviewer){
    if(action==='listHandoffs')return {handoffs:[{id:handoffId,status:'submitted_for_review'}]};
    if(action==='inspectHandoff')return {id:args.handoffId,status:'submitted_for_review',canReview:true,canApprove:false};
    if(action==='handoffAudit')return {history:[]};
    if(action==='reviewHandoff')return {id:args.handoffId,status:'accepted',independentReviewer:true,taskCompleted:false,executionAuthorized:false};
    if(action==='approveHandoff')throw Object.assign(Error('independent approver required'),{status:403});
   }
   if(token===approver){
    if(action==='listHandoffs')return {handoffs:[{id:handoffId,status:'accepted'}]};
    if(action==='inspectHandoff')return {id:args.handoffId,status:'accepted',canReview:false,canApprove:true};
    if(action==='handoffAudit')return {history:[]};
    if(action==='reviewHandoff')throw Object.assign(Error('independent reviewer required'),{status:403});
    if(action==='approveHandoff')return {id:args.handoffId,approved:true,executionAuthorized:false};
   }
   throw Object.assign(Error('reviewer authentication required'),{status:401});
  }
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(route,credential)=>fetch(origin+route,{headers:credential?{Authorization:'Bearer '+credential}:{}});
 const post=(route,credential,body,source=origin)=>fetch(origin+route,{method:'POST',headers:{Authorization:'Bearer '+credential,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 for(const route of ['/reviewer','/reviewer.js','/reviewer.css']){
  const response=await get(route);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 }
 assert.match(await (await get('/reviewer')).text(),/독립 검수 · 최종 승인/);
 assert.equal((await get('/api/gpt-handoffs')).status,403);
 assert.equal((await get('/api/gpt-handoffs',worker)).status,403);
 assert.deepEqual(await (await get('/api/gpt-handoffs',reviewer)).json(),{handoffs:[{id:handoffId,status:'submitted_for_review'}]});
 assert.equal((await get('/api/gpt-handoffs/'+handoffId,reviewer)).status,200);
 assert.equal((await get('/api/gpt-handoffs/'+handoffId+'/audit',reviewer)).status,200);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/review',reviewer,{decision:'accept',note:'근거와 결과를 확인했습니다.'},'http://example.invalid')).status,403);
 const reviewed=await post('/api/gpt-handoffs/'+handoffId+'/review',reviewer,{decision:'accept',note:'근거와 결과를 확인했습니다.'});
 assert.equal(reviewed.status,200);assert.equal((await reviewed.json()).independentReviewer,true);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/approve',reviewer,{note:'검수자 자기 승인'})).status,403);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/review',approver,{decision:'accept',note:'승인자 자기 검수'})).status,403);
 const approved=await post('/api/gpt-handoffs/'+handoffId+'/approve',approver,{note:'독립 검수 이후 최종 승인'});
 assert.equal(approved.status,200);assert.equal((await approved.json()).approved,true);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/review',admin,{decision:'accept',note:'창립자 자기 검수'})).status,403);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/approve',admin,{note:'창립자 자기 승인'})).status,403);
 assert.equal((await post('/api/gpt-handoffs/'+handoffId+'/result',reviewer,{responseText:'not allowed',requestKey:'result-1'})).status,403);
 assert.equal((await get('/api/gpt-handoffs',admin)).status,200);
});
