import test from 'node:test';
import assert from 'node:assert/strict';
import {AdaptiveDesk,deriveWork,evaluateLocal} from './adaptive-desk-v4.mjs';
const snapshot={scope:'isolated_research_endurance_test',jobs:[
 {state:'result_received',kind:'official_source_capture',url:'https://example.org/notice',title:'Contest',contentDigest:'a'.repeat(64)},
 {state:'result_received',kind:'quality_audit',checks:{deadlineUnverified:['CP04'],blockedTasks:['CP04-R0']}},
 {state:'result_received',kind:'schedule',calendarEvents:[{id:'CP04',date:'2026-12-06',startsAt:null,precision:'date',verifiedStoredDeadline:false,state:'verify_deadline'}]},
 {state:'failed',kind:'opportunity_discovery',key:'candidate:sample',error:'official source redirect rejected'},
 {state:'result_received',kind:'project_evidence_audit',key:'audit:CP06',needsModelResearch:true}
]};
test('evidence-specific followups are stable and idempotent across identical observations',()=>{
 const desk=new AdaptiveDesk(':memory:');try{const a=desk.ingest(snapshot);assert.equal(a.added,7);assert.equal(desk.ingest({...snapshot,updatedAt:'new'}).added,0);assert.equal(desk.ingest({...snapshot,jobs:[...snapshot.jobs,snapshot.jobs[0]]}).added,0);const changed=structuredClone(snapshot);changed.jobs[0].contentDigest='b'.repeat(64);assert.equal(desk.ingest(changed).added,2);}finally{desk.close()}
});
test('local checks unlock dependencies but do not approve GPT or external actions',()=>{
 const desk=new AdaptiveDesk(':memory:');try{desk.ingest(snapshot);assert.equal(desk.summary().waitingModelReady,3);const checked=desk.runLocal();assert.equal(checked.length,3);assert.equal(desk.summary().waitingModelReady,4);assert.equal(desk.summary().states.local_checked,3);assert.equal(desk.summary().modelConnected,false);assert.equal(desk.runLocal().length,0);assert.throws(()=>desk.runLocal(11));}finally{desk.close()}
});
test('calendar date-only precision and explicit redirect rejection',()=>{
 const jobs=deriveWork(snapshot),cal=jobs.find(j=>j.kind==='audit_calendar_event'),err=jobs.find(j=>j.kind==='diagnose_capture_failure');
 assert.equal(evaluateLocal(cal).outcome,'consistent_snapshot');assert.equal(evaluateLocal({...cal,evidence:{...cal.evidence,startsAt:'2026-12-06T23:59:00+09:00'}}).outcome,'needs_correction');assert.equal(evaluateLocal(err).retryAutomatically,false);
});

test('actual chat result intake binds job, preserves unverified gate and creates a distinct followup',()=>{
 const desk=new AdaptiveDesk(':memory:');try{
  desk.ingest(snapshot);const j=desk.list().find(x=>x.kind==='verify_deadline');
  const input={jobId:j.id,actor:'current_chatgpt_manual',findings:[{kind:'observation',access:'official_search_index',url:'https://example.org/notice',claim:'A date is stated in the official search index.'}],followup:'Inspect the complete official notice and attachments'};
  assert.throws(()=>desk.receiveManual(j.id,{...input,jobId:'wrong'}));
  assert.throws(()=>desk.receiveManual(j.id,{...input,findings:[{...input.findings[0],access:'unavailable'}]}));
  const r=desk.receiveManual(j.id,input);assert.equal(r.gate,'UNKNOWN');assert.equal(r.independentReview,false);
  assert.equal(desk.list().find(x=>x.id===r.nextId).dependenciesReady,true);
  assert.equal(desk.receiveManual(j.id,input).replayed,true);
  assert.throws(()=>desk.receiveManual(j.id,{...input,followup:'changed'}));
  assert.equal(desk.summary().states.manual_result_received,1);
 }finally{desk.close()}
});

test('refinement ends on repeated findings, repeated questions and maximum depth',()=>{
 const build=()=>{const desk=new AdaptiveDesk(':memory:');desk.ingest(snapshot);return desk};
 const answer=(j,n,followup='question '+n)=>({jobId:j.id,actor:'current_chatgpt_manual',findings:[{kind:'observation',access:'official_search_index',url:'https://example.org/notice',claim:'Evidence '+n}],followup});
 let desk=build();try{
  let j=desk.list().find(x=>x.kind==='verify_deadline');
  let r=desk.receiveManual(j.id,answer(j,1));j=desk.list().find(x=>x.id===r.nextId);
  r=desk.receiveManual(j.id,answer(j,1,'different question'));assert.equal(r.nextId,null);assert.equal(r.refinement.reason,'no_new_findings');
 }finally{desk.close()}
 desk=build();try{
  let j=desk.list().find(x=>x.kind==='verify_deadline');let r=desk.receiveManual(j.id,answer(j,1));j=desk.list().find(x=>x.id===r.nextId);
  r=desk.receiveManual(j.id,answer(j,2,' QUESTION 1 '));assert.equal(r.refinement.reason,'repeated_question');
 }finally{desk.close()}
 desk=build();try{
  let j=desk.list().find(x=>x.kind==='verify_deadline'),r;
  for(let i=0;i<4;i++){r=desk.receiveManual(j.id,answer(j,i));if(i<3)j=desk.list().find(x=>x.id===r.nextId);}
  assert.equal(r.nextId,null);assert.equal(r.refinement.reason,'refinement_limit');
 }finally{desk.close()}
});
test('malformed date and rejected source do not unlock dependent research; encoding corruption rejected',()=>{
 const desk=new AdaptiveDesk(':memory:');try{
  desk.ingest({...snapshot,jobs:[{state:'result_received',kind:'official_source_capture',url:'http://example.org/notice',title:'Bad URL',contentDigest:'a'.repeat(64)}]});
  desk.runLocal();assert.equal(desk.summary().waitingModelReady,0);
  const cal=deriveWork(snapshot).find(j=>j.kind==='audit_calendar_event');
  assert.equal(evaluateLocal({...cal,evidence:{...cal.evidence,date:'2026-02-31'}}).outcome,'needs_correction');
  desk.ingest(snapshot);const j=desk.list().find(x=>x.kind==='verify_deadline');
  assert.throws(()=>desk.receiveManual(j.id,{jobId:j.id,actor:'current_chatgpt_manual',findings:[{kind:'unknown',access:'unavailable',url:'https://example.org',claim:'??? ???'}],followup:null}),/encoding/);
  const r=desk.receiveManual(j.id,{jobId:j.id,actor:'current_chatgpt_manual',findings:[{kind:'unknown',access:'unavailable',url:'https://example.org',claim:'No source available'}],followup:null});
  assert.equal(r.nextId,null);assert.equal(r.refinement.reason,'no_followup_requested');
 }finally{desk.close()}
});
