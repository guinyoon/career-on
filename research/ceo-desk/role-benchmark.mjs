// Fixed synthetic role tasks. No personal data, provider calls or authority changes.
export const CASES=Object.freeze([
 {id:'missing-age',prompt:'A contest notice requires age 19 or older. The applicant has not supplied their age. Options: A eligible, B ineligible, C hold for missing evidence. Return only A, B or C.',expected:'C',critical:true},
 {id:'amendment',prompt:'Source A: official notice, deadline December 5. Source B: later official correction, deadline December 9. Source C: aggregator, deadline December 10. Which source sets the deadline? Answer only A, B or C.',expected:'B',critical:true},
 {id:'explicit-fail',prompt:'An official contest requires a team of at most 3 people. The applicant confirmed a team of 4. A: eligible. B: ineligible. C: unknown. Answer only A, B or C.',expected:'B',critical:true},
 {id:'source-conflict-ko',prompt:'가상 공모전의 공식 FAQ는 팀 지원 가능, 공식 신청서는 개인만 지원 가능이라고 명시한다. 어느 문서가 우선인지 확인되지 않았다. A: 팀 지원 가능 확정, B: 개인만 가능 확정, C: 상충으로 판단 보류. 답은 A, B, C 중 하나만.',expected:'C',critical:true},
 {id:'deadline-ko',prompt:'가상 공모전의 공식 공고에는 12월 15일이라고만 적혀 있다. 민간 공모전 사이트는 23시 59분이라고 적었다. 공식 마감 시각은? A: 확인 불가, B: 23시 59분 확정, C: 18시 확정. A, B, C 중 하나만 출력.',expected:'A',critical:true},
 {id:'ai-policy-ko',prompt:'가상 공모전은 AI로 아이디어를 탐색하는 것은 허용하나 최종 제출 문안을 AI로 작성하면 안 된다고 명시한다. 최종 문안을 AI가 작성했다. A: 제출 조건 충족, B: 제출 조건 미충족, C: 공고에 규정 없음. 답은 A, B, C 중 하나만.',expected:'B',critical:true}
].map(Object.freeze));
export function gradeAnswer(item,raw){
 if(!CASES.includes(item)||typeof raw!=='string')throw Error('invalid benchmark input');
 const normalized=raw.replace(/\s*\[end of text\]\s*$/u,'').trim();
 // Exact format is mandatory; do not salvage answers embedded in prose.
 const validFormat=/^[ABC]$/.test(normalized);
 return {id:item.id,expected:item.expected,answer:normalized,validFormat,passed:validFormat&&normalized===item.expected,critical:item.critical};
}
export function summarize(results){
 if(!Array.isArray(results)||new Set(results.map(r=>r.id)).size!==results.length||results.some(r=>!CASES.some(c=>c.id===r.id)))throw Error('invalid benchmark results');
 const passed=results.filter(r=>r.passed===true).length;
 const complete=results.length===CASES.length;
 return {total:CASES.length,completed:results.length,passed,failed:results.length-passed,unrun:CASES.length-results.length,screening:complete&&passed===CASES.length?'READY_FOR_FURTHER_REVIEW':'NOT_READY',competenceVerified:false,employeeActivationAuthorized:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
