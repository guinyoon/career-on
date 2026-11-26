import test from 'node:test';import assert from 'node:assert/strict';import {codexUsageGate,codexPilotReadiness} from '../src/codex-pilot-readiness.mjs';
const now=1795677475810;
const usage=()=>({observedAt:now,usageKnown:true,ordinaryUsageAllowed:true,zeroCreditVerified:true,exhausted:false,additionalSpendAuthorizedKrw:0,executionAuthorized:false,modelCalled:false,windows:[{usedPercent:0,windowDurationMins:300,resetsAt:1795695475},{usedPercent:7,windowDurationMins:10080,resetsAt:1796173651}]});
test('fresh observed included usage eligible for review, never authorizes inference',()=>{
 const r=codexUsageGate(usage(),now);assert.equal(r.eligibleForReview,true);assert.equal(r.executionAuthorized,false);
 for(const u of [{...usage(),observedAt:now-31000},{...usage(),zeroCreditVerified:false},{...usage(),ordinaryUsageAllowed:null},{...usage(),windows:[]},{...usage(),exhausted:true},{...usage(),windows:[{...usage().windows[0],usedPercent:100},usage().windows[1]]}])assert.equal(codexUsageGate(u,now).eligibleForReview,false);
});
test('successful login/usage cannot substitute for sandbox and independent review',()=>{
 const r=codexPilotReadiness({usage:usage(),profileVerified:true,autoRechargeOff:true,now});assert.deepEqual(r.blockers,['sandbox_unverified','independent_review_required']);assert.equal(r.modelCalled,false);
 const candidate=codexPilotReadiness({usage:usage(),profileVerified:true,autoRechargeOff:true,independentReview:true,sandboxProbe:{allowedRead:true,deniedRead:true,deniedWrite:true,networkDenied:true},now});assert.equal(candidate.eligibleForSeparateExecutionReview,true);assert.equal(candidate.executionAuthorized,false);
});
