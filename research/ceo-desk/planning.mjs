import {createHash} from 'node:crypto';
import {buildTriage} from './triage.mjs';
export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const boundary = Object.freeze({scope:'research_only',executionAuthorized:false,externalEffectsAllowed:false,maxAdditionalSpendKrw:0,independentReviewRequired:true});
const roles=Object.freeze({R0:'contest_rules',R1:'institution_research',R2:'problem_research',R3:'prior_art',P1:'strategy',P2:'strategy',P3:'technical_research',P4:'business_risk',D1:'architecture',Q1:'quality_review'});
const require=(v,m)=>{if(!v)throw Error(m)};
export function planBatch({projects,tasks,workflow}, {asOf=new Date().toISOString(),limit=4,includeRetrospective=false,projectId=null,taskId=null}={}) {
 require(Number.isSafeInteger(limit)&&limit>=1&&limit<=10,'limit must be 1..10');
 require(!projectId||projects.some(p=>p.id===projectId),'unknown project');
 require(typeof includeRetrospective==='boolean','invalid retrospective option');
 const target=taskId===null?null:tasks.find(t=>t.id===taskId);
 require(taskId===null||target,'unknown task');
 require(!target||!projectId||target.projectId===projectId,'task project mismatch');
 const triage=buildTriage(projects,tasks,asOf);
 const eligible=['due_today','upcoming','verify_deadline',...(includeRetrospective?['retrospective','expired']:[])];
 const drafts=[], skipped=[];
 for(const lane of eligible) for(const p of triage.lanes[lane]){
  if((projectId&&projectId!==p.id)||(target&&target.projectId!==p.id))continue;
  const available=p.bottlenecks.filter(t=>['in_progress','pending','done'].includes(t.status)&&t.gate!=='PASS');
  // One work package per project per batch; never concurrent writes to one project.
  const ranked=available.filter(t=>(!target||t.id===target.id)&&(lane!=='verify_deadline'||t.id.endsWith('-R0'))).sort((a,b)=>
   Number(b.id.endsWith('-R0')&&lane==='verify_deadline')-Number(a.id.endsWith('-R0')&&lane==='verify_deadline')||
   b.downstreamWaiting-a.downstreamWaiting||
   ['in_progress','done','pending'].indexOf(a.status)-['in_progress','done','pending'].indexOf(b.status)||
   a.id.localeCompare(b.id));
  if(!ranked.length){skipped.push({projectId:p.id,reason:lane==='verify_deadline'?'official_rules_unresolved':'no_eligible_root_task',blockers:p.bottlenecks.filter(t=>t.status==='blocked').map(t=>({taskId:t.id,reason:t.blockedReason}))});continue;}
  if(drafts.length>=limit){skipped.push({projectId:p.id,reason:'batch_capacity'});continue;}
  const t=tasks.find(t=>t.id===ranked[0].id), stage=workflow.stages.find(s=>s.id===t.stage);
  require(stage&&Object.hasOwn(roles,t.stage),'unknown stage');
  const taskDigest=hash(t);
  const core={schemaVersion:1,projectId:p.id,taskId:t.id,taskDigest,role:roles[t.stage],
   mode:t.status==='done'?'review_unresolved_evidence':t.status==='in_progress'?'continue_research':'start_research',
   objective:stage.title,deliverable:stage.deliverable,focus:p.nextAction,sourceRefs:t.sourceRefs,
   priorEvidence:t.evidence,dependencies:t.dependencies,downstreamWaiting:ranked[0].downstreamWaiting,
   acceptance:['Link every substantive factual claim to evidence','Distinguish observation, inference and unknowns','Preserve counterevidence and unresolved risks','Return draft for review; no gate promotion'],
   ...boundary};
  drafts.push({...core,packetDigest:hash(core),status:'draft_not_dispatched'});
 }
 if(target&&!drafts.length)skipped.push({taskId:target.id,reason:'target_not_ready_or_outside_lane'});
 return {schemaVersion:1,asOf,limit,parallelResearchDrafts:drafts.length,drafts,skipped,...boundary,liveConcurrency:0};
}
const categories=['contest','research','development','business','internal'];
export function intake({requestId,category,instruction,projectId=null},projects){
 require(typeof requestId==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(requestId),'invalid request ID');
 require(categories.includes(category),'explicit category required');
 require(typeof instruction==='string'&&instruction.trim().length>0&&instruction.length<=4000,'invalid instruction');
 require(projectId===null||projects.some(p=>p.id===projectId),'unknown project');
 const body={requestId,category,instruction,projectId};
 const steps={
 contest:['official_rules','institution_assets','problem_evidence','prior_art','concept_review'],
 research:['source_collection','counterevidence','analysis','review'],
 development:['requirements','architecture','risk_review','acceptance_tests','implementation_draft'],
 business:['customer_problem','alternatives','economics','risk_review'],
 internal:['scope','responsibility','completion_criteria','review']
 }[category];
 return {...body,requestDigest:hash(body),status:'planning_draft',instructionTrust:'untrusted_text_not_shell',
 steps:steps.map((kind,i)=>({id:requestId+'-'+(i+1),kind,dependencies:i?[requestId+'-'+i]:[],status:'draft',...boundary})),...boundary};
}
export function checkResult(packet,result){
 require(packet?.status==='draft_not_dispatched'&&packet.executionAuthorized===false,'draft packet required');
 const {packetDigest,status,...core}=packet;
 require(hash(core)===packetDigest,'packet digest mismatch');
 require(result&&typeof result==='object'&&!Array.isArray(result),'invalid result');
 require(Object.keys(result).sort().join(',')==='findings,packetDigest,taskDigest,taskId','unexpected result fields');
 require(result.packetDigest===packetDigest&&result.taskDigest===packet.taskDigest&&result.taskId===packet.taskId,'stale or mismatched result');
 require(Array.isArray(result.findings)&&result.findings.length>0&&result.findings.length<=100,'findings required');
 for(const f of result.findings){
  require(f&&Object.keys(f).sort().join(',')==='claim,evidenceRefs,kind','invalid finding fields');
  require(typeof f.claim==='string'&&f.claim.trim()&&f.claim.length<=4000,'invalid claim');
  require(['observation','inference','unknown'].includes(f.kind),'invalid finding kind');
  require(Array.isArray(f.evidenceRefs)&&f.evidenceRefs.length<=30&&f.evidenceRefs.every(x=>typeof x==='string'&&x.length<=500&&x.trim()),'invalid evidence refs');
  require(f.kind!=='observation'||f.evidenceRefs.length>0,'observation needs evidence reference');
 }
 return {status:'structurally_valid_unverified',resultDigest:hash(result),packetDigest,independentReviewVerified:false,gate:'UNKNOWN',...boundary};
}
