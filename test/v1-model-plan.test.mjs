import test from 'node:test';
import assert from 'node:assert/strict';
import {planV1ModelWork,v1ProviderPlan} from '../src/v1-model-plan.mjs';
test('model-neutral planning preserves GPT/Codex preference, allows optional Claude review and never authorizes a fallback',()=>{
 const input={kind:'development',taskId:'TASK-1',taskVersion:1};
 assert.equal(planV1ModelWork(input).producer,'codex');
 assert.equal(planV1ModelWork(input).reviewer,'gpt');
 assert.equal(planV1ModelWork({...input,kind:'planning'}).producer,'gpt');
 const claude=planV1ModelWork({...input,preferredReview:'claude',producerSession:'a',reviewerSession:'b'});
 assert.equal(claude.reviewStatus,'claude_readiness_required');
 assert.equal(claude.reviewerContract,'contract_ready');
 assert.equal(claude.executionAuthorized,false);assert.equal(claude.providerConnected,false);assert.equal(claude.automaticFallback,false);
 assert.equal(planV1ModelWork({...input,producerSession:'same',reviewerSession:'same'}).reviewStatus,'separate_sessions_required');
 for(const change of [{preferredReview:'codex'},{preferredReview:'qwen'},{preferredReview:'other'},{taskVersion:0},{taskId:'../file'}])assert.throws(()=>planV1ModelWork({...input,...change}));
 assert.equal(v1ProviderPlan().accountConnectionAuthorized,false);
});

