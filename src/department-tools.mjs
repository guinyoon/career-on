const fail=message=>{throw Error(message);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const int=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const text=(value,max=120)=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\u0000-\u001f]/.test(value);
const bool=value=>typeof value==='boolean';
const ref=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value);
const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
const enumValue=(value,allowed)=>allowed.includes(value);
const array=(value,min,max)=>Array.isArray(value)&&value.length>=min&&value.length<=max;
const uniqueIds=items=>items.every(x=>ref(x.id))&&new Set(items.map(x=>x.id)).size===items.length;

export const DEPARTMENT_TOOLS=Object.freeze({
 'portfolio-priority':Object.freeze({version:'1',purpose:'Score supplied internal project assumptions with explicit weights and capacity constraints',unit:'advisory score'}),
 'evidence-register':Object.freeze({version:'1',purpose:'Check provenance metadata, evidence class and freshness without validating source truth',unit:'evidence records'}),
 'contest-requirement-audit':Object.freeze({version:'1',purpose:'Check completeness of official-source requirement evidence; never determine legal eligibility',unit:'review checklist'}),
 'asset-rights-check':Object.freeze({version:'1',purpose:'Check rights and license metadata completeness for a proposed asset use',unit:'rights checklist'}),
 'migration-readiness':Object.freeze({version:'1',purpose:'Check migration safety prerequisites before independent review',unit:'readiness checklist'}),
 'access-review':Object.freeze({version:'1',purpose:'Check completeness of a least-privilege access request without granting access',unit:'access checklist'}),
 'incident-triage':Object.freeze({version:'1',purpose:'Classify supplied incident indicators and recommend non-destructive next steps',unit:'advisory severity'}),
 'trend-signal-analysis':Object.freeze({version:'1',purpose:'Compare bounded time-window signal counts while exposing sample, source and seasonality limitations',unit:'observed signals per day'}),
 'problem-validation-scorecard':Object.freeze({version:'1',purpose:'Summarize supplied anonymized problem-discovery observations without claiming market or willingness-to-pay validation',unit:'synthetic or supplied interview records'})
});

function normalizePortfolio(v){
 if(!exact(v,['weights','capacityDays','items'])||!exact(v.weights,['impact','urgency','strategicFit','feasibility'])||
    !int(v.capacityDays,1,3650)||!array(v.items,1,20)||!uniqueIds(v.items))fail('invalid portfolio input');
 const keys=['impact','urgency','strategicFit','feasibility'];
 if(!keys.every(k=>int(v.weights[k],0,100))||keys.reduce((n,k)=>n+v.weights[k],0)!==100)fail('portfolio weights must total 100');
 const items=v.items.map(x=>{
  if(!exact(x,['id','impact','urgency','strategicFit','feasibility','riskPenalty','estimatedDays'])||
     !int(x.impact,0,100)||!int(x.urgency,0,100)||!int(x.strategicFit,0,100)||
     !int(x.feasibility,0,100)||!int(x.riskPenalty,0,100)||!int(x.estimatedDays,1,3650))fail('invalid portfolio item');
  return {...x};
 });
 return {weights:{...v.weights},capacityDays:v.capacityDays,items};
}
function runPortfolio(v){
 const scored=v.items.map(item=>{
  const raw=Object.entries(v.weights).reduce((sum,[key,weight])=>sum+item[key]*weight,0)/100;
  return {id:item.id,priorityScore:Math.round(Math.max(0,Math.min(100,raw-item.riskPenalty))*100)/100,
   estimatedDays:item.estimatedDays,capacityFit:item.estimatedDays<=v.capacityDays};
 }).sort((a,b)=>b.priorityScore-a.priorityScore||a.id.localeCompare(b.id));
 return {items:scored,capacityDays:v.capacityDays,capacityFitCount:scored.filter(x=>x.capacityFit).length,
  decision:'ADVISORY_ONLY',founderApprovalRequired:true,marketValidated:false};
}

