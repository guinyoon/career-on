// Routing preference, not execution authority. Quota unknown is not permission.
export const GPT_FIRST_POLICY=Object.freeze({primary:'gpt',development:'codex',offlineAuxiliary:'qwen',optionalReview:Object.freeze(['claude','gemini']),additionalSpendKrw:0,paidFallback:false,automaticPurchase:false});
export function routeModel({kind,remainingIncluded,isolatedCredentials=false,independentApproval=false,billingVerified=false}={}){
 const provider=kind==='development'?'codex':'gpt';
 if(!['development','planning','research','review','writing','management'].includes(kind))return {provider:null,status:'blocked_unknown_work',executionAuthorized:false};
 const status=remainingIncluded===0?'waiting_quota':!Number.isSafeInteger(remainingIncluded)||remainingIncluded<0?'waiting_usage_verification':!isolatedCredentials||!independentApproval||!billingVerified?'waiting_readiness':'ready_for_separate_execution_review';
 return {provider,status,executionAuthorized:false,additionalSpendKrw:0,paidFallback:false};
}
