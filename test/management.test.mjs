import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {Providers} from '../src/providers.mjs';
import {Management} from '../src/management.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {makeServer} from '../src/server.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-mgmt-')),store=new Store(join(root,'enterprise'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Math.floor(Date.now()/300000)*300000+150000;const clock=()=>now;
 const principal=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const founder=principal('owner',['work:read','work:write','calendar:write']),manager=principal('management',['management:operate']),worker=principal('worker',['runtime:worker']),other=principal('other',['work:read','management:operate'],'B');
 const work=new WorkStore(store),people=new People(store,{clock}),ops=new Ops(store,{clock}),m=new Management(store,{clock});
 const task=(n,kind='internal',status='active',title='Task '+n)=>{
  const project=work.createProject(founder,{requestKey:'project-'+n,project:{title:kind==='internal'?'SYNTHETIC WORKER PILOT':'Contest '+n,kind,department:'H',status,...(kind==='contest'?{sourceUrl:'https://example.com/contest/'+n}:{})}});
  const task=work.createTask(founder,project.id,{requestKey:'task-'+n,task:{title,department:'H',roleSlot:'H-R002',acceptance:'Synthetic fixture'}});
  return {project,task};
 };
 return {store,clock,advance:n=>now+=n,principal,founder,manager,worker,other,people,ops,m,task};
}
test('management automatically queues only already granted internal tasks, with bounded WIP and idempotent cycles',t=>{
 const f=fixture(t);
 const a=f.task('a'),b=f.task('b'),c=f.task('c'),contest=f.task('contest','contest'),missing=f.task('missing');
 syntheticEmployee(f.store,f.people,f.worker,'H-R002',[a.task.id,b.task.id,c.task.id,contest.task.id],f.clock);
 assert.throws(()=>f.m.tick(f.founder),{status:403});
 assert.throws(()=>f.m.tick(f.other),{status:403});
 const first=f.m.tick(f.manager);assert.equal(first.queued.length,1);
 assert.equal(first.founderNotificationSent,false);assert.equal(first.externalAuthorized,false);
 assert.equal(f.m.tick(f.manager).replayed,true);assert.equal(f.ops.listRuns(f.founder).length,1);
 f.advance(150001);assert.equal(f.m.tick(f.manager).queued.length,1);
 f.advance(300001);assert.equal(f.m.tick(f.manager).queued.length,0);
 const runs=f.ops.listRuns(f.founder);assert.equal(runs.length,2);
 assert.ok(runs.every(r=>[a.task.id,b.task.id,c.task.id].includes(r.task_id)));
 assert.ok(f.m.dashboard(f.founder).issues.some(x=>x.kind==='missing_grant'&&x.entity_id.startsWith(missing.task.id)&&x.department==='M'));
 assert.equal(f.m.dashboard(f.other).issues.length,0);
 assert.throws(()=>f.m.dashboard(f.manager),{status:403});
});
test('management recovers expired reservation without a worker and routes unknown outcome to audit',t=>{
 const f=fixture(t),a=f.task('a','internal','active','SYNTHETIC PACKET CHECK');
 syntheticEmployee(f.store,f.people,f.worker,'H-R002',[a.task.id],f.clock);
 const r=f.ops.enqueue(f.founder,{taskId:a.task.id,expectedVersion:1});
 const claim=f.ops.claim(f.worker);
 new Providers(f.store,{clock:f.clock}).reserve(f.worker,r.id,{provider:'synthetic',generation:claim.run.generation});
 f.advance(61000);
 const result=f.m.tick(f.manager);assert.equal(result.recovered,1);assert.equal(result.queued.length,0);
 assert.equal(f.ops.listRuns(f.founder)[0].status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'unknown');
 assert.ok(f.m.dashboard(f.founder).issues.some(x=>x.entity_id===r.id&&x.department==='J'&&x.kind==='unknown_outcome'));
});
test('management deadline and grant issues close on actual state changes, not acknowledgments',t=>{
 const f=fixture(t),a=f.task('a');
 const event=f.store.create(f.founder,{projectId:a.project.id,title:'Synthetic deadline',kind:'application_deadline',dateKind:'unknown',sourceType:'portal',sourceUrl:'https://example.com/',status:'tentative'});
 f.m.tick(f.manager);
 assert.ok(f.m.dashboard(f.founder).issues.some(x=>x.kind==='verify_deadline'&&x.department==='D'));
 syntheticEmployee(f.store,f.people,f.worker,'H-R002',[a.task.id],f.clock);
 f.store.update(f.founder,event.id,event.version,{projectId:a.project.id,title:'Synthetic deadline',kind:'application_deadline',dateKind:'day',start:'2026-12-01',sourceType:'official',sourceUrl:'https://example.com/',checkedAt:new Date(f.clock()).toISOString(),evidence:'Synthetic fixture only',status:'confirmed'});
 f.advance(300001);f.m.tick(f.manager);
 assert.equal(f.m.dashboard(f.founder).issues.length,0);
 assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM management_issue WHERE state='resolved'").get().n,2);
});
test('management HTTP endpoint uses dedicated scope and persists a single cycle',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-mgmt-http-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'mgr',workspace:'A',scopes:['management:operate']}),reader=store.provision({id:'reader',workspace:'A',scopes:['work:read']});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const post=token=>fetch(origin+'/api/management/tick',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
 assert.equal((await post(reader)).status,403);
 assert.equal((await post(token)).status,200);assert.equal((await (await post(token)).json()).replayed,true);
 const report=await (await fetch(origin+'/api/management',{headers:{Authorization:'Bearer '+reader}})).json();
 assert.equal(report.latestCycle.externalAuthorized,false);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM management_cycle').get().n,1);
});

test('operator-started management loop automatically invokes the local maintenance API',async t=>{
 const {spawn}=await import('node:child_process'),{fileURLToPath}=await import('node:url');
 const root=mkdtempSync(join(tmpdir(),'guinyoon-mgmt-loop-')),store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({id:'mgr',workspace:'A',scopes:['management:operate']});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const child=spawn(process.execPath,[fileURLToPath(new URL('../scripts/management-loop.mjs',import.meta.url))],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 const closed=new Promise(resolve=>child.once('close',resolve));
 t.after(async()=>{child.kill();await closed;await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 child.stdin.end(JSON.stringify({origin:'http://127.0.0.1:'+server.address().port,token}));
 const report=await new Promise((resolve,reject)=>{
  let output='';const timeout=setTimeout(()=>reject(Error('management loop timeout')),5000);
  child.on('error',e=>{clearTimeout(timeout);reject(e);});
  child.on('exit',code=>{clearTimeout(timeout);reject(Error('management loop exited '+code));});
  child.stdout.on('data',b=>{output+=b.toString();if(output.includes('\n')){clearTimeout(timeout);try{resolve(JSON.parse(output.split('\n')[0]));}catch(e){reject(e);}}});
 });
 assert.equal(report.queued,0);assert.equal(report.openIssues,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM management_cycle').get().n,1);
});
