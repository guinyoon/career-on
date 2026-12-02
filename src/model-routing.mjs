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

// Rule-first AI decision routing (ADR-014, ARCHITECTURE §7, P4-A). Adapters are injected, so this
// module stays free of network code. Order: rule -> AI Hub (evaluated task kinds only) -> local model
// (only when injected) -> "판단 보류" (needs_review). A model result is used only after the caller's
// validate() accepts it; nothing is invented when every path is unavailable.
export const RULE_ONLY_WORK=Object.freeze(['collection','url_normalization','keyword_filter','duplicate_candidate','date_precision_comparison',
 'eligibility_rule_check','status_permission','sort_aggregate','schedule','notification_schedule','idempotency_audit','run_existing_tests',
 'quote_verification','usage_accounting','template_text','extension_routing',
 // research/ceo-desk/usage-routing.mjs local_engine kinds
 'quality_audit','official_source_capture','opportunity_discovery','project_evidence_audit','opportunity_intake','opportunity_deduplication',
 'deadline_comparison','opportunity_notification','proposal_decision','model_output_validation']);
export const AI_ASSIST_WORK=Object.freeze(['opportunity_extraction','extract_unstructured_requirements','synthesize_conflicting_sources','summary_polish']);
export const NEEDS_REVIEW_LABEL='판단 보류';
const UNDECIDED=Symbol.for('guinyoon.rule.undecided');
/** Rules return this when they cannot decide; any other return value is the decision. */
export const RULE_UNDECIDED=UNDECIDED;
const needsReview=(kind,reasons,modelCalls)=>({status:'needs_review',label:NEEDS_REVIEW_LABEL,kind,value:null,by:null,reasons,modelCalls});
export async function routeAiDecision({kind,input,rule,buildRequest,validate,aiHub=null,local=null,evaluationApproved=false}={}){
 const ruleOnly=RULE_ONLY_WORK.includes(kind);
 if(!ruleOnly&&!AI_ASSIST_WORK.includes(kind))return needsReview(kind,['unknown_work_kind'],0);
 if(typeof rule==='function'){
  const decided=rule(input);
  if(decided!==UNDECIDED&&decided!==undefined)return {status:'decided',kind,value:decided,by:'rule',reasons:[],modelCalls:0};
 }
 // Rule-only work never reaches a model, even when the rule cannot decide.
 if(ruleOnly)return needsReview(kind,['rule_undecided'],0);
 if(typeof buildRequest!=='function'||typeof validate!=='function')return needsReview(kind,['model_contract_missing'],0);
 const request=buildRequest(input);
 if(!request||request.refused)return needsReview(kind,[request?.refused??'request_not_built'],0);
 const reasons=[];let modelCalls=0;
 const check=content=>{try{const v=validate(content,input);return v===undefined?null:v;}catch{return null;}};
 const accept=content=>check(content)!==null;
 if(!evaluationApproved)reasons.push('ai_hub_evaluation_gate'); // REQ-AI-015
 else if(!aiHub)reasons.push('ai_hub_unconfigured');
 else{
  const r=await aiHub.complete({...request,accept});
  if(r.ok){
   modelCalls+=r.cached?0:r.attempts??1;
   const value=check(r.content);
   if(value!==null)return {status:'decided',kind,value,by:'ai_hub',cached:r.cached,reasons:[],modelCalls};
   reasons.push('ai_hub_output_rejected');
   // REQ-AI-006: rejected format goes to manual review; do not spend a second model on it.
   return needsReview(kind,reasons,modelCalls);
  }
  modelCalls+=r.attempts??0;
  // Budget refusals (ai_hub_budget_exhausted / ai_hub_budget_unconfigured, P4-C gate) sent no request; they
  // fall through like an outage: the free on-device model when injected, else 판단 보류.
  reasons.push('ai_hub_'+r.reason);
  if(['input_token_cap','request_rejected','secret_in_prompt'].includes(r.reason))return needsReview(kind,reasons,modelCalls);
 }
 // REQ-AI-018/019: local fallback only when explicitly injected; it runs on-device with the same validation.
 if(local&&typeof local.complete==='function'){
  let r;
  try{r=await local.complete(request);}catch{r={ok:false,reason:'error'};}
  modelCalls++;
  if(r?.ok&&typeof r.content==='string'){
   const value=check(r.content);
   if(value!==null)return {status:'decided',kind,value,by:'local_model',reasons,modelCalls};
   reasons.push('local_model_output_rejected');
  }else reasons.push('local_model_'+(r?.reason??'unavailable'));
 }else reasons.push('local_model_unconfigured');
 return needsReview(kind,reasons,modelCalls);
}
