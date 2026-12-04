import {makePortal,ManualOperation} from '../src/manual-company-portal.mjs';
import {createPortalWorkspace} from '../src/portal-workspace.mjs';
import {readCollectionStatus} from '../src/intake/collection-status.mjs';
import {SpecialInstructions} from '../src/special-instructions.mjs';
import {openV1StagingStore,readV1CompanyNextActions} from '../src/v1-staging.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {Staff} from '../src/staff.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {candidateStatus,FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
import {prepareAcademyQueue,submitAcademyResponseFromRoster} from '../src/v1-academy-queue.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';
import {AgentAccounts} from '../src/agent-accounts.mjs';
import {AIAssignments} from '../src/ai-assignments.mjs';
import {GPTHandoffs} from '../src/gpt-handoffs.mjs';
import {v1FounderTechnicalView} from '../src/v1-founder-technical-view.mjs';
import {readV1FounderDashboard,readV1FounderTaskDetail,readV1FounderProjectDetail} from '../src/v1-founder-dashboard.mjs';
import {readV1AutoCompanyStatus,readV1AutoCompanyBrief} from '../src/v1-auto-company-status.mjs';
import {readV1StaffPortal} from '../src/v1-staff-portal.mjs';
import {contestCalendarProjection} from '../src/contest-workflow.mjs';
import {provisionV1FounderCommandPrincipals,revokeV1FounderCommandPrincipals} from '../src/v1-founder-principals.mjs';
import {startWindowsAwakeClock} from '../src/windows-awake-clock.mjs';
import {openOperationJournal} from '../src/v1-operation-journal.mjs';
import {captureOfficialSourcesToStaging,readOfficialDiscoveryState} from '../src/official-opportunity-discovery.mjs';

let journal=null,awakeClock=null,server=null,timer=null,operation=null,commandStore=null,commandPrincipal=null,commandPrincipalId=null,autonomousWorkPrincipalId=null;
const cleanup=reason=>{
 if(timer!==null){clearInterval(timer);timer=null;}
 if(operation?.status().state==='running')operation.stop(reason);
 awakeClock?.close();awakeClock=null;
 if(commandStore){try{revokeV1FounderCommandPrincipals(commandStore,{commandPrincipalId,autonomousWorkPrincipalId});}catch{}try{commandStore.close();}catch{}commandStore=null;commandPrincipal=null;commandPrincipalId=null;autonomousWorkPrincipalId=null;}
 journal?.close();journal=null;
};
try{
 const [root,workspace,portText,...extra]=process.argv.slice(2),port=Number(portText??5190),checkOnly=extra.length===1&&extra[0]==='--check',backgroundMode=extra.length===1&&extra[0]==='--background';
 if(!root||!workspace||extra.length&&!checkOnly&&!backgroundMode||!Number.isInteger(port)||port<1024||port>65535)throw Error('explicit local staging scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>32768)throw Error('input limit');}
 const {adminSecret,managementToken,workerTokens=[],candidateRoster=null}=JSON.parse(raw);raw='';
 if(checkOnly){
  const session=createV1OperationSession(root,{workspace,managementToken,workerTokens,candidateRoster});
  const clock=await startWindowsAwakeClock();
  try{clock.read();}finally{clock.close();}
  console.log(JSON.stringify({portalReady:true,awakeClockReady:true,sleepDetection:'windows_unbiased_interrupt_time',configuredWorkers:session.configuredWorkers,configuredCandidates:session.configuredCandidates,operationStarted:false,modelCalled:false}));
 }else{
  if(process.platform!=='win32')throw Error('Windows sleep-state verification required');
  awakeClock=await startWindowsAwakeClock();
  commandStore=openV1StagingStore(root);
  journal=openOperationJournal(root,workspace);
  for(const prior of commandStore.db.prepare("SELECT id FROM principal WHERE workspace=? AND id LIKE 'v1-founder-command-%' AND active=1").all(workspace))commandStore.revoke(prior.id);
  const principals=provisionV1FounderCommandPrincipals(commandStore,workspace);
  commandPrincipalId=principals.commandPrincipalId;autonomousWorkPrincipalId=principals.autonomousWorkPrincipalId;commandPrincipal=principals.commandPrincipal;
  const specialInstructions=new SpecialInstructions(commandStore);
  const session=createV1OperationSession(root,{workspace,managementToken,workerTokens,candidateRoster,workToken:principals.autonomousWorkToken});
  operation=new ManualOperation({
   run:session.run,
   awakeClock:()=>awakeClock.read(),
   sleepDetection:'windows_unbiased_interrupt_time',
   requireFounderHeartbeat:!backgroundMode,journal
  });
  server=makePortal({adminSecret,operation,specialInstructions,instructionPrincipal:commandPrincipal,
   workspaceRequest:createPortalWorkspace({env:process.env}),
   officialDiscoveryRequest:async(action,input)=>action==='read'?readOfficialDiscoveryState(root):action==='capture'?captureOfficialSourcesToStaging(root,input.sourceIds):(()=>{throw Object.assign(Error('unknown official discovery action'),{status:404});})(),
   readDashboard:()=>readV1FounderDashboard(commandStore.db,workspace),
   readCollectionStatus:()=>readCollectionStatus(commandStore.db,workspace),
   readTaskDetail:id=>readV1FounderTaskDetail(commandStore.db,workspace,id,{reviewActorId:commandPrincipal.id}),
   reviewTask:(id,input)=>new WorkStore(commandStore).review(commandPrincipal,id,input),
   transitionTask:(id,input)=>new WorkStore(commandStore).transition(commandPrincipal,id,input),
   grantTask:(id,input)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['employeeId','expectedVersion','expiresAt','evidence'].includes(k)))throw Object.assign(Error('invalid task grant'),{status:400});const detail=readV1FounderTaskDetail(commandStore.db,workspace,id,{reviewActorId:commandPrincipal.id});if(!detail?.canGrant)throw Object.assign(Error('task is not eligible for assignment'),{status:409});if(!detail.candidateEmployees.some(e=>e.employeeId===input.employeeId))throw Object.assign(Error('employee is not an eligible role candidate'),{status:403});const people=new People(commandStore),granted=people.grant(commandPrincipal,input.employeeId,{taskId:id,expectedVersion:input.expectedVersion,expiresAt:input.expiresAt,evidence:input.evidence});try{const employee=commandStore.db.prepare('SELECT principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,input.employeeId);if(!employee)throw Object.assign(Error('employee principal not found'),{status:404});const chat=new CompanyCommunication(commandStore),channel=chat.ensureProjectChannel(commandPrincipal,detail.projectId,detail.projectTitle.slice(0,80),employee.principal_id);return {...granted,channelId:channel.channelId};}catch(error){try{people.revoke(commandPrincipal,granted.id);}catch{}throw error;}},
   grantTasks:input=>{
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['employeeId','taskIds','expectedVersions','expiresAt','evidence'].includes(k))||typeof input.employeeId!=='string'||!Array.isArray(input.taskIds)||input.taskIds.length<2||input.taskIds.length>5)throw Object.assign(Error('invalid bulk task grant'),{status:400});
    const details=input.taskIds.map(id=>readV1FounderTaskDetail(commandStore.db,workspace,id,{reviewActorId:commandPrincipal.id}));
    if(details.some(d=>!d?.canGrant||!d.candidateEmployees.some(e=>e.employeeId===input.employeeId)))throw Object.assign(Error('every task must be eligible for this employee'),{status:403});
    if(details.some(d=>d.projectId!==details[0].projectId||d.roleSlot!==details[0].roleSlot))throw Object.assign(Error('tasks must belong to one project and one role'),{status:400});
    const people=new People(commandStore),granted=people.grantMany(commandPrincipal,input.employeeId,{taskIds:input.taskIds,expectedVersions:input.expectedVersions,expiresAt:input.expiresAt,evidence:input.evidence});
    try{
     const employee=commandStore.db.prepare('SELECT principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,input.employeeId);
     if(!employee)throw Object.assign(Error('employee principal not found'),{status:404});
     const chat=new CompanyCommunication(commandStore),channel=chat.ensureProjectChannel(commandPrincipal,details[0].projectId,details[0].projectTitle.slice(0,80),employee.principal_id);
     return {...granted,channelId:channel.channelId};
    }catch(error){for(const item of granted.grants){try{people.revoke(commandPrincipal,item.id);}catch{}}throw error;}
   },
   revokeGrant:id=>new People(commandStore).revoke(commandPrincipal,id),
   readProjectDetail:id=>readV1FounderProjectDetail(commandStore.db,workspace,id),
   readStatus:()=>{const r=readV1CompanyNextActions(root,workspace),db=commandStore.db,openTasks=db.prepare("SELECT count(*) AS n FROM task WHERE workspace=? AND status NOT IN ('completed','cancelled')").get(workspace).n,founderOpenTasks=db.prepare("SELECT count(*) AS n FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.status NOT IN ('completed','cancelled') AND instr(p.data,'AUTONOMOUS-OPPORTUNITY:')=0").get(workspace).n,autonomousOpenProjects=db.prepare("SELECT count(DISTINCT p.id) AS n FROM project p JOIN task t ON t.workspace=p.workspace AND t.project_id=p.id WHERE p.workspace=? AND instr(p.data,'AUTONOMOUS-OPPORTUNITY:')>0 AND t.status NOT IN ('completed','cancelled')").get(workspace).n;return {staff:r.staff.length,active:r.staff.filter(x=>x.recordedActiveEligible).length,projects:r.delivery.projectCount,openIssues:r.operations.openIssues,noGo:r.security.noGo,openTasks,founderOpenTasks,autonomousOpenProjects};},
   readTechnicalStatus:()=>v1FounderTechnicalView(readV1CompanyNextActions(root,workspace)),
   readAutomationStatus:()=>readV1AutoCompanyStatus(root),readAutomationBrief:()=>readV1AutoCompanyBrief(root),
   readCalendar:month=>{
    const work=new WorkStore(commandStore),events=commandStore.list(commandPrincipal,month),deadlines=work.deadlines(commandPrincipal,month),projection=contestCalendarProjection(commandStore.db,workspace,month,Date.now()),superseded=new Set(projection.supersededProjects);
    return {events:[...events.map(e=>superseded.has(e.projectId)&&e.kind==='application_deadline'&&e.sourceType==='portal'&&e.status==='tentative'?{...e,supersededByApprovedBrief:true}:e),...deadlines,...projection.events],projects:work.listProjects(commandPrincipal).map(p=>({id:p.id,title:p.title,kind:p.kind,status:p.status}))};
   },
   createCalendarEvent:input=>commandStore.create(commandPrincipal,input),
   updateCalendarEvent:(id,input)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['expectedVersion','event'].includes(k)))throw Object.assign(Error('invalid calendar update'),{status:400});return commandStore.update(commandPrincipal,id,input.expectedVersion,input.event);},
   readCalendarHistory:id=>commandStore.history(commandPrincipal,id),
   readStaff:token=>{
    const s=openV1StagingStore(root);try{const p=s.authenticate(token);return readV1StaffPortal(s,p,workspace);}finally{s.close();}
   },
   staffTaskAction:(token,taskId,input)=>{
    const s=openV1StagingStore(root);try{const p=s.authenticate(token);if(p.workspace!==workspace)throw Error('employee workspace mismatch');return new Staff(s).employeeTaskAction(p,taskId,input);}finally{s.close();}
   },
   academyRequest:(token,action,args)=>{
    const s=openV1StagingStore(root);
    try{
     const p=s.authenticate(token);if(p.workspace!==workspace)throw Object.assign(Error('academy workspace mismatch'),{status:403});
     const academy=new Academy(s),people=new People(s);
     if(action==='pending')return {attempts:academy.pending(p)};
     if(action==='qualificationPending')return {employees:people.qualificationPending(p)};
     if(action==='activationPending')return {employees:people.activationPending(p)};
     if(action==='review')return academy.review(p,args.id,args.input);
     if(action==='assess')return people.assess(p,args.id,args.input);
     if(action==='activate')return people.activate(p,args.id);
     throw Object.assign(Error('unknown academy action'),{status:404});
    }finally{s.close();}
   },
   trainingRequest:(token,action,args)=>{
    if(!candidateRoster||candidateRoster.workspace!==workspace||!Array.isArray(candidateRoster.candidates)||candidateRoster.candidates.length!==FIRST_ROLES.length)throw Object.assign(Error('sealed candidate roster unavailable'),{status:503});
    if(action==='candidates')return candidateStatus(root,workspace);
    if(action==='prepare'){
     if(Object.keys(args.input??{}).length)throw Object.assign(Error('empty request required'),{status:400});
     return prepareAcademyQueue(root,{workspace,roster:candidateRoster});
    }
    if(action==='submit'){
     const input=args.input??{};if(Object.keys(input).some(k=>!['body','provider'].includes(k))||typeof input.body!=='string'||typeof input.provider!=='string')throw Object.assign(Error('bounded manual response required'),{status:400});
     return submitAcademyResponseFromRoster(root,{workspace,roster:candidateRoster,id:args.id,body:input.body,provider:input.provider});
    }
    throw Object.assign(Error('unknown training action'),{status:404});
   },
   chatRequest:(token,action,args)=>{
    const execute=(store,p,founder)=>{
     const chat=new CompanyCommunication(store);
     if(action==='listChannels')return {channels:chat.listChannels(p)};
     if(action==='listPeople'){
      if(founder)return chat.listPeople(p);
      const e=store.db.prepare('SELECT e.id,e.role_slot,e.state,sw.state AS service_state FROM employee e LEFT JOIN service_worker sw ON sw.workspace=e.workspace AND sw.employee_id=e.id WHERE e.workspace=? AND e.principal_id=?').get(workspace,p.id);
      if(!e||!['active','service'].includes(e.state)||e.state==='service'&&e.service_state!=='active')throw Object.assign(Error('active employee required'),{status:403});
      return {people:[{employeeId:e.id,principalId:p.id,roleSlot:e.role_slot,state:e.state,self:true}]};
     }
     if(action==='createChannel')return chat.createChannel(p,args.input);
     if(action==='addMembers')return chat.addMembers(p,args.channelId,args.input);
     if(action==='revokeMember')return chat.revokeMember(p,args.channelId,args.principalId);
     if(action==='archiveChannel')return chat.archive(p,args.channelId);
     if(action==='listMessages'){const messages=chat.listMessages(p,args.channelId,{limit:args.limit,before:args.before});return {messages,nextCursor:messages.length===args.limit?{createdAt:messages[0].createdAt,id:messages[0].id}:null};}
     if(action==='postMessage')return chat.postMessage(p,args.channelId,args.input);
     if(action==='markRead')return chat.markRead(p,args.channelId,args.messageId);
     throw Object.assign(Error('unknown chat action'),{status:404});
    };
    if(token===adminSecret)return execute(commandStore,commandPrincipal,true);
    const s=openV1StagingStore(root);try{const p=s.authenticate(token);if(p.workspace!==workspace)throw Object.assign(Error('workspace mismatch'),{status:403});return execute(s,p,false);}finally{s.close();}
   },
   aiRequest:(token,action,args)=>{
    if(token!==adminSecret)throw Object.assign(Error('founder access required'),{status:403});
    const accounts=new AgentAccounts(commandStore),assignments=new AIAssignments(commandStore),handoffs=new GPTHandoffs(commandStore),work=new WorkStore(commandStore);
    if(action==='listAccounts')return {accounts:accounts.list(commandPrincipal)};
    if(action==='registerAccount')return accounts.register(commandPrincipal,args.input);
    if(action==='accountActivity')return {activity:accounts.activity(commandPrincipal,args.employeeId??null)};
    if(action==='revokeAccount')return accounts.revoke(commandPrincipal,args.accountId);
    if(action==='listAssignments')return {assignments:assignments.list(commandPrincipal)};
    if(action==='setAssignment')return assignments.set(commandPrincipal,args.input);
    if(action==='assignmentHistory')return {history:assignments.history(commandPrincipal,args.employeeId)};
    if(action==='listHandoffs')return {handoffs:handoffs.list(commandPrincipal)};
    if(action==='createHandoff')return handoffs.create(commandPrincipal,args.input);
    if(action==='inspectHandoff')return handoffs.inspect(commandPrincipal,args.handoffId);
    if(action==='handoffAudit')return {history:handoffs.auditHistory(commandPrincipal,args.handoffId)};
    if(action==='submitHandoffResult')return handoffs.submit(commandPrincipal,args.handoffId,args.input);
    if(action==='reviewHandoff')return handoffs.review(commandPrincipal,args.handoffId,args.input);
    if(action==='approveHandoff')return handoffs.approve(commandPrincipal,args.handoffId,args.input);
    if(action==='listProjects')return {projects:work.listProjects(commandPrincipal)};
    if(action==='listProjectTasks')return {tasks:work.listTasks(commandPrincipal,args.projectId)};
    throw Object.assign(Error('unknown AI workspace action'),{status:404});
   },
   reviewerRequest:(token,action,args)=>{
    const s=openV1StagingStore(root);
    try{
     const principal=s.authenticate(token);
     if(principal.workspace!==workspace)throw Object.assign(Error('reviewer workspace mismatch'),{status:403});
     const handoffs=new GPTHandoffs(s);
     if(action==='listHandoffs')return {handoffs:handoffs.list(principal)};
     if(action==='inspectHandoff')return handoffs.inspect(principal,args.handoffId);
     if(action==='handoffAudit')return {history:handoffs.auditHistory(principal,args.handoffId)};
     if(action==='reviewHandoff')return handoffs.review(principal,args.handoffId,args.input);
     if(action==='approveHandoff')return handoffs.approve(principal,args.handoffId,args.input);
     throw Object.assign(Error('unknown reviewer action'),{status:404});
    }finally{s.close();}
   }
  });
  timer=setInterval(()=>operation.pulse(),1000);
  server.once('close',()=>cleanup('server_closed'));
  server.once('error',()=>{cleanup('listen_failed');console.error('Portal listen failed');process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>console.log('GUINYOON portal: http://127.0.0.1:'+port+' (operation stopped; Windows sleep clock active)'));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{cleanup('shutdown');if(server?.listening)server.close();});
 }
}catch{
 cleanup('startup_failed');
 console.error('Portal rejected; check local scope, credentials and Windows sleep clock.');
 process.exitCode=1;
}
