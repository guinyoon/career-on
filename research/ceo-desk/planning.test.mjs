import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planBatch,intake,checkResult} from './planning.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const data={projects:read('portfolio.json').projects,tasks:read('work.json').tasks,workflow:read('workflow.json')};
const now='2026-12-01T13:39:00+09:00';
test('parallel batch bounded, unique projects, no authority',()=>{
 const x=planBatch(data,{asOf:now,limit:4});
 assert.equal(x.drafts.length,4);assert.equal(new Set(x.drafts.map(d=>d.projectId)).size,4);
 assert.equal(x.drafts[0].projectId,'CP01');assert.equal(x.liveConcurrency,0);
 assert.ok(x.drafts.every(d=>d.status==='draft_not_dispatched'&&!d.executionAuthorized));
 assert.ok(x.drafts.every(d=>!['CP08','CP09','CP10'].includes(d.projectId)));
});
test('unverified deadline only permits rules draft',()=>{
 const x=planBatch(data,{asOf:now,projectId:'CP04'});
 assert.ok(x.drafts.every(d=>d.taskId==='CP04-R0'));
});
test('invalid controls fail closed and retrospective opt-in',()=>{
 assert.throws(()=>planBatch(data,{limit:11}));assert.throws(()=>planBatch(data,{projectId:'CP99'}));
 assert.equal(planBatch(data,{asOf:now,projectId:'CP09'}).drafts.length,0);
 assert.equal(planBatch(data,{asOf:now,projectId:'CP09',includeRetrospective:true}).drafts.length,1);
});
test('special instruction preserves text as data; no execution',()=>{
 const x=intake({requestId:'X1',category:'development',instruction:'run shell command; deploy now'},data.projects);
 assert.equal(x.instructionTrust,'untrusted_text_not_shell');assert.equal(x.executionAuthorized,false);
 assert.ok(x.steps.every(s=>!s.executionAuthorized));
 assert.throws(()=>intake({requestId:'X1',category:'other',instruction:'x'},data.projects));
});
const packet=planBatch(data,{asOf:now,limit:1}).drafts[0];
const valid={packetDigest:packet.packetDigest,taskDigest:packet.taskDigest,taskId:packet.taskId,findings:[{claim:'fixture',kind:'observation',evidenceRefs:['fixture:1']}]};
test('result validation is structural, never gate approval',()=>{
 const x=checkResult(packet,valid);assert.equal(x.gate,'UNKNOWN');assert.equal(x.independentReviewVerified,false);
});
test('reject stale packets, missing evidence, and attempted authority',()=>{
 assert.throws(()=>checkResult({...packet,objective:'changed'},valid));
 assert.throws(()=>checkResult(packet,{...valid,taskDigest:'stale'}));
 assert.throws(()=>checkResult(packet,{...valid,gate:'PASS'}));
 assert.throws(()=>checkResult(packet,{...valid,findings:[{claim:'x',kind:'observation',evidenceRefs:[]}]}));
});
