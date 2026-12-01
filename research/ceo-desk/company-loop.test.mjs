import test from 'node:test';
import assert from 'node:assert/strict';
import {CompanyLoop} from './company-loop.mjs';
import {researchJobs} from './company-loop-jobs.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f){for(let n=0;n<200;n++){if(f())return;await pause(5)}throw Error('timed out')}
const make=(n,run,group=i=>'g'+i)=>Array.from({length:n},(_,i)=>({key:'j'+i,kind:'fixture',group:group(i),cooldown:60000,run}));
test('stopped by default; starts exactly ten and drains remaining work',async t=>{
 const releases=[];let calls=0;
 const loop=new CompanyLoop({path:':memory:',buildJobs:()=>make(15,()=>new Promise(r=>{calls++;releases.push(r)}))});t.after(()=>loop.close());
 loop.tick();assert.equal(calls,0);assert.equal(loop.status().state,'stopped');
 loop.start();await until(()=>calls===10);assert.equal(loop.status().active,10);assert.equal(loop.status().peak,10);
 loop.start();assert.equal(calls,10);
 releases.splice(0).forEach(r=>r({ok:true}));await until(()=>calls===15);
 assert.equal(loop.status().active,5);releases.splice(0).forEach(r=>r({ok:true}));await until(()=>loop.status().active===0);
 assert.equal(loop.status().totals.find(x=>x.state==='result_received').n,15);loop.stop();assert.equal(loop.status().state,'stopped');
});
test('stop aborts active jobs and fences late result; resume waits for drain',async t=>{
 let release,signal;const loop=new CompanyLoop({path:':memory:',buildJobs:()=>make(1,s=>{signal=s;return new Promise(r=>release=r)})});t.after(()=>loop.close());
 loop.start();await until(()=>!!release);loop.stop();assert.equal(signal.aborted,true);assert.equal(loop.status().state,'stopping');assert.throws(()=>loop.start());release({late:true});
 await until(()=>loop.status().state==='stopped');assert.equal(loop.status().totals.find(x=>x.state==='discarded').n,1);assert.ok(!loop.status().totals.some(x=>x.state==='result_received'));loop.start();await pause(30);assert.equal(loop.status().active,0);loop.stop();
});
test('conflicting groups serialize and completed jobs respect cooldown',async t=>{
 const releases=[];const loop=new CompanyLoop({path:':memory:',buildJobs:()=>make(3,()=>new Promise(r=>releases.push(r)),()=> 'same')});t.after(()=>loop.close());loop.start();await until(()=>releases.length===1);assert.equal(loop.status().active,1);releases.shift()({ok:true});await until(()=>releases.length===1);releases.shift()({ok:true});await until(()=>releases.length===1);releases.shift()({ok:true});await until(()=>loop.status().active===0);assert.equal(loop.status().peak,1);loop.tick();assert.equal(loop.status().active,0);loop.stop();
});
test('failed task is recorded and other tasks still finish',async t=>{
 const loop=new CompanyLoop({path:':memory:',buildJobs:()=>[{key:'bad',kind:'fixture',group:'a',cooldown:60000,run:async()=>{throw Error('failure')}},{key:'ok',kind:'fixture',group:'b',cooldown:60000,run:async()=>({ok:true})}]});t.after(()=>loop.close());loop.start();await until(()=>loop.status().totals.length===2&&loop.status().active===0);assert.equal(loop.status().totals.find(x=>x.state==='failed').n,1);assert.equal(loop.status().totals.find(x=>x.state==='result_received').n,1);loop.stop();
});
test('limit over ten rejected and schedule never fabricates date-only time',async()=>{
 assert.throws(()=>new CompanyLoop({path:':memory:',buildJobs:()=>[],limit:11}));const jobs=researchJobs(Date.parse('2026-12-01T05:40:00Z'));const result=await jobs.find(j=>j.key==='calendar').run();assert.equal(result.events.find(x=>x.id==='CP02').startsAt,null);assert.equal(result.events.find(x=>x.id==='CP01').startsAt,'2026-12-01T18:00:00+09:00');assert.equal(result.events.find(x=>x.id==='CP04').verifiedStoredDeadline,false);assert.equal(result.externalCalendarChanged,false);
});

test('idle scheduler sleeps until the earliest cooldown instead of polling each second',async t=>{
 let now=1000000,calls=0;
 const loop=new CompanyLoop({path:':memory:',clock:()=>now,buildJobs:()=>[
  {key:'long',kind:'fixture',group:'long',cooldown:60000,run:async()=>{calls++;return {ok:true}}},
  {key:'short',kind:'fixture',group:'short',cooldown:15000,run:async()=>{calls++;return {ok:true}}}
 ]});
 t.after(()=>loop.close());
 loop.start();
 await until(()=>calls===2&&loop.status().active===0&&loop.status().scheduledDelayMs!==0);
 assert.equal(loop.status().scheduledDelayMs,15000);
 assert.equal(loop.status().nextTickAt,now+15000);
 loop.stop();
 assert.equal(loop.status().scheduledDelayMs,null);
 assert.equal(loop.status().nextTickAt,null);
});

test('stop aborts an in-flight official capture through the source transport',async t=>{
 let observed=null;
 const capture=async(_id,_url,{signal})=>new Promise((_resolve,reject)=>{
  observed=signal;signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
 });
 const job=researchJobs(Date.parse('2026-12-01T06:00:00Z'),{capture}).find(x=>x.key==='official:mpb-budget-ideas-2026');
 const loop=new CompanyLoop({path:':memory:',buildJobs:()=>[job],limit:1});t.after(()=>loop.close());
 loop.start();await until(()=>observed!==null);loop.stop();
 await until(()=>loop.status().state==='stopped');
 assert.equal(observed.aborted,true);
 assert.equal(loop.status().totals.find(x=>x.state==='discarded').n,1);
});
