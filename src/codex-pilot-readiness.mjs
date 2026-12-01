// Point-in-time observation is not a reservation; never convert percentages into token counts.
export function codexUsageGate(u,now=Date.now()){
 const blockers=[];
 const time=Number.isSafeInteger(now)&&Number.isSafeInteger(u?.observedAt)&&u.observedAt<=now&&now-u.observedAt<=30000;
 if(!time)blockers.push('usage_stale');
 if(u?.usageKnown!==true||!Array.isArray(u.windows)||u.windows.length!==2||!u.windows.every(w=>w!=null&&Number.isFinite(w.usedPercent)&&w.usedPercent>=0&&w.usedPercent<=100&&Number.isSafeInteger(w.windowDurationMins)&&Number.isSafeInteger(w.resetsAt)&&w.resetsAt*1000>now)||new Set(u.windows.map(w=>w.windowDurationMins)).size!==2||!u.windows.some(w=>w.windowDurationMins===300)||!u.windows.some(w=>w.windowDurationMins===10080))blockers.push('usage_unknown');
 if(u?.ordinaryUsageAllowed!==true||u?.exhausted!==false||(Array.isArray(u?.windows)&&u.windows.some(w=>w?.usedPercent>=100)))blockers.push('quota_unavailable');
 if(u?.zeroCreditVerified!==true||u?.additionalSpendAuthorizedKrw!==0)blockers.push('billing_unverified');
 if(u?.modelCalled!==false||u?.executionAuthorized!==false)blockers.push('invalid_observation');
 return {eligibleForReview:blockers.length===0,blockers,executionAuthorized:false};
}
// Current first-call audit is FAIL. These are unresolved implementation/verification
// gates, not caller-supplied booleans. A later independently reviewed change is
// required to replace them with authenticated, artifact-bound evidence.
export const FIRST_CALL_UNRESOLVED_GATES=Object.freeze([
 'relay_filesystem_isolation_unverified',
 'windows_interop_denial_unverified',
 'provider_http_route_unverified',
 'effective_model_tool_inventory_unverified',
 'host_injected_tool_surface_unbounded',
 'integrated_failure_cleanup_unverified',
 'production_egress_enforcement_unverified',
 'provider_billing_enforcement_unverified',
 'signed_reviewer_attestation_unverified',
 'installed_release_independent_integrity_unverified'
]);
export function codexPilotReadiness({usage,profileVerified=false,sandboxProbe=null,independentReview=false,autoRechargeOff=false,now=Date.now()}={}){
 const blockers=[...codexUsageGate(usage,now).blockers];
 if(profileVerified!==true)blockers.push('profile_unverified');
 if(autoRechargeOff!==true)blockers.push('auto_recharge_unverified');
 if(sandboxProbe?.allowedRead!==true||sandboxProbe?.deniedRead!==true||sandboxProbe?.deniedWrite!==true||sandboxProbe?.networkDenied!==true)blockers.push('sandbox_unverified');
 if(independentReview!==true)blockers.push('independent_review_required');
 blockers.push(...FIRST_CALL_UNRESOLVED_GATES);
 return {eligibleForSeparateExecutionReview:false,noGo:true,blockers,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
}
