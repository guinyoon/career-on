import {createHash} from 'node:crypto';
import {roleSlot} from './roster.mjs';
// Fixed deterministic implementations; no filesystem, shell, model, external network or credentials.
import {normalizePaperInput,simulatePaperInvestment} from './paper-investment.mjs';
import {normalizeSchedule,analyzeSchedule} from './schedule-analysis.mjs';
import {normalizeCashflow,forecastCashflow} from './cashflow-forecast.mjs';
import {normalizeConversion,compareConversions} from './conversion-analysis.mjs';
import {DEPARTMENT_TOOLS,normalizeDepartmentToolInput,executeDepartmentTool} from './department-tools.mjs';
export const LOCAL_TOOLS=Object.freeze({
 'sample-summary':Object.freeze({version:'1',purpose:'Descriptive analysis of supplied numeric sample',unit:'input units'}),
 'unit-economics':Object.freeze({version:'1',purpose:'Hypothetical KRW pricing and break-even scenario',unit:'KRW'}),
 'conversion-analysis':Object.freeze({version:'1',purpose:'Compare supplied conversion counts with approximate uncertainty intervals',unit:'proportion'}),
 'cashflow-forecast':Object.freeze({version:'1',purpose:'Finance cash reserve and downside forecast from supplied monthly assumptions',unit:'hypothetical KRW'}),
 'project-schedule':Object.freeze({version:'1',purpose:'Critical-path and slack analysis of supplied task duration estimates',unit:'minutes'}),
 'paper-investment':Object.freeze({version:'1',purpose:'Finance department: one-year virtual stock portfolio, hypothetical fees and taxes',unit:'virtual KRW'}),
 ...DEPARTMENT_TOOLS
});
// Bounded light V1 automation. Virtual investment remains outside V1.
export const V1_CODE_TOOLS=Object.freeze(['sample-summary','project-schedule','unit-economics','conversion-analysis','cashflow-forecast','portfolio-priority','evidence-register','contest-requirement-audit','asset-rights-check','migration-readiness','access-review','incident-triage','trend-signal-analysis','problem-validation-scorecard']);
// Shared policy for discovery, configuration, approval, admission and result verification.
// A candidate is a learning/selection hint, never an execution grant.
const TOOL_POLICY=Object.freeze({
 'sample-summary':{departments:null,role:null,optionalProject:false},
 'unit-economics':{departments:null,role:null,optionalProject:false},
 'conversion-analysis':{departments:['C','E','F','K'],role:null,optionalProject:false},
 'cashflow-forecast':{departments:['I'],role:null,optionalProject:false},
 'project-schedule':{departments:['B'],role:null,optionalProject:false},
 'paper-investment':{departments:['I'],role:'I-R006',optionalProject:true},
 'portfolio-priority':{departments:['A','B'],role:null,optionalProject:false},
 'evidence-register':{departments:['C','J','L'],role:null,optionalProject:false},
 'contest-requirement-audit':{departments:['D'],role:null,optionalProject:false},
 'asset-rights-check':{departments:['G'],role:null,optionalProject:false},
 'migration-readiness':{departments:['H'],role:null,optionalProject:false},
 'access-review':{departments:['M','N'],role:null,optionalProject:false},
 'incident-triage':{departments:['N'],role:null,optionalProject:false},
 'trend-signal-analysis':{departments:['E'],role:null,optionalProject:false},
 'problem-validation-scorecard':{departments:['F'],role:null,optionalProject:false}
});
if(Object.keys(LOCAL_TOOLS).sort().join(',')!==Object.keys(TOOL_POLICY).sort().join(','))throw Error('tool policy catalog mismatch');
export function roleMayConfigureTool(tool,task){
 if(typeof tool!=='string'||!Object.hasOwn(TOOL_POLICY,tool)||!task)return false;
 const role=roleSlot(task.roleSlot),rule=TOOL_POLICY[tool];
 return !!(role&&role.department===task.department&&(!rule.departments||rule.departments.includes(role.department))&&(!rule.role||rule.role===role.id));
}
export function toolCandidatesForRole(id){
 const role=roleSlot(id);if(!role)return [];
 return Object.entries(LOCAL_TOOLS).filter(([tool])=>roleMayConfigureTool(tool,{department:role.department,roleSlot:role.id})).map(([tool,meta])=>({tool,...meta,optionalProject:TOOL_POLICY[tool].optionalProject,requiresApprovedPlan:true,requiresCurrentGrant:true,executionAuthorized:false,competenceVerified:false}));
}

