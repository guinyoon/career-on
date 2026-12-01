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
 assert.equal((await fetch(base+'/api/review-inbox/summary',{headers})).status,200);
 assert.equal((await fetch(base+'/api/staff/service-grant-readiness',{headers})).status,200);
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
 const {WorkStore}=await import('../src/work.mjs'),{Ops}=await import('../src/ops.mjs'),{People}=await import('../src/people.mjs'),{Quality}=await import('../src/quality.mjs'),{Finance}=await import('../src/finance.mjs'),{Business}=await import('../src/business.mjs'),{Reconciliation}=await import('../src/reconciliation.mjs'),{syntheticEmployee}=await import('../test-support/queue-fixture.mjs');
 const actor=(id,scopes)=>store.authenticate(store.provision({id,workspace:'A',scopes}));
 const owner=actor('fixture-owner',['work:write','work:read','finance:record','business:research','business:propose']);
 const review=actor('fixture-reviewer',['finance:review','work:review']),final=actor('fixture-final',['work:approve']);
 const worker=actor('fixture-worker',['runtime:worker']);
 const fullToken=store.provision({id:'full-reader',workspace:'A',scopes:['work:read','work:review','work:approve','finance:read','knowledge:read','business:read','performance:read','research:read','agent-account:read']});
 const work=new WorkStore(store),ops=new Ops(store),quality=new Quality(store),finance=new Finance(store),business=new Business(store),rec=new Reconciliation(store);
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic fixture project',kind:'internal',department:'H',status:'active'}});
 work.createProject(owner,{requestKey:'v1-contest',project:{title:'Synthetic V1 contest',kind:'contest',department:'D',status:'intake',sourceUrl:'https://example.invalid/contest'}});
 const tasks=['Unknown work','Reviewable work','Decidable work'].map((title,i)=>work.createTask(owner,project.id,{requestKey:'t'+i,task:{title,department:'H',roleSlot:'H-R002',acceptance:'Synthetic output'}}));
 syntheticEmployee(store,new People(store),worker,'H-R002',tasks.map(t=>t.id));
 for(let i=0;i<tasks.length;i++){
  const run=ops.enqueue(owner,{taskId:tasks[i].id,expectedVersion:1}),claim=ops.claim(worker);
  ops.finish(worker,run.id,{generation:claim.run.generation,outcome:i===0?'unknown':'result',result:'Synthetic fixture'});
  if(i===0){const a=rec.propose(review,'run',run.id,{reason:'Synthetic incident'});rec.approve(final,'run',run.id,{digest:a.digest,reason:'Abandon unknown'});}
  else{const a=quality.capture(owner,run.id);if(i===2)quality.review(review,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});}
 }
 const entry=finance.record(owner,{projectId:project.id,kind:'inflow',amountKrw:123456,evidenceRef:'synthetic:inflow'});finance.review(review,entry.id,{decision:'PASS',reason:'Fixture only'});
 const signalIds=['example.com','example.org'].map(host=>business.signal(owner,{sourceUrl:'https://'+host+'/fixture',sourceKind:'research',observedAt:Date.now(),claim:'Synthetic claim',limitations:'Synthetic only'}).id);
 business.propose(owner,{title:'Synthetic populated hypothesis',problem:'Synthetic problem',customer:'Synthetic user',existingAlternative:'Synthetic alternative',hypothesis:'Unverified idea',experiment:'Desk research',successCriterion:'Find supporting evidence',stopCriterion:'No evidence',signalIds,additionalSpendKrw:0});
 const {OptimizationWatch}=await import('../src/optimization-watch.mjs');
 const watch=new OptimizationWatch({probe:async()=>({at:Date.now(),cpuPercent:10,ramTotalMiB:16000,ramFreeMiB:1000,diskFreeMiB:45000}),detail:async()=>({observedAt:Date.now(),readOnly:true,automaticDeletion:false,processes:[],software:[],cache:[]})});
 const server=makeServer(store,{optimizationWatch:watch,optimizationWorkspace:'A'});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));watch.start();t.after(()=>watch.stop());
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
 assert.equal(await evaluate("document.getElementById('v1-projects').textContent.includes('Synthetic V1 contest')"),true);
 await until(()=>evaluate("document.getElementById('optimization-live').textContent.includes('RAM 심각 부족')"));
 assert.equal(summary.rows,14);assert.match(summary.metrics,/163/);assert.equal(summary.tokenCleared,true);assert.equal(summary.local,0);assert.equal(summary.session,0);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("document.getElementById('dashboard').hidden && document.getElementById('metrics').textContent==='' && document.getElementById('finance').textContent===''"),true);
 await evaluate("document.getElementById('token').value="+JSON.stringify(fullToken)+"; document.getElementById('connect').requestSubmit();");
 await until(()=>evaluate("document.getElementById('business').textContent.includes('Synthetic populated hypothesis') && document.getElementById('finance').textContent.includes('123,456') && document.getElementById('incidents').textContent.includes('감사 후 포기') && document.querySelectorAll('#review-summary .metric strong').length===2"));
 const reviewCounts=await evaluate("Array.from(document.querySelectorAll('#review-summary .metric strong')).map(x=>x.textContent)");assert.deepEqual(reviewCounts,['1','1']);
 assert.equal(await evaluate("document.getElementById('incidents').textContent.includes('미확인') && document.getElementById('incidents').textContent.includes('미허용')"),true);
 assert.equal(await evaluate("document.querySelectorAll('#knowledge .metric').length===3"),true);
 await evaluate("document.getElementById('logout').click()");
 assert.equal(await evaluate("['v1-projects','optimization-live','incidents','review-summary','coordination','coordination-departments','roster','assignments','grant-readiness','agent-accounts','business','finance','knowledge'].every(id=>document.getElementById(id).textContent==='')"),true);

});
