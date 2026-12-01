import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {provisionV1Management} from '../src/v1-company-cycle.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
async function freePort(){
 const server=createServer();await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;
}
async function waitFor(check,child,timeoutMs=12000){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  if(child.exitCode!==null||child.signalCode!==null)throw Error('founder portal exited before readiness');
  try{const result=await check();if(result)return result;}catch{}
  await delay(50);
 }
 throw Error('founder portal startup timed out');
}

test('V1 founder portal starts with separated command principals and serves the persistent calendar', {skip:process.platform!=='win32',timeout:20000},async t=>{
 const parent=mkdtempSync(join(tmpdir(),'founder-portal-startup-')),root=join(parent,'staging'),workspace='startup-fixture',port=await freePort();
 let child=null,stdout='',stderr='';
 t.after(async()=>{
  if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('close',resolve)),delay(3000)]);}
  rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 });
 initializeV1Staging(root);
 const store=openV1StagingStore(root);
 let projectId,taskId;
 try{
  const owner=store.authenticate(store.provision({id:'startup-fixture-owner',workspace,scopes:['work:write']})),work=new WorkStore(store);
  projectId=work.createProject(owner,{requestKey:'startup-project',project:{title:'Portal startup fixture',kind:'internal',department:'A',status:'active'}}).id;
  taskId=work.createTask(owner,projectId,{requestKey:'startup-task',task:{title:'Portal transition fixture',department:'A',roleSlot:'A-R001',acceptance:'Record a verified transition'}}).id;
 }finally{store.close();}
 const managementToken=provisionV1Management(root,workspace),adminSecret='S'.repeat(32);
 child=spawn(process.execPath,[join(repo,'scripts','v1-founder-portal.mjs'),root,workspace,String(port)],{cwd:repo,windowsHide:true,stdio:['pipe','pipe','pipe']});
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',chunk=>{stdout=(stdout+chunk).slice(-4000);});
 child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
 child.stdin.end(JSON.stringify({adminSecret,managementToken,workerTokens:[],candidateRoster:null}));
 const base='http://127.0.0.1:'+port,headers={Authorization:'Bearer '+adminSecret};
 const admin=await waitFor(async()=>{
  const response=await fetch(base+'/api/portal/admin',{headers});
  return response.status===200?response:null;
 },child);
 assert.equal(admin.status,200,stderr+' '+stdout);
 const projects=await fetch(base+'/api/portal/calendar?month=2026-11',{headers});
 assert.equal(projects.status,200);
 const listed=await projects.json();assert.equal(listed.projects.some(x=>x.id===projectId),true);
 const taskDetail=await fetch(base+'/api/portal/tasks/'+taskId,{headers});assert.equal(taskDetail.status,200);assert.ok((await taskDetail.json()).allowedTransitions.includes('in_progress'));
 const transitionUrl=base+'/api/portal/tasks/'+taskId+'/transition',mutationHeaders={...headers,Origin:base,'Content-Type':'application/json'};
 const started=await fetch(transitionUrl,{method:'POST',headers:mutationHeaders,body:JSON.stringify({expectedVersion:1,status:'in_progress'})});assert.equal(started.status,200);assert.equal((await started.json()).version,2);
 const missingReason=await fetch(transitionUrl,{method:'POST',headers:mutationHeaders,body:JSON.stringify({expectedVersion:2,status:'blocked'})});assert.equal(missingReason.status,400);
 const blocked=await fetch(transitionUrl,{method:'POST',headers:mutationHeaders,body:JSON.stringify({expectedVersion:2,status:'blocked',reason:'Waiting for an external review.'})});assert.equal(blocked.status,200);
 const blockedDetail=await fetch(base+'/api/portal/tasks/'+taskId,{headers});const blockedData=await blockedDetail.json();assert.equal(blockedData.status,'blocked');assert.equal(blockedData.blockReason,'Waiting for an external review.');assert.ok(blockedData.allowedTransitions.includes('open'));
 const event={projectId,title:'Local founder portal smoke test',kind:'meeting',dateKind:'day',start:'2026-11-30',end:'2026-11-30',sourceType:'internal',sourceUrl:null,checkedAt:null,condition:'none',attendance:'not_required',status:'confirmed',evidence:null,resultEvidence:null,venue:null,travelNote:null,notes:'Isolated startup integration test.'};
 const created=await fetch(base+'/api/portal/calendar',{method:'POST',headers:{...headers,Origin:base,'Content-Type':'application/json'},body:JSON.stringify(event)});
 assert.equal(created.status,201,created.status===201?'':await created.text());
 const saved=await created.json();assert.equal(saved.title,event.title);assert.equal(saved.version,1);
 const history=await fetch(base+'/api/portal/calendar/'+saved.id+'/history',{headers});
 assert.equal(history.status,200);assert.equal((await history.json()).history.length,1);
 const after=openV1StagingStore(root);
 try{
  const principals=after.db.prepare("SELECT id,scopes,active FROM principal WHERE workspace=? AND id LIKE 'v1-founder-command-%' ORDER BY id").all(workspace);
  assert.equal(principals.length,2);
  const command=principals.find(x=>x.id.startsWith('v1-founder-command-')&&!x.id.startsWith('v1-founder-command-autonomous-'));
  const autonomous=principals.find(x=>x.id.startsWith('v1-founder-command-autonomous-'));
  assert.ok(command);assert.ok(autonomous);
  assert.ok(JSON.parse(command.scopes).includes('calendar:write'));
  assert.deepEqual(JSON.parse(autonomous.scopes),['work:read','work:write']);
 }finally{after.close();}
 const closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
 child.kill('SIGINT');
 let exit=await Promise.race([closed,delay(2500).then(()=>null)]);
 if(!exit){child.kill('SIGTERM');exit=await Promise.race([closed,delay(1500).then(()=>null)]);}
 assert.ok(exit,'founder portal process did not terminate after the isolated smoke test');
 assert.ok(exit.code===0||exit.signal==='SIGINT'||exit.signal==='SIGTERM',stderr+' '+stdout);
});


