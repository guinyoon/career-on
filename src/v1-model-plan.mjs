import {GPT_FIRST_POLICY,routeModel} from './model-routing.mjs';
import {CLI_CONTRACTS} from './provider-contract.mjs';

// Provider-neutral planning only. No account credentials, command invocation or quota substitution.
const kinds=new Set(['development','planning','research','review','writing','management']);
const known=new Set(['gpt','codex','claude','qwen']);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
export function planV1ModelWork({kind,taskId,taskVersion,preferredReview=null,producerSession=null,reviewerSession=null}={}){
 if(!kinds.has(kind)||!id(taskId)||!Number.isSafeInteger(taskVersion)||taskVersion<1)throw Error('explicit task binding required');
 const producer=routeModel({kind}).provider;
 const reviewer=preferredReview??(producer==='codex'?'gpt':'codex');
 if(!known.has(reviewer)||reviewer==='qwen'||reviewer===producer)throw Error('distinct supported review provider required');
 const validSession=s=>typeof s==='string'&&s.trim().length>0&&s.length<=160;
 const separate=validSession(producerSession)&&validSession(reviewerSession)&&producerSession!==reviewerSession;
 return {taskId,taskVersion,kind,producer,reviewer,reviewerContract:CLI_CONTRACTS[reviewer]?.status??'not_bound_to_cli',
  reviewStatus:!separate?'separate_sessions_required':reviewer==='claude'?'claude_readiness_required':'cross_review_candidate',
  producerStatus:'execution_release_required',independentHumanReviewRequired:GPT_FIRST_POLICY.independentHumanReleaseRequired,
  independentHumanReviewVerified:false,providerConnected:false,automaticFallback:false,paidFallback:false,additionalSpendKrw:0,executionAuthorized:false};
}
export function v1ProviderPlan(){
 return {primary:'gpt',development:'codex',optionalReview:['gpt','codex','claude'],offlineAuxiliary:'qwen',
  providers:[{provider:'gpt',status:'planned_primary'},{provider:'codex',status:'no_go'},{provider:'claude',status:'protocol_contract_only',version:CLI_CONTRACTS.claude.version},{provider:'qwen',status:'resource_and_model_validation_required'}],
  accountConnectionAuthorized:false,automaticFallback:false,executionAuthorized:false,additionalSpendKrw:0};
}

