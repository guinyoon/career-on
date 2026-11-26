import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {LocalTools} from '../src/local-tools.mjs';
import {Ops} from '../src/ops.mjs';
import {makeServer} from '../src/server.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {runLocalSupervisor,normalizeSupervisor} from '../src/local-supervisor.mjs';
import {ResearchExecution} from '../src/research-execution.mjs';
async function fixture(t,{researchFailure=false}={}){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-supervisor-')),store=new Store(join(root,'db'),{initialize:true});
 const p=(id,scopes)=>{const token=store.provision({id,workspace:'A',scopes});return {token,p:store.authenticate(token)};};
 const owner=p('owner',['work:read','work:write','tool:configure']),approve=p('approve',['tool:approve']),manager=p('manager',['management:operate']),worker=p('worker',['runtime:worker']),other=p('other',['runtime:worker']);
 const now=Date.now();const work=new WorkStore(store),people=new People(store),tools=new LocalTools(store);
 const project=work.createProject(owner.p,{requestKey:'p',project:{title:'Synthetic internal pilot',kind:'internal',department:'I',status:'active'}});
 const task=work.createTask(owner.p,project.id,{requestKey:'t',task:{title:'Synthetic cost scenario',department:'I',roleSlot:'I-R006',acceptance:'Scenario only'}});
 syntheticEmployee(store,people,worker.p,'I-R006',[task.id]);syntheticEmployee(store,people,other.p,'C-R004',[]);
 const plan=tools.configure(owner.p,{taskId:task.id,taskVersion:1,tool:'unit-economics',input:{priceKrw:10000,variableCostKrw:2000,fixedCostKrw:60000,feeBps:2000,units:20}});
 tools.approve(approve.p,{taskId:task.id,taskVersion:1,digest:plan.digest});
 const planner=p('research-planner',['research:plan']),approver=p('research-approver',['research:approve']),executor=p('research-executor',['research:execute']);
 const research=new ResearchExecution(store,{clock:()=>now});
 const researchPlan=research.plan(planner.p,{projectId:project.id,projectVersion:1,sourceKey:'kr-population',purpose:'Synthetic research',expiresAt:now+600000});
 let calls=0;
 const server=makeServer(store,{clock:()=>now,researchFetcher:async()=>{calls++;if(researchFailure)throw Error('synthetic network failure');return new Response(JSON.stringify([{page:1,sourceid:'2',lastupdated:'2026-01-01'},[{countryiso3code:'KOR',indicator:{id:'SP.POP.TOTL'},date:'2025',value:123}]]),{headers:{'Content-Type':'application/json'}});}});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 return {store,owner,worker,other,manager,task,research,approver,executor,researchPlan,calls:()=>calls,config:{origin:'http://127.0.0.1:'+server.address().port,managementToken:manager.token,workerTokens:[other.token,worker.token],intervalMs:5000,maxCycles:2}};
}
test('bounded foreground supervisor queues and executes real local analysis without operator handoffs or external calls',async t=>{
 const f=await fixture(t),reports=[];
 const result=await runLocalSupervisor(f.config,{sleep:async()=>{},onCycle:r=>reports.push(r)});
 assert.equal(result.cycles,2);assert.equal(result.results,1);assert.equal(result.replays,1);assert.equal(result.externalAuthorized,false);
 assert.equal(reports[0].executed,true);assert.equal(reports[1].executed,false);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,1);
 const r=new Ops(f.store).listRuns(f.owner.p)[0];assert.equal(r.status,'result_ready');assert.equal(JSON.parse(r.result).result.scenarioNetKrw,60000);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 assert.equal(f.store.db.prepare('SELECT status FROM task WHERE id=?').get(f.task.id).status,'open');
});
test('supervisor rejects external origin, duplicate credentials, revoked management and worker',async t=>{
 const f=await fixture(t);
 assert.throws(()=>normalizeSupervisor({...f.config,origin:'https://example.com'}));
 assert.throws(()=>normalizeSupervisor({...f.config,workerTokens:[f.worker.token,f.worker.token]}));
 assert.throws(()=>normalizeSupervisor({...f.config,maxCycles:61}));
 f.store.revoke(f.other.p.id);
 await assert.rejects(runLocalSupervisor(f.config,{sleep:async()=>{}}),/worker request failed/);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM tool_receipt').get().n,0);
 f.store.revoke(f.manager.p.id);
 await assert.rejects(runLocalSupervisor(f.config,{sleep:async()=>{}}),/management request rejected/);
});

test('explicit scoped public research joins bounded operations without bypassing approval or duplicating collection',async t=>{
 const f=await fixture(t),cfg={...f.config,researchToken:f.executor.token},reports=[];
 assert.throws(()=>normalizeSupervisor({...f.config,researchToken:f.worker.token}),/distinct research credential/);
 const before=await runLocalSupervisor({...cfg,maxCycles:1},{sleep:async()=>{}});
 assert.equal(before.researchResults,0);assert.equal(f.calls(),0);
 f.research.approve(f.approver.p,f.researchPlan.id,{digest:f.researchPlan.digest});
 const after=await runLocalSupervisor(cfg,{sleep:async()=>{},onCycle:r=>reports.push(r)});
 assert.equal(after.researchResults,1);assert.equal(f.calls(),1);
 assert.deepEqual(reports.map(r=>r.researchStatus),['complete','idle']);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_capture').get().n,1);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM evidence_source').get().n,0);
 assert.equal(after.paidBudget,0);assert.equal(after.externalAuthorized,false);
});
test('unknown research outcome stops controller without retry',async t=>{
 const f=await fixture(t,{researchFailure:true}),cfg={...f.config,researchToken:f.executor.token};
 f.research.approve(f.approver.p,f.researchPlan.id,{digest:f.researchPlan.digest});
 await assert.rejects(runLocalSupervisor(cfg,{sleep:async()=>{}}),/research outcome unknown/);
 assert.equal(f.calls(),1);
 assert.equal(f.store.db.prepare('SELECT status FROM research_job WHERE id=?').get(f.researchPlan.id).status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_capture').get().n,0);
});
