import test from 'node:test';import assert from 'node:assert/strict';import {summarizeUsage} from '../src/codex-usage.mjs';
test('usage projection excludes identifiers and never authorizes execution',()=>{
 const r=summarizeUsage({accountId:'private',ordinaryUsageAllowed:true,rateLimits:{primary:{usedPercent:12,windowDurationMins:300,resetsAt:123},credits:{hasCredits:false,unlimited:false,balance:'0'}}});
 assert.equal(r.usageKnown,true);assert.equal(r.zeroCreditVerified,true);assert.equal(r.exhausted,false);assert.equal(r.accountId,undefined);assert.equal(r.executionAuthorized,false);
});
test('usage unavailable or exhausted is never treated as a usable allowance',()=>{
 assert.equal(summarizeUsage({}).usageKnown,false);
 assert.equal(summarizeUsage({ordinaryUsageAllowed:false}).exhausted,true);
 assert.equal(summarizeUsage({rateLimits:{primary:{usedPercent:100,windowDurationMins:300}}}).exhausted,true);
 assert.equal(summarizeUsage({rateLimits:{credits:{hasCredits:true,unlimited:false,balance:'5'}}}).zeroCreditVerified,false);
});
