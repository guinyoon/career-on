import test from 'node:test';import assert from 'node:assert/strict';import {codexUsageGate,codexPilotReadiness,FIRST_CALL_UNRESOLVED_GATES} from '../src/codex-pilot-readiness.mjs';
const now=1795677475810;
const usage=()=>({observedAt:now,usageKnown:true,ordinaryUsageAllowed:true,zeroCreditVerified:true,exhausted:false,additionalSpendAuthorizedKrw:0,executionAuthorized:false,modelCalled:false,windows:[{usedPercent:0,windowDurationMins:300,resetsAt:1795695475},{usedPercent:7,windowDurationMins:10080,resetsAt:1796173651}]});
test('fresh observed included usage eligible for review, never authorizes inference',()=>{
 const r=codexUsageGate(usage(),now);assert.equal(r.eligibleForReview,true);assert.equal(r.executionAuthorized,false);
 for(const u of [{...usage(),observedAt:now-31000},{...usage(),zeroCreditVerified:false},{...usage(),ordinaryUsageAllowed:null},{...usage(),windows:[]},{...usage(),exhausted:true},{...usage(),windows:[{...usage().windows[0],usedPercent:100},usage().windows[1]]}])assert.equal(codexUsageGate(u,now).eligibleForReview,false);
});
test('successful login/usage cannot substitute for sandbox and independent review',()=>{
 const r=codexPilotReadiness({usage:usage(),profileVerified:true,autoRechargeOff:true,now});assert.deepEqual(r.blockers,['sandbox_unverified','independent_review_required',...FIRST_CALL_UNRESOLVED_GATES]);assert.equal(r.modelCalled,false);
 const candidate=codexPilotReadiness({usage:usage(),profileVerified:true,autoRechargeOff:true,independentReview:true,sandboxProbe:{allowedRead:true,deniedRead:true,deniedWrite:true,networkDenied:true},now});assert.equal(candidate.eligibleForSeparateExecutionReview,false);assert.equal(candidate.executionAuthorized,false);
});

test('account observation and caller assertions cannot lift the outstanding first-call audit',()=>{
 const r=codexPilotReadiness({usage:usage(),profileVerified:true,autoRechargeOff:true,independentReview:true,
 sandboxProbe:{allowedRead:true,deniedRead:true,deniedWrite:true,networkDenied:true},
 accountObservation:{accountLoginVerified:true,usageEligible:true,distinctRelayUID:true,sniMismatchDenied:true,allowedTlsVerified:true,noGo:true},
 unresolvedGates:[],noGo:false,now});
 assert.deepEqual(r.blockers,[...FIRST_CALL_UNRESOLVED_GATES]);
 assert.equal(r.noGo,true);assert.equal(r.eligibleForSeparateExecutionReview,false);
 assert.equal(r.executionAuthorized,false);assert.equal(r.modelCalled,false);
 assert.equal(r.additionalSpendAuthorizedKrw,0);
});