test('V1 founder portal background mode is independent of browser heartbeat and remains stopped until explicit Start',{skip:process.platform!=='win32',timeout:20000},async t=>{
 const parent=mkdtempSync(join(tmpdir(),'founder-portal-background-')),root=join(parent,'staging'),workspace='background-fixture',port=await freePort();
 let child=null,stdout='',stderr='';
 t.after(async()=>{
  if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('close',resolve)),delay(3000)]);}
  rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 });
 initializeV1Staging(root);
 const store=openV1StagingStore(root);
 try{
  const owner=store.authenticate(store.provision({id:'background-fixture-owner',workspace,scopes:['work:write']}));
  new WorkStore(store).createProject(owner,{requestKey:'background-project',project:{title:'Background portal fixture',kind:'internal',department:'A',status:'active'}});
 }finally{store.close();}
 const managementToken=provisionV1Management(root,workspace),adminSecret='B'.repeat(32);
 child=spawn(process.execPath,[join(repo,'scripts','v1-founder-portal.mjs'),root,workspace,String(port),'--background'],{cwd:repo,windowsHide:true,stdio:['pipe','pipe','pipe']});
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',chunk=>{stdout=(stdout+chunk).slice(-4000);});
 child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
 child.stdin.end(JSON.stringify({adminSecret,managementToken,workerTokens:[],candidateRoster:null}));
 const origin='http://127.0.0.1:'+port,headers={Authorization:'Bearer '+adminSecret};
 const response=await waitFor(async()=>{
  const result=await fetch(origin+'/api/portal/admin',{headers});
  return result.status===200?result:null;
 },child);
 const data=await response.json();
 assert.equal(data.operation.state,'stopped',stderr+' '+stdout);
 assert.equal(data.operation.founderHeartbeatRequired,false);
 assert.equal(data.operation.founderHeartbeatFresh,null);
 assert.equal(data.operation.modelExecutionAuthorized,false);
 assert.equal(data.operation.externalAuthorized,false);
 const closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
 child.kill('SIGINT');
 const exit=await Promise.race([closed,delay(2500).then(()=>null)]);
 assert.ok(exit,'background portal process did not shut down cleanly');
 assert.ok(exit.code===0||exit.signal==='SIGINT'||exit.signal==='SIGTERM',stderr+' '+stdout);
});
