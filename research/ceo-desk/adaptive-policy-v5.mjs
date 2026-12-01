// Pure bounded refinement and evidence readiness. Does not grant authority.
import {createHash} from 'node:crypto';
const normal=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function dependencySatisfied(row){
 if(!row)return false;
 if(row.state==='manual_result_received')return true; // draft intake, never gate PASS
 if(row.state!=='local_checked'||!row.result)return false;
 const r=typeof row.result==='string'?JSON.parse(row.result):row.result;
 return ['review_required','consistent_snapshot','diagnosed'].includes(r.outcome);
}
export function refinementDecision(job,input,lookup,{maxDepth=3}={}){
 if(!Number.isInteger(maxDepth)||maxDepth<0||maxDepth>10)throw Error('invalid refinement limit');
 if(input.followup===null)return {spawn:false,reason:'no_followup_requested',depth:0};
 const visited=new Set([job.id]),prior=[];
 let current=job,depth=0;
 while(current.kind==='followup_manual_research'){
  if(++depth>maxDepth+1)return {spawn:false,reason:'refinement_limit',depth};
  const parentId=current.evidence?.priorJobId;
  if(!parentId||visited.has(parentId)||!current.deps.includes(parentId))throw Error('invalid refinement lineage');
  visited.add(parentId);
  const parent=lookup(parentId);if(!parent||parent.state!=='manual_result_received'||!parent.result)throw Error('missing refinement ancestor');
  const previous=typeof parent.result==='string'?JSON.parse(parent.result):parent.result;
  prior.push(previous);
  current=typeof parent.body==='string'?JSON.parse(parent.body):parent.job;
  if(!current||current.id!==parentId)throw Error('invalid ancestor identity');
 }
 if(depth>=maxDepth)return {spawn:false,reason:'refinement_limit',depth};
 const key=x=>digest(x.findings.map(f=>[f.kind,f.access,f.url,normal(f.claim)]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
 if(prior.some(p=>key(p)===key(input)))return {spawn:false,reason:'no_new_findings',depth};
 if(prior.some(p=>typeof p.followup==='string'&&normal(p.followup)===normal(input.followup)))return {spawn:false,reason:'repeated_question',depth};
 return {spawn:true,reason:'new_followup',depth};
}
