import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';
import {toolCandidatesForRole} from '../src/tool-catalog.mjs';
import {makeServer} from '../src/server.mjs';

test('actual Chromium messenger supports employee channels, safe messages and Codex account onboarding',{skip:process.env.GUINYOON_BROWSER_TEST!=='1',timeout:30000},async t=>{
 const exe=process.env.GUINYOON_BROWSER_EXE;if(!exe||!existsSync(exe))throw Error('configured Chromium executable required');
 const root=mkdtempSync(join(tmpdir(),'guinyoon-messenger-browser-')),profile=join(root,'profile');
 const store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'messenger-founder',workspace:'A',scopes:['chat:read','chat:write','chat:manage','agent-account:read','agent-account:manage','work:read','work:write','work:review','people:manage']});
 const founder=store.authenticate(token),people=new People(store),chat=new CompanyCommunication(store),employees=[];
 for(const roleSlot of ['D-R001','N-R001']){
  const principalId='browser-'+roleSlot;
  store.provision({id:principalId,workspace:'A',scopes:['runtime:worker']});
  const worker=people.registerServiceWorker(founder,{roleSlot,principalId,allowedTools:toolCandidatesForRole(roleSlot).map(x=>x.tool)});
  employees.push(worker);
 }
 chat.createChannel(founder,{name:'Browser Department',kind:'department',department:'D',projectId:null,memberPrincipalIds:[store.db.prepare('SELECT principal_id FROM employee WHERE id=?').get(employees[0].id).principal_id]});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const child=spawn(exe,['--headless','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,base+'/messenger'],{stdio:'ignore',windowsHide:true});
 let socket;
 t.after(async()=>{
  socket?.close();
  if(child.exitCode===null){child.kill();await Promise.race([new Promise(ok=>child.once('exit',ok)),sleep(2000)]);}
  await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 });
 const until=async fn=>{for(let i=0;i<150;i++){const v=await fn();if(v)return v;await sleep(100);}throw Error('browser condition timeout');};
 const port=await until(()=>{try{return Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);}catch{return null;}});
 const page=await until(async()=>{try{return (await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(x=>x.type==='page'&&x.url===base+'/messenger');}catch{return null;}});
 const ws=new URL(page.webSocketDebuggerUrl);assert.equal(ws.hostname,'127.0.0.1');assert.equal(ws.port,String(port));
 socket=new WebSocket(ws);await new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true});});
 let id=0;const pending=new Map();
 socket.addEventListener('message',e=>{const r=JSON.parse(e.data);if(pending.has(r.id)){const p=pending.get(r.id);pending.delete(r.id);r.error?p.reject(Error('CDP failed')):p.resolve(r.result);}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('browser evaluation failed');return r.result.value;};
 await until(()=>evaluate("document.readyState==='complete' && !!document.getElementById('login-form')"));
 const publicState=await evaluate("({title:document.title,loginVisible:!document.getElementById('login-panel').hidden,appHidden:document.getElementById('app').hidden,externalScripts:[...document.scripts].map(x=>x.src).filter(x=>x&&!x.startsWith(location.origin))})");
 assert.equal(publicState.loginVisible,true);assert.equal(publicState.appHidden,true);assert.deepEqual(publicState.externalScripts,[]);
 await evaluate("document.getElementById('token').value="+JSON.stringify(token)+";document.getElementById('login-form').requestSubmit();");
 await until(()=>evaluate("!document.getElementById('app').hidden && document.getElementById('app-status').textContent.includes('연결 완료')"));
 const signedIn=await evaluate("({tokenCleared:document.getElementById('token').value==='',storage:localStorage.length+sessionStorage.length,employees:document.getElementById('channel-members').options.length,roster:document.querySelectorAll('#roster-list .roster-item').length,channels:document.getElementById('channel-list').textContent})");
 assert.equal(signedIn.tokenCleared,true);assert.equal(signedIn.storage,0);assert.equal(signedIn.employees,2);assert.equal(signedIn.roster,3);assert.ok(signedIn.channels.includes('Browser Department'));
 await evaluate("document.getElementById('channel-name').value='Browser QA';document.getElementById('create-channel-form').requestSubmit();");
 await until(()=>evaluate("document.getElementById('channel-list').textContent.includes('Browser QA') && document.getElementById('active-channel-name').textContent==='Browser QA'"));
 const payload='<img src=x onerror=alert(1)> hello';
 await evaluate("document.getElementById('message-body').value="+JSON.stringify(payload)+";document.getElementById('send-form').requestSubmit();");
 await until(()=>evaluate("document.querySelector('#messages .message-body')?.textContent==="+JSON.stringify(payload)));
 const safe=await evaluate("({imageCount:document.querySelectorAll('#messages img').length,scriptCount:document.querySelectorAll('#messages script').length,body:document.querySelector('#messages .message-body').textContent,stored:localStorage.length+sessionStorage.length})");
 assert.equal(safe.imageCount,0);assert.equal(safe.scriptCount,0);assert.equal(safe.body,payload);assert.equal(safe.stored,0);
 await evaluate("document.querySelector('[data-tab=accounts-panel]').click()");
 await until(()=>evaluate("!document.getElementById('accounts-panel').hidden"));
 assert.equal(await evaluate("document.body.textContent.includes('Codex는 직원별 격리 Docker 볼륨') && document.getElementById('account-provider').value==='codex' && document.getElementById('account-method').value==='oauth' && document.getElementById('account-employee').options.length===2"),true);
 await evaluate("document.getElementById('account-label').value='Browser Codex';document.getElementById('account-scopes').value='responses:write';document.getElementById('account-form').requestSubmit();");
 await until(()=>evaluate("document.getElementById('account-list').textContent.includes('Browser Codex') && document.getElementById('account-list').textContent.includes('provider:codex:account')"));
 assert.equal(await evaluate("document.getElementById('account-list').textContent.includes('연결 상태 확인') && document.getElementById('account-list').textContent.includes('로그인 명령 복사')"),true);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('app').hidden && !document.getElementById('login-panel').hidden && document.getElementById('messages').textContent==='' && document.getElementById('token').value===''"),true);
});
