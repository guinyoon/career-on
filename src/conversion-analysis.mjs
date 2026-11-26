// Descriptive binomial comparison; approximate intervals under independent Bernoulli sampling.
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
function group(v){
 if(!exact(v,['visitors','conversions'])||!Number.isSafeInteger(v.visitors)||v.visitors<1||v.visitors>10000000||!Number.isSafeInteger(v.conversions)||v.conversions<0||v.conversions>v.visitors)throw Error('valid counts required');
 return {visitors:v.visitors,conversions:v.conversions};
}
export function normalizeConversion(v){
 if(!exact(v,['baseline','candidate']))throw Error('two groups required');
 return {baseline:group(v.baseline),candidate:group(v.candidate)};
}
function estimate(g){
 const n=g.visitors,p=g.conversions/n,z=1.959963984540054,z2=z*z,den=1+z2/n;
 const mid=(p+z2/(2*n))/den,half=z*Math.sqrt(p*(1-p)/n+z2/(4*n*n))/den;
 return {...g,rate:p,interval95:[g.conversions===0?0:Math.max(0,mid-half),g.conversions===n?1:Math.min(1,mid+half)]};
}
export function compareConversions(input){
 const v=normalizeConversion(input),a=estimate(v.baseline),b=estimate(v.candidate),delta=b.rate-a.rate;
 // Newcombe score interval for independent proportions, not a causal or sequential test.
 const lo=Math.max(-1,delta-Math.hypot(b.rate-b.interval95[0],a.interval95[1]-a.rate));
 const hi=Math.min(1,delta+Math.hypot(b.interval95[1]-b.rate,a.rate-a.interval95[0]));
 return {baseline:a,candidate:b,absoluteRateDifference:delta,relativeLift:a.rate===0?null:delta/a.rate,differenceInterval95:[lo,hi],direction:lo>0?'candidate_higher':hi<0?'candidate_lower':'inconclusive',method:'Wilson and Newcombe approximate 95% intervals; independent binomial samples assumed',randomAssignmentVerified:false,uniqueVisitorVerified:false,causalEffectVerified:false};
}