function normalizeEvidence(v){
 if(!exact(v,['asOf','items'])||!iso(v.asOf)||!array(v.items,1,100)||!uniqueIds(v.items))fail('invalid evidence register');
 const items=v.items.map(x=>{
  if(!exact(x,['id','reference','owner','observedAt','version','digest','status','ttlDays'])||
     !ref(x.reference)||!ref(x.owner)||!iso(x.observedAt)||!ref(x.version)||
     !/^[a-f0-9]{64}$/.test(x.digest)||!enumValue(x.status,['OBSERVED','TESTED','SYNTHETIC','PROPOSED','UNVERIFIED'])||
     !int(x.ttlDays,1,3650))fail('invalid evidence record');
  return {...x};
 });
 return {asOf:v.asOf,items};
}
function runEvidence(v){
 const now=Date.parse(v.asOf),records=v.items.map(item=>{
  const ageDays=Math.floor((now-Date.parse(item.observedAt))/86400000);
  const future=ageDays<0,stale=!future&&ageDays>item.ttlDays;
  const status=future||stale?'STALE':item.status;
  return {id:item.id,status,ageDays,complete:!future&&!stale&&item.status!=='UNVERIFIED'};
 });
 const counts=Object.fromEntries(['OBSERVED','TESTED','SYNTHETIC','PROPOSED','UNVERIFIED','STALE'].map(k=>[k,records.filter(x=>x.status===k).length]));
 return {records,counts,completeCount:records.filter(x=>x.complete).length,total:records.length,
  sourceTruthVerified:false,decision:'METADATA_ONLY'};
}

function normalizeContest(v){
 if(!exact(v,['requirements'])||!array(v.requirements,1,80)||!uniqueIds(v.requirements))fail('invalid contest requirements');
 const requirements=v.requirements.map(x=>{
  if(!exact(x,['id','outcome','officialSource','evidenceRef'])||
     !enumValue(x.outcome,['PASS','FAIL','UNVERIFIED'])||!bool(x.officialSource)||
     (x.evidenceRef!==null&&!ref(x.evidenceRef)))fail('invalid contest requirement');
  return {...x};
 });
 return {requirements};
}
function runContest(v){
 const failures=v.requirements.filter(x=>x.outcome==='FAIL');
 const unknown=v.requirements.filter(x=>x.outcome==='UNVERIFIED'||!x.officialSource||!x.evidenceRef);
 const status=failures.length?'FAIL':unknown.length?'HOLD':'READY_FOR_HUMAN_REVIEW';
 return {status,requirementCount:v.requirements.length,failedIds:failures.map(x=>x.id),
  unresolvedIds:unknown.map(x=>x.id),eligibilityDetermined:false,submissionAuthorized:false,
  officialEvidenceTruthVerified:false,founderApprovalRequired:true};
}

function normalizeRights(v){
 if(!exact(v,['assets'])||!array(v.assets,1,100)||!uniqueIds(v.assets))fail('invalid rights checklist');
 const assets=v.assets.map(x=>{
  if(!exact(x,['id','sourceRef','license','permissionRef','commercialUse','modification','attribution','attributionText','thirdPartyCleared','proposedCommercialUse','proposedModification'])||
     !ref(x.sourceRef)||!enumValue(x.license,['PUBLIC_DOMAIN','CC0','CC_BY','CC_BY_SA','CC_BY_NC','PROPRIETARY','UNKNOWN'])||
     (x.permissionRef!==null&&!ref(x.permissionRef))||
     !enumValue(x.commercialUse,['YES','NO','UNKNOWN'])||!enumValue(x.modification,['YES','NO','UNKNOWN'])||
     !enumValue(x.attribution,['REQUIRED','NOT_REQUIRED','UNKNOWN'])||
     (x.attributionText!==null&&!text(x.attributionText,300))||!bool(x.thirdPartyCleared)||!bool(x.proposedCommercialUse)||!bool(x.proposedModification))fail('invalid asset rights metadata');
  return {...x};
 });
 return {assets};
}
function runRights(v){
 const results=v.assets.map(a=>{
  const blocked=a.proposedCommercialUse&&a.commercialUse==='NO'||a.proposedModification&&a.modification==='NO';
  const missing=a.license==='UNKNOWN'||a.commercialUse==='UNKNOWN'||a.modification==='UNKNOWN'||
   a.attribution==='UNKNOWN'||a.permissionRef===null||!a.thirdPartyCleared||
   (a.attribution==='REQUIRED'&&!a.attributionText);
  return {id:a.id,status:blocked?'BLOCKED':missing?'HOLD':'READY_FOR_HUMAN_REVIEW'};
 });
 return {assets:results,readyCount:results.filter(x=>x.status==='READY_FOR_HUMAN_REVIEW').length,
  legalRightsVerified:false,publicationAuthorized:false,founderApprovalRequired:true};
}

