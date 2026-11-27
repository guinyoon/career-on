import test from 'node:test';import assert from 'node:assert/strict';import {GPT_FIRST_POLICY,routeModel,reviewRoute} from '../src/model-routing.mjs';
test('GPT/Codex cross review needs separate sessions and never constitutes human release',()=>{
 assert.deepEqual(GPT_FIRST_POLICY.optionalReview,['gpt','codex']);
 assert.equal(reviewRoute({producer:'codex',producerSession:'a',reviewerSession:'a'}).status,'separate_review_session_required');
 const r=reviewRoute({producer:'codex',producerSession:'a',reviewerSession:'b'});assert.equal(r.provider,'gpt');assert.equal(r.independentHumanReview,false);assert.equal(r.executionAuthorized,false);
 assert.equal(reviewRoute({producer:'gpt',producerSession:'a',reviewerSession:'b'}).provider,'codex');
 assert.equal(reviewRoute({producer:'claude',producerSession:'a',reviewerSession:'b'}).status,'invalid_producer');
 assert.equal(routeModel({kind:'development',remainingIncluded:0}).status,'waiting_quota');
});
