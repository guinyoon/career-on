import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {SpecialInstructions} from '../src/special-instructions.mjs';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';
const success=at=>({at,queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false});
test('manual operation starts stopped, requires explicit start, stops after gap and never catches up',()=>{
 let now=1000,calls=0;
 const o=new ManualOperation({clock:()=>now,interval:3000,maxGap:2000,maxSession:10000,run:()=>{calls++;return success(now);}});
 o.pulse();assert.equal(calls,0);assert.equal(o.status().state,'stopped');
 o.start();assert.throws(()=>o.start());o.pulse();assert.equal(calls,1);
 now+=1000;o.pulse();now+=1000;o.pulse();assert.equal(calls,1);
 now+=1000;o.pulse();assert.equal(calls,2);
 now+=5000;o.pulse();assert.equal(calls,2);assert.equal(o.status().reason,'clock_or_sleep_gap');
 o.pulse();assert.equal(calls,2);o.start();o.pulse();assert.equal(calls,3);
 o.stop();now+=1000;o.pulse();assert.equal(calls,3);
});
test('unexpected work result, clock rollback and session expiry stop execution',()=>{
 let now=1000;
 const o=new ManualOperation({clock:()=>now,interval:1000,maxGap:2000,maxSession:3000,run:()=>({...success(now),paidBudget:1})});
 o.start();o.pulse();assert.equal(o.status().reason,'cycle_failed');
 const p=new ManualOperation({clock:()=>now,interval:1000,maxGap:2000,maxSession:3000,run:()=>success(now)});
 p.start();now--;p.pulse();assert.equal(p.status().reason,'clock_or_sleep_gap');
 p.start();p.pulse();for(let i=0;i<3;i++){now+=1000;p.pulse();}
 assert.equal(p.status().reason,'session_expired');assert.equal(p.status().cycles,3);
});
test('public page contains no internal data; distinct admin and employee authentication gates',async t=>{
 const admin='A'.repeat(32),worker='B'.repeat(43),other='C'.repeat(43);
 let calls=0;
 const o=new ManualOperation({run:()=>{calls++;return success(Date.now());}});
 const server=makePortal({adminSecret:admin,operation:o,maxAuthFailures:12,readStatus:()=>({internal:'PRIVATE_FIXTURE'}),readDashboard:()=>({private:'PRIVATE_DASHBOARD'}),readTaskDetail:id=>id==='T-1'?{id,title:'Private task detail'}:null,readProjectDetail:id=>id==='P-1'?{id,title:'Private project detail'}:null,readStaff:token=>{if(token!==worker)throw Error('invalid');return {roleSlot:'A-R001',passed:[]};},staffTaskAction:(token,taskId,input)=>{if(token!==worker)throw Object.assign(Error('unauthorized'),{status:401});if(taskId!=='T-1')throw Object.assign(Error('not found'),{status:404});if(input.action==='start'&&input.expectedVersion===1)return {id:taskId,version:2,status:'in_progress'};if(input.action==='submit'&&input.expectedVersion===2&&typeof input.evidence==='string'&&input.evidence.length>=20)return {id:taskId,version:3,status:'in_review',independentReviewRequired:true};throw Object.assign(Error('task version conflict'),{status:409});},reviewTask:(taskId,input)=>{if(taskId!=='T-1')throw Object.assign(Error('not found'),{status:404});if(input.expectedVersion!==3)throw Object.assign(Error('task version conflict'),{status:409});if(!['pass','rework'].includes(input.decision)||typeof input.reason!=='string'||input.reason.length<10)throw Object.assign(Error('invalid review'),{status:400});return {id:taskId,version:4,status:input.decision==='pass'?'completed':'rework',decision:input.decision};},grantTask:(taskId,input)=>{if(taskId!=='T-1'||input.expectedVersion!==2||input.employeeId!=='EMP-1'||!Number.isSafeInteger(input.expiresAt)||typeof input.evidence!=='string')throw Object.assign(Error('invalid task grant'),{status:409});return {id:'GRANT-1',employeeId:input.employeeId,taskId,taskVersion:input.expectedVersion,expiresAt:input.expiresAt};},grantTasks:input=>{if(input.employeeId!=='EMP-1'||!Array.isArray(input.taskIds)||input.taskIds.length<2||input.taskIds.length>5)throw Object.assign(Error('invalid bulk grant'),{status:400});return {employeeId:input.employeeId,grantedCount:input.taskIds.length};},revokeGrant:id=>{if(id!=='GRANT-1')throw Object.assign(Error('grant not found'),{status:404});return {id,revoked:true};},chatRequest:(token,action,args)=>{if(token!==worker&&token!==admin)throw Object.assign(Error('unauthorized'),{status:401});if(action==='listChannels')return {channels:[{id:'CH-11111111-1111-4111-8111-111111111111',name:'공모전 프로젝트',kind:'project',projectId:'P-1',memberCount:2,unreadCount:1}]};if(action==='listPeople')return {people:[{employeeId:null,principalId:token===admin?'founder':'worker',roleSlot:token===admin?'FOUNDER':'D-R004',state:'active',self:true}]};if(action==='listMessages')return {messages:[{id:'MSG-11111111-1111-4111-8111-111111111111',channelId:args.channelId,body:'업무 진행 상황을 공유합니다.',createdAt:1}],nextCursor:null};if(action==='postMessage')return {id:'MSG-22222222-2222-4222-8222-222222222222',channelId:args.channelId,body:args.input.body};if(action==='markRead')return {channelId:args.channelId,messageId:args.messageId,read:true};if(action==='createChannel'){if(token!==admin)throw Object.assign(Error('forbidden'),{status:403});return {id:'CH-22222222-2222-4222-8222-222222222222',...args.input};}if(action==='archiveChannel'){if(token!==admin)throw Object.assign(Error('forbidden'),{status:403});return {channelId:args.channelId,archived:true};}if(action==='addMembers'||action==='revokeMember'){if(token!==admin)throw Object.assign(Error('forbidden'),{status:403});return {channelId:args.channelId,updated:true};}throw Object.assign(Error('unsupported'),{status:404});},aiRequest:(token,action,args)=>{if(token!==admin)throw Object.assign(Error('founder required'),{status:403});if(action==='listAccounts')return {accounts:[]};if(action==='registerAccount')return {id:'PAC-1',...args.input};if(action==='accountActivity')return {activity:[]};if(action==='revokeAccount')return {id:args.accountId,status:'revoked'};if(action==='listAssignments')return {assignments:[]};if(action==='setAssignment')return {...args.input,status:'active'};if(action==='assignmentHistory')return {history:[]};if(action==='listHandoffs')return {handoffs:[]};if(action==='createHandoff')return {id:'GPH-1',status:'prepared',prompt:'Review the task'};if(action==='inspectHandoff')return {id:args.handoffId,status:'prepared'};if(action==='handoffAudit')return {history:[]};if(action==='submitHandoffResult')return {id:args.handoffId,status:'submitted_for_review'};if(action==='reviewHandoff')return {id:args.handoffId,status:'accepted'};if(action==='listProjects')return {projects:[{id:'P-1',title:'Project'}]};if(action==='listProjectTasks')return {tasks:[{id:'T-1',title:'Task',status:'open',version:2}]};throw Object.assign(Error('unsupported'),{status:404});},readTechnicalStatus:()=>({staffing:{pendingReviews:8},modelPlan:{primary:'gpt'},productionAuthorized:false}),readAutomationStatus:()=>({state:'ACTIVE_OBSERVED',modelCalled:false}),readAutomationBrief:()=>({available:true,content:'PRIVATE_BRIEF'})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(route,token)=>fetch(origin+route,{headers:token?{Authorization:'Bearer '+token}:{}});
 const post=(route,token,src=origin,body={})=>fetch(origin+route,{method:'POST',headers:{Authorization:'Bearer '+token,Origin:src,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const home=await get('/');assert.equal(home.status,200);const homeText=await home.text();assert.ok(!homeText.includes('PRIVATE_FIXTURE'));assert.ok(!homeText.includes('PRIVATE_DASHBOARD'));assert.ok(homeText.includes('data-panel="blueprint"'));assert.ok(homeText.includes('시스템 설계 지도'));assert.equal(calls,0);
 for(const path of ['/portal.js','/portal-view.mjs','/architecture-map.mjs','/session-idle.mjs','/portal.css']){const asset=await get(path);assert.equal(asset.status,200);assert.match(asset.headers.get('content-type'),/^(text\/javascript|text\/css)/);assert.equal(asset.headers.get('cache-control'),'no-store');const body=await asset.text();if(path==='/portal.js'){assert.ok(body.includes('renderWorkflowSummary'));assert.ok(body.includes('renderExecutionTruth'));assert.ok(body.includes('openTaskDetail'));assert.equal(body,readFileSync(new URL('../web/portal.js',import.meta.url),'utf8'));}if(path==='/portal.css')assert.ok(body.includes('.workflow-summary')&&body.includes('.execution-cards')&&body.includes('.task-detail-dialog'));if(path==='/architecture-map.mjs')assert.ok(body.includes('createArchitectureMap')&&body.includes('buildModuleView'));}
 assert.equal((await get('/api/portal/admin')).status,403);
 assert.equal((await get('/api/portal/tasks/T-1')).status,403);
 assert.equal((await get('/api/portal/tasks/T-1',worker)).status,403);
 assert.equal((await get('/api/portal/projects/P-1')).status,403);
 assert.equal((await get('/api/portal/projects/P-1',worker)).status,403);
 assert.equal((await get('/api/portal/admin',worker)).status,403);
 assert.equal((await get('/api/portal/staff',admin)).status,403);
 assert.equal((await get('/api/portal/staff',other)).status,403);
 assert.deepEqual(await (await get('/api/portal/staff',worker)).json(),{roleSlot:'A-R001',passed:[]});
 assert.equal((await post('/api/portal/staff/tasks/T-1/start',admin,origin,{expectedVersion:1})).status,403);
 assert.equal((await post('/api/portal/staff/tasks/T-1/start',worker,'http://example.invalid',{expectedVersion:1})).status,403);
 const employeeStart=await post('/api/portal/staff/tasks/T-1/start',worker,origin,{expectedVersion:1});assert.equal(employeeStart.status,200);assert.deepEqual(await employeeStart.json(),{id:'T-1',version:2,status:'in_progress'});
 const employeeSubmit=await post('/api/portal/staff/tasks/T-1/submit',worker,origin,{expectedVersion:2,evidence:'작업 결과와 공식 근거를 확인하고 완료 기준을 충족한 내용을 정리했습니다.'});assert.equal(employeeSubmit.status,200);assert.equal((await employeeSubmit.json()).independentReviewRequired,true);
 assert.equal((await post('/api/portal/staff/tasks/T-1/start',other,origin,{expectedVersion:1})).status,403);
 assert.equal((await post('/api/portal/start',worker)).status,403);
 assert.equal((await post('/api/portal/start',admin,'http://example.invalid')).status,403);
 const taskDetail=await get('/api/portal/tasks/T-1',admin);assert.equal(taskDetail.status,200);assert.deepEqual(await taskDetail.json(),{id:'T-1',title:'Private task detail'});assert.equal((await get('/api/portal/tasks/missing',admin)).status,404);
 assert.equal((await post('/api/portal/tasks/T-1/review',worker,origin,{expectedVersion:3,decision:'pass',reason:'independent review'})).status,403);
 assert.equal((await post('/api/portal/tasks/T-1/review',admin,'http://example.invalid',{expectedVersion:3,decision:'pass',reason:'independent review'})).status,403);
 const reviewed=await post('/api/portal/tasks/T-1/review',admin,origin,{expectedVersion:3,decision:'pass',reason:'근거와 완료 기준을 독립적으로 확인했습니다.'});assert.equal(reviewed.status,200);assert.equal((await reviewed.json()).status,'completed');
 assert.equal((await post('/api/portal/tasks/T-1/grants',worker,origin,{employeeId:'EMP-1',expectedVersion:2,expiresAt:Date.now()+3600000,evidence:'정확한 업무 범위와 결과 확인 기준을 지정합니다.'})).status,403);
 assert.equal((await post('/api/portal/tasks/T-1/grants',admin,'http://example.invalid',{employeeId:'EMP-1',expectedVersion:2,expiresAt:Date.now()+3600000,evidence:'정확한 업무 범위와 결과 확인 기준을 지정합니다.'})).status,403);
 const granted=await post('/api/portal/tasks/T-1/grants',admin,origin,{employeeId:'EMP-1',expectedVersion:2,expiresAt:Date.now()+3600000,evidence:'정확한 업무 범위와 결과 확인 기준을 지정합니다.'});assert.equal(granted.status,201);assert.equal((await granted.json()).id,'GRANT-1');
 assert.equal((await post('/api/portal/grants/bulk',worker,origin,{employeeId:'EMP-1',taskIds:['T-1','T-2']})).status,403);assert.equal((await post('/api/portal/grants/bulk',admin,'http://example.invalid',{employeeId:'EMP-1',taskIds:['T-1','T-2']})).status,403);const bulk=await post('/api/portal/grants/bulk',admin,origin,{employeeId:'EMP-1',taskIds:['T-1','T-2']});assert.equal(bulk.status,201);assert.equal((await bulk.json()).grantedCount,2);
 assert.equal((await post('/api/portal/grants/GRANT-1/revoke',admin,origin,{})).status,200);assert.equal((await post('/api/portal/grants/GRANT-1/revoke',worker,origin,{})).status,403);
 const redirectMessenger=await fetch(origin+'/messenger',{redirect:'manual'});assert.equal(redirectMessenger.status,302);assert.equal(redirectMessenger.headers.get('location'),'/messenger?portal=1');const messenger=await get('/messenger?portal=1');assert.equal(messenger.status,200);assert.match(await messenger.text(),/사내 메신저/);for(const asset of ['/messenger.js','/messenger.css','/gpt-workbench.js'])assert.equal((await get(asset)).status,200);
 const chatChannels=await get('/api/chat/channels',worker);assert.equal(chatChannels.status,200);assert.equal((await chatChannels.json()).channels[0].projectId,'P-1');
 const chatPeople=await get('/api/chat/people',worker);assert.equal(chatPeople.status,200);assert.equal((await chatPeople.json()).people[0].self,true);
 const chatMessages=await get('/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/messages?limit=50',worker);assert.equal(chatMessages.status,200);assert.match((await chatMessages.json()).messages[0].body,/업무 진행/);
 const chatPost=await post('/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/messages',worker,origin,{body:'프로젝트 진행 내용을 공유합니다.',requestKey:'chat-1',replyToId:null});assert.equal(chatPost.status,201);
 const chatRead=await fetch(origin+'/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/messages/MSG-11111111-1111-4111-8111-111111111111/read',{method:'POST',headers:{Authorization:'Bearer '+worker,Origin:origin}});assert.equal(chatRead.status,200);
 const createdChat=await post('/api/chat/channels',admin,origin,{name:'전체 공지',kind:'general',department:null,projectId:null,memberPrincipalIds:[]});assert.equal(createdChat.status,201);
 assert.equal((await post('/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/archive',worker,origin,{})).status,403);assert.equal((await post('/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/archive',admin,origin,{})).status,200);
 const accounts=await get('/api/agent-accounts',admin);assert.equal(accounts.status,200);assert.deepEqual((await accounts.json()).accounts,[]);assert.equal((await get('/api/agent-accounts',worker)).status,403);
 assert.equal((await get('/api/agent-accounts/activity?employeeId=EMP-1',admin)).status,200);
 assert.equal((await post('/api/agent-accounts',admin,'http://example.invalid',{employeeId:'EMP-1',provider:'openai',accountLabel:'GPT account',accountRef:'acct-ref-001',authMethod:'api_key_reference',requestedScopes:['chat']})).status,403);
 const registered=await post('/api/agent-accounts',admin,origin,{employeeId:'EMP-1',provider:'openai',accountLabel:'GPT account',accountRef:'acct-ref-001',authMethod:'api_key_reference',requestedScopes:['chat']});assert.equal(registered.status,201);
 assert.equal((await post('/api/agent-accounts/PAC-1/revoke',admin,origin,{})).status,200);
 assert.equal((await get('/api/ai-assignments',admin)).status,200);assert.equal((await get('/api/ai-assignments/EMP-1/audit',admin)).status,200);
 assert.equal((await post('/api/ai-assignments',admin,origin,{employeeId:'EMP-1',provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'})).status,200);
 assert.equal((await get('/api/projects',admin)).status,200);assert.equal((await get('/api/projects/P-1/tasks',admin)).status,200);
 const handoff=await post('/api/gpt-handoffs',admin,origin,{employeeId:'EMP-1',taskId:'T-1',expectedTaskVersion:2,requestKey:'handoff-1'});assert.equal(handoff.status,201);
 assert.equal((await get('/api/gpt-handoffs',admin)).status,200);assert.equal((await get('/api/gpt-handoffs/GPH-1',admin)).status,200);assert.equal((await get('/api/gpt-handoffs/GPH-1/audit',admin)).status,200);
 assert.equal((await post('/api/gpt-handoffs/GPH-1/result',admin,origin,{responseText:'GPT result',requestKey:'result-1'})).status,200);
 assert.equal((await post('/api/gpt-handoffs/GPH-1/review',admin,origin,{decision:'accept',note:'독립 검수 결과 승인'})).status,200);
 assert.equal((await post('/api/chat/channels',worker,origin,{name:'비공개 채널',kind:'general',department:null,projectId:null,memberPrincipalIds:[]})).status,403);
 assert.equal((await post('/api/chat/channels/CH-11111111-1111-4111-8111-111111111111/archive',admin,'http://example.invalid',{})).status,403);
 const projectDetail=await get('/api/portal/projects/P-1',admin);assert.equal(projectDetail.status,200);assert.deepEqual(await projectDetail.json(),{id:'P-1',title:'Private project detail'});assert.equal((await get('/api/portal/projects/missing',admin)).status,404);
 const adminStatus=await get('/api/portal/admin',admin);assert.equal(adminStatus.status,200);const adminData=await adminStatus.json();assert.equal(adminData.operation.sleepDetection,'wall_clock_only');assert.equal(adminData.automation.state,'ACTIVE_OBSERVED');assert.deepEqual(adminData.dashboard,{private:'PRIVATE_DASHBOARD'});assert.equal((await get('/api/portal/brief')).status,403);assert.equal((await get('/api/portal/brief',worker)).status,403);assert.deepEqual(await (await get('/api/portal/brief',admin)).json(),{available:true,content:'PRIVATE_BRIEF'});assert.equal(calls,0);
 for(const path of ['/api/portal/architecture','/api/portal/architecture/architecture','/api/portal/architecture/adr-002','/api/portal/architecture/blog-draft','/api/portal/architecture/blog-draft-002']){
  assert.equal((await get(path)).status,403);
  assert.equal((await get(path,worker)).status,403);
  assert.equal((await get(path,other)).status,403);
  const response=await get(path,admin);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();assert.ok(data.moduleCount>100||data.publicationAuthorized===false);
  if(path==='/api/portal/architecture')assert.deepEqual(data.runtime,{staffing:{pendingReviews:8},modelPlan:{primary:'gpt'},productionAuthorized:false});
  if(path.endsWith('/adr-002'))assert.ok(data.body.includes('Keep GUINYOON-V1-CompanyManagement and GUINYOON-V1-ResourceWatch disabled'));
  if(path.endsWith('/blog-draft-002'))assert.ok(data.body.includes('Internal draft'));
 }
 assert.equal((await get('/api/portal/architecture/auth.json',admin)).status,404);
 assert.equal((await get('/api/portal/architecture/%2e%2e%2fAGENTS.md',admin)).status,404);
 assert.equal(calls,0);

 assert.equal((await post('/api/portal/start',admin)).status,200);assert.equal(calls,0);o.pulse();assert.equal(calls,1);
 assert.equal((await post('/api/portal/start',admin)).status,409);
 assert.equal((await post('/api/portal/stop',admin)).status,200);o.pulse();assert.equal(calls,1);
});

test('founder portal special-instruction endpoints require admin auth and create auditable role-routed work orders',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-portal-instructions-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'portal-command-principal',workspace:'A',scopes:['work:read','work:write']}),principal=store.authenticate(token);
 const service=new SpecialInstructions(store),admin='P'.repeat(32),operation=new ManualOperation({run:()=>success(Date.now())});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({}),specialInstructions:service,instructionPrincipal:principal});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(path,credential)=>fetch(origin+path,{headers:credential?{Authorization:'Bearer '+credential}:{}});
 const post=(path,credential,body,source=origin)=>fetch(origin+path,{method:'POST',headers:{Authorization:'Bearer '+credential,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await get('/api/portal/instructions')).status,403);
 assert.equal((await get('/api/portal/instructions',token)).status,403);
 assert.equal((await post('/api/portal/instructions',admin,{requestKey:'csrf',instruction:'공모전 https://www.allforyoung.com/posts/90601'},'http://example.invalid')).status,403);
 const created=await post('/api/portal/instructions',admin,{requestKey:'founder-contest-1',instruction:'공모전 참가 자격과 수상 전략을 준비해 줘. https://www.allforyoung.com/posts/90601'});
 assert.equal(created.status,201);const item=await created.json();assert.equal(item.classification,'contest');assert.equal(item.plan.tasks.length,7);assert.equal(item.executionAuthorized,false);
 assert.equal((await post('/api/portal/instructions/'+item.id+'/reconcile',admin,{},'http://example.invalid')).status,403);
 const reconciliation=await post('/api/portal/instructions/'+item.id+'/reconcile',admin,{});assert.equal(reconciliation.status,200);assert.equal((await reconciliation.json()).reconciliation.status,'waiting_or_current');
 const list=await get('/api/portal/instructions',admin);assert.equal(list.status,200);assert.equal((await list.json()).instructions.length,1);
 const detail=await get('/api/portal/instructions/'+item.id,admin);assert.equal(detail.status,200);assert.equal((await detail.json()).workOrderNo,item.workOrderNo);
 const audit=await get('/api/portal/instructions/'+item.id+'/audit',admin);assert.equal(audit.status,200);const history=(await audit.json()).history;assert.equal(history[0].action,'dependencies_reconciled');assert.ok(history.some(x=>x.action==='received'));
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM project').get().n,1);assert.equal(store.db.prepare('SELECT count(*) AS n FROM task').get().n,7);assert.equal(store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 const long=await post('/api/portal/instructions',admin,{requestKey:'founder-long-korean',instruction:'가'.repeat(8000),links:[]});assert.equal(long.status,201);assert.equal((await long.json()).originalText.length,8000);
});

test('operation exposes the real stage reported by its worker and records completion',async()=>{
 let now=1000,finish;const o=new ManualOperation({clock:()=>now,awakeClock:()=>now,sleepDetection:'windows_unbiased_interrupt_time',interval:1000,maxGap:5000,maxAdminGap:30000,maxSession:10000,run:({progress})=>{progress({stage:'trend_collection',label:'공개 트렌드 자료 수집 중',detail:'Google Trends 공개 RSS 조회 중',at:now});return new Promise(resolve=>{finish=resolve;});}});
 o.start();o.pulse();assert.equal(o.status().busy,true);assert.equal(o.status().progress.stage,'trend_collection');assert.equal(o.status().progress.label,'공개 트렌드 자료 수집 중');
 finish({...success(now),queued:2,openIssues:1});await new Promise(resolve=>setImmediate(resolve));assert.equal(o.status().busy,false);assert.equal(o.status().progress.stage,'completed');assert.match(o.status().progress.detail,/새 작업 2건/);
});

test('Windows unbiased clock detects sleep independently from ordinary event-loop delay',()=>{
 let wall=1000,awake=500,calls=0;
 const o=new ManualOperation({clock:()=>wall,awakeClock:()=>awake,sleepDetection:'windows_unbiased_interrupt_time',interval:3000,maxGap:5000,maxSession:10000,run:()=>{calls++;return success(wall);}});
 o.start();o.pulse();assert.equal(calls,1);
 wall+=3000;awake+=3000;o.pulse();assert.equal(calls,2);assert.equal(o.status().state,'running');
 wall+=2000;awake+=1000;o.pulse();assert.equal(o.status().state,'stopped');assert.equal(o.status().reason,'clock_or_sleep_gap');
 assert.equal(o.status().sleepDetection,'windows_unbiased_interrupt_time');
});
test('missing or invalid Windows unbiased clock stops the operation closed',()=>{
 let wall=1000,awake=1000,unavailable=false;
 const o=new ManualOperation({clock:()=>wall,awakeClock:()=>{if(unavailable)throw Error('clock lost');return awake;},sleepDetection:'windows_unbiased_interrupt_time',run:()=>success(wall)});
 o.start();o.pulse();unavailable=true;o.pulse();assert.equal(o.status().state,'stopped');assert.equal(o.status().reason,'awake_clock_unavailable');
 assert.throws(()=>new ManualOperation({run:()=>success(wall),sleepDetection:'unknown'}));
});

test('background operation survives browser heartbeat loss but still enforces session and sleep limits',()=>{
 let now=1000,calls=0;
 const o=new ManualOperation({clock:()=>now,awakeClock:()=>now,sleepDetection:'windows_unbiased_interrupt_time',interval:1000,maxGap:5000,maxSession:9000,requireFounderHeartbeat:false,run:()=>{calls++;return success(now);}});
 o.start();o.pulse();assert.equal(o.status().state,'running');assert.equal(o.status().founderHeartbeatRequired,false);assert.equal(o.status().founderHeartbeatFresh,null);
 for(let i=0;i<7;i++){now+=1000;o.pulse();}
 assert.equal(o.status().state,'running');assert.equal(calls,8);
 now+=1000;o.pulse();assert.equal(o.status().state,'running');
 now+=1000;o.pulse();assert.equal(o.status().state,'stopped');assert.equal(o.status().reason,'session_expired');
 let wall=1000,awake=1000;const sleepGuard=new ManualOperation({clock:()=>wall,awakeClock:()=>awake,sleepDetection:'windows_unbiased_interrupt_time',requireFounderHeartbeat:false,run:()=>success(wall)});
 sleepGuard.start();sleepGuard.pulse();wall+=3000;awake+=1000;sleepGuard.pulse();assert.equal(sleepGuard.status().state,'stopped');assert.equal(sleepGuard.status().reason,'clock_or_sleep_gap');
});

test('operation stops when authenticated founder heartbeat disappears while the machine remains awake',()=>{
 let now=1000,calls=0;
 const o=new ManualOperation({clock:()=>now,awakeClock:()=>now,sleepDetection:'windows_unbiased_interrupt_time',interval:1000,maxGap:5000,maxAdminGap:2000,maxSession:10000,run:()=>{calls++;return success(now);}});
 o.start();o.pulse();assert.equal(o.status().state,'running');assert.equal(o.status().founderHeartbeatRequired,true);
 now+=1000;o.heartbeat();o.pulse();assert.equal(o.status().state,'running');
 now+=2001;o.pulse();assert.equal(o.status().state,'stopped');assert.equal(o.status().reason,'founder_heartbeat_lost');assert.equal(calls,2);
});

test('asynchronous research cycles remain busy until complete and are aborted on founder stop',async()=>{
 let now=1000,signal,finish;const o=new ManualOperation({clock:()=>now,awakeClock:()=>now,sleepDetection:'windows_unbiased_interrupt_time',interval:1000,maxGap:5000,maxAdminGap:30000,maxSession:10000,run:({signal:s})=>{signal=s;return new Promise(resolve=>{finish=resolve;});}});
 o.start();o.pulse();assert.equal(o.status().busy,true);assert.equal(signal.aborted,false);
 o.stop('manual_stop');assert.equal(signal.aborted,true);finish({...success(now),autonomous:{projectsCreated:1}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(o.status().state,'stopped');assert.equal(o.status().cycles,0);assert.equal(o.status().busy,false);
});

test('asynchronous operation records autonomous cycle results only after completion',async()=>{
 let now=1000,finish;const o=new ManualOperation({clock:()=>now,awakeClock:()=>now,sleepDetection:'windows_unbiased_interrupt_time',interval:1000,maxGap:5000,maxAdminGap:30000,maxSession:10000,run:()=>new Promise(resolve=>{finish=resolve;})});
 o.start();o.pulse();assert.equal(o.status().busy,true);finish({...success(now),autonomous:{status:'paused_for_founder_priority',projectsCreated:0}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(o.status().cycles,1);assert.equal(o.status().lastResult.autonomous.status,'paused_for_founder_priority');assert.equal(o.status().busy,false);
});

test('founder calendar API is admin-only, same-origin, versioned and keeps official evidence in history',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-portal-calendar-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'calendar-founder',workspace:'A',scopes:['calendar:read','calendar:write','work:read','work:write']}),principal=store.authenticate(token);
 const work=new WorkStore(store);
 work.transaction(()=>work.insertProject(principal,'P-CALENDAR',{title:'Synthetic contest',kind:'contest',department:'D',sourceUrl:'https://example.org/contest',notes:null,duplicateCandidate:null,status:'intake'}));
 const admin='C'.repeat(32),operation=new ManualOperation({run:()=>success(Date.now())});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({}),readCalendar:month=>({events:store.list(principal,month),projects:work.listProjects(principal)}),createCalendarEvent:input=>store.create(principal,input),updateCalendarEvent:(id,input)=>store.update(principal,id,input.expectedVersion,input.event),readCalendarHistory:id=>store.history(principal,id)});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port,worker='W'.repeat(43);
 const get=(path,credential)=>fetch(origin+path,{headers:credential?{Authorization:'Bearer '+credential}:{}});
 const post=(path,credential,body,source=origin)=>fetch(origin+path,{method:'POST',headers:{Authorization:'Bearer '+credential,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const put=(path,credential,body,source=origin)=>fetch(origin+path,{method:'PUT',headers:{Authorization:'Bearer '+credential,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const event={projectId:'P-CALENDAR',title:'공식 접수 마감',kind:'application_deadline',dateKind:'day',start:'2026-12-15',end:'2026-12-15',sourceType:'official',sourceUrl:'https://example.org/contest/rules',checkedAt:'2026-11-30T09:00:00+09:00',condition:'none',attendance:'not_required',status:'confirmed',evidence:'공식 모집요강의 접수 마감일 항목에서 확인한 날짜입니다.'};
 assert.equal((await get('/api/portal/calendar?month=2026-12')).status,403);
 assert.equal((await get('/api/portal/calendar?month=2026-12',worker)).status,403);
 assert.equal((await post('/api/portal/calendar',admin,event,'http://example.invalid')).status,403);
 const created=await post('/api/portal/calendar',admin,event);assert.equal(created.status,201);
 const saved=await created.json();assert.equal(saved.version,1);assert.ok(!JSON.stringify(saved).includes(admin));
 const listing=await get('/api/portal/calendar?month=2026-12',admin);assert.equal(listing.status,200);
 const data=await listing.json();assert.equal(data.events.length,1);assert.equal(data.events[0].title,'공식 접수 마감');assert.equal(data.projects[0].id,'P-CALENDAR');
 assert.equal((await get('/api/portal/calendar?month=2026-13',admin)).status,400);
 assert.equal((await put('/api/portal/calendar/'+saved.id,admin,{expectedVersion:1,event:{...event,title:'변조 시도'}},'http://example.invalid')).status,403);
 const updated=await put('/api/portal/calendar/'+saved.id,admin,{expectedVersion:1,event:{...event,title:'변경된 공식 접수 마감',start:'2026-12-16',end:'2026-12-16'}});assert.equal(updated.status,200);assert.equal((await updated.json()).version,2);
 assert.equal((await put('/api/portal/calendar/'+saved.id,admin,{expectedVersion:1,event})).status,409);
 const history=await get('/api/portal/calendar/'+saved.id+'/history',admin);assert.equal(history.status,200);const entries=(await history.json()).history;assert.equal(entries.length,2);assert.equal(entries[0].data.title,'공식 접수 마감');assert.equal(entries[1].data.title,'변경된 공식 접수 마감');
 assert.equal((await get('/api/portal/calendar/'+saved.id+'/history',worker)).status,403);
});

test('founder task transition API enforces admin origin, allowed states, evidence, reason and optimistic versions',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-portal-transition-')),store=new Store(join(root,'db'),{initialize:true}),work=new WorkStore(store),workspace='A';
 const ownerToken=store.provision({id:'transition-owner',workspace,scopes:['work:read','work:write']}),owner=store.authenticate(ownerToken);
 const workerToken=store.provision({id:'transition-readonly',workspace,scopes:['work:read']});
 const project=work.createProject(owner,{requestKey:'transition-project',project:{title:'Transition fixture',kind:'internal',department:'A',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'transition-task',task:{title:'Transition task',department:'A',roleSlot:'A-R001',acceptance:'Record a verified state change'}});
 const admin='T'.repeat(32),operation=new ManualOperation({run:()=>success(Date.now())});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({}),transitionTask:(id,input)=>work.transition(owner,id,input)});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const post=(body,credential=admin,source=origin)=>fetch(origin+'/api/portal/tasks/'+task.id+'/transition',{method:'POST',headers:{Authorization:'Bearer '+credential,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post({expectedVersion:1,status:'in_progress'},workerToken)).status,403);
 assert.equal((await post({expectedVersion:1,status:'in_progress'},admin,'http://example.invalid')).status,403);
 assert.equal((await post({expectedVersion:1,status:'completed'})).status,409);
 assert.equal((await post({expectedVersion:1,status:'blocked'})).status,400);
 const started=await post({expectedVersion:1,status:'in_progress'});assert.equal(started.status,200);
 const startedData=await started.json();assert.equal(startedData.version,2);assert.equal(startedData.status,'in_progress');
 assert.equal((await post({expectedVersion:1,status:'blocked',reason:'stale update'})).status,409);
 assert.equal((await post({expectedVersion:2,status:'blocked',reason:'Waiting for official evidence'})).status,200);
 const blocked=work.listTasks(owner,project.id).find(x=>x.id===task.id);assert.equal(blocked.status,'blocked');assert.equal(blocked.blockReason,'Waiting for official evidence');
 const reopened=await post({expectedVersion:blocked.version,status:'open'});assert.equal(reopened.status,200);
 const reopenedData=await reopened.json();
 const resumed=await post({expectedVersion:reopenedData.version,status:'in_progress'});assert.equal(resumed.status,200);
 const resumedData=await resumed.json();
 assert.equal((await post({expectedVersion:resumedData.version,status:'in_review'})).status,400);
 const submitted=await post({expectedVersion:resumedData.version,status:'in_review',evidence:'Official source and acceptance criteria were checked.'});
 assert.equal(submitted.status,200);const submittedData=await submitted.json();assert.equal(submittedData.status,'in_review');
 assert.equal(work.listTasks(owner,project.id).find(x=>x.id===task.id).evidence,'Official source and acceptance criteria were checked.');
 assert.equal(work.history(owner,'task',task.id).length,6);
 assert.equal((await post({expectedVersion:submittedData.version,status:'completed'})).status,409);
});


test('official opportunity discovery endpoints require founder auth and keep capture read-only',async t=>{
 const admin='O'.repeat(32),worker='W'.repeat(43),operation=new ManualOperation({run:()=>success(Date.now())}),calls=[];
 const state={sources:[{id:'mpb-budget-ideas-2026'}],captures:[],capturedCount:0,allCurrentNoticesVerified:false,modelCalled:false,externalAuthorized:false,submissionAuthorized:false};
 const server=makePortal({
  adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({}),
  officialDiscoveryRequest:async(action,input)=>{
   calls.push({action,input});
   if(action==='read')return state;
   if(action==='capture'){
    if(!Array.isArray(input.sourceIds)||input.sourceIds.some(x=>x!=='mpb-budget-ideas-2026'))throw Object.assign(Error('unknown official source'),{status:400});
    return {requested:input.sourceIds.length,succeeded:input.sourceIds.length,failed:0,results:input.sourceIds.map(sourceId=>({sourceId,status:'captured_unreviewed'})),modelCalled:false,externalAuthorized:false,submissionAuthorized:false};
   }
   throw Object.assign(Error('unknown action'),{status:404});
  }
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(origin+path,{headers:token?{Authorization:'Bearer '+token}:{}});
 const post=(path,token,body,source=origin)=>fetch(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await get('/api/portal/official-discovery')).status,403);
 assert.equal((await get('/api/portal/official-discovery',worker)).status,403);
 assert.equal((await get('/api/portal/official-discovery',admin)).status,200);
 assert.equal((await get('/api/portal/official-discovery',admin)).headers.get('cache-control'),'no-store');
 assert.equal((await post('/api/portal/official-discovery/capture',admin,{sourceIds:['mpb-budget-ideas-2026']},'http://example.invalid')).status,403);
 assert.equal((await post('/api/portal/official-discovery/capture',admin,{sourceIds:[]})).status,400);
 assert.equal((await post('/api/portal/official-discovery/capture',admin,{sourceIds:['unregistered-source']})).status,400);
 const captured=await post('/api/portal/official-discovery/capture',admin,{sourceIds:['mpb-budget-ideas-2026']});
 assert.equal(captured.status,200);
 const result=await captured.json();assert.equal(result.succeeded,1);assert.equal(result.modelCalled,false);assert.equal(result.externalAuthorized,false);assert.equal(result.submissionAuthorized,false);
 assert.deepEqual(calls.map(x=>x.action),['read','read','capture','capture']);
});


test('background portal shutdown requires founder auth and same origin, then stops operation cleanly',async t=>{
 const admin='B'.repeat(32),operation=new ManualOperation({requireFounderHeartbeat:false,run:()=>success(Date.now())});
 const server=makePortal({adminSecret:admin,operation,readStatus:()=>({}),readStaff:()=>({})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));});
 const origin='http://127.0.0.1:'+server.address().port,closed=new Promise(resolve=>server.once('close',resolve));
 const post=(token,source=origin)=>fetch(origin+'/api/portal/shutdown',{method:'POST',headers:{Authorization:'Bearer '+token,Origin:source,'Content-Type':'application/json'},body:'{}'});
 operation.start();operation.pulse();assert.equal(operation.status().state,'running');
 assert.equal((await post('X'.repeat(32))).status,403);
 assert.equal((await post(admin,'http://example.invalid')).status,403);
 const response=await post(admin);assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.shutdown,true);assert.equal(result.operation.reason,'shutdown');
 await closed;assert.equal(server.listening,false);assert.equal(operation.status().state,'stopped');
});