const MIGRATION_FIELDS=['ownerAssigned','backupCreated','restoreTested','backwardCompatible','expandContract',
 'dataMigrationReversible','rollbackPlan','rollbackTested','observability','alerting','securityReview','loadTest','canaryPlan'];
function normalizeMigration(v){
 if(!exact(v,MIGRATION_FIELDS))fail('invalid migration checklist');
 if(!MIGRATION_FIELDS.every(k=>bool(v[k])))fail('migration checklist requires booleans');
 return Object.fromEntries(MIGRATION_FIELDS.map(k=>[k,v[k]]));
}
function runMigration(v){
 const missing=MIGRATION_FIELDS.filter(k=>!v[k]);
 return {status:missing.length?'HOLD':'READY_FOR_INDEPENDENT_REVIEW',missing,
  productionAuthorized:false,rollbackExecuted:false,founderApprovalRequired:true};
}

function normalizeAccess(v){
 if(!exact(v,['asOf','requests'])||!iso(v.asOf)||!array(v.requests,1,80)||!uniqueIds(v.requests))fail('invalid access requests');
 const requests=v.requests.map(x=>{
  if(!exact(x,['id','subjectRef','employmentState','identityVerified','purposeCode','scopes','leastPrivilege','expiresAt','independentApprover','revocationTested'])||
     !ref(x.subjectRef)||!enumValue(x.employmentState,['ACTIVE','CANDIDATE','UNKNOWN'])||
     !bool(x.identityVerified)||!enumValue(x.purposeCode,['PROJECT_READ','CONTEST_PREPARATION','SECURITY_RESPONSE','PLATFORM_OPERATIONS','FINANCE_ANALYSIS','RESEARCH'])||!array(x.scopes,1,10)||!x.scopes.every(s=>/^[a-z][a-z0-9:-]{1,79}$/.test(s))||
     new Set(x.scopes).size!==x.scopes.length||!bool(x.leastPrivilege)||!iso(x.expiresAt)||
     !bool(x.independentApprover)||!bool(x.revocationTested))fail('invalid access request');
  return {...x,scopes:[...x.scopes]};
 });
 return {asOf:v.asOf,requests};
}
function runAccess(v){
 const results=v.requests.map(x=>{
  const issues=[];
  if(x.employmentState!=='ACTIVE')issues.push('employment_not_active');
  if(!x.identityVerified)issues.push('identity_not_verified');
  if(!x.leastPrivilege)issues.push('least_privilege_not_confirmed');
  if(!x.independentApprover)issues.push('independent_approver_missing');
  if(!x.revocationTested)issues.push('revocation_not_tested');
  if(Date.parse(x.expiresAt)<=Date.parse(v.asOf))issues.push('expiry_not_future');
  return {id:x.id,status:issues.length?'HOLD':'CHECKLIST_COMPLETE',issues};
 });
 return {requests:results,grantAuthorized:false,identityTruthVerified:false,founderApprovalRequired:true};
}

function normalizeIncident(v){
 if(!exact(v,['incidents'])||!array(v.incidents,1,100)||!uniqueIds(v.incidents))fail('invalid incident input');
 const incidents=v.incidents.map(x=>{
  if(!exact(x,['id','dataSensitivity','exposure','persistence','serviceImpact','credentialExposure','thirdPartyImpact','evidencePreserved'])||
     !enumValue(x.dataSensitivity,['PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED'])||
     !enumValue(x.exposure,['NONE','SUSPECTED','CONFIRMED'])||
     !enumValue(x.persistence,['NONE','SUSPECTED','CONFIRMED'])||
     !enumValue(x.serviceImpact,['NONE','DEGRADED','OUTAGE'])||
     !bool(x.credentialExposure)||!bool(x.thirdPartyImpact)||!bool(x.evidencePreserved))fail('invalid incident indicators');
  return {...x};
 });
 return {incidents};
}
function runIncident(v){
 const results=v.incidents.map(x=>{
  let severity='LOW';
  if((x.dataSensitivity==='RESTRICTED'&&x.exposure==='CONFIRMED')||x.credentialExposure||
     x.serviceImpact==='OUTAGE'&&x.exposure==='CONFIRMED')severity='CRITICAL';
  else if(x.exposure==='CONFIRMED'||x.dataSensitivity==='CONFIDENTIAL'&&x.exposure==='SUSPECTED'||
     x.persistence==='CONFIRMED'||x.serviceImpact==='OUTAGE'||x.thirdPartyImpact)severity='HIGH';
  else if(x.exposure==='SUSPECTED'||x.persistence==='SUSPECTED'||x.serviceImpact==='DEGRADED'||
     x.dataSensitivity==='RESTRICTED'||x.credentialExposure)severity='MEDIUM';
  const actions=['preserve_original_evidence','record_timeline_and_scope','request_independent_security_review'];
  if(x.exposure!=='NONE'||x.credentialExposure)actions.push('propose_reversible_containment_for_human_approval');
  if(!x.evidencePreserved)actions.unshift('preserve_hashes_and_logs_before_changes');
  return {id:x.id,severity,actions};
 });
 return {incidents:results,containmentExecuted:false,externalNotificationSent:false,destructiveActionAuthorized:false};
}


