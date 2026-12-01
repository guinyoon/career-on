import {mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {codexUsageGate} from './codex-pilot-readiness.mjs';
import {accountStatus,readContainerUsage,diagnoseContainerNetwork} from './codex-container-account.mjs';
import {verifyEgress} from './codex-egress-probe.mjs';
import {verifyOfflineCodex} from './codex-container.mjs';
import {CODEX_RESEARCH_DISABLED_FEATURES,CODEX_RESEARCH_ARGS} from './codex-research-executor.mjs';
const policyOk=CODEX_RESEARCH_DISABLED_FEATURES.every(x=>CODEX_RESEARCH_ARGS.includes(x))&&CODEX_RESEARCH_ARGS.includes('--search')&&CODEX_RESEARCH_ARGS.includes('--ephemeral')&&CODEX_RESEARCH_ARGS.includes('read-only');
export function evaluateCodexResearchReadiness({account,usage,network,egress,image,independentReview=false,releaseIntegrity=false,now=Date.now()}={}){
 const blockers=[],usageGate=codexUsageGate(usage,now);
 if(account?.profilePrepared!==true||account?.chatgptLogin!==true)blockers.push('chatgpt_profile_not_authenticated');
 if(!usageGate.eligibleForReview)blockers.push(...usageGate.blockers.map(x=>'usage_'+x));
 if(network?.providerHttpsReachable!==true||network?.websocketReachable!==true)blockers.push('provider_network_route_unverified');
 if(!egress||!['directPublicDenied','unlistedDenied','ipDenied','apiDenied','authTls','chatgptTls'].every(k=>egress[k]===true))blockers.push('egress_policy_unverified');
 if(image?.offlineRuntimeVerified!==true||image?.version!=='0.172.0'||image?.hostMountsConfigured!==false)blockers.push('pinned_container_runtime_unverified');
 if(!policyOk)blockers.push('research_tool_policy_mismatch');
 // CLI flags describe intent, not observed capabilities. Until an isolated runtime attestation exists, fail closed.
 blockers.push('effective_runtime_tool_policy_unverified');
 if(independentReview!==true)blockers.push('independent_review_required');
 if(releaseIntegrity!==true)blockers.push('independent_release_integrity_required');
 const unique=[...new Set(blockers)];
 return {status:unique.length?'blocked':'evidence_complete_pending_final_authorization',eligibleForIndependentReview:unique.length===0,blockers:unique,usageGate,toolPolicy:{webSearch:'live',shell:false,unifiedExec:false,apps:false,hooks:false,multiAgent:false,remotePlugins:false,mcp:false,interpretation:'requested_policy_only',runtimeVerified:false},nativeSandboxRequired:false,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0,parallelLimit:1};
}
export async function runCodexResearchPreflight({profileId='default',clock=()=>Date.now(),outputRoot='.ceo-research-state'}={}){
 const startedAt=clock();
 const account=await accountStatus({profileId});
 const network=account.chatgptLogin?await diagnoseContainerNetwork({profileId}):null;
 const egress=await verifyEgress();
 const image=await verifyOfflineCodex();
 const usage=account.chatgptLogin?await readContainerUsage({profileId}):null;
 const checkedAt=clock();
 const readiness=evaluateCodexResearchReadiness({account,usage,network,egress,image,independentReview:false,releaseIntegrity:false,now:checkedAt});
 const report={schemaVersion:1,startedAt:new Date(startedAt).toISOString(),createdAt:new Date(checkedAt).toISOString(),profileId,account,usage,network,egress,image,readiness,modelCalled:false,externalActions:0,additionalSpendKrw:0,scope:'public_research_only',note:'This is a readiness observation only. No model inference was run. Readiness cannot be promoted without an independent reviewer and release-integrity attestation.'};
 const root=resolve(outputRoot);mkdirSync(root,{recursive:true});const path=join(root,'codex-research-preflight.json'),tmp=path+'.tmp';
 writeFileSync(tmp,JSON.stringify(report,null,2)+'\n','utf8');renameSync(tmp,path);
 return {...report,reportPath:path};
}
