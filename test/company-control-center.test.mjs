import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
test('company control center assets and read-only scoped endpoints',async t=>{
 const root=mkdtempSync(join(tmpdir(),'control-center-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'reader',workspace:'A',scopes:['work:read']});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 for(const [path,type] of [['/company','text/html'],['/company.js','text/javascript'],['/company.css','text/css']]){
  const r=await fetch(base+path);assert.equal(r.status,200);assert.ok(r.headers.get('content-type').startsWith(type));assert.equal(r.headers.get('cache-control'),'no-store');assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);
  const body=await r.text();assert.ok(body.length>100);
  if(path==='/company.js'){assert.ok(!/innerHTML|localStorage|sessionStorage|eval\(/.test(body));}
 }
 const headers={Authorization:'Bearer '+token};
 const r=await fetch(base+'/api/company/readiness',{headers});assert.equal(r.status,200);assert.equal((await r.json()).productionReady,false);
 assert.equal((await fetch(base+'/api/finance/report',{headers})).status,403);
 assert.equal((await fetch(base+'/api/business/hypotheses',{headers})).status,403);
 assert.equal((await fetch(base+'/api/company/readiness')).status,401);
 assert.equal((await fetch(base+'/api/management/tick',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'})).status,403);
});

test('actual Chromium dashboard login, permission display, logout and cleared DOM',{skip:process.env.GUINYOON_BROWSER_TEST!=='1',timeout:30000},async t=>{
 const {spawn}=await import('node:child_process'),{existsSync,readFileSync}=await import('node:fs'),{setTimeout:sleep}=await import('node:timers/promises');
 const exe=process.env.GUINYOON_BROWSER_EXE;if(!exe||!existsSync(exe))throw Error('configured Chromium executable required');
 const root=mkdtempSync(join(tmpdir(),'control-browser-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'reader',workspace:'A',scopes:['work:read']});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port,profile=join(root,'profile');
 const child=spawn(exe,['--headless','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,base+'/company'],{stdio:'ignore',windowsHide:true});
 let socket;
 t.after(async()=>{socket?.close();if(child.exitCode===null){child.kill();await Promise.race([new Promise(ok=>child.once('exit',ok)),sleep(2000)]);}await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});});
 const until=async(fn)=>{for(let i=0;i<100;i++){const r=await fn();if(r)return r;await sleep(100);}throw Error('browser condition timeout');};
 const port=await until(()=>{try{return Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);}catch{return null;}});
 const page=await until(async()=>{try{return (await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(x=>x.type==='page'&&x.url===base+'/company');}catch{return null;}});
 const ws=new URL(page.webSocketDebuggerUrl);assert.equal(ws.hostname,'127.0.0.1');assert.equal(ws.port,String(port));
 socket=new WebSocket(ws);await new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true});});
 let id=0;const pending=new Map();
 socket.addEventListener('message',e=>{const r=JSON.parse(e.data);if(pending.has(r.id)){const {resolve,reject}=pending.get(r.id);pending.delete(r.id);r.error?reject(Error('CDP failed')):resolve(r.result);}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('browser evaluation failed');return r.result.value;};
 await until(()=>evaluate("document.readyState==='complete' && !!document.getElementById('connect')"));
 await evaluate("document.getElementById('token').value="+JSON.stringify(token)+"; document.getElementById('connect').requestSubmit();");
 await until(()=>evaluate("!document.getElementById('dashboard').hidden && document.getElementById('finance').textContent.includes('조회 권한 없음')"));
 const summary=await evaluate("({rows:document.querySelectorAll('#departments tbody tr').length,metrics:document.getElementById('metrics').textContent,tokenCleared:document.getElementById('token').value==='',local:localStorage.length,session:sessionStorage.length})");
 assert.equal(summary.rows,14);assert.match(summary.metrics,/163/);assert.equal(summary.tokenCleared,true);assert.equal(summary.local,0);assert.equal(summary.session,0);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('dashboard').hidden && document.getElementById('metrics').textContent==='' && document.getElementById('finance').textContent===''"),true);
});
