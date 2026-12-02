import { DomainError } from './store.mjs';
import { People } from './people.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
export const PROVIDERS=Object.freeze([
 Object.freeze({id:'synthetic',mode:'local_fixture',status:'available_for_tests',external:false}),
 Object.freeze({id:'chatgpt_manual',mode:'manual_handoff',status:'available_for_user_handoff',external:false,billing:'existing_chatgpt_subscription',autonomous:false}),
 // School AI Hub flash-next (P4-A, src/ai-hub.mjs). Free daily credits; each real call still needs founder approval (D21).
 Object.freeze({id:'ai_hub',mode:'chat_completions',model:'flash-next',status:'blocked_pending_key_and_approval',external:true,billing:'school_free_daily_credits',paidBudgetKrw:0,keyEnv:'AIHUB_API_KEY'}),
 Object.freeze({id:'openai_api',mode:'responses_api',status:'blocked_zero_budget',external:true,billing:'separate_api_billing',paidBudgetKrw:0}),
 ...['codex','claude','opencode','orca'].map(id=>Object.freeze({id,mode:'unconfigured',status:'blocked_pending_verification',external:true}))
]);
const dayKst=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const dailyLimit=10; // conservative synthetic pilot only; not a vendor quota.
export class Providers{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 list(p){
  p=this.store.require(p,'work:read');
  return {providers:PROVIDERS,liveEnabled:false,paidBudget:0,syntheticDailyLimit:dailyLimit,
   syntheticUsed:this.db.prepare("SELECT COUNT(*) AS n FROM provider_reservation WHERE workspace=? AND day_kst=? AND provider='synthetic'").get(p.workspace,dayKst(this.clock())).n};
 }
 reserve(p,runId,input){
  p=this.store.require(p,'runtime:worker');
  if(!input||typeof input!=='object'||Object.keys(input).some(k=>!['provider','generation'].includes(k))||!Number.isInteger(input.generation)||input.generation<1)fail(400,'invalid reservation');
  if(input.provider!=='synthetic')fail(403,'live provider disabled');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const run=this.db.prepare('SELECT * FROM run WHERE workspace=? AND id=?').get(p.workspace,runId);
   if(!run)fail(404,'run not found');
   const now=this.clock();
   if(run.status!=='running'||run.lease_actor!==p.id||run.generation!==input.generation||run.lease_until<=now||!this.people.validLease(p,run))fail(409,'active authorized lease required');
   const task=this.db.prepare('SELECT t.data,p.data AS project FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,run.task_id);
   const project=JSON.parse(task.project),data=JSON.parse(task.data);
   if(project.kind!=='internal'||project.title!=='SYNTHETIC WORKER PILOT'||data.title!=='SYNTHETIC PACKET CHECK')fail(403,'synthetic packet only');
   if(this.db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,run.task_id,run.task_version))fail(403,'configured local tool cannot reserve a provider');
   const prior=this.db.prepare('SELECT * FROM provider_reservation WHERE workspace=? AND run_id=? AND generation=?').get(p.workspace,run.id,run.generation);
   if(prior)fail(409,'reservation already consumed or pending; do not rerun');
   const day=dayKst(now);
   const used=this.db.prepare("SELECT COUNT(*) AS n FROM provider_reservation WHERE workspace=? AND day_kst=? AND provider='synthetic'").get(p.workspace,day).n;
   if(used>=dailyLimit)fail(429,'synthetic daily limit reached');
   this.db.prepare("INSERT INTO provider_reservation VALUES(?,?,?,'synthetic','reserved',?,?,NULL)").run(p.workspace,run.id,run.generation,day,now);
   this.db.exec('COMMIT');
   return {provider:'synthetic',generation:run.generation,externalAuthorized:false,paidBudget:0};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
}
