import {inspectArchitecture,architectureDocument} from './architecture-inspection.mjs';
import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
const assets=Object.fromEntries([['/','portal.html','text/html'],['/portal.js','portal.js','text/javascript'],['/portal-workspace.mjs','portal-workspace.mjs','text/javascript'],['/portal-studio.mjs','portal-studio.mjs','text/javascript'],['/portal-workspace.css','portal-workspace.css','text/css'],['/portal-view.mjs','portal-view.mjs','text/javascript'],['/architecture-map.mjs','architecture-map.mjs','text/javascript'],['/session-idle.mjs','session-idle.mjs','text/javascript'],['/portal.css','portal.css','text/css'],['/messenger','messenger.html','text/html'],['/messenger.js','messenger.js','text/javascript'],['/messenger.css','messenger.css','text/css'],['/gpt-workbench.js','gpt-workbench.js','text/javascript'],['/gpt-result-import.mjs','gpt-result-import.mjs','text/javascript'],['/academy','v1-academy-operations.html','text/html'],['/academy-operations.js','academy-operations.js','text/javascript'],['/academy-operations.css','academy-operations.css','text/css'],['/training','v1-training-console.html','text/html'],['/training.js','v1-training-console.js','text/javascript'],['/training-batch.mjs','training-batch.mjs','text/javascript'],['/training.css','v1-training-console.css','text/css'],['/reviewer','reviewer.html','text/html'],['/reviewer.js','reviewer.js','text/javascript'],['/reviewer.css','reviewer.css','text/css']].map(([url,file,type])=>[url,[file,type+'; charset=utf-8']]));
const digest=v=>createHash('sha256').update(v).digest();
export class ManualOperation{
 constructor({run,clock=Date.now,awakeClock=clock,sleepDetection='wall_clock_only',interval=300000,maxGap=5000,sleepToleranceMs=750,maxAdminGap=5000,maxSession=8*3600000,requireFounderHeartbeat=true,journal=null}){
  if(typeof run!=='function'||typeof clock!=='function'||typeof awakeClock!=='function'||typeof requireFounderHeartbeat!=='boolean'||(journal!==null&&(typeof journal.record!=='function'||typeof journal.snapshot!=='function'))||!['wall_clock_only','windows_unbiased_interrupt_time'].includes(sleepDetection)||!Number.isSafeInteger(interval)||interval<1000||!Number.isSafeInteger(maxGap)||maxGap<1000||!Number.isSafeInteger(sleepToleranceMs)||sleepToleranceMs<100||sleepToleranceMs>=maxGap||!Number.isSafeInteger(maxAdminGap)||maxAdminGap<2000||maxAdminGap>30000||!Number.isSafeInteger(maxSession)||maxSession<interval)throw Error('invalid operation config');
  Object.assign(this,{run,clock,awakeClock,sleepDetection,interval,maxGap,sleepToleranceMs,maxAdminGap,maxSession,requireFounderHeartbeat,journal});this.journalError=false;
  this.state='stopped';this.reason='manual_start_required';this.lastBeat=null;this.lastAwake=null;this.lastAdminHeartbeat=null;this.startedAt=null;this.nextAt=null;this.lastResult=null;this.progress={stage:'stopped',label:'운영 시작을 기다리고 있습니다',detail:'시작 버튼을 누르기 전에는 어떤 작업도 실행되지 않습니다.',at:this.clock()};this.busy=false;this.cycles=0;this.controller=null;
 }
 checkpoint(kind){if(!this.journal)return true;try{this.journal.record(kind,this.status());return true;}catch{this.journalError=true;this.state='stopped';this.reason='journal_unavailable';this.nextAt=null;this.lastAdminHeartbeat=null;this.controller?.abort();this.progress={stage:'stopped',label:'운영 기록 저장 실패',detail:'기록을 저장할 수 없어 운영을 안전하게 중지했습니다.',at:this.clock()};return false;}}
 status(){return {journal:this.journal?{...this.journal.snapshot(),available:!this.journalError}:null,state:this.state,reason:this.reason,startedAt:this.startedAt,nextAt:this.nextAt,cycles:this.cycles,busy:this.busy,progress:this.progress,lastResult:this.lastResult,sleepDetection:this.sleepDetection,founderHeartbeatRequired:this.requireFounderHeartbeat,founderHeartbeatFresh:this.requireFounderHeartbeat?this.state==='running'&&this.lastAdminHeartbeat!==null&&this.clock()-this.lastAdminHeartbeat>=0&&this.clock()-this.lastAdminHeartbeat<=this.maxAdminGap:null,modelExecutionAuthorized:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};}
 start(){
  if(this.state!=='stopped'||this.busy||this.journalError)throw Error('operation unavailable');
  const now=this.clock(),awake=this.awakeClock();
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(awake)||awake<0)throw Error('valid clocks required');
  this.state='running';this.reason='manual_start';this.startedAt=now;this.lastBeat=now;this.lastAwake=awake;this.lastAdminHeartbeat=now;this.nextAt=now;this.cycles=0;this.lastResult=null;this.progress={stage:'starting',label:'회사를 시작하고 있습니다',detail:'첫 운영 점검을 준비하고 있습니다.',at:now};if(!this.checkpoint('started'))throw Error('operation journal unavailable');return this.status();
 }
 stop(reason='manual_stop'){this.state='stopped';this.reason=reason;this.nextAt=null;this.lastAdminHeartbeat=null;this.controller?.abort();this.controller=null;const labels={manual_stop:'창립자가 운영을 중지했습니다',clock_or_sleep_gap:'절전 또는 실행 공백이 감지되어 안전하게 중지했습니다',awake_clock_unavailable:'절전 감지 기능을 확인할 수 없어 중지했습니다',founder_heartbeat_lost:'창립자 연결이 끊겨 중지했습니다',journal_unavailable:'운영 기록을 저장할 수 없어 안전하게 중지했습니다',session_expired:'운영 세션 시간이 만료되어 중지했습니다',cycle_failed:'운영 점검 중 오류가 발생해 중지했습니다',server_closed:'운영 화면이 종료되어 중지했습니다',shutdown:'프로그램 종료로 중지했습니다'};this.progress={stage:'stopped',label:'운영이 중지되었습니다',detail:labels[reason]??'안전 정책에 따라 작업을 중지했습니다.',at:this.clock()};this.checkpoint('stopped');return this.status();}
 heartbeat(){
  if(this.state!=='running')return false;
  const now=this.clock();
  if(!Number.isSafeInteger(now)||now<0)return false;
  this.lastAdminHeartbeat=now;return true;
 }
 pulse(){
  if(this.state!=='running')return;
  const now=this.clock();
  let awake;
  try{awake=this.awakeClock();}catch{this.stop('awake_clock_unavailable');return;}
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(awake)||now<0||awake<0){this.stop('awake_clock_unavailable');return;}
  const wallElapsed=now-this.lastBeat,awakeElapsed=awake-this.lastAwake;
  if(wallElapsed<0||wallElapsed>this.maxGap||awakeElapsed<0||Math.abs(wallElapsed-awakeElapsed)>this.sleepToleranceMs){this.stop('clock_or_sleep_gap');return;}
  if(this.requireFounderHeartbeat&&(this.lastAdminHeartbeat===null||now-this.lastAdminHeartbeat>this.maxAdminGap)){this.stop('founder_heartbeat_lost');return;}
  if(now-this.startedAt>=this.maxSession){this.stop('session_expired');return;}
  this.lastBeat=now;this.lastAwake=awake;
  if(now<this.nextAt||this.busy)return;
  this.busy=true;const controller=new AbortController();this.controller=controller;this.progress={stage:'preparing',label:'운영 점검을 시작했습니다',detail:'직원과 업무 상태를 확인하고 있습니다.',at:now};if(!this.checkpoint('cycle_started')){this.busy=false;this.controller=null;return;}
  const reportProgress=update=>{if(this.state!=='running'||controller.signal.aborted||!update||typeof update!=='object')return;const stage=typeof update.stage==='string'?update.stage.slice(0,48):'working',label=typeof update.label==='string'?update.label.slice(0,100):'작업 진행 중',detail=typeof update.detail==='string'?update.detail.slice(0,220):'';this.progress={stage,label,detail,at:Number.isSafeInteger(update.at)&&update.at>=0?update.at:this.clock()};if(!this.checkpoint('progress'))throw Error('operation journal unavailable');};
  const finish=r=>{
   if(this.state!=='running'||controller.signal.aborted)return;
   if(!r||r.modelCalled!==false||r.externalAuthorized!==false||r.paidBudget!==0||r.productionAuthorized!==false)throw Error('unexpected result');
   this.lastResult={at:r.at,queued:r.queued,openIssues:r.openIssues,dispatchStatus:r.dispatch?.status??'idle',dispatch:r.dispatch??null,pipeline:r.pipeline??null,gptDrafts:r.gptDrafts??null,education:r.education??null,instructions:r.instructions??null,autonomous:r.autonomous??null};
   this.cycles++;this.nextAt=this.clock()+this.interval;this.progress={stage:'completed',label:'이번 운영 점검을 마쳤습니다',detail:'새 작업 '+(Number(r.queued)||0)+'건 · 미해결 문제 '+(Number(r.openIssues)||0)+'건',at:this.clock()};this.checkpoint('cycle_completed');
  };
  let pending=false;
  try{
   const result=this.run({signal:controller.signal,progress:reportProgress});
   if(result&&typeof result.then==='function'){
    pending=true;
    Promise.resolve(result).then(finish).catch(()=>{if(this.state==='running')this.stop('cycle_failed');}).finally(()=>{if(this.controller===controller)this.controller=null;this.busy=false;});
   }else finish(result);
  }catch{if(this.state==='running')this.stop('cycle_failed');}
  finally{if(!pending){if(this.controller===controller)this.controller=null;this.busy=false;}}
 }
}
export function makePortal({adminSecret,operation,readStatus,readStaff,staffTaskAction=null,academyRequest=null,trainingRequest=null,reviewTask=null,grantTask=null,grantTasks=null,revokeGrant=null,chatRequest=null,aiRequest=null,reviewerRequest=null,readDashboard=()=>null,readTaskDetail=()=>null,readProjectDetail=()=>null,readTechnicalStatus=()=>null,readAutomationStatus=()=>null,readAutomationBrief=()=>({available:false,content:''}),readCalendar=null,createCalendarEvent=null,updateCalendarEvent=null,readCalendarHistory=null,transitionTask=null,specialInstructions=null,instructionPrincipal=null,officialDiscoveryRequest=null,readCollectionStatus=null,workspaceRequest=null,authClock=Date.now,maxAuthFailures=5,authWindowMs=60000}){
 if(typeof adminSecret!=='string'||! /^[A-Za-z0-9_-]{20,128}$/.test(adminSecret)||!operation||typeof readStatus!=='function'||typeof readStaff!=='function'||typeof readDashboard!=='function'||typeof readTaskDetail!=='function'||typeof readProjectDetail!=='function'||typeof readTechnicalStatus!=='function'||typeof readAutomationStatus!=='function'||typeof readAutomationBrief!=='function'||(staffTaskAction!==null&&typeof staffTaskAction!=='function')||(academyRequest!==null&&typeof academyRequest!=='function')||(trainingRequest!==null&&typeof trainingRequest!=='function')||(reviewTask!==null&&typeof reviewTask!=='function')||(grantTask!==null&&typeof grantTask!=='function')||(grantTasks!==null&&typeof grantTasks!=='function')||(revokeGrant!==null&&typeof revokeGrant!=='function')||(chatRequest!==null&&typeof chatRequest!=='function')||(aiRequest!==null&&typeof aiRequest!=='function')||(reviewerRequest!==null&&typeof reviewerRequest!=='function')||(readCalendar!==null&&typeof readCalendar!=='function')||(createCalendarEvent!==null&&typeof createCalendarEvent!=='function')||(updateCalendarEvent!==null&&typeof updateCalendarEvent!=='function')||(readCalendarHistory!==null&&typeof readCalendarHistory!=='function')||(transitionTask!==null&&typeof transitionTask!=='function')||(officialDiscoveryRequest!==null&&typeof officialDiscoveryRequest!=='function')||!((specialInstructions===null&&instructionPrincipal===null)||(specialInstructions&&instructionPrincipal&&typeof specialInstructions.list==='function'&&typeof specialInstructions.submit==='function'&&typeof specialInstructions.history==='function'&&typeof specialInstructions.reconcile==='function'))||(workspaceRequest!==null&&typeof workspaceRequest!=='function')||typeof authClock!=='function'||!Number.isSafeInteger(maxAuthFailures)||maxAuthFailures<2||maxAuthFailures>20||!Number.isSafeInteger(authWindowMs)||authWindowMs<1000||authWindowMs>300000)throw Error('local portal configuration required');
 const expected=digest(adminSecret),authFailures=new Map();
 const admin=t=>typeof t==='string'&&t.length<=128&&timingSafeEqual(digest(t),expected);
 const authKey=req=>req.socket.remoteAddress??'unknown';
 const authAccepted=req=>authFailures.delete(authKey(req));
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  const authRejected=error=>{const k=authKey(req),now=authClock(),old=authFailures.get(k);if(old&&now<old.until){res.setHeader('Retry-After',String(Math.ceil((old.until-now)/1000)));return reply(429,{error:'rate_limited'});}const prior=old?.until&&now>=old.until?0:old?.failures??0,failures=prior+1;if(failures>=maxAuthFailures){authFailures.set(k,{failures,until:now+authWindowMs});res.setHeader('Retry-After',String(Math.ceil(authWindowMs/1000)));return reply(429,{error:'rate_limited'});}authFailures.delete(k);authFailures.set(k,{failures,until:0});if(authFailures.size>64)authFailures.delete(authFailures.keys().next().value);return reply(403,{error});};
  try{
   const host='127.0.0.1:'+server.address().port;
   if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return reply(403,{error:'local_only'});
   const u=new URL(req.url,'http://'+host);
   if(req.method==='GET'&&u.pathname==='/messenger'&&!u.searchParams.has('portal')){res.writeHead(302,{Location:'/messenger?portal=1','Cache-Control':'no-store'});res.end();return;}
   if(req.method==='GET'&&Object.hasOwn(assets,u.pathname)){const [file,type]=assets[u.pathname],body=readFileSync(new URL('../web/'+file,import.meta.url));res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(body);return;}
   const token=/^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(req.headers.authorization??'')?.[1];
   if(u.pathname.startsWith('/api/chat/')){
    if(!token)return authRejected('chat_required');
    if(typeof chatRequest!=='function')return reply(503,{error:'chat_unavailable'});
    let action=null,args={},status=200,needsBody=false;
    if(req.method==='GET'&&u.pathname==='/api/chat/channels')action='listChannels';
    else if(req.method==='GET'&&u.pathname==='/api/chat/people')action='listPeople';
    else if(req.method==='POST'&&u.pathname==='/api/chat/channels'){action='createChannel';needsBody=true;status=201;}
    const chatRead=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/messages\/(MSG-[0-9a-f-]{36})\/read$/.exec(u.pathname);
    const chatMessages=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/messages$/.exec(u.pathname);
    const chatMembers=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/members$/.exec(u.pathname);
    const chatMemberRevoke=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/members\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
    const chatArchive=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/archive$/.exec(u.pathname);
    if(chatRead&&req.method==='POST'){action='markRead';args={channelId:chatRead[1],messageId:chatRead[2]};}
    else if(chatMessages&&req.method==='GET'){
     const rawLimit=u.searchParams.get('limit'),limit=rawLimit===null?50:Number(rawLimit),rawAt=u.searchParams.get('beforeAt'),beforeId=u.searchParams.get('beforeId');
     if((rawAt===null)!==(beforeId===null))return reply(400,{error:'compound message cursor required'});
     args={channelId:chatMessages[1],limit,before:rawAt===null?null:{createdAt:Number(rawAt),id:beforeId}};action='listMessages';
    }else if(chatMessages&&req.method==='POST'){action='postMessage';args={channelId:chatMessages[1]};needsBody=true;status=201;}
    else if(chatMembers&&req.method==='POST'){action='addMembers';args={channelId:chatMembers[1]};needsBody=true;}
    else if(chatMemberRevoke&&req.method==='POST'){action='revokeMember';args={channelId:chatMemberRevoke[1],principalId:chatMemberRevoke[2]};needsBody=true;}
    else if(chatArchive&&req.method==='POST'){action='archiveChannel';args={channelId:chatArchive[1]};needsBody=true;}
    if(!action)return reply(404,{error:'not_found'});
    if(req.method==='POST'&&req.headers.origin!=='http://'+host)return reply(403,{error:'origin_required'});
    if(needsBody){
     if(req.headers['content-type']!=='application/json')return reply(415,{error:'json_required'});
     let size=0,parts=[];for await(const b of req){size+=b.length;if(size>8192)return reply(413,{error:'body_limit'});parts.push(b);}
     try{args.input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    }
    try{const result=chatRequest(token,action,args);authAccepted(req);return reply(status,result);}
    catch(e){if(e?.status===401)return authRejected('chat_required');authAccepted(req);return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_chat_request'});}
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/staff'){
    if(!token)return authRejected('staff_required');
    if(admin(token)){authAccepted(req);return reply(403,{error:'staff_required'});}
    try{const data=readStaff(token);authAccepted(req);return reply(200,data);}catch{return authRejected('staff_required');}
   }
   const staffAction=/^\/api\/portal\/staff\/tasks\/([A-Za-z0-9_-]{1,80})\/(start|submit)$/.exec(u.pathname);
   if(req.method==='POST'&&staffAction){
    if(!token||admin(token))return authRejected('staff_required');
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    if(typeof staffTaskAction!=='function')return reply(503,{error:'staff_action_unavailable'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>4096)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{const result=staffTaskAction(token,staffAction[1],{...input,action:staffAction[2]});authAccepted(req);return reply(200,result);}
    catch(e){if(e?.status===401)return authRejected('staff_required');authAccepted(req);return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_staff_action'});}
   }
   const academyList=/^\/api\/portal\/academy\/(pending)$/.exec(u.pathname);
   const employeeList=/^\/api\/portal\/employees\/(qualification-pending|activation-pending)$/.exec(u.pathname);
   const academyAction=/^\/api\/portal\/academy\/([A-Za-z0-9_-]{1,80})\/review$/.exec(u.pathname);
   const employeeAction=/^\/api\/portal\/employees\/([A-Za-z0-9_-]{1,80})\/(assess|activate)$/.exec(u.pathname);
   if(academyList||employeeList||academyAction||employeeAction){
    if(!token)return authRejected('academy_authority_required');
    if(typeof academyRequest!=='function')return reply(503,{error:'academy_unavailable'});
    const needsBody=req.method==='POST';
    if(needsBody){
     if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
     let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16384)return reply(413,{error:'body_limit'});parts.push(b);}
     try{const body=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,{error:'invalid_json'});var academyInput=body;}catch{return reply(400,{error:'invalid_json'});}
    }else if(req.method!=='GET')return reply(405,{error:'method_not_allowed'});
    let action,args={},status=200;
    if(academyList&&req.method==='GET')action='pending';
    else if(employeeList&&req.method==='GET')action=employeeList[1]==='qualification-pending'?'qualificationPending':'activationPending';
    else if(academyAction&&req.method==='POST'){action='review';args={id:academyAction[1],input:academyInput};}
    else if(employeeAction&&req.method==='POST'){action=employeeAction[2];args={id:employeeAction[1],input:academyInput};}
    else return reply(405,{error:'method_not_allowed'});
    try{const result=academyRequest(token,action,args);authAccepted(req);return reply(status,result);}
    catch(e){if(e?.status===401)return authRejected('academy_authority_required');authAccepted(req);return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'academy_request_failed'});}
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/admin/verify'){
    if(!admin(token))return authRejected('admin_required');
    authAccepted(req);return reply(200,{authorized:true,heartbeatTriggered:false});
   }
   const trainingCandidates=req.method==='GET'&&u.pathname==='/api/portal/training/candidates';
   const trainingPrepare=req.method==='POST'&&u.pathname==='/api/portal/training/prepare';
   const trainingSubmit=/^\/api\/portal\/training\/([a-f0-9]{64})\/submit$/.exec(u.pathname);
   if(trainingCandidates||trainingPrepare||trainingSubmit){
    if(!admin(token))return authRejected('admin_required');
    authAccepted(req);
    if(typeof trainingRequest!=='function')return reply(503,{error:'training_unavailable'});
    let args={};
    if(req.method==='POST'){
     if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
     let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16384)return reply(413,{error:'body_limit'});parts.push(b);}
     try{args.input=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!args.input||typeof args.input!=='object'||Array.isArray(args.input))return reply(400,{error:'invalid_json'});}catch{return reply(400,{error:'invalid_json'});}
    }else if(req.method!=='GET')return reply(405,{error:'method_not_allowed'});
    const action=trainingCandidates?'candidates':trainingPrepare?'prepare':'submit';
    if(trainingSubmit)args.id=trainingSubmit[1];
    try{return reply(200,trainingRequest(token,action,args));}
    catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'training_request_failed'});}
   }
   const reviewerAudit=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/audit$/.exec(u.pathname);
   const reviewerReview=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/review$/.exec(u.pathname);
   const reviewerApprove=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/approve$/.exec(u.pathname);
   const reviewerDetail=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})$/.exec(u.pathname);
   const reviewerList=req.method==='GET'&&u.pathname==='/api/gpt-handoffs';
   const reviewerRead=req.method==='GET'&&(reviewerList||reviewerAudit||reviewerDetail);
   const reviewerWrite=req.method==='POST'&&(reviewerReview||reviewerApprove);
   if((reviewerRead||reviewerWrite)&&!admin(token)){
    if(!token)return authRejected('reviewer_required');
    if(typeof reviewerRequest!=='function')return reply(503,{error:'reviewer_unavailable'});
    let action,args={};
    if(reviewerList)action='listHandoffs';
    else if(reviewerAudit){action='handoffAudit';args.handoffId=reviewerAudit[1];}
    else if(reviewerDetail){action='inspectHandoff';args.handoffId=reviewerDetail[1];}
    else if(reviewerReview){action='reviewHandoff';args.handoffId=reviewerReview[1];}
    else{action='approveHandoff';args.handoffId=reviewerApprove[1];}
    if(reviewerWrite){
     if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
     let size=0,parts=[];for await(const b of req){size+=b.length;if(size>4096)return reply(413,{error:'body_limit'});parts.push(b);}
     try{args.input=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!args.input||typeof args.input!=='object'||Array.isArray(args.input))return reply(400,{error:'invalid_json'});}catch{return reply(400,{error:'invalid_json'});}
    }
    try{const result=reviewerRequest(token,action,args);authAccepted(req);return reply(reviewerWrite?200:200,result);}
    catch(e){if(e?.status===401)return authRejected('reviewer_required');authAccepted(req);return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'reviewer_request_failed'});}
   }
   if(!admin(token))return authRejected('admin_required');
   authAccepted(req);operation.heartbeat();
   if(u.pathname.startsWith('/api/portal/workspace/')){
    if(req.method!=='POST')return reply(405,{error:{code:'method_not_allowed'}});
    if(req.headers.origin!=='http://'+host)return reply(403,{error:{code:'origin_required'}});
    if(req.headers['content-type']!=='application/json')return reply(415,{error:{code:'json_required'}});
    if(typeof workspaceRequest!=='function')return reply(503,{error:{code:'workspace_unavailable'}});
    let size=0,parts=[];for await(const part of req){size+=part.length;if(size>16384)return reply(413,{error:{code:'body_limit'}});parts.push(part);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}catch{return reply(400,{error:{code:'invalid_json'}});}
    try{const result=await workspaceRequest(u.pathname.slice('/api/portal/workspace/'.length),input);if(!Number.isInteger(result?.status)||result.status<200||result.status>=600)throw Error();return reply(result.status,result.body);}
    catch{return reply(503,{error:{code:'workspace_unavailable'}});}
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/collection-status'){
    try{
     if(readCollectionStatus)return reply(200,readCollectionStatus());
    }catch{/* keep database details on the server */}
    return reply(503,{error:'collection_status_unavailable'});
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/official-discovery'){
    if(typeof officialDiscoveryRequest!=='function')return reply(503,{error:'official_discovery_unavailable'});
    try{return reply(200,await officialDiscoveryRequest('read',{}));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'official_discovery_read_failed'});}
   }
   if(req.method==='POST'&&u.pathname==='/api/portal/official-discovery/capture'){
    if(typeof officialDiscoveryRequest!=='function')return reply(503,{error:'official_discovery_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>2048)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='sourceIds')||!Array.isArray(input.sourceIds)||input.sourceIds.length<1||input.sourceIds.length>4||input.sourceIds.some(x=>typeof x!=='string'))return reply(400,{error:'invalid_source_selection'});}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(200,await officialDiscoveryRequest('capture',input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'official_discovery_capture_failed'});}
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/calendar'){
    if(typeof readCalendar!=='function')return reply(503,{error:'calendar_unavailable'});
    try{return reply(200,readCalendar(u.searchParams.get('month')));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'calendar_read_failed'});}
   }
   if(req.method==='POST'&&u.pathname==='/api/portal/calendar'){
    if(typeof createCalendarEvent!=='function')return reply(503,{error:'calendar_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16384)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(201,createCalendarEvent(input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'calendar_create_failed'});}
   }
   const calendarHistory=/^\/api\/portal\/calendar\/([0-9a-f-]{36})\/history$/.exec(u.pathname);
   if(req.method==='GET'&&calendarHistory){
    if(typeof readCalendarHistory!=='function')return reply(503,{error:'calendar_unavailable'});
    try{return reply(200,{history:readCalendarHistory(calendarHistory[1])});}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'calendar_history_failed'});}
   }
   const calendarEvent=/^\/api\/portal\/calendar\/([0-9a-f-]{36})$/.exec(u.pathname);
   if(req.method==='PUT'&&calendarEvent){
    if(typeof updateCalendarEvent!=='function')return reply(503,{error:'calendar_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16384)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(200,updateCalendarEvent(calendarEvent[1],input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'calendar_update_failed'});}
   }
   const accountActivity=req.method==='GET'&&u.pathname==='/api/agent-accounts/activity';
   const accountRevoke=/^\/api\/agent-accounts\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
   const assignmentAudit=/^\/api\/ai-assignments\/([A-Za-z0-9_-]{1,80})\/audit$/.exec(u.pathname);
   const handoffAudit=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/audit$/.exec(u.pathname);
   const handoffResult=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/result$/.exec(u.pathname);
   const handoffReview=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/review$/.exec(u.pathname);
   const handoffApprove=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})\/approve$/.exec(u.pathname);
   const handoffDetail=/^\/api\/gpt-handoffs\/([A-Za-z0-9_-]{1,80})$/.exec(u.pathname);
   const projectTasks=/^\/api\/projects\/([A-Za-z0-9_-]{1,80})\/tasks$/.exec(u.pathname);
   let aiAction=null,aiArgs={},aiStatus=200,aiNeedsBody=false,aiBodyLimit=8192;
   if(req.method==='GET'&&u.pathname==='/api/agent-accounts')aiAction='listAccounts';
   else if(req.method==='POST'&&u.pathname==='/api/agent-accounts'){aiAction='registerAccount';aiNeedsBody=true;aiStatus=201;}
   else if(accountActivity){aiAction='accountActivity';aiArgs.employeeId=u.searchParams.get('employeeId')??null;}
   else if(req.method==='POST'&&accountRevoke){aiAction='revokeAccount';aiArgs.accountId=accountRevoke[1];aiNeedsBody=true;}
   else if(req.method==='GET'&&u.pathname==='/api/ai-assignments')aiAction='listAssignments';
   else if(req.method==='POST'&&u.pathname==='/api/ai-assignments'){aiAction='setAssignment';aiNeedsBody=true;}
   else if(req.method==='GET'&&assignmentAudit){aiAction='assignmentHistory';aiArgs.employeeId=assignmentAudit[1];}
   else if(req.method==='GET'&&u.pathname==='/api/gpt-handoffs')aiAction='listHandoffs';
   else if(req.method==='POST'&&u.pathname==='/api/gpt-handoffs'){aiAction='createHandoff';aiNeedsBody=true;aiStatus=201;}
   else if(req.method==='GET'&&handoffAudit){aiAction='handoffAudit';aiArgs.handoffId=handoffAudit[1];}
   else if(req.method==='GET'&&handoffDetail){aiAction='inspectHandoff';aiArgs.handoffId=handoffDetail[1];}
   else if(req.method==='POST'&&handoffResult){aiAction='submitHandoffResult';aiArgs.handoffId=handoffResult[1];aiNeedsBody=true;aiBodyLimit=65536;}
   else if(req.method==='POST'&&handoffReview){aiAction='reviewHandoff';aiArgs.handoffId=handoffReview[1];aiNeedsBody=true;}
   else if(req.method==='POST'&&handoffApprove){aiAction='approveHandoff';aiArgs.handoffId=handoffApprove[1];aiNeedsBody=true;}
   else if(req.method==='GET'&&u.pathname==='/api/projects')aiAction='listProjects';
   else if(req.method==='GET'&&projectTasks){aiAction='listProjectTasks';aiArgs.projectId=projectTasks[1];}
   if(aiAction){
    if(typeof aiRequest!=='function')return reply(503,{error:'ai_workspace_unavailable'});
    if(aiNeedsBody){
     if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
     let size=0,parts=[];for await(const b of req){size+=b.length;if(size>aiBodyLimit)return reply(413,{error:'body_limit'});parts.push(b);}
     try{aiArgs.input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    }
    try{return reply(aiStatus,aiRequest(token,aiAction,aiArgs));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'ai_workspace_request_failed'});}
   }
   if(req.method==='GET'&&u.pathname==='/api/portal/architecture'){if(!admin(token))return authRejected('admin_required');authAccepted(req);return reply(200,{...inspectArchitecture(),runtime:readTechnicalStatus()});}
   const taskReview=/^\/api\/portal\/tasks\/([A-Za-z0-9_-]{1,80})\/review$/.exec(u.pathname);
   if(req.method==='POST'&&taskReview){
    if(typeof reviewTask!=='function')return reply(503,{error:'task_review_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>4096)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(200,reviewTask(taskReview[1],input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_task_review'});}
   }
   const taskTransition=/^\/api\/portal\/tasks\/([A-Za-z0-9_-]{1,80})\/transition$/.exec(u.pathname);
   if(req.method==='POST'&&taskTransition){
    if(typeof transitionTask!=='function')return reply(503,{error:'task_transition_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>4096)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(200,transitionTask(taskTransition[1],input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_task_transition'});}
   }
   const taskGrant=/^\/api\/portal\/tasks\/([A-Za-z0-9_-]{1,80})\/grants$/.exec(u.pathname);
   if(req.method==='POST'&&taskGrant){
    if(typeof grantTask!=='function')return reply(503,{error:'task_grant_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>4096)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(201,grantTask(taskGrant[1],input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_task_grant'});}
   }
   if(req.method==='POST'&&u.pathname==='/api/portal/grants/bulk'){
    if(typeof grantTasks!=='function')return reply(503,{error:'bulk_task_grant_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>8192)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(201,grantTasks(input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_bulk_task_grant'});}
   }
   const grantRevoke=/^\/api\/portal\/grants\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
   if(req.method==='POST'&&grantRevoke){
    if(typeof revokeGrant!=='function')return reply(503,{error:'task_grant_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>128)return reply(413,{error:'body_limit'});parts.push(b);}
    if(Buffer.concat(parts).toString('utf8')!=='{}')return reply(400,{error:'empty_object_required'});
    try{return reply(200,revokeGrant(grantRevoke[1]));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_grant_revoke'});}
   }
   const taskDetail=/^\/api\/portal\/tasks\/([A-Za-z0-9_-]{1,80})$/.exec(u.pathname);
   if(req.method==='GET'&&taskDetail){const detail=readTaskDetail(taskDetail[1]);return detail?reply(200,detail):reply(404,{error:'not_found'});}
   const projectDetail=/^\/api\/portal\/projects\/([A-Za-z0-9_-]{1,80})$/.exec(u.pathname);
   if(req.method==='GET'&&projectDetail){const detail=readProjectDetail(projectDetail[1]);return detail?reply(200,detail):reply(404,{error:'not_found'});}
   if(req.method==='GET'&&u.pathname.startsWith('/api/portal/architecture/')){if(!admin(token))return authRejected('admin_required');authAccepted(req);const d=architectureDocument(u.pathname.slice('/api/portal/architecture/'.length));return d?reply(200,d):reply(404,{error:'not_found'});}
   if(req.method==='GET'&&u.pathname==='/api/portal/admin')return reply(200,{operation:operation.status(),company:readStatus(),automation:readAutomationStatus(),dashboard:readDashboard()});
   if(req.method==='GET'&&u.pathname==='/api/portal/brief')return reply(200,readAutomationBrief());
   if(req.method==='GET'&&u.pathname==='/api/portal/instructions'){
    if(!specialInstructions)return reply(503,{error:'instruction_service_unavailable'});
    return reply(200,{instructions:specialInstructions.list(instructionPrincipal)});
   }
   if(req.method==='POST'&&u.pathname==='/api/portal/instructions'){
    if(!specialInstructions)return reply(503,{error:'instruction_service_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>65536)return reply(413,{error:'body_limit'});parts.push(b);}
    let input;try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply(400,{error:'invalid_json'});}
    try{return reply(201,specialInstructions.submit(instructionPrincipal,input));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_instruction'});}
   }
   const instructionReconcile=/^\/api\/portal\/instructions\/(SI-[0-9a-f-]{36})\/reconcile$/.exec(u.pathname);
   if(req.method==='POST'&&instructionReconcile){
    if(!specialInstructions)return reply(503,{error:'instruction_service_unavailable'});
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16)return reply(413,{error:'body_limit'});parts.push(b);}
    if(Buffer.concat(parts).toString()!=='{}')return reply(400,{error:'empty_object_required'});
    try{return reply(200,specialInstructions.reconcile(instructionPrincipal,instructionReconcile[1]));}catch(e){return reply(Number.isInteger(e?.status)?e.status:400,{error:typeof e?.message==='string'?e.message:'invalid_instruction'});}
   }
   const instructionAudit=/^\/api\/portal\/instructions\/(SI-[0-9a-f-]{36})\/audit$/.exec(u.pathname);
   if(req.method==='GET'&&instructionAudit){if(!specialInstructions)return reply(503,{error:'instruction_service_unavailable'});return reply(200,{history:specialInstructions.history(instructionPrincipal,instructionAudit[1])});}
   const instruction=/^\/api\/portal\/instructions\/(SI-[0-9a-f-]{36})$/.exec(u.pathname);
   if(req.method==='GET'&&instruction){if(!specialInstructions)return reply(503,{error:'instruction_service_unavailable'});return reply(200,specialInstructions.inspect(instructionPrincipal,instruction[1]));}
   if(req.method==='POST'&&u.pathname==='/api/portal/shutdown'){
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16)return reply(413,{error:'body_limit'});parts.push(b);}
    if(Buffer.concat(parts).toString('utf8')!=='{}')return reply(400,{error:'empty_object_required'});
    const state=operation.stop('shutdown');reply(200,{shutdown:true,operation:state});setImmediate(()=>server.close());return;
   }
   if(req.method==='POST'&&['/api/portal/start','/api/portal/stop'].includes(u.pathname)){
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16)return reply(413,{error:'body_limit'});parts.push(b);}
    if(Buffer.concat(parts).toString()!=='{}')return reply(400,{error:'empty_object_required'});
    try{return reply(200,u.pathname.endsWith('/start')?operation.start():operation.stop());}catch{return reply(409,{error:'operation_conflict'});}
   }
   return reply(404,{error:'not_found'});
  }catch{return reply(500,{error:'portal_unavailable'});}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;
 return server;
}
