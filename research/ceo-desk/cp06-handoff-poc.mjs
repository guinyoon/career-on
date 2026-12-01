// Synthetic decision-support prototype. No transport control, live data or AI inference.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export function evaluate(s){
 const valid=(a)=>a&&a.tripId===s.tripId&&a.revision===s.revision&&a.ready===true&&a.accessible===true&&Number.isFinite(a.validUntil)&&a.validUntil>=s.now;
 const reasons=[];
 if(!valid(s.receiving))reasons.push('receiving_not_confirmed');
 if(!valid(s.backup))reasons.push('backup_not_confirmed');
 if(s.statusFresh!==true)reasons.push('stale_status');
 if(s.sendingAvailable!==true)reasons.push('sending_support_unavailable');
 if(s.passengerConsent!==true)reasons.push('consent_not_confirmed');
 // This is a human review request, not a boarding denial or movement instruction.
 return {decision:reasons.length?'COORDINATOR_REVIEW':'READY_FOR_HUMAN_HANDOFF',reasons,currentOwner:'sending_team',transferAuthorized:false,physicalControl:false};
}
export function compare(cases){
 return cases.map(s=>({id:s.id,expected:s.expected,baseline:s.baselineReserved===true?'READY_FOR_HUMAN_HANDOFF':'COORDINATOR_REVIEW',proposed:evaluate(s).decision,details:evaluate(s)}));
}
if(process.argv[1]&&fileURLToPath(import.meta.url).toLowerCase()===process.argv[1].toLowerCase()){
 const cases=JSON.parse(readFileSync(new URL('cp06-handoff-cases.json',import.meta.url),'utf8'));
 const results=compare(cases);
 console.log(JSON.stringify({scope:'synthetic_only',cases:results.length,baselineMatched:results.filter(x=>x.baseline===x.expected).length,proposedMatched:results.filter(x=>x.proposed===x.expected).length,results,aiModelEvaluated:false,realWorldEffectVerified:false},null,2));
}