const dayValue=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const daysBetween=(a,b)=>Math.floor((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000)+1;
function normalizeTrendWindow(v){
 if(!exact(v,['startDay','endDay','observations','uniqueSources','sampleSize','definitionId'])||
    !dayValue(v.startDay)||!dayValue(v.endDay)||v.endDay<v.startDay||
    !int(v.observations,0,1000000)||!int(v.uniqueSources,0,100000)||!int(v.sampleSize,1,1000000)||
    v.observations>v.sampleSize||v.uniqueSources>v.sampleSize||!ref(v.definitionId))fail('invalid trend window');
 return {...v};
}
function normalizeTrend(v){
 if(!exact(v,['asOf','baseline','current','minimumSampleSize','sourceIndependenceConfirmed','seasonalityAssessed'])||
    !dayValue(v.asOf)||!int(v.minimumSampleSize,1,1000000)||!bool(v.sourceIndependenceConfirmed)||!bool(v.seasonalityAssessed))fail('invalid trend analysis');
 const baseline=normalizeTrendWindow(v.baseline),current=normalizeTrendWindow(v.current);
 if(baseline.endDay>=current.startDay||current.endDay>v.asOf)fail('trend windows must be ordered and not future-dated');
 return {asOf:v.asOf,baseline,current,minimumSampleSize:v.minimumSampleSize,sourceIndependenceConfirmed:v.sourceIndependenceConfirmed,seasonalityAssessed:v.seasonalityAssessed};
}
function runTrend(v){
 const baselineDays=daysBetween(v.baseline.startDay,v.baseline.endDay),currentDays=daysBetween(v.current.startDay,v.current.endDay);
 const baselineRate=v.baseline.observations/baselineDays,currentRate=v.current.observations/currentDays;
 const relative=baselineRate===0?null:(currentRate-baselineRate)/baselineRate*100;
 const reasons=[];
 if(v.baseline.sampleSize<v.minimumSampleSize||v.current.sampleSize<v.minimumSampleSize)reasons.push('sample_below_minimum');
 if(v.baseline.uniqueSources<2||v.current.uniqueSources<2)reasons.push('source_diversity_low');
 if(v.baseline.definitionId!==v.current.definitionId)reasons.push('definition_mismatch');
 if(!v.sourceIndependenceConfirmed)reasons.push('source_independence_unverified');
 if(!v.seasonalityAssessed)reasons.push('seasonality_unassessed');
 const direction=baselineRate===0?(currentRate===0?'NO_CHANGE':'BASELINE_ZERO'):currentRate>baselineRate?'INCREASE':currentRate<baselineRate?'DECREASE':'NO_CHANGE';
 const round=n=>Math.round(n*10000)/10000;
 return {baselineRatePerDay:round(baselineRate),currentRatePerDay:round(currentRate),changePerDay:round(currentRate-baselineRate),
  relativeChangePercent:relative===null?null:Math.round(relative*100)/100,direction,status:reasons.length?'HOLD':'READY_FOR_INDEPENDENT_REVIEW',reasons,
  purchaseDemandValidated:false,causalEffectVerified:false,sourceTruthVerified:false,founderApprovalRequired:true};
}
function normalizeProblem(v){
 if(!exact(v,['records','minimumRecords','minimumDistinctSegments'])||!array(v.records,1,100)||
    !int(v.minimumRecords,1,100)||!int(v.minimumDistinctSegments,1,20)||!uniqueIds(v.records))fail('invalid problem scorecard');
 const records=v.records.map(x=>{
  if(!exact(x,['id','segmentCode','problemObserved','frequency','workaroundObserved','impactScore','alternativeObserved','sourceRef'])||
     typeof x.segmentCode!=='string'||!/^[A-Z0-9_-]{1,32}$/.test(x.segmentCode)||!bool(x.problemObserved)||
     !enumValue(x.frequency,['DAILY','WEEKLY','MONTHLY','RARE','UNKNOWN','NONE'])||!bool(x.workaroundObserved)||
     !int(x.impactScore,0,5)||!bool(x.alternativeObserved)||!ref(x.sourceRef))fail('invalid problem observation');
  if(x.problemObserved&&(x.frequency==='NONE'||x.impactScore<1)||!x.problemObserved&&(x.frequency!=='NONE'||x.impactScore!==0||x.workaroundObserved))fail('inconsistent problem observation');
  return {...x};
 });
 return {records,minimumRecords:v.minimumRecords,minimumDistinctSegments:v.minimumDistinctSegments};
}
function runProblem(v){
 const groups=new Map();
 for(const r of v.records){
  const g=groups.get(r.segmentCode)??{segmentCode:r.segmentCode,records:0,observed:0,repeated:0,workarounds:0,alternativeObserved:0,impactTotal:0};
  g.records++;
  if(r.problemObserved){g.observed++;g.impactTotal+=r.impactScore;if(['DAILY','WEEKLY','MONTHLY'].includes(r.frequency))g.repeated++;if(r.workaroundObserved)g.workarounds++;if(r.alternativeObserved)g.alternativeObserved++;}
  groups.set(r.segmentCode,g);
 }
 const segments=[...groups.values()].sort((a,b)=>a.segmentCode.localeCompare(b.segmentCode)).map(g=>({...g,averageImpact:g.observed?Math.round(g.impactTotal/g.observed*100)/100:null,impactTotal:undefined}));
 const observed=v.records.filter(x=>x.problemObserved),distinctSegments=groups.size;
 const missing=[];
 if(v.records.length<v.minimumRecords)missing.push('record_count_below_minimum');
 if(distinctSegments<v.minimumDistinctSegments)missing.push('segment_coverage_below_minimum');
 if(!observed.length)missing.push('no_observed_problem');
 return {status:missing.length?'HOLD':'READY_FOR_INDEPENDENT_REVIEW',recordCount:v.records.length,observedProblemCount:observed.length,
  repeatedProblemCount:observed.filter(x=>['DAILY','WEEKLY','MONTHLY'].includes(x.frequency)).length,
  workaroundObservedCount:observed.filter(x=>x.workaroundObserved).length,distinctSegments,segments,missing,
  problemValidated:false,willingnessToPayVerified:false,marketValidated:false,sourceTruthVerified:false,customerContactAuthorized:false,founderApprovalRequired:true};
}
export function normalizeDepartmentToolInput(tool,input){
 if(tool==='portfolio-priority')return normalizePortfolio(input);
 if(tool==='evidence-register')return normalizeEvidence(input);
 if(tool==='contest-requirement-audit')return normalizeContest(input);
 if(tool==='asset-rights-check')return normalizeRights(input);
 if(tool==='migration-readiness')return normalizeMigration(input);
 if(tool==='access-review')return normalizeAccess(input);
 if(tool==='incident-triage')return normalizeIncident(input);
 if(tool==='trend-signal-analysis')return normalizeTrend(input);
 if(tool==='problem-validation-scorecard')return normalizeProblem(input);
 fail('unknown department tool');
}
export function executeDepartmentTool(tool,input){
 const v=normalizeDepartmentToolInput(tool,input);let result;
 if(tool==='portfolio-priority')result=runPortfolio(v);
 else if(tool==='evidence-register')result=runEvidence(v);
 else if(tool==='contest-requirement-audit')result=runContest(v);
 else if(tool==='asset-rights-check')result=runRights(v);
 else if(tool==='migration-readiness')result=runMigration(v);
 else if(tool==='access-review')result=runAccess(v);
 else if(tool==='incident-triage')result=runIncident(v);
 else if(tool==='trend-signal-analysis')result=runTrend(v);
 else if(tool==='problem-validation-scorecard')result=runProblem(v);
 else fail('unknown department tool');
 return {kind:'deterministic_department_tool_result',tool,version:DEPARTMENT_TOOLS[tool].version,result,
  assertionsVerified:false,marketValidated:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
