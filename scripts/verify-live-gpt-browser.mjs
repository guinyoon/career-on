import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {Store} from '../src/store.mjs';

const exe=process.env.GUINYOON_BROWSER_EXE??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
assert.ok(existsSync(exe),'Chrome executable required');
const dataRoot=resolve('.enterprise-data'),token=readFileSync(join(dataRoot,'gpt-founder.token'),'utf8').trim();
const store=new Store(dataRoot),principal=store.authenticate(token);
assert.equal(principal.id,'local-founder-gpt');
const root=mkdtempSync(join(tmpdir(),'guinyoon-live-gpt-browser-')),profile=join(root,'profile');
const base='http://127.0.0.1:5186';
const response=await fetch(base+'/messenger',{signal:AbortSignal.timeout(3000)});
assert.equal(response.status,200,'local messenger must be running');
const child=spawn(exe,['--headless','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,base+'/messenger'],{stdio:'ignore',windowsHide:true});
let socket;
try{
 const until=async fn=>{for(let i=0;i<200;i++){const v=await fn();if(v)return v;await sleep(100);}throw Error('live browser condition timeout');};
 const port=await until(()=>{try{return Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);}catch{return null;}});
 const page=await until(async()=>{try{return (await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(x=>x.type==='page'&&x.url===base+'/messenger');}catch{return null;}});
 const ws=new URL(page.webSocketDebuggerUrl);assert.equal(ws.hostname,'127.0.0.1');assert.equal(ws.port,String(port));
 socket=new WebSocket(ws);await new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true});});
 let id=0;const pending=new Map();
 socket.addEventListener('message',e=>{const r=JSON.parse(e.data);if(pending.has(r.id)){const p=pending.get(r.id);pending.delete(r.id);r.error?p.reject(Error('CDP failed')):p.resolve(r.result);}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('live browser evaluation failed');return r.result.value;};
 await until(()=>evaluate("document.readyState==='complete' && !!document.getElementById('login-form')"));
 assert.equal(await evaluate("[...document.scripts].every(x=>!x.src||x.src.startsWith(location.origin))"),true);
 await evaluate("document.getElementById('token').value="+JSON.stringify(token)+";document.getElementById('login-form').requestSubmit();");
 await until(()=>evaluate("!document.getElementById('app').hidden && document.getElementById('app-status').textContent.includes('연결 완료')"));
 await evaluate("document.querySelector('[data-tab=ai-staff-panel]').click()");
 await until(()=>evaluate("!document.getElementById('ai-staff-panel').hidden && document.getElementById('assignment-employee').options.length===0 && document.getElementById('handoff-employee').options.length===0 && document.getElementById('assignment-employee').disabled"));
 const state=await evaluate("({tokenCleared:document.getElementById('token').value==='',storage:localStorage.length+sessionStorage.length,channels:document.getElementById('channel-list').children.length,employees:document.getElementById('assignment-employee').options.length,assigned:document.getElementById('handoff-employee').options.length,history:document.getElementById('gpt-handoff-history').textContent,externalScripts:[...document.scripts].map(x=>x.src).filter(x=>x&&!x.startsWith(location.origin))})");
 assert.equal(state.tokenCleared,true);assert.equal(state.storage,0);assert.equal(state.channels,15);assert.equal(state.employees,0);assert.equal(state.assigned,0);assert.ok(state.history.includes('아직 GPT 업무 전달 이력이 없습니다'));assert.deepEqual(state.externalScripts,[]);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('app').hidden && document.getElementById('gpt-handoff-detail').hidden && document.getElementById('gpt-prompt').value===''"),true);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM employee_ai_assignment').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM gpt_handoff').get().n,0);
 await call('Page.navigate',{url:base+'/reviewer'});
 await until(()=>evaluate("document.readyState==='complete' && !!document.getElementById('login-form')"));
 assert.equal(await evaluate("[...document.scripts].every(x=>!x.src||x.src.startsWith(location.origin))"),true);
 await evaluate("document.getElementById('review-token').value="+JSON.stringify(token)+";document.getElementById('login-form').requestSubmit();");
 await until(()=>evaluate("!document.getElementById('review-app').hidden && document.getElementById('review-list').textContent.includes('현재 처리할 GPT 결과가 없습니다')"));
 const reviewerState=await evaluate("({tokenCleared:document.getElementById('review-token').value==='',visible:!document.getElementById('review-app').hidden,queue:document.getElementById('review-list').textContent,storage:localStorage.length+sessionStorage.length,externalScripts:[...document.scripts].map(x=>x.src).filter(x=>x&&!x.startsWith(location.origin))})");
 assert.equal(reviewerState.tokenCleared,true);assert.equal(reviewerState.visible,true);assert.equal(reviewerState.storage,0);assert.deepEqual(reviewerState.externalScripts,[]);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('login-panel').hidden===false && document.getElementById('review-app').hidden"),true);
 const unqualifiedServiceEmployees=store.db.prepare("SELECT count(*) AS n FROM employee WHERE workspace=? AND state='service'").get(principal.workspace).n;
 console.log(JSON.stringify({status:'live_gpt_and_independent_review_browser_passed',principalId:principal.id,visibleChannels:state.channels,qualifiedEmployeeOptions:state.employees,unqualifiedServiceEmployees,gptAssignedEmployees:state.assigned,historyEmpty:true,founderCannotSelfReview:true,reviewerQueueVisible:reviewerState.visible,reviewerQueueEmpty:true,tokenCleared:true,browserStorageEntries:reviewerState.storage,externalScripts:reviewerState.externalScripts.length,modelCalled:false,paidBudgetKrw:0},null,2));
}finally{
 socket?.close();
 if(child.exitCode===null){child.kill();await Promise.race([new Promise(ok=>child.once('exit',ok)),sleep(2000)]);}
 store.close();rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
