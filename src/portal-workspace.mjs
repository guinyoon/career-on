// Founder-only loopback bridge. Credentials and owner binding never come from browser input.
import {validateContract} from './contract-validate.mjs';
import {USER_REF} from './api-v1/personal-data.mjs';
import {ERROR_CODES} from './api-v1/errors.mjs';
import {createMobileEntryClient, MobileEntryError, parseMobileEntryBase} from './mobile-entry-client.mjs';
export const PORTAL_WORKSPACE_COMMANDS=Object.freeze({opportunities:'opportunity.search',opportunity:'opportunity.get',checklist:'prep.checklist',plan:'prep.plan',prepare:'prep.request',request:'proposal.list',proposal:'proposal.get',decide:'proposal.decide'});
const MOBILE_COMMANDS=new Set(['company.status','factory.status','factory.pause','team.tasks','review.results','task.resume','task.stop','opportunity.search']);
const oid=/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u,key=/^[A-Za-z0-9_-]{8,80}$/u,pid=/^PRP-[a-f0-9]{40}$/u;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,required,optional=[])=>object(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const matches=(pattern,value)=>typeof value==='string'&&pattern.test(value);
const int=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=1&&x<=max;
const fail=(code,status=400)=>({status,body:{error:{code}}});
function configure(env){
 const base=env.CAREERON_PORTAL_WORKSPACE_API,token=env.CAREERON_PORTAL_WORKSPACE_TOKEN,userRef=env.CAREERON_PORTAL_WORKSPACE_USER_REF;
 try{const u=new URL(base);if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/u.test(base)||!u.port||u.username||u.password||u.search||u.hash||!Number(u.port)||!/^[-A-Za-z0-9_]{32,256}$/u.test(token)||!USER_REF.test(userRef))return null;
  return{base:u.origin,token,userRef};
 }catch{return null;}
}
function description(action,x,userRef){
 const query={},result={method:'GET',query};
 if(action==='opportunities'&&exact(x,[],['cursor','limit','state'])){
  if(x.limit!==undefined&&!int(x.limit,100)||x.cursor!==undefined&&(typeof x.cursor!=='string'||x.cursor.length>512)||x.state!==undefined&&!['open','needs_review','closed','cancelled'].includes(x.state))return null;
  return{...result,path:'/v1/opportunities',query:x};
 }
 if((action==='opportunity'||action==='checklist')&&exact(x,['opportunityId'])&&matches(oid,x.opportunityId))return{...result,path:'/v1/opportunities/'+encodeURIComponent(x.opportunityId)+(action==='checklist'?'/preparation-checklist':'')};
 if(action==='plan'&&exact(x,['opportunityId','revision','deadlineId','durationMinutes'],['bufferMinutes'])&&matches(oid,x.opportunityId)&&int(x.revision)&&typeof x.deadlineId==='string'&&x.deadlineId.length>=1&&x.deadlineId.length<=160&&int(x.durationMinutes,525600)&&Number.isSafeInteger(x.bufferMinutes??0)&&(x.bufferMinutes??0)>=0&&(x.bufferMinutes??0)<=525600)return{...result,path:'/v1/opportunities/'+encodeURIComponent(x.opportunityId)+'/preparation-plan',query:{revision:x.revision,deadlineId:x.deadlineId,tasks:JSON.stringify([{id:'prepare',durationMinutes:x.durationMinutes,predecessors:[]}]),bufferMinutes:x.bufferMinutes??0}};
 if(action==='request'&&exact(x,['requestId'])&&matches(key,x.requestId))return{...result,path:'/v1/prep-requests/'+encodeURIComponent(x.requestId),query:{userRef}};
 if(action==='proposal'&&exact(x,['proposalId'],['version'])&&matches(pid,x.proposalId)&&(x.version===undefined||int(x.version)))return{...result,path:'/v1/proposals/'+x.proposalId,query:{userRef,...(x.version===undefined?{}:{version:x.version})}};
 if(action==='prepare'&&exact(x,['requestId','opportunityId','revision','confirmed'],['minimalConditions'])&&x.confirmed===true){
  const body={schemaVersion:1,requestId:x.requestId,opportunityId:x.opportunityId,revision:x.revision,userRef,minimalConditions:x.minimalConditions??{},requestedAction:'draft_proposal'};
  if(validateContract('prep-request',body))return{method:'POST',path:'/v1/prep-requests',body};
 }
 if(action==='decide'&&exact(x,['proposalId','version','digest','decision','idempotencyKey','confirmed'])&&x.confirmed===true){
  const {confirmed,...values}=x,body={schemaVersion:1,...values,scope:'development',userRef};
  if(validateContract('decision',body))return{method:'POST',path:'/v1/decisions',body};
 }
 return null;
}
function project(action,body,x){
 if(!object(body))throw Error('invalid response');
 const contract={prepare:'prep.request',request:'proposal.list',decide:'proposal.decide'}[action];
 if(contract){if(!validateContract('command-io',{schemaVersion:1,command:contract,direction:'result',value:body}))throw Error('invalid response');return body;}
 if(action==='proposal'){if(!validateContract('proposal',body)||body.proposalId!==x.proposalId||x.version!==undefined&&body.version!==x.version)throw Error('invalid response');return body;}
 if(action==='opportunity'){if(!validateContract('opportunity',body)||body.opportunityId!==x.opportunityId)throw Error('invalid response');return body;}
 if(action==='opportunities'){
  if(!Array.isArray(body.items)||body.items.length>100||body.items.some(item=>!validateContract('opportunity',item))||!(body.nextCursor===null||typeof body.nextCursor==='string'&&body.nextCursor.length<=512))throw Error('invalid response');
  return{schemaVersion:1,items:body.items,nextCursor:body.nextCursor};
 }
 if(action==='checklist'){
  if(body.opportunityId!==x.opportunityId||!int(body.revision)||!Array.isArray(body.items)||body.items.length>20)throw Error('invalid response');
  return{opportunityId:body.opportunityId,revision:body.revision,items:body.items,schoolNominationDeadlines:body.schoolNominationDeadlines??[]};
 }
 if(action==='plan'){
  if(body.opportunityId!==x.opportunityId||body.revision!==x.revision||!Array.isArray(body.stages)||body.stages.length>24||!Number.isFinite(Date.parse(body.startsAt))||!Number.isFinite(Date.parse(body.planningCutoffAt)))throw Error('invalid response');
  return Object.fromEntries(['opportunityId','revision','deadline','cutoffBasis','startsAt','planningCutoffAt','estimatedDurationMinutes','actualDurationVerified','stages'].map(k=>[k,body[k]]));
 }
 throw Error('unknown response');
}
export function createPortalWorkspace({env=process.env,fetchImpl=fetch,timeoutMs=3000}={}){
 const configuration=configure(env);
 let mobileEntryClient=null;
 if(env.CAREERON_PORTAL_MOBILE_ENTRY_ENABLED==='true'){
  try{
   const token=env.CAREERON_PORTAL_MOBILE_ENTRY_TOKEN,base=parseMobileEntryBase(env.CAREERON_PORTAL_MOBILE_ENTRY_API);
   if(/^[A-Za-z0-9_-]{32,256}$/u.test(token??'')&&token!==env.CAREERON_PORTAL_WORKSPACE_TOKEN)mobileEntryClient=createMobileEntryClient({base,token,timeoutMs,maxResponseBytes:65536,fetchImpl});
  }catch{}
 }
 return async(action,input={})=>{
  if(action==='mobileSubmit'||action==='mobileStatus'){
   if(!mobileEntryClient)return fail('workspace_unavailable',503);
   if(action==='mobileSubmit'){
    if(!exact(input,['command','payload','idempotencyKey'],['ttlMs'])||!MOBILE_COMMANDS.has(input.command)||!object(input.payload)||!matches(/^[A-Za-z0-9._:-]{8,160}$/u,input.idempotencyKey)||input.ttlMs!==undefined&&(!Number.isSafeInteger(input.ttlMs)||input.ttlMs<1000||input.ttlMs>900000))return fail('invalid_field');
    try{return{status:202,body:await mobileEntryClient.submit({command:input.command,payload:input.payload,idempotencyKey:input.idempotencyKey,ttlMs:input.ttlMs})};}
    catch(error){if(error instanceof MobileEntryError){const code=error.retryable?'outcome_unknown':error.code;return fail(Object.hasOwn(ERROR_CODES,code)?code:'workspace_unavailable',Object.hasOwn(ERROR_CODES,code)?ERROR_CODES[code]:503);}return fail('outcome_unknown',503);}
   }
   if(!exact(input,['commandId'])||!matches(/^[A-Za-z0-9._:-]{1,160}$/u,input.commandId))return fail('invalid_field');
   try{return{status:200,body:await mobileEntryClient.status(input.commandId)};}
   catch(error){const code=error instanceof MobileEntryError?error.code:'workspace_unavailable';return fail(Object.hasOwn(ERROR_CODES,code)?code:'workspace_unavailable',Object.hasOwn(ERROR_CODES,code)?ERROR_CODES[code]:503);}
  }
  if(!Object.hasOwn(PORTAL_WORKSPACE_COMMANDS,action))return fail('invalid_field');
  if(!configuration)return fail('workspace_unavailable',503);
  const {base,token,userRef}=configuration,request=description(action,input,userRef);
  if(!request)return fail('invalid_field');
  const url=new URL(request.path,base);for(const[k,v]of Object.entries(request.query??{}))if(v!==undefined)url.searchParams.set(k,String(v));
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs),write=request.method==='POST';
  try{
   const response=await fetchImpl(url,{method:request.method,redirect:'error',signal:controller.signal,headers:{Accept:'application/json',Authorization:'Bearer '+token,...(write?{'Content-Type':'application/json','Idempotency-Key':request.body.requestId??request.body.idempotencyKey}:{})},...(write?{body:JSON.stringify(request.body)}:{})});
   if(!/^application\/json\b/iu.test(response.headers.get('content-type')??'')||response.status>=300&&response.status<400)throw Error('invalid response');
   const chunks=[];let size=0;for await(const part of response.body){size+=part.length;if(size>1_048_576){controller.abort();throw Error('response limit');}chunks.push(part);}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(JSON.stringify(body).includes(token))throw Error('credential echo');
   if(!response.ok){const code=body?.error?.code;return fail(Object.hasOwn(ERROR_CODES,code)?code:'workspace_unavailable',Object.hasOwn(ERROR_CODES,code)?ERROR_CODES[code]:502);}
   return{status:response.status,body:project(action,body,input)};
  }catch{return fail(write?'outcome_unknown':'workspace_unavailable',503);}
  finally{clearTimeout(timer);}
 };
}
