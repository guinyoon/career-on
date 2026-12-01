import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateCodexResearchReadiness} from '../src/codex-research-preflight.mjs';

const now=Date.now();
const evidence=()=>({
 account:{profilePrepared:true,chatgptLogin:true},
 usage:{observedAt:now,usageKnown:true,windows:[{usedPercent:71,windowDurationMins:300,resetsAt:Math.floor(now/1000)+3600},{usedPercent:18,windowDurationMins:10080,resetsAt:Math.floor(now/1000)+604800}],ordinaryUsageAllowed:true,zeroCreditVerified:true,exhausted:false,additionalSpendAuthorizedKrw:0,executionAuthorized:false,modelCalled:false},
 network:{providerHttpsReachable:true,websocketReachable:true},
 egress:{directPublicDenied:true,unlistedDenied:true,ipDenied:true,apiDenied:true,authTls:true,chatgptTls:true},
 image:{offlineRuntimeVerified:true,version:'0.172.0',hostMountsConfigured:false}
});

test('restricted research readiness verifies subscription usage, relay, image and tool policy but never authorizes execution',()=>{
 const r=evaluateCodexResearchReadiness({...evidence(),now});
 assert.equal(r.status,'blocked');assert.equal(r.modelCalled,false);assert.equal(r.executionAuthorized,false);
 assert.deepEqual(r.blockers,['effective_runtime_tool_policy_unverified','independent_review_required','independent_release_integrity_required']);
 assert.equal(r.toolPolicy.shell,false);assert.equal(r.toolPolicy.webSearch,'live');assert.equal(r.parallelLimit,1);
});
test('review evidence cannot substitute for runtime tool attestation',()=>{
 const r=evaluateCodexResearchReadiness({...evidence(),now,independentReview:true,releaseIntegrity:true});
 assert.equal(r.status,'blocked');assert.equal(r.eligibleForIndependentReview,false);assert.equal(r.toolPolicy.runtimeVerified,false);
 assert.equal(r.executionAuthorized,false);assert.equal(r.additionalSpendAuthorizedKrw,0);
});
test('stale usage, untrusted network and changed image all block readiness',()=>{
 const stale=evidence();stale.usage.observedAt=now-60000;
 assert.ok(evaluateCodexResearchReadiness({...stale,now}).blockers.includes('usage_usage_stale'));
 const network=evidence();network.egress.apiDenied=false;
 assert.ok(evaluateCodexResearchReadiness({...network,now}).blockers.includes('egress_policy_unverified'));
 const image=evidence();image.image.version='0.171.0';
 assert.ok(evaluateCodexResearchReadiness({...image,now}).blockers.includes('pinned_container_runtime_unverified'));
});
