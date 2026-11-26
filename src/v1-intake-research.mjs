import {readFileSync} from 'node:fs';
import {intakeSnapshot} from './v1-intake-candidates.mjs';
const facts=JSON.parse(readFileSync(new URL('../docs/intake/2026-11-26-eligibility-recheck.json',import.meta.url),'utf8'));
export function planIntakeResearch({ageBand,day='2026-11-26'}={}){
 if(!['under19','adult','unknown'].includes(ageBand)||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)throw Error('explicit participant age band and valid date required');
 const seen=new Set(),rows=[];
 for(const e of intakeSnapshot().entries){
  const f=facts.entries.find(x=>e.projectIds.includes(x.projectId));
  const id=f?.projectId??e.projectIds.at(-1);
  if(seen.has(id)||f&&!e.officialUrls.includes(f.officialUrl))throw Error('source identity mismatch');
  seen.add(id);
  let next='verify_original_rules';
  if(e.deadlineDay<day)next='check_closed_or_extension';
  else if(f?.eligibility==='adult_only'&&ageBand==='under19')next='exclude_under19';
  else if(f?.eligibility==='adult_only'&&ageBand==='unknown')next='confirm_age';
  else if(f?.action==='prepare_review_draft')next='prepare_review_draft';
  rows.push({projectId:id,duplicateIds:e.projectIds.filter(x=>x!==id),title:e.title,deadlineDay:e.deadlineDay,deadlineKst:e.deadlineKst,officialUrl:f?.officialUrl??e.officialUrls[0]??null,eligibility:f?.eligibility??'unknown',aiDisclosure:f?.aiDisclosure??'unknown',evidence:f?.evidence??null,next,productionAuthorized:false,submissionAuthorized:false});
 }
 const rank={verify_original_rules:0,prepare_review_draft:1,confirm_age:2,check_closed_or_extension:3,exclude_under19:4};
 rows.sort((a,b)=>rank[a.next]-rank[b.next]||a.deadlineDay.localeCompare(b.deadlineDay)||a.projectId.localeCompare(b.projectId));
 return {observedDay:facts.observedDay,ageBand,rows,actualSubmissionAuthorized:false,modelCalled:false};
}
