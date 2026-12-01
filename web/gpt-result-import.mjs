// Local, explicitly selected result envelopes; never a provider receipt.
export function parseGptResultImport(text){
 if(typeof text!=='string'||text.length>340000)throw Error('Result file exceeds limit');
 const data=JSON.parse(text);
 if(!data||Object.keys(data).sort().join(',')!=='results,version'||data.version!==1||!Array.isArray(data.results)||data.results.length<1||data.results.length>8)throw Error('Expected version 1 and 1-8 results');
 const seen=new Set();
 return data.results.map(r=>{
  if(!r||Object.keys(r).sort().join(',')!=='handoffId,promptDigest,responseText'||typeof r.handoffId!=='string'||!/^GHT-[a-f0-9-]{36}$/.test(r.handoffId)||typeof r.promptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.promptDigest)||typeof r.responseText!=='string'||!r.responseText.trim()||r.responseText.length>40000||seen.has(r.handoffId))throw Error('Invalid or duplicate result envelope');
  seen.add(r.handoffId);return {...r,responseText:r.responseText.trim()};
 });
}
export async function importGptResults(rows,{api,hash,isCurrent=()=>true}){
 const outcomes=[];
 for(const r of rows){
  if(!isCurrent())break;
  try{
   const endpoint='/api/gpt-handoffs/'+encodeURIComponent(r.handoffId),detail=await api(endpoint);
   if(!isCurrent())break;
   if(detail.promptDigest!==r.promptDigest)throw Error('Prompt digest mismatch');
   const responseDigest=await hash(r.responseText),requestKey='import-'+responseDigest;
   if(!isCurrent())break;
   if(detail.status==='submitted_for_review'&&detail.responseDigest===responseDigest){outcomes.push({id:r.handoffId,status:'already_registered'});continue;}
   if(detail.status!=='prepared')throw Error('Handoff is not awaiting a result');
   const saved=await api(endpoint+'/result','POST',{responseText:r.responseText,requestKey});
   outcomes.push({id:r.handoffId,status:saved.status==='submitted_for_review'?'registered':'not_registered'});
  }catch{outcomes.push({id:r.handoffId,status:'not_registered'});}
 }
 return outcomes;
}
