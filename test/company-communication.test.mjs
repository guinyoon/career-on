import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';
import {AgentAccounts} from '../src/agent-accounts.mjs';
import {makeServer} from '../src/server.mjs';

function fixture(t,{clock=()=>1700000000000}={}){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-chat-'));
 const store=new Store(join(root,'enterprise'),{initialize:true});
 const principal=(id,scopes,workspace='A')=>{const token=store.provision({id,scopes,workspace});return {token,p:store.authenticate(token)};};
 const founder=principal('founder',['chat:read','chat:write','chat:manage','agent-account:read','agent-account:manage','work:read','work:write']);
 const workerA=principal('worker-a',['runtime:worker']);
 const workerB=principal('worker-b',['runtime:worker']);
 const outsider=principal('outsider',['chat:read','chat:write']);
 const otherWorkspace=principal('other-workspace',['chat:read','chat:write'],'B');
 const addEmployee=(worker,employeeId,slot,state='active')=>store.db.prepare('INSERT INTO employee VALUES(?,?,?,?,?,?,?)').run('A',employeeId,slot,worker.p.id,state,founder.p.id,'2026-11-29T00:00:00.000Z');
 addEmployee(workerA,'EMP-A','A-R001');addEmployee(workerB,'EMP-B','B-R001');
 const chat=new CompanyCommunication(store,{clock}),accounts=new AgentAccounts(store,{clock});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return {root,store,founder,workerA,workerB,outsider,otherWorkspace,chat,accounts,addEmployee,clock};
}
const channelInput=(kind,memberPrincipalIds,extra={})=>({name:'Test '+kind,kind,department:kind==='department'?(extra.department??'A'):null,projectId:kind==='project'?(extra.projectId??'P-1'):null,memberPrincipalIds});
const messageInput=(body,requestKey,replyToId=null)=>({body,requestKey,replyToId});

test('general channels persist messages, receipts and enforce membership and workspace isolation',t=>{
 const f=fixture(t),c=f.chat.createChannel(f.founder.p,channelInput('general',[f.workerA.p.id]));
 assert.equal(c.members.length,2);assert.equal(f.chat.listChannels(f.workerA.p).length,1);
 const posted=f.chat.postMessage(f.workerA.p,c.id,messageInput('hello','request-1'));
 assert.equal(posted.replayed,false);
 const replay=f.chat.postMessage(f.workerA.p,c.id,messageInput('hello','request-1'));
 assert.equal(replay.id,posted.id);assert.equal(replay.replayed,true);
 assert.throws(()=>f.chat.postMessage(f.workerA.p,c.id,messageInput('different','request-1')),{status:409});
 assert.equal(f.chat.listMessages(f.founder.p,c.id).length,1);
 assert.equal(f.chat.markRead(f.founder.p,c.id,posted.id).messageId,posted.id);
 assert.equal(f.chat.listChannels(f.founder.p)[0].unreadCount,0);
 assert.deepEqual(f.chat.listChannels(f.workerB.p),[]);
 assert.throws(()=>f.chat.listMessages(f.outsider.p,c.id),{status:404});
 assert.throws(()=>f.chat.listMessages(f.otherWorkspace.p,c.id),{status:404});
});

test('department rooms require matching role-slot department and revalidate membership on every operation',t=>{
 const f=fixture(t),c=f.chat.createChannel(f.founder.p,channelInput('department',[f.workerA.p.id]));
 assert.equal(c.department,'A');
 assert.throws(()=>f.chat.createChannel(f.founder.p,channelInput('department',[f.workerB.p.id])),{status:403});
 assert.throws(()=>f.chat.addMembers(f.founder.p,c.id,{principalIds:[f.workerB.p.id]}),{status:403});
 f.store.db.prepare("UPDATE employee SET state='suspended' WHERE workspace='A' AND id='EMP-A'").run();
 assert.throws(()=>f.chat.listChannels(f.workerA.p),{status:403});
 assert.throws(()=>f.chat.listMessages(f.workerA.p,c.id),{status:403});
});

test('project rooms require a current exact task grant and current project/task versions',t=>{
 const f=fixture(t);
 f.store.db.prepare('INSERT INTO project VALUES(?,?,?,?,?,?)').run('A','P-1',1,JSON.stringify({kind:'internal',status:'active',title:'Project'}),null,'2026-11-29');
 f.store.db.prepare('INSERT INTO task VALUES(?,?,?,?,?,?,?,?)').run('A','TASK-1','P-1',1,JSON.stringify({roleSlot:'A-R001'}),null,'open','2026-11-29');
 assert.throws(()=>f.chat.createChannel(f.founder.p,channelInput('project',[f.workerA.p.id])),{status:403});
 f.store.db.prepare('INSERT INTO task_grant VALUES(?,?,?,?,?,?,?,?,NULL,?)').run('A','GRANT-1','EMP-A','TASK-1',1,1,f.founder.p.id,f.clock()+60000,'synthetic grant');
 const ensured=f.chat.ensureProjectChannel(f.founder.p,'P-1','Project room',f.workerA.p.id);
 assert.equal(ensured.created,true);assert.equal(ensured.added,1);
 const repeated=f.chat.ensureProjectChannel(f.founder.p,'P-1','Project room',f.workerA.p.id);
 assert.equal(repeated.channelId,ensured.channelId);assert.equal(repeated.created,false);assert.equal(repeated.added,0);
 const c=f.chat.listChannels(f.founder.p).find(x=>x.id===ensured.channelId);assert.equal(c.projectId,'P-1');
 f.store.db.prepare('UPDATE project SET version=2 WHERE workspace=? AND id=?').run('A','P-1');
 assert.deepEqual(f.chat.listChannels(f.workerA.p),[]);
});

