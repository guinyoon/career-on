// Routing preference only. A fresh model session is not an independent human release.
export const GPT_FIRST_POLICY=Object.freeze({primary:'gpt',subscriptionMode:'chatgpt_manual',directApiProvider:'openai_api',directApiEnabled:false,providerSelectionPerEmployee:true,development:'codex',offlineAuxiliary:'qwen',optionalReview:Object.freeze(['gpt','codex']),separateReviewSession:true,independentHumanReleaseRequired:true,additionalSpendKrw:0,paidFallback:false,automaticPurchase:false});
const kinds=Object.freeze(['development','planning','research','review','writing','management']);
export function reviewRoute({producer,producerSession,reviewerSession}={}){
 if(!['gpt','codex'].includes(producer)||typeof producerSession!=='string'||!producerSession.trim()||producerSession.length>160)return {status:'invalid_producer',executionAuthorized:false};
 const provider=producer==='codex'?'gpt':'codex';
 if(typeof reviewerSession!=='string'||!reviewerSession.trim()||reviewerSession.length>160||reviewerSession===producerSession)return {provider,status:'separate_review_session_required',executionAuthorized:false};
 return {provider,status:'cross_review_candidate',producerSession,reviewerSession,independentHumanReview:false,executionAuthorized:false};
}
export function routeModel({kind,remainingIncluded,isolatedCredentials=false,independentApproval=false,billingVerified=false}={}){
 const provider=kind==='development'?'codex':'gpt';
 if(!kinds.includes(kind))return {provider:null,status:'blocked_unknown_work',executionAuthorized:false};
 const status=remainingIncluded===0?'waiting_quota':!Number.isSafeInteger(remainingIncluded)||remainingIncluded<0?'waiting_usage_verification':!isolatedCredentials||!independentApproval||!billingVerified?'waiting_readiness':'ready_for_separate_execution_review';
 return {provider,status,executionAuthorized:false,additionalSpendKrw:0,paidFallback:false};
}
