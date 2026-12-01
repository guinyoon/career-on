export function assessEvidence({claims,sources}){
 if(!Array.isArray(claims)||!Array.isArray(sources)||claims.length>100||sources.length>100)throw Error('bounded evidence required');
 const map=new Map();
 for(const s of sources){
  if(!s||typeof s.id!=='string'||map.has(s.id)||typeof s.bodyText!=='string'||s.bodyText.length>12000)throw Error('invalid source');
  map.set(s.id,s);
 }
 return claims.map(c=>{
  if(!c||!['observation','inference','unknown'].includes(c.kind)||typeof c.claim!=='string'||!c.claim.trim()||c.claim.length>1200)throw Error('invalid claim');
  const refs=Array.isArray(c.evidence)?c.evidence:[];
  const matched=refs.length>0&&refs.length<=5&&refs.every(r=>typeof r?.quote==='string'&&r.quote.trim().length>=12&&r.quote.length<=500&&map.get(r.sourceId)?.bodyText.includes(r.quote));
  return {claim:c.claim,kind:c.kind,evidenceStatus:matched?'quote_matched':'missing_or_unmatched',gate:'UNKNOWN',verified:false,requiresReview:true};
 });
}
