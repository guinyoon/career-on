import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {Ops} from './ops.mjs';
import {LOCAL_TOOLS,normalizeToolInput,executeLocalTool,toolPlanValid} from './tool-catalog.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
export class LocalTools{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.ops=new Ops(store,{clock});}
 task(p,id,version){
  const t=this.db.prepare('SELECT t.*,p.version AS pv,p.data AS pd FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,text(id,80,'task id'));
  if(!t)fail(404,'task not found');
  if(t.version!==version||!['open','rework'].includes(t.status)||JSON.parse(t.pd).kind!=='internal'||JSON.parse(t.pd).status!=='active'||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,id,version)||this.db.prepare('SELECT 1 FROM creative_brief WHERE workspace=? AND task_id=?').get(p.workspace,id))fail(409,'current unqueued internal task required');
  return t;
 }
 configure(p,input){
  p=this.store.require(p,'tool:configure');exact(input,['taskId','taskVersion','tool','input']);
  let value;try{value=normalizeToolInput(input.tool,input.input);}catch{fail(400,'invalid local tool input');}
  return this.ops.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion),serialized=JSON.stringify(value),version=LOCAL_TOOLS[input.tool].version;
   if(input.tool==='conversion-analysis'&&!['C','E','F','K'].includes(JSON.parse(t.data).department))fail(403,'conversion analysis belongs to research, trend, business or marketing');
   if(input.tool==='cashflow-forecast'&&JSON.parse(t.data).department!=='I')fail(403,'cashflow forecasting belongs to finance department I');
   if(input.tool==='project-schedule'&&JSON.parse(t.data).department!=='B')fail(403,'schedule analysis belongs to operations department B');
   if(input.tool==='paper-investment'&&JSON.parse(t.data).roleSlot!=='I-R006')fail(403,'investment analysis belongs to finance role I-R006');
   const digest=sha(JSON.stringify([input.tool,version,serialized,t.id,t.version,t.pv]));
   if(this.db.prepare('SELECT 1 FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'immutable tool plan');
   this.db.prepare('INSERT INTO tool_plan VALUES(?,?,?,?,?,?,?,?,?,?)').run(p.workspace,t.id,t.version,t.pv,input.tool,version,serialized,digest,p.id,this.clock());
   return {taskId:t.id,taskVersion:t.version,digest,approved:false,externalAuthorized:false};
  });
 }
 approve(p,input){
  p=this.store.require(p,'tool:approve');exact(input,['taskId','taskVersion','digest']);
  return this.ops.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion),plan=this.db.prepare('SELECT * FROM tool_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
   if(!toolPlanValid(plan,JSON.parse(t.data))||plan.digest!==input.digest||plan.project_version!==t.pv||!active(this.db,p.workspace,plan.actor))fail(409,'current plan required');
   if(plan.actor===p.id)fail(403,'independent tool approval required');
   if(this.db.prepare('SELECT 1 FROM tool_approval WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'approval immutable');
   this.db.prepare('INSERT INTO tool_approval VALUES(?,?,?,?,?)').run(p.workspace,t.id,t.version,p.id,this.clock());
   return {taskId:t.id,taskVersion:t.version,approved:true,externalAuthorized:false};
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  return {catalog:LOCAL_TOOLS,plans:this.db.prepare('SELECT p.task_id,p.task_version,p.project_version,p.tool,p.version,p.digest,a.actor AS approver FROM tool_plan p LEFT JOIN tool_approval a ON a.workspace=p.workspace AND a.task_id=p.task_id AND a.task_version=p.task_version WHERE p.workspace=? ORDER BY p.at,p.task_id LIMIT 200').all(p.workspace),liveModelsEnabled:false,externalAuthorized:false};
 }
 execute(p,id,input){
  p=this.store.require(p,'runtime:worker');exact(input,['generation']);
  if(!Number.isSafeInteger(input.generation)||input.generation<1)fail(400,'generation required');
  return this.ops.tx(()=>{
   const r=this.ops.lease(p,id,input.generation),now=this.clock();
   const plan=this.db.prepare('SELECT p.*,a.actor AS approver,t.project_id,pr.version AS pv,pr.data AS pd FROM tool_plan p JOIN tool_approval a ON a.workspace=p.workspace AND a.task_id=p.task_id AND a.task_version=p.task_version JOIN task t ON t.workspace=p.workspace AND t.id=p.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE p.workspace=? AND p.task_id=? AND p.task_version=?').get(p.workspace,r.task_id,r.task_version);
   if(!plan||plan.project_version!==plan.pv||JSON.parse(plan.pd).kind!=='internal'||JSON.parse(plan.pd).status!=='active'||!active(this.db,p.workspace,plan.actor)||!active(this.db,p.workspace,plan.approver)||[plan.actor,plan.approver].includes(p.id)||plan.actor===plan.approver)fail(409,'current independently approved tool plan required');
   if(plan.digest!==sha(JSON.stringify([plan.tool,plan.version,plan.input,plan.task_id,plan.task_version,plan.project_version])))fail(409,'tool plan integrity mismatch');
   const value=executeLocalTool(plan.tool,plan.version,JSON.parse(plan.input)),body=JSON.stringify({...value,inputDigest:plan.digest});
   this.db.prepare('INSERT INTO tool_receipt VALUES(?,?,?,?,?,?,?,?,?)').run(p.workspace,r.id,r.generation,plan.tool,plan.version,plan.digest,sha(body),p.id,now);
   this.db.prepare("UPDATE run SET status='result_ready',lease_actor=NULL,lease_until=NULL,updated_at=?,result=?,last_error=NULL WHERE workspace=? AND id=?").run(now,body,p.workspace,r.id);
   this.ops.log(p,r.id,'result_ready','deterministic-tool:'+plan.tool);
   return {status:'result_ready',runId:r.id,externalAuthorized:false};
  });
 }
}