test('message pagination uses a compound cursor when timestamps are equal',t=>{
 const f=fixture(t),c=f.chat.createChannel(f.founder.p,channelInput('general',[]));
 const a=f.chat.postMessage(f.founder.p,c.id,messageInput('one','p-1'));
 const b=f.chat.postMessage(f.founder.p,c.id,messageInput('two','p-2'));
 const d=f.chat.postMessage(f.founder.p,c.id,messageInput('three','p-3'));
 assert.equal(a.createdAt,b.createdAt);assert.equal(b.createdAt,d.createdAt);
 const newest=f.chat.listMessages(f.founder.p,c.id,{limit:2});
 assert.equal(newest.length,2);
 const older=f.chat.listMessages(f.founder.p,c.id,{limit:2,before:{createdAt:newest[0].createdAt,id:newest[0].id}});
 assert.equal(older.length,1);assert.equal(new Set([...newest,...older].map(x=>x.id)).size,3);
});

test('message replies stay inside the same channel; body validation rejects controls and preserves text',t=>{
 const f=fixture(t),a=f.chat.createChannel(f.founder.p,channelInput('general',[]));
 const b=f.chat.createChannel(f.founder.p,channelInput('general',[]));
 const parent=f.chat.postMessage(f.founder.p,a.id,messageInput('<script>alert(1)</script>','html'));
 assert.equal(parent.body,'<script>alert(1)</script>');
 assert.throws(()=>f.chat.postMessage(f.founder.p,a.id,messageInput('bad\u0001','bad-control')),{status:400});
 assert.throws(()=>f.chat.postMessage(f.founder.p,b.id,messageInput('cross channel','cross',parent.id)),{status:404});
});

test('channel member limit, owner protection and archive behavior are fail-closed',t=>{
 const f=fixture(t),c=f.chat.createChannel(f.founder.p,channelInput('general',[f.workerA.p.id]));
 assert.throws(()=>f.chat.revokeMember(f.founder.p,c.id,f.founder.p.id),{status:409});
 assert.equal(f.chat.revokeMember(f.founder.p,c.id,f.workerA.p.id).revoked,true);
 assert.throws(()=>f.chat.listMessages(f.workerA.p,c.id),{status:404});
 f.chat.archive(f.founder.p,c.id);
 assert.throws(()=>f.chat.listMessages(f.founder.p,c.id),{status:404});
});

test('provider account metadata remains pending and never stores or claims a credential',t=>{
 const f=fixture(t);
 const row=f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'openai',accountLabel:'OpenAI employee',accountRef:null,authMethod:'api_key_reference',requestedScopes:['responses:write']});
 assert.equal(row.status,'pending_connection');assert.equal(row.connected,false);assert.equal(row.credentialStored,false);
 const listed=f.accounts.list(f.founder.p);
 assert.equal(listed.length,1);assert.equal(listed[0].credentialStored,false);assert.equal(listed[0].providerHandshakeVerified,false);
 assert.throws(()=>f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'openai',accountLabel:'duplicate',accountRef:null,authMethod:'api_key_reference',requestedScopes:[]}),{status:409});
 assert.throws(()=>f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'openai',accountLabel:'secret',accountRef:'sk-live-secret-value',authMethod:'api_key_reference',requestedScopes:[]}),{status:400});
 const revoked=f.accounts.revoke(f.founder.p,row.id);
 assert.equal(revoked.credentialRevoked,false);assert.equal(revoked.status,'revoked');
});

test('Codex account requires its dedicated CLI auth method and a matching isolated employee profile',t=>{
 const f=fixture(t);
 assert.throws(()=>f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'codex',accountLabel:'Codex',accountRef:null,authMethod:'api_key_reference',requestedScopes:[]}),{status:400});
 const row=f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'codex',accountLabel:'Codex employee',accountRef:null,authMethod:'oauth',requestedScopes:['responses:write']});
 assert.equal(row.status,'pending_connection');
 assert.throws(()=>f.accounts.observeCliSession(f.founder.p,row.id,{employeeId:'EMP-B',profileId:'EMP-B',profilePrepared:true,authenticated:true,accountType:'chatgpt'}),{status:403});
 assert.throws(()=>f.accounts.observeCliSession(f.founder.p,row.id,{employeeId:'EMP-A',profileId:'EMP-A',profilePrepared:true,authenticated:true,accountType:'openai-api-key'}),{status:400});
 const connected=f.accounts.observeCliSession(f.founder.p,row.id,{employeeId:'EMP-A',profileId:'EMP-A',profilePrepared:true,authenticated:true,accountType:'chatgpt'});
 assert.equal(connected.connected,true);assert.equal(connected.status,'connected');assert.equal(connected.credentialStored,false);
 assert.equal(f.accounts.list(f.founder.p)[0].providerHandshakeVerified,true);
 assert.throws(()=>f.accounts.disconnectCliSession(f.founder.p,row.id,{employeeId:'EMP-A',profileId:'EMP-A',profileDestroyed:false}),{status:400});
 const disconnected=f.accounts.disconnectCliSession(f.founder.p,row.id,{employeeId:'EMP-A',profileId:'EMP-A',profileDestroyed:true});
 assert.equal(disconnected.localProfileDestroyed,true);assert.equal(disconnected.providerAccountRevoked,false);
 assert.equal(f.accounts.list(f.founder.p)[0].status,'revoked');
});

