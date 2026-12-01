import {assessEvidence} from './evidence-gate.mjs';
import {improvementPackets} from './self-improvement.mjs';
import {routeWork} from './usage-routing.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildTriage} from './triage.mjs';
import {planBatch} from './planning.mjs';
import {OFFICIAL_OPPORTUNITY_SOURCES,captureOfficialPage,resolveOfficialSourceUrl} from '../../src/official-opportunity-discovery.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const minute=60000;
export function candidateLinks(source,record){
 const selected=new Map();
 for(const l of record?.relatedLinks??[]){
  if(l?.kind!=='same_host_link_candidate'||typeof l.label!=='string'||!/공모|경진대회|해커톤|모집\s*공고|아이디어|참가\s*신청/.test(l.label))continue;
  try{const url=resolveOfficialSourceUrl(source.id,l.url);if(url===source.defaultUrl||/logout|delete|remove|cancel|login|signout|apply|register/i.test(new URL(url).pathname))continue;
   if(!selected.has(url))selected.set(url,{url,label:l.label,verified:false});
  }catch{}
  if(selected.size>=2)break;
 }
 return [...selected.values()];
}
export function researchJobs(now,{capture=captureOfficialPage,latest=()=>null}={}){
 const data={projects:read('portfolio.json').projects,tasks:read('work.json').tasks,workflow:read('workflow.json')},asOf=new Date(now).toISOString();
 const triage=buildTriage(data.projects,data.tasks,asOf),job=(key,kind,group,cooldown,run)=>({key,kind,group,cooldown,run});
 function sourceJob(s,url,key,kind,cooldown){
  return job(key,kind,'source:'+s.host,cooldown,async signal=>{
   const previous=latest(key),{capture:record,rawHtml}=await capture(s.id,url,{signal});if(signal.aborted)throw Error('cancelled');
   const claims=Object.entries(record.candidateFacts??{}).filter(([,f])=>f?.status==='candidate_unverified'&&typeof f.value==='string'&&f.value.trim()).map(([field,f])=>({kind:'observation',claim:field+': '+f.value.slice(0,500),evidence:typeof f.evidence==='string'?[{sourceId:key,quote:f.evidence.slice(0,500)}]:[]}));
   const evidenceAssessment=assessEvidence({claims,sources:[{id:key,bodyText:record.bodyText}]});
   return {evidenceAssessment,sourceId:s.id,requestedUrl:record.requestedUrl,observedAt:record.observedAt,title:record.title,contentDigest:record.contentDigest,previousDigest:previous?.contentDigest??null,changeDetection:!previous?'first_capture':previous.contentDigest===record.contentDigest?'unchanged':'content_changed',bodyText:record.bodyText,relatedLinks:record.relatedLinks,keywordSignals:record.keywordSignals,candidateFacts:record.candidateFacts,attachmentCandidates:record.attachmentCandidates,discoveryCandidates:candidateLinks(s,record),rawHtmlBase64:rawHtml.toString('base64'),verified:false,reviewRequired:true,modelCalled:false};
  });
 }
 const jobs=[
 job('self-improvement','quality_audit','self-improvement',10*minute,async()=>({packets:improvementPackets({sourceIds:OFFICIAL_OPPORTUNITY_SOURCES.map(s=>s.id),latest}),modelCalled:false,executionAuthorized:false})),
 job('calendar','schedule','calendar',5*minute,async()=>({asOf,timezone:'Asia/Seoul',events:Object.values(triage.lanes).flat().map(p=>({id:p.id,title:p.name,date:p.kstDate,startsAt:p.precision==='instant'&&p.verified?p.deadline:null,precision:p.precision,verifiedStoredDeadline:p.verified,state:p.lane,liveReverified:false})),externalCalendarChanged:false})),
 job('quality','quality_audit','quality',10*minute,async()=>{const sources=OFFICIAL_OPPORTUNITY_SOURCES.map(s=>({id:s.id,result:latest('official:'+s.id)}));const gaps={unknownGates:data.tasks.filter(t=>t.gate==='UNKNOWN').length,blockedTasks:data.tasks.filter(t=>t.status==='blocked').map(t=>t.id),deadlineUnverified:triage.lanes.verify_deadline.map(p=>p.id),danglingDependencies:data.tasks.flatMap(t=>t.dependencies.filter(id=>!data.tasks.some(x=>x.id===id)).map(id=>({task:t.id,id}))),uncapturedSources:sources.filter(s=>!s.result).map(s=>s.id),changedSources:sources.filter(s=>s.result?.changeDetection==='content_changed').map(s=>s.id)};return {asOf,checks:gaps,improvementQueue:[...gaps.deadlineUnverified.map(id=>({target:id,action:'official deadline revalidation'})),...gaps.changedSources.map(id=>({target:id,action:'review changed official content'})),...gaps.uncapturedSources.map(id=>({target:id,action:'retry bounded public capture'}))],independentReview:false}}),
 ...OFFICIAL_OPPORTUNITY_SOURCES.map(s=>sourceJob(s,null,'official:'+s.id,'official_source_capture',60*minute)),
 ...OFFICIAL_OPPORTUNITY_SOURCES.flatMap(s=>candidateLinks(s,latest('official:'+s.id)).map(l=>sourceJob(s,l.url,'candidate:'+s.id+':'+digest(l.url).slice(0,24),'opportunity_discovery',6*60*minute))),
 ...planBatch(data,{asOf,limit:10}).drafts.map(p=>job('audit:'+p.projectId,'project_evidence_audit','project:'+p.projectId,30*minute,async()=>({packet:p,missingEvidence:p.priorEvidence.length===0,sourceRefs:p.sourceRefs,dependencyCount:p.dependencies.length,taskDigest:p.taskDigest,recordDigest:digest(data.tasks.find(t=>t.id===p.taskId)),needsModelResearch:true,gate:'UNKNOWN'})))
 ];
 return jobs.map(j=>{const routing=routeWork(j.kind);if(!routing.automatic||routing.modelRequired)throw Error("non-local job in automatic registry");return {...j,routing};});
}
