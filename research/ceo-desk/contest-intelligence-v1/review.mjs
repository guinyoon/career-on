// Research-only decision fixture; no external effects or product authorization.
export const hard=['eligibility','deadline','format','aiRules','dataRights','humanContribution','safety'];
export const expert=['problemEvidence','alternatives','novelty','feasibility','impact','operations'];
export const red=['counterEvidence','presentation','reproducibility'];
export function assess(x){
 const names=[...hard,...expert,...red];
 if(!x||!names.every(k=>['PASS','FAIL','UNKNOWN'].includes(x.gates?.[k])))throw Error('invalid gates');
 if(x.score!==null&&(!Number.isFinite(x.score)||x.score<0||x.score>100))throw Error('invalid internal score');
 const evidence=k=>Array.isArray(x.evidence?.[k])&&x.evidence[k].some(v=>typeof v==='string'&&v.trim());
 const out=(decision,reason)=>({decision,reason,submissionAuthorized:false,executionAuthorized:false});
 for(const k of hard)if(x.gates[k]==='FAIL'&&evidence(k))return out('STOP','hard_gate:'+k);
 if(x.coreDuplicate===true&&evidence('novelty'))return out('REJECT_CANDIDATE','evidenced_core_duplicate');
 if(x.coreDuplicate!==false||names.some(k=>x.gates[k]==='UNKNOWN'||!evidence(k)))return out('HOLD','unresolved_evidence');
 if([...expert,...red].some(k=>x.gates[k]==='FAIL'))return out('REWORK','expert_or_red_team_failure');
 if(x.score===null||x.score<90)return out('HOLD','internal_threshold');
 return out('REVIEW_CANDIDATE','research_only_not_final_approval');
}