test('provider activity cannot be recorded without an exact current task lease',t=>{
 const f=fixture(t);
 const account=f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'openai',accountLabel:'OpenAI employee',accountRef:null,authMethod:'api_key_reference',requestedScopes:['responses:write']});
 const input={taskId:'TASK-1',runId:'RUN-1',generation:1,providerRequestId:'req-1',model:'gpt-test',action:'generate',status:'succeeded',inputDigest:'a'.repeat(64),outputDigest:'b'.repeat(64),inputTokens:1,outputTokens:1,costMicros:null,currency:null,metadata:{}};
 assert.throws(()=>f.accounts.recordActivity(f.workerA.p,account.id,{...input,taskId:null}),{status:400});
});

test('HTTP routes expose the text-only messenger with bearer auth and stable pagination',async t=>{
 const f=fixture(t),server=makeServer(f.store);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(who,path,method='GET',body)=>fetch(base+path,{method,headers:{Authorization:'Bearer '+who.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error'});
 assert.equal((await call(f.founder,'/api/chat/channels')).status,200);
 const create=await call(f.founder,'/api/chat/channels','POST',channelInput('general',[f.workerA.p.id]));
 assert.equal(create.status,201);
 const channel=await create.json();
 const post=await call(f.workerA,'/api/chat/channels/'+channel.id+'/messages','POST',messageInput('HTTP message','http-1'));
 assert.equal(post.status,201);
 const page=await call(f.founder,'/api/chat/channels/'+channel.id+'/messages?limit=20');
 assert.equal(page.status,200);assert.equal((await page.json()).messages.length,1);
 assert.equal((await call(f.outsider,'/api/chat/channels/'+channel.id+'/messages')).status,404);
 assert.equal((await call(f.founder,'/api/agent-accounts')).status,200);
});

test('Codex account HTTP lifecycle syncs an isolated profile without invoking a model',async t=>{
 const f=fixture(t);
 const account=f.accounts.register(f.founder.p,{employeeId:'EMP-A',provider:'codex',accountLabel:'Research Codex',accountRef:null,authMethod:'oauth',requestedScopes:['responses:write']});
 const observed=[];
 const codexRuntime={
  prepareAccount:async ({profileId})=>{observed.push(['prepare',profileId]);return {profilePrepared:true,chatgptLogin:true,modelCalled:false,executionAuthorized:false};},
  accountStatus:async ({profileId})=>{observed.push(['status',profileId]);return {profilePrepared:true,chatgptLogin:true,modelCalled:false,executionAuthorized:false};},
  readContainerUsage:async ({profileId})=>{observed.push(['usage',profileId]);return {usageKnown:true,windows:[{usedPercent:2,windowDurationMins:300,resetsAt:1800000000},{usedPercent:8,windowDurationMins:10080,resetsAt:1800000000}],additionalSpendAuthorizedKrw:0,modelCalled:false,executionAuthorized:false};},
  destroyAccountProfile:async ({profileId})=>{observed.push(['destroy',profileId]);return {removed:true,alreadyMissing:false};}
 };
 const server=makeServer(f.store,{codexRuntime});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(who,path)=>fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json'},body:'{}'});
 const status=await call(f.founder,'/api/agent-accounts/'+account.id+'/cli-status');
 assert.equal(status.status,200);assert.equal((await status.json()).account.connected,true);
 const usage=await call(f.founder,'/api/agent-accounts/'+account.id+'/cli-usage');
 assert.equal(usage.status,200);assert.equal((await usage.json()).usage.usageKnown,true);
 const disconnect=await call(f.founder,'/api/agent-accounts/'+account.id+'/cli-disconnect');
 assert.equal(disconnect.status,200);
 const result=await disconnect.json();assert.equal(result.account.localProfileDestroyed,true);assert.equal(result.account.providerAccountRevoked,false);
 assert.equal(f.accounts.list(f.founder.p)[0].status,'revoked');
 assert.deepEqual(observed,[['prepare','EMP-A'],['status','EMP-A'],['usage','EMP-A'],['destroy','EMP-A']]);
 assert.equal(result.modelCalled,false);assert.equal(result.executionAuthorized,false);
 const forbidden=await call(f.outsider,'/api/agent-accounts/'+account.id+'/cli-status');assert.equal(forbidden.status,403);
});