const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function normalizeToolInput(tool,v){
 if(Object.hasOwn(DEPARTMENT_TOOLS,tool))return normalizeDepartmentToolInput(tool,v);
 if(tool==='conversion-analysis')return normalizeConversion(v);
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
 if(Object.hasOwn(DEPARTMENT_TOOLS,tool))result=executeDepartmentTool(tool,v).result;
 else if(tool==='conversion-analysis')result=compareConversions(v);
 else if(tool==='cashflow-forecast')result=forecastCashflow(v);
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

const sha=s=>createHash('sha256').update(s).digest('hex');
export function toolPlanValid(plan,taskData){
 try{
  if(!plan||!Object.hasOwn(LOCAL_TOOLS,plan.tool)||LOCAL_TOOLS[plan.tool].version!==plan.version)return false;
  const value=normalizeToolInput(plan.tool,JSON.parse(plan.input));
  if(JSON.stringify(value)!==plan.input)return false;
  if(!roleMayConfigureTool(plan.tool,taskData))return false;
  return plan.digest===sha(JSON.stringify([plan.tool,plan.version,plan.input,plan.task_id,plan.task_version,plan.project_version]));
 }catch{return false;}
}
export function verifyToolResult(db,w,runId,generation,taskId,taskVersion,body,author){
 const admission=toolAdmission(db,w,taskId,taskVersion,author);
 if(admission===null)return true;
 if(!admission)return false;
 const plan=db.prepare('SELECT * FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(w,taskId,taskVersion);
 const receipt=db.prepare('SELECT * FROM tool_receipt WHERE workspace=? AND run_id=? AND generation=?').get(w,runId,generation);
 const claim=db.prepare("SELECT actor FROM run_log WHERE workspace=? AND run_id=? AND action='claimed' ORDER BY seq DESC LIMIT 1").get(w,runId);
 if(!plan||!receipt||!claim||claim.actor!==author||receipt.actor!==author||receipt.tool!==plan.tool||receipt.version!==plan.version||receipt.input_digest!==plan.digest||receipt.result_digest!==sha(body))return false;
 try{return JSON.stringify({...executeLocalTool(plan.tool,plan.version,JSON.parse(plan.input)),inputDigest:plan.digest})===body;}catch{return false;}
}

// Returns null for ordinary tasks, false for a configured but ineligible tool task.
// No result or source content is exposed by this admission check.
export function toolAdmission(db,w,taskId,taskVersion,actor=null){
 const plan=db.prepare("SELECT p.*,a.actor AS approver,pr.version AS pv,pr.data AS pd,t.data AS td,pp.active AS proposer_active,ap.active AS approver_active FROM tool_plan p JOIN task t ON t.workspace=p.workspace AND t.id=p.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id LEFT JOIN tool_approval a ON a.workspace=p.workspace AND a.task_id=p.task_id AND a.task_version=p.task_version LEFT JOIN principal pp ON pp.workspace=p.workspace AND pp.id=p.actor LEFT JOIN principal ap ON ap.workspace=p.workspace AND ap.id=a.actor WHERE p.workspace=? AND p.task_id=? AND p.task_version=?").get(w,taskId,taskVersion);
 if(!plan)return db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=?').get(w,taskId)?false:null;
 let project,task;try{project=JSON.parse(plan.pd);task=JSON.parse(plan.td);}catch{return false;}
 return !!(toolPlanValid(plan,task)&&plan.approver&&plan.proposer_active===1&&plan.approver_active===1&&plan.actor!==plan.approver&&plan.project_version===plan.pv&&project.kind==='internal'&&project.status==='active'&&Object.hasOwn(LOCAL_TOOLS,plan.tool)&&LOCAL_TOOLS[plan.tool].version===plan.version&&(!actor||![plan.actor,plan.approver].includes(actor)));
}
