import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {AgentAccounts} from '../src/agent-accounts.mjs';
import {WorkStore} from '../src/work.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {toolCandidatesForRole} from '../src/tool-catalog.mjs';
import {makeServer} from '../src/server.mjs';

const viewerScopes=['work:read','research:read','business:read','finance:read','knowledge:read','performance:read','agent-account:read'];
function fixture(t,{deferCleanup=false}={}){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-company-viewer-')),store=new Store(join(root,'db'),{initialize:true});
 const principal=(id,scopes)=>{const token=store.provision({id,workspace:'A',scopes});return {token,p:store.authenticate(token)};};
 const founder=principal('founder',['work:read','work:write','people:manage','agent-account:manage','agent-account:read','tool:configure','tool:approve','management:operate','management:delegate','work:review','work:approve','finance:record']);
 const viewer=principal('viewer',viewerScopes);
 const toolProposer=principal('tool-proposer',['tool:configure']),toolApprover=principal('tool-approver',['tool:approve']),grantor=principal('grantor',['people:grant']);
 const work=new WorkStore(store),project=work.createProject(founder.p,{requestKey:'viewer-project',project:{title:'Viewer fixture project',kind:'internal',department:'H',status:'active'}});
 const task=work.createTask(founder.p,project.id,{requestKey:'viewer-task',task:{title:'Viewer assignment fixture',department:'H',roleSlot:'H-R001',acceptance:'Fixture only'}});
 const workerToken=store.provision({id:'worker',workspace:'A',scopes:['runtime:worker']});
 const allowedTools=toolCandidatesForRole('H-R001').map(x=>x.tool).slice(0,1);
 assert.equal(allowedTools.length,1);
 const employee=new People(store).registerServiceWorker(founder.p,{roleSlot:'H-R001',principalId:'worker',allowedTools});
 const account=new AgentAccounts(store).register(founder.p,{employeeId:employee.id,provider:'codex',accountLabel:'Forge Codex',accountRef:null,authMethod:'oauth',requestedScopes:['codex:login','codex:usage:read']});
 if(!deferCleanup)t.after(()=>{store.close();rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
 return {root,store,founder,viewer,workerToken,employee,account,project,task,toolProposer,toolApprover,grantor};
}

test('least-privilege company viewer reads all dashboard panels and account metadata but cannot mutate',async t=>{
 const f=fixture(t),runtimeCalls=[];
 const codexRuntime={prepareAccount:async()=>{runtimeCalls.push('prepare');return {chatgptLogin:false};},accountStatus:async()=>{runtimeCalls.push('status');return {chatgptLogin:false};},readContainerUsage:async()=>{runtimeCalls.push('usage');return {usageKnown:false};},destroyAccountProfile:async()=>{runtimeCalls.push('destroy');return {removed:true};}};
 const server=makeServer(f.store,{codexRuntime});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(path,method='GET',body)=>fetch(base+path,{method,headers:{Authorization:'Bearer '+f.viewer.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error'});
 const readable=[
  '/api/company/readiness','/api/management','/api/management/report','/api/reconciliation','/api/staff/roster','/api/staff/assignments','/api/staff/service-grant-readiness',
  '/api/tools','/api/resources','/api/resources/optimization','/api/providers','/api/research/jobs',
  '/api/business/hypotheses','/api/finance/report','/api/knowledge/report','/api/performance',
  '/api/agent-accounts','/api/review-inbox/summary'
 ];
 for(const path of readable){const r=await call(path);assert.equal(r.status,200,path);}
 const roster=await(await call('/api/staff/roster')).json();assert.equal(roster.employees.length,1);assert.equal(roster.employees[0].roleSlot,'H-R001');assert.equal(roster.employees[0].alias,'Forge');assert.equal(roster.employees[0].executionAuthorized,false);assert.equal(Object.hasOwn(roster.employees[0],'principalId'),false);assert.equal(Object.hasOwn(roster.employees[0],'allowedTools'),false);
 const accounts=await(await call('/api/agent-accounts')).json();
 assert.equal(accounts.accounts.length,1);assert.equal(accounts.accounts[0].employeeId,f.employee.id);
 assert.equal(accounts.accounts[0].roleSlot,'H-R001');assert.equal(accounts.accounts[0].status,'pending_connection');
 assert.equal(accounts.accounts[0].credentialStored,false);assert.equal(Object.hasOwn(accounts.accounts[0],'token'),false);
 const initialGrantReadiness=await(await call('/api/staff/service-grant-readiness')).json();
 assert.equal(initialGrantReadiness.tasks.length,1);assert.equal(initialGrantReadiness.tasks[0].toolPlanConfigured,false);assert.equal(initialGrantReadiness.tasks[0].grantReady,false);assert.equal(initialGrantReadiness.tasks[0].executionAuthorized,false);assert.ok(initialGrantReadiness.tasks[0].blockers.includes('tool_plan_missing'));
 const localTools=new LocalTools(f.store);assert.throws(()=>localTools.configure(f.viewer.p,{taskId:f.task.id,taskVersion:f.task.version,tool:'sample-summary',input:{values:[1,2,3]}}),{status:403});
 const plan=localTools.configure(f.toolProposer.p,{taskId:f.task.id,taskVersion:f.task.version,tool:'sample-summary',input:{values:[1,2,3]}});
 const configured=await(await call('/api/staff/service-grant-readiness')).json();assert.equal(configured.tasks[0].toolPlanConfigured,true);assert.equal(configured.tasks[0].toolPlanApproved,false);assert.ok(configured.tasks[0].blockers.includes('tool_plan_not_independently_approved'));
 localTools.approve(f.toolApprover.p,{taskId:f.task.id,taskVersion:f.task.version,digest:plan.digest});
 const ready=await(await call('/api/staff/service-grant-readiness')).json();assert.equal(ready.tasks[0].toolPlanApproved,true);assert.equal(ready.tasks[0].allowlistMatch,true);assert.equal(ready.tasks[0].grantReady,true);assert.equal(ready.tasks[0].executionAuthorized,false);
 assert.throws(()=>localTools.approve(f.viewer.p,{taskId:f.task.id,taskVersion:f.task.version,digest:plan.digest}),{status:403});
 const notYetAssigned=await(await call('/api/staff/assignments')).json();assert.equal(notYetAssigned.assignments[0].status,'unassigned');assert.equal(notYetAssigned.assignments[0].employeeId,null);
 assert.throws(()=>new People(f.store).grantService(f.viewer.p,f.employee.id,{taskId:f.task.id,expectedVersion:f.task.version,expiresAt:Date.now()+60000,evidence:'viewer must not grant'}),{status:403});
 const grant=new People(f.store).grantService(f.grantor.p,f.employee.id,{taskId:f.task.id,expectedVersion:f.task.version,expiresAt:Date.now()+60000,evidence:'independent tool plan approved'});assert.equal(grant.taskId,f.task.id);
 const assigned=await(await call('/api/staff/assignments')).json();assert.equal(assigned.assignments[0].status,'authorized');assert.equal(assigned.assignments[0].employeeId,f.employee.id);assert.equal(assigned.assignments[0].executionAuthorized,false);
 const afterGrant=await(await call('/api/staff/service-grant-readiness')).json();assert.equal(afterGrant.tasks[0].activeGrant,true);assert.equal(afterGrant.tasks[0].grantReady,false);assert.ok(afterGrant.tasks[0].blockers.includes('active_grant_exists'));
 const summary=await(await call('/api/review-inbox/summary')).json();
 assert.equal(summary.reviewPending,0);assert.equal(summary.approvalPending,0);assert.equal(summary.externalAuthorized,false);
 assert.equal((await call('/api/review-inbox?stage=review')).status,403);
 assert.equal((await call('/api/review-inbox?stage=approve')).status,403);
 for(const action of ['status','usage','disconnect'])assert.equal((await call('/api/agent-accounts/'+f.account.id+'/cli-'+action,'POST',{})).status,403);
 assert.deepEqual(runtimeCalls,[]);
 const denied=[
  ['/api/projects','POST',{}],
  ['/api/agent-accounts','POST',{}],
  ['/api/tools/plan','POST',{}],
  ['/api/management/tick','POST',{}],
  ['/api/coordination/delegate','POST',{}],
  ['/api/finance/entries','POST',{}]
 ];
 for(const [path,method,body] of denied){const r=await call(path,method,body);assert.equal(r.status,403,path);}
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM project').get().n,1);
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM run').get().n,0);
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM agent_provider_account').get().n,1);
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM task_grant WHERE revoked_at IS NULL').get().n,1);
});

test('real Chromium company dashboard shows read-only account status and clears the session on logout',{skip:process.env.GUINYOON_BROWSER_TEST!=='1',timeout:30000},async t=>{
 const exe=process.env.GUINYOON_BROWSER_EXE;if(!exe||!existsSync(exe))throw Error('configured Chromium executable required');
 const f=fixture(t,{deferCleanup:true}),server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port,profile=join(tmpdir(),'guinyoon-company-viewer-profile-'+randomUUID());
 const child=spawn(exe,['--headless','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,base+'/company'],{stdio:'ignore',windowsHide:true});
 let socket;
 t.after(async()=>{
  try{await call('Browser.close',{});}catch{}
  socket?.close();
  if(child.exitCode===null)await Promise.race([new Promise(ok=>child.once('close',ok)),sleep(3000)]);
  if(child.exitCode===null)child.kill();
  await sleep(250);
  await new Promise(ok=>server.close(ok));f.store.close();rmSync(f.root,{recursive:true,force:true,maxRetries:40,retryDelay:250});
  try{rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:100});}catch(e){if(e.code!=='EBUSY')throw e;}
 });
 const until=async fn=>{for(let i=0;i<150;i++){const v=await fn();if(v)return v;await sleep(100);}throw Error('browser condition timeout');};
 const port=await until(()=>{try{return Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);}catch{return null;}});
 const page=await until(async()=>{try{return (await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(x=>x.type==='page'&&x.url===base+'/company');}catch{return null;}});
 const ws=new URL(page.webSocketDebuggerUrl);assert.equal(ws.hostname,'127.0.0.1');assert.equal(ws.port,String(port));
 socket=new WebSocket(ws);await new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true});});
 let id=0;const pending=new Map();
 socket.addEventListener('message',e=>{const r=JSON.parse(e.data);if(pending.has(r.id)){const p=pending.get(r.id);pending.delete(r.id);r.error?p.reject(Error('CDP failed')):p.resolve(r.result);}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('browser evaluation failed');return r.result.value;};
 await until(()=>evaluate("document.readyState==='complete' && !!document.getElementById('connect')"));
 const before=await evaluate("({dashboardHidden:document.getElementById('dashboard').hidden,storage:localStorage.length+sessionStorage.length})");
 assert.equal(before.dashboardHidden,true);assert.equal(before.storage,0);
 await evaluate("document.getElementById('token').value="+JSON.stringify(f.viewer.token)+";document.getElementById('connect').requestSubmit();");
 await until(()=>evaluate("!document.getElementById('dashboard').hidden && document.getElementById('agent-accounts').textContent.includes('Forge Codex')"));
 const state=await evaluate("({tokenCleared:document.getElementById('token').value==='',storage:localStorage.length+sessionStorage.length,accountText:document.getElementById('agent-accounts').textContent,reviewText:document.getElementById('review-summary').textContent,assignmentText:document.getElementById('assignments').textContent,grantText:document.getElementById('grant-readiness').textContent,rosterText:document.getElementById('roster').textContent,coordinationText:document.getElementById('coordination').textContent,connection:document.getElementById('connection-status').textContent,externalScripts:[...document.scripts].map(x=>x.src).filter(x=>x&&!x.startsWith(location.origin))})");
 assert.equal(state.tokenCleared,true);assert.equal(state.storage,0);assert.ok(state.accountText.includes('H-R001'));assert.ok(state.accountText.includes('연결 대기'));assert.ok(state.reviewText.includes('검수 대기'));assert.ok(state.reviewText.includes('최종 결정 대기'));assert.ok(state.coordinationText.includes('미확인 업무 인계'));assert.ok(state.assignmentText.includes('Viewer assignment fixture'));assert.ok(state.assignmentText.includes('미배정'));assert.ok(state.grantText.includes('도구 계획 없음'));assert.ok(state.grantText.includes('보류'));assert.ok(state.grantText.includes('차단'));assert.ok(state.assignmentText.includes('차단'));assert.ok(state.rosterText.includes('H-R001'));assert.ok(state.rosterText.includes('Forge'));assert.ok(state.rosterText.includes('차단'));assert.ok(state.connection.includes('조회 완료'));assert.deepEqual(state.externalScripts,[]);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('dashboard').hidden && document.getElementById('token').value==='' && document.getElementById('agent-accounts').textContent==='' && document.getElementById('assignments').textContent==='' && document.getElementById('grant-readiness').textContent==='' && document.getElementById('roster').textContent==='' && document.getElementById('coordination').textContent==='' && document.getElementById('coordination-departments').textContent==='' && document.getElementById('review-summary').textContent==='' && localStorage.length+sessionStorage.length===0"),true);
});
