import {randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {Ops} from './ops.mjs';

const fail=(status,message)=>{throw new DomainError(status,message);};
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const providers=new Set(['openai','anthropic','google','qwen','codex','claude','opencode','orca']);
const authMethods=new Set(['oauth','api_key_reference','service_account','cli_session_reference']);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const safeRef=v=>v===null||typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{2,119}$/.test(v)&&!/(?:sk-|bearer|password|secret|token|@)/i.test(v);
const scopes=v=>Array.isArray(v)&&v.length<=20&&v.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(x))&&new Set(v).size===v.length;

export class AgentAccounts{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});this.ops=new Ops(store,{clock,authorization:this.people});}
 audit(p,accountId,action,detail={}){
  this.db.prepare('INSERT INTO agent_provider_account_audit(workspace,account_id,actor,action,at,detail) VALUES(?,?,?,?,?,?)')
   .run(p.workspace,accountId,p.id,action,this.clock(),JSON.stringify(detail));
 }
 eligibleEmployee(workspace,employeeId){
  if(!id(employeeId))fail(400,'invalid employee id');
  const e=this.db.prepare('SELECT e.*,p.active AS principal_active,s.state AS service_state FROM employee e JOIN principal p ON p.id=e.principal_id AND p.workspace=e.workspace LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? AND e.id=?').get(workspace,employeeId);
  if(!e)fail(404,'employee not found');
  if(e.principal_active!==1||!['active','service'].includes(e.state)||e.state==='service'&&e.service_state!=='active')fail(409,'active employee or service identity required');
  return e;
 }
 register(p,input){
  p=this.store.require(p,'agent-account:manage');
  if(!exact(input,['employeeId','provider','accountLabel','accountRef','authMethod','requestedScopes']))fail(400,'invalid provider account fields');
  const employee=this.eligibleEmployee(p.workspace,input.employeeId);
  if(!providers.has(input.provider)||!authMethods.has(input.authMethod)||!safeRef(input.accountRef)||!scopes(input.requestedScopes))fail(400,'invalid provider account metadata');
  if(input.provider==='codex'&&!['oauth','cli_session_reference'].includes(input.authMethod))fail(400,'Codex uses its isolated ChatGPT CLI session, not an API-key reference');
  const accountLabel=text(input.accountLabel,80,'account label');
  const accountId='PAC-'+randomUUID(),now=this.clock();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   if(this.db.prepare('SELECT 1 FROM agent_provider_account WHERE workspace=? AND employee_id=? AND provider=? AND account_ref IS ?').get(p.workspace,employee.id,input.provider,input.accountRef))fail(409,'provider account already registered for this employee');
   this.db.prepare("INSERT INTO agent_provider_account VALUES(?,?,?,?,?,?,?,?,'pending_connection',?,?,NULL,NULL,NULL)")
    .run(p.workspace,accountId,employee.id,input.provider,accountLabel,input.accountRef,input.authMethod,JSON.stringify(input.requestedScopes),p.id,now);
   this.audit(p,accountId,'registered',{provider:input.provider,employeeId:employee.id,authMethod:input.authMethod});
   this.db.exec('COMMIT');
  }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');if(String(e.message).includes('UNIQUE constraint failed'))fail(409,'provider account already registered for this employee');throw e;}
  return {id:accountId,employeeId:employee.id,provider:input.provider,accountLabel,accountRef:input.accountRef,authMethod:input.authMethod,requestedScopes:[...input.requestedScopes],status:'pending_connection',connected:false,credentialStored:false,providerHandshakeVerified:false};
 }
 list(p){
  p=this.store.require(p,'agent-account:read');
  return this.db.prepare('SELECT a.id,a.employee_id AS employeeId,e.role_slot AS roleSlot,a.provider,a.account_label AS accountLabel,a.account_ref AS accountRef,a.auth_method AS authMethod,a.requested_scopes AS requestedScopes,a.status,a.created_by AS createdBy,a.created_at AS createdAt,a.verified_at AS verifiedAt,a.expires_at AS expiresAt,a.revoked_at AS revokedAt FROM agent_provider_account a JOIN employee e ON e.workspace=a.workspace AND e.id=a.employee_id WHERE a.workspace=? ORDER BY e.role_slot,a.provider,a.created_at')
   .all(p.workspace).map(x=>({...x,requestedScopes:JSON.parse(x.requestedScopes),connected:x.status==='connected'&&x.verifiedAt!==null&&x.revokedAt===null,credentialStored:false,providerHandshakeVerified:x.verifiedAt!==null}));
 }

 observeCliSession(p,accountId,input){
  p=this.store.require(p,'agent-account:manage');
  if(!exact(input,['employeeId','profileId','profilePrepared','authenticated','accountType']))fail(400,'invalid CLI session observation');
  if(!id(input.employeeId)||input.profileId!==input.employeeId||input.profilePrepared!==true||typeof input.authenticated!=='boolean'||(input.authenticated&&input.accountType!=='chatgpt')||(!input.authenticated&&input.accountType!==null))fail(400,'exact isolated profile observation required');
  const employee=this.eligibleEmployee(p.workspace,input.employeeId);
  const row=this.db.prepare('SELECT * FROM agent_provider_account WHERE workspace=? AND id=?').get(p.workspace,accountId);
  if(!row)fail(404,'provider account not found');
  if(row.employee_id!==employee.id||row.provider!=='codex'||!['oauth','cli_session_reference'].includes(row.auth_method))fail(403,'Codex account and employee profile must match');
  if(row.status==='revoked')fail(409,'revoked account must be re-registered');
  const status=input.authenticated?'connected':'pending_connection',now=this.clock();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.db.prepare('UPDATE agent_provider_account SET status=?,verified_at=?,expires_at=NULL WHERE workspace=? AND id=?').run(status,input.authenticated?now:null,p.workspace,accountId);
   this.audit(p,accountId,input.authenticated?'cli_session_verified':'cli_session_pending',{employeeId:employee.id,profileId:input.profileId,accountType:input.accountType,credentialStore:'isolated-docker-volume',modelCalled:false});
   this.db.exec('COMMIT');
  }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e;}
  return {id:accountId,employeeId:employee.id,status,connected:input.authenticated,verifiedAt:input.authenticated?now:null,credentialStored:false,credentialStore:'isolated-docker-volume',modelCalled:false,executionAuthorized:false};
 }
 disconnectCliSession(p,accountId,input){
  p=this.store.require(p,'agent-account:manage');
  if(!exact(input,['employeeId','profileId','profileDestroyed'])||!id(input.employeeId)||input.profileId!==input.employeeId||input.profileDestroyed!==true)fail(400,'verified isolated profile destruction required');
  const employee=this.eligibleEmployee(p.workspace,input.employeeId);
  const row=this.db.prepare('SELECT * FROM agent_provider_account WHERE workspace=? AND id=?').get(p.workspace,accountId);
  if(!row)fail(404,'provider account not found');
  if(row.employee_id!==employee.id||row.provider!=='codex')fail(403,'Codex account and employee profile must match');
  const now=this.clock();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.db.prepare("UPDATE agent_provider_account SET status='revoked',revoked_at=?,verified_at=NULL WHERE workspace=? AND id=?").run(now,p.workspace,accountId);
   this.audit(p,accountId,'local_cli_profile_destroyed',{employeeId:employee.id,profileId:input.profileId,localProfileDestroyed:true,providerAccountRevoked:false});
   this.db.exec('COMMIT');
  }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e;}
  return {id:accountId,status:'revoked',connected:false,localProfileDestroyed:true,providerAccountRevoked:false,modelCalled:false};
 }
 revoke(p,accountId){
  p=this.store.require(p,'agent-account:manage');
  if(typeof accountId!=='string'||!/^PAC-[0-9a-f-]{36}$/.test(accountId))fail(400,'invalid provider account id');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT status FROM agent_provider_account WHERE workspace=? AND id=?').get(p.workspace,accountId);
   if(!row)fail(404,'provider account not found');
   if(row.status!=='revoked'){
    const now=this.clock();this.db.prepare("UPDATE agent_provider_account SET status='revoked',revoked_at=? WHERE workspace=? AND id=?").run(now,p.workspace,accountId);
    this.audit(p,accountId,'revoked',{previousStatus:row.status,credentialStore:'not_configured'});
   }
   this.db.exec('COMMIT');
   return {id:accountId,status:'revoked',connected:false,credentialRevoked:false,credentialStore:'not_configured'};
  }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e;}
 }
 recordActivity(p,accountId,input){
  const worker=this.people.worker(p);
  if(!exact(input,['taskId','runId','generation','providerRequestId','model','action','status','inputDigest','outputDigest','inputTokens','outputTokens','costMicros','currency','metadata']))fail(400,'invalid provider activity fields');
  if(!id(input.taskId)||!id(input.runId)||!Number.isSafeInteger(input.generation)||input.generation<1)fail(400,'exact task, run and generation required');
  const lease=this.ops.lease(p,input.runId,input.generation);
  if(lease.task_id!==input.taskId||lease.lease_actor!==p.id)fail(409,'provider activity must match the current task lease');
  const account=this.db.prepare('SELECT * FROM agent_provider_account WHERE workspace=? AND id=?').get(p.workspace,accountId);
  if(!account)fail(404,'provider account not found');
  if(account.employee_id!==worker.id)fail(403,'provider account is not assigned to this worker');
  if(account.status!=='connected'||account.verified_at===null||account.revoked_at!==null||account.expires_at!==null&&account.expires_at<=this.clock())fail(409,'verified, unexpired connected provider account required');
  if(typeof input.providerRequestId!=='string'||!/^[A-Za-z0-9._:-]{1,160}$/.test(input.providerRequestId))fail(400,'provider request id required');
  if(typeof input.model!=='string'||!/^[A-Za-z0-9._:/-]{1,120}$/.test(input.model)||!['generate','tool_call','embed','classify','review'].includes(input.action)||!['succeeded','failed','blocked','timed_out'].includes(input.status))fail(400,'invalid provider action');
  if(!digest(input.inputDigest)||(input.outputDigest!==null&&!digest(input.outputDigest)))fail(400,'activity digest required');
  for(const k of ['inputTokens','outputTokens','costMicros'])if(input[k]!==null&&(!Number.isSafeInteger(input[k])||input[k]<0))fail(400,'invalid usage');
  if(input.currency!==null&&!['KRW','USD'].includes(input.currency)||input.costMicros===null&&input.currency!==null||input.costMicros!==null&&input.currency===null)fail(400,'invalid cost currency');
  const meta=input.metadata;
  if(!meta||typeof meta!=='object'||Array.isArray(meta)||Object.keys(meta).some(k=>!['latencyMs','usageSource','billingSource','region','finishReason'].includes(k)))fail(400,'invalid activity metadata');
  if(meta.latencyMs!==undefined&&(!Number.isSafeInteger(meta.latencyMs)||meta.latencyMs<0||meta.latencyMs>3600000))fail(400,'invalid latency');
  for(const k of ['usageSource','billingSource','region','finishReason'])if(meta[k]!==undefined&&(typeof meta[k]!=='string'||meta[k].length>80))fail(400,'invalid metadata value');
  const old=this.db.prepare('SELECT * FROM provider_activity WHERE workspace=? AND account_id=? AND provider_request_id=?').get(p.workspace,accountId,input.providerRequestId);
  if(old){
   const same=old.employee_id===worker.id&&old.task_id===input.taskId&&old.run_id===input.runId&&old.model===input.model&&old.action===input.action&&old.status===input.status&&old.input_digest===input.inputDigest&&old.output_digest===input.outputDigest&&old.input_tokens===input.inputTokens&&old.output_tokens===input.outputTokens&&old.cost_micros===input.costMicros&&old.currency===input.currency&&old.metadata===JSON.stringify(meta);
   if(!same)fail(409,'provider request id conflict');
   return {id:old.id,accountId,employeeId:worker.id,provider:account.provider,model:input.model,status:old.status,at:old.at,contentStored:false,replayed:true};
  }
  const activityId='PACT-'+randomUUID(),now=this.clock();
  this.db.prepare('INSERT INTO provider_activity VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(p.workspace,activityId,accountId,worker.id,input.taskId,input.runId,input.providerRequestId,input.model,input.action,input.status,input.inputDigest,input.outputDigest,input.inputTokens,input.outputTokens,input.costMicros,input.currency,now,JSON.stringify(meta));
  return {id:activityId,accountId,employeeId:worker.id,provider:account.provider,model:input.model,status:input.status,at:now,contentStored:false,replayed:false};
 }
 activity(p,employeeId=null){
  p=this.store.require(p,'agent-account:read');
  if(employeeId!==null&&!id(employeeId))fail(400,'invalid employee id');
  return this.db.prepare('SELECT a.id,a.account_id AS accountId,a.employee_id AS employeeId,a.task_id AS taskId,a.run_id AS runId,a.provider_request_id AS providerRequestId,a.model,a.action,a.status,a.input_digest AS inputDigest,a.output_digest AS outputDigest,a.input_tokens AS inputTokens,a.output_tokens AS outputTokens,a.cost_micros AS costMicros,a.currency,a.at,a.metadata FROM provider_activity a WHERE a.workspace=? AND (? IS NULL OR a.employee_id=?) ORDER BY a.at DESC,a.id LIMIT 200')
   .all(p.workspace,employeeId,employeeId).map(x=>({...x,metadata:JSON.parse(x.metadata),rawPromptStored:false,rawResponseStored:false}));
 }
}
