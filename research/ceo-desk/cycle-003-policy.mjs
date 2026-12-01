// Research-only deterministic policy fixture. Inputs are human/CEO research judgments, not automated originality detection.
const gateNames=['eligibility','problem','novelty','feasibility','value','safety','spec','review'];
const fatalReasons=['ineligible','infeasible_core','unmitigable_safety_risk','disproven_core_problem'];
const overlapValues=['confirmed_core_duplicate','similar_feature','unknown','no_core_duplicate_in_scope'];
const result=(decision,reason)=>({decision,reason,executionAuthorized:false});
export function evaluate(x) {
 if(!x||typeof x!=='object'||!overlapValues.includes(x.overlap))throw Error('invalid candidate');
 for(const k of gateNames)if(!['PASS','FAIL','UNKNOWN'].includes(x.gates?.[k]))throw Error('missing/invalid gate '+k);
 if(x.score!==null&&(typeof x.score!=='number'||!Number.isFinite(x.score)||x.score<0||x.score>100))throw Error('invalid score');
 const hasEvidence=k=>Array.isArray(x.evidence?.[k])&&x.evidence[k].some(e=>typeof e==='string'&&e.trim());
 if(x.fatalReason!=null&&!fatalReasons.includes(x.fatalReason))throw Error('invalid fatal reason');
 if(x.overlap==='confirmed_core_duplicate'&&hasEvidence('novelty'))return result('REJECT','confirmed_core_duplicate');
 if(x.fatalReason&&hasEvidence('fatal'))return result('REJECT',x.fatalReason);
 if(x.overlap==='confirmed_core_duplicate'||x.fatalReason)return result('HOLD','fatal_claim_lacks_evidence');
 if(x.overlap!=='no_core_duplicate_in_scope')return result('HOLD','overlap_unresolved');
 if(gateNames.some(k=>x.gates[k]==='UNKNOWN'||!hasEvidence(k)))return result('HOLD','missing_gate_evidence');
 if(gateNames.some(k=>x.gates[k]==='FAIL'))return result('REWORK','remediable_gate_failure');
 if(x.score===null||x.score<90)return result('HOLD','score_unverified_or_below_internal_target');
 return result('RESEARCH_ACCEPTANCE_CANDIDATE','all_research_checks_passed');
}
export function ready(task,tasks){
 return task.status==='pending'&&Array.isArray(task.dependencies)&&task.dependencies.every(id=>tasks.some(t=>t.id===id&&t.status==='done'&&t.gate==='PASS'&&Array.isArray(t.evidence)&&t.evidence.some(e=>typeof e==='string'&&e.trim())&&t.finishedAt));
}
