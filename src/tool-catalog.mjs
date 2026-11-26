// Fixed deterministic implementations; no filesystem, shell, model, external network or credentials.
import {normalizePaperInput,simulatePaperInvestment} from './paper-investment.mjs';
import {normalizeSchedule,analyzeSchedule} from './schedule-analysis.mjs';
import {normalizeCashflow,forecastCashflow} from './cashflow-forecast.mjs';
export const LOCAL_TOOLS=Object.freeze({
 'sample-summary':Object.freeze({version:'1',purpose:'Descriptive analysis of supplied numeric sample',unit:'input units'}),
 'unit-economics':Object.freeze({version:'1',purpose:'Hypothetical KRW pricing and break-even scenario',unit:'KRW'}),
 'cashflow-forecast':Object.freeze({version:'1',purpose:'Finance cash reserve and downside forecast from supplied monthly assumptions',unit:'hypothetical KRW'}),
 'project-schedule':Object.freeze({version:'1',purpose:'Critical-path and slack analysis of supplied task duration estimates',unit:'minutes'}),
 'paper-investment':Object.freeze({version:'1',purpose:'Finance department: one-year virtual stock portfolio, hypothetical fees and taxes',unit:'virtual KRW'})
});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function normalizeToolInput(tool,v){
 if(tool==='cashflow-forecast')return normalizeCashflow(v);
 if(tool==='project-schedule'){const normalized=normalizeSchedule(v);analyzeSchedule(normalized);return normalized;}
 if(tool==='paper-investment'){const normalized=normalizePaperInput(v);simulatePaperInvestment(normalized);return normalized;}
 if(tool==='sample-summary'){
  if(!exact(v,['values'])||!Array.isArray(v.values)||v.values.length<1||v.values.length>1000||!v.values.every(n=>integer(n,-1000000000,1000000000)))throw Error('bounded integer sample required');
  return {values:[...v.values]};
 }
 if(tool==='unit-economics'){
  const keys=['priceKrw','variableCostKrw','fixedCostKrw','feeBps','units'];
  if(!exact(v,keys)||!keys.every(k=>integer(v[k],k==='priceKrw'?1:0,k==='feeBps'?10000:k==='units'?100000:1000000000)))throw Error('bounded integer scenario required');
  return Object.fromEntries(keys.map(k=>[k,v[k]]));
 }
 throw Error('unknown tool');
}
export function executeLocalTool(tool,version,input){
 if(!Object.hasOwn(LOCAL_TOOLS,tool)||LOCAL_TOOLS[tool].version!==version)throw Error('unknown tool version');
 const v=normalizeToolInput(tool,input);let result;
 if(tool==='cashflow-forecast')result=forecastCashflow(v);
 else if(tool==='project-schedule')result=analyzeSchedule(v);
 else if(tool==='paper-investment')result=simulatePaperInvestment(v);
 else if(tool==='sample-summary'){
  const sorted=[...v.values].sort((a,b)=>a-b),n=sorted.length,sum=sorted.reduce((s,x)=>s+x,0);
  result={count:n,sum,min:sorted[0],max:sorted[n-1],mean:sum/n,median:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2};
 }else{
  const feePerUnit=Math.ceil(v.priceKrw*v.feeBps/10000),contribution=v.priceKrw-v.variableCostKrw-feePerUnit;
  result={feePerUnitKrw:feePerUnit,contributionPerUnitKrw:contribution,scenarioRevenueKrw:v.priceKrw*v.units,scenarioNetKrw:contribution*v.units-v.fixedCostKrw,breakEvenUnits:contribution>0?Math.ceil(v.fixedCostKrw/contribution):null};
 }
 return {kind:'deterministic_tool_result',tool,version,result,inputVerified:false,marketValidated:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}

// Returns null for ordinary tasks, false for a configured but ineligible tool task.
// No result or source content is exposed by this admission check.
export function toolAdmission(db,w,taskId,taskVersion,actor=null){
 const plan=db.prepare("SELECT p.*,a.actor AS approver,pr.version AS pv,pr.data AS pd,pp.active AS proposer_active,ap.active AS approver_active FROM tool_plan p JOIN task t ON t.workspace=p.workspace AND t.id=p.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id LEFT JOIN tool_approval a ON a.workspace=p.workspace AND a.task_id=p.task_id AND a.task_version=p.task_version LEFT JOIN principal pp ON pp.workspace=p.workspace AND pp.id=p.actor LEFT JOIN principal ap ON ap.workspace=p.workspace AND ap.id=a.actor WHERE p.workspace=? AND p.task_id=? AND p.task_version=?").get(w,taskId,taskVersion);
 if(!plan)return db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=?').get(w,taskId)?false:null;
 const project=JSON.parse(plan.pd);
 return !!(plan.approver&&plan.proposer_active===1&&plan.approver_active===1&&plan.actor!==plan.approver&&plan.project_version===plan.pv&&project.kind==='internal'&&project.status==='active'&&Object.hasOwn(LOCAL_TOOLS,plan.tool)&&LOCAL_TOOLS[plan.tool].version===plan.version&&(!actor||![plan.actor,plan.approver].includes(actor)));
}
