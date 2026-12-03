import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {STAGING_MARKER} from '../src/repository-preflight.mjs';
import {REPOSITORY_ROOT_MARKER} from '../src/repository-inspection.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Ops} from '../src/ops.mjs';
import {Quality} from '../src/quality.mjs';
import {People} from '../src/people.mjs';
import {acceptedDevelopmentHandoff,DevelopmentWorkflow,developmentStageGate} from '../src/development-workflow.mjs';
import {ContestWorkflow} from '../src/contest-workflow.mjs';
import {Evidence} from '../src/evidence.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {exerciseDevelopmentAdapter,selectDevelopmentAdapter} from '../src/p4-b-development-adapter.mjs';
function fixture(t,clock=()=>Date.now()){
 const root=mkdtempSync(join(tmpdir(),'development-flow-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner',['work:write','work:read','workflow:configure','development:approve']),approver=p('scope-approver',['development:approve','work:write']),reviewer=p('reviewer',['work:review']),final=p('final',['work:approve']),other=p('other',['work:read','workflow:configure'],'B');
 const inspector=p('repository-inspector',['development:inspect','work:review','work:approve']),repositoryRoot=join(root,'repositories'),workspaceFolder=join(repositoryRoot,createHash('sha256').update('A').digest('hex'));
 mkdirSync(workspaceFolder,{recursive:true});writeFileSync(join(repositoryRoot,REPOSITORY_ROOT_MARKER),'guinyoon-repository-staging-v1');
 const repo=join(root,'fixture-repo');mkdirSync(repo);const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-b','main');writeFileSync(join(repo,'README.md'),'Synthetic fixture\n');git('add','README.md');git('-c','user.name=Fixture','-c','user.email=fixture@local.invalid','-c','commit.gpgsign=false','commit','-m','fixture');git('remote','add','origin','https://github.com/example/synthetic');const baseCommit=git('rev-parse','HEAD');
 const work=new WorkStore(store),flow=new DevelopmentWorkflow(store,{clock}),ops=new Ops(store,{clock}),quality=new Quality(store,{clock,repositoryRoot});
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic development project',kind:'development',department:'H',sourceUrl:'https://github.com/example/synthetic',status:'active'}});
 const input={projectVersion:1,repositories:[{url:project.sourceUrl,baseCommit}],goal:'Synthetic goal',acceptance:'Synthetic acceptance',constraints:'No external action',areas:['backend','frontend'],dueDay:null};
 const checks={ownership:'PASS',scope:'PASS',baseline:'PASS',isolation:'PASS'};
 const approval=b=>({projectVersion:1,digest:b.digest,checks,reason:'Synthetic approval'});
 const workers=new Map();
 function complete(stage,onClaim=()=>{}){
  let worker=workers.get(stage.role);
  if(!worker){worker=p('worker-'+stage.role,['runtime:worker']);syntheticEmployee(store,new People(store,{clock}),worker,stage.role,[stage.id],clock);workers.set(stage.role,worker);}
  else{
   const employee=store.db.prepare('SELECT id FROM employee WHERE workspace=? AND principal_id=?').get('A',worker.id);
   const grantor=store.authenticate(store.provision({id:'extra-grant-'+stage.stage,workspace:'A',scopes:['people:grant']}));
   new People(store,{clock}).grant(grantor,employee.id,{taskId:stage.id,expectedVersion:1,expiresAt:clock()+600000,evidence:'Synthetic stage grant'});
  }
  const run=ops.enqueue(owner,{taskId:stage.id,expectedVersion:1}),claim=ops.claim(worker);
  assert.equal(claim.run.id,run.id);onClaim(worker,claim);for(const a of claim.stageContext?.predecessors??[])ops.stageHandoff(worker,run.id,{generation:claim.run.generation,artifactId:a.artifactId,digest:a.digest});ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result:stage.stage==='baseline'?JSON.stringify({summary:'Synthetic baseline',repositories:[{directory:'source',url:project.sourceUrl,baseCommit}]}):'Synthetic '+stage.stage+' artifact'});
  const a=quality.capture(owner,run.id);
  if(stage.stage==='baseline'){
   const folder=join(workspaceFolder,a.id);mkdirSync(folder);writeFileSync(join(folder,STAGING_MARKER),'guinyoon-dev-staging-v1');renameSync(repo,join(folder,'source'));
   const file=join(folder,'source','README.md'),reviewInput={digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'},approvalInput={digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'};
   assert.throws(()=>quality.review(reviewer,a.id,reviewInput),/current independent repository inspection/);
   assert.throws(()=>quality.inspectRepository(owner,a.id,{digest:a.digest}),{status:403});
   writeFileSync(file,'Dirty fixture');assert.equal(quality.inspectRepository(inspector,a.id,{digest:a.digest}).pass,false);
   writeFileSync(file,'Synthetic fixture\n');const r=quality.inspectRepository(inspector,a.id,{digest:a.digest});assert.equal(r.pass,true,JSON.stringify(r));assert.equal(r.report.remoteContacted,false);assert.equal(r.report.ownershipVerified,false);
   quality.review(reviewer,a.id,reviewInput);assert.throws(()=>quality.decide(inspector,a.id,approvalInput),/current independent repository inspection/);
   writeFileSync(file,'Changed after review');assert.throws(()=>quality.decide(final,a.id,approvalInput),/current independent repository inspection/);
   writeFileSync(file,'Synthetic fixture\n');quality.decide(final,a.id,approvalInput);return a;
  }
  quality.review(reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});quality.decide(final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'});
  return a;
 }
 return {root,repo,workspaceFolder,store,owner,approver,reviewer,final,other,inspector,quality,work,flow,ops,project,input,approval,complete};
}

test('disabled development adapter exercises only an approved lease and audits fake outcomes',async t=>{
 const f=fixture(t),approval=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input)));
 const stages=Object.fromEntries(approval.tasks.map(stage=>[stage.stage,stage]));
 f.complete(stages.baseline);
 f.complete(stages.design);
 const acquire=stage=>{
  const worker=f.store.authenticate(f.store.provision({id:'p4b-'+stage.stage,workspace:'A',scopes:['runtime:worker']}));
  syntheticEmployee(f.store,new People(f.store),worker,stage.role,[stage.id]);
  f.ops.enqueue(f.owner,{taskId:stage.id,expectedVersion:1});
  const claim=f.ops.claim(worker);
  return {worker,claim,input:{
   runId:claim.run.id,generation:claim.run.generation,taskVersion:claim.task.version,
   projectVersion:claim.stageContext.projectVersion,briefDigest:claim.stageContext.briefDigest,provider:'codex',
   repository:f.input.repositories[0].url,baseCommit:f.input.repositories[0].baseCommit,
  }};
 };
 const fixtureResult={draft:'synthetic draft',modelCalled:false,externalActions:0,paidKrw:0};
 assert.throws(()=>selectDevelopmentAdapter('codex'),/disabled/);
 assert.throws(()=>selectDevelopmentAdapter('claude'),/disabled/);
 const {worker,claim,input}=acquire(stages['build-backend']);
 const never=()=>assert.fail('invalid or duplicate lease must not reach fixture runner');
 await assert.rejects(exerciseDevelopmentAdapter(f.store,f.other,input,{executeFake:never}),{status:403});
 await assert.rejects(exerciseDevelopmentAdapter(f.store,worker,{...input,baseCommit:'0'.repeat(40)},{executeFake:never}),{status:409});
 const result=await exerciseDevelopmentAdapter(f.store,worker,input,{executeFake:packet=>{
  assert.deepEqual(Object.keys(packet).sort(),['kind','policy','provider']);
  assert.equal(packet.policy.network,'none');
  assert.equal(packet.policy.source,'read_only');
  assert.equal(packet.policy.inheritedEnvironment,false);
  assert.equal(packet.policy.maxPaidKrw,0);
  return fixtureResult;
 }});
 assert.equal(result.status,'succeeded');
 assert.match(result.outputDigest,/^[a-f0-9]{64}$/);
 assert.equal(f.ops.runRow(worker,claim.run.id).status,'running');
 await assert.rejects(exerciseDevelopmentAdapter(f.store,worker,input,{executeFake:never}),{status:409});
 for(const predecessor of claim.stageContext.predecessors){
  f.ops.stageHandoff(worker,claim.run.id,{generation:input.generation,artifactId:predecessor.artifactId,digest:predecessor.digest});
 }
 f.ops.finish(worker,claim.run.id,{generation:input.generation,outcome:'result',result:'Separate fixture artifact for rework'});
 const artifact=f.quality.capture(f.owner,claim.run.id);
 f.quality.review(f.reviewer,artifact.id,{digest:artifact.digest,
  checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});
 f.quality.decide(f.final,artifact.id,{digest:artifact.digest,expectedVersion:1,decision:'rework',reason:'Synthetic rework'});
 const grantor=f.store.authenticate(f.store.provision({id:'p4b-rework-grantor',workspace:'A',scopes:['people:grant']}));
 const employee=f.store.db.prepare('SELECT id FROM employee WHERE workspace=? AND principal_id=?').get('A',worker.id);
 new People(f.store).grant(grantor,employee.id,{taskId:claim.task.id,expectedVersion:2,
  expiresAt:Date.now()+600000,evidence:'Synthetic rework grant'});
 f.ops.enqueue(f.owner,{taskId:claim.task.id,expectedVersion:2});
 const rework=f.ops.claim(worker);
 const retry={...input,runId:rework.run.id,generation:rework.run.generation,taskVersion:rework.task.version};
 await assert.rejects(exerciseDevelopmentAdapter(f.store,worker,{...retry,taskVersion:1},{executeFake:never}),{status:409});
 const failed=await exerciseDevelopmentAdapter(f.store,worker,retry,{executeFake:()=>({...fixtureResult,paidKrw:1})});
 assert.equal(failed.status,'failed');
 assert.equal(f.ops.runRow(worker,retry.runId).status,'running');
 f.ops.finish(worker,retry.runId,{generation:retry.generation,outcome:'failed',result:'End synthetic rework lease'});
 const next=acquire(stages['build-frontend']);
 const cancellation=new AbortController();
 const aborted=await exerciseDevelopmentAdapter(f.store,next.worker,{...next.input,provider:'claude'},{
  signal:cancellation.signal,executeFake:(packet,{signal})=>{
   assert.equal(packet.provider,'claude');
   cancellation.abort();
   assert.equal(signal.aborted,true);
   return fixtureResult;
  },
 });
 assert.equal(aborted.status,'cancelled');
 const actions=f.store.db.prepare("SELECT run_id,action,detail FROM run_log WHERE action LIKE 'p4b_simulation_%' ORDER BY seq").all();
 for(const [runId,status] of [[claim.run.id,'succeeded'],[retry.runId,'failed'],[next.claim.run.id,'cancelled']]){
  assert.deepEqual(actions.filter(row=>row.run_id===runId).map(row=>row.action),['p4b_simulation_started','p4b_simulation_'+status]);
 }
 assert.ok(actions.every(row=>!row.detail.includes('synthetic draft')));
 assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM provider_reservation').get().n,0);
});

test('development adapter discards a synthetic completion after the approved scope is revoked',async t=>{
 let now=Date.now();
 const clock=()=>now;
 const f=fixture(t,clock);
 const approval=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input)));
 const stages=Object.fromEntries(approval.tasks.map(stage=>[stage.stage,stage]));
 f.complete(stages.baseline);
 f.complete(stages.design);
 const stage=stages['build-backend'];
 const worker=f.store.authenticate(f.store.provision({id:'p4b-revoked-worker',workspace:'A',scopes:['runtime:worker']}));
 syntheticEmployee(f.store,new People(f.store,{clock}),worker,stage.role,[stage.id],clock);
 f.ops.enqueue(f.owner,{taskId:stage.id,expectedVersion:1});
 const claim=f.ops.claim(worker);
 const input={provider:'claude',runId:claim.run.id,generation:claim.run.generation,taskVersion:claim.task.version,
  projectVersion:claim.stageContext.projectVersion,briefDigest:claim.stageContext.briefDigest,
  repository:f.input.repositories[0].url,baseCommit:f.input.repositories[0].baseCommit};
 const result=await exerciseDevelopmentAdapter(f.store,worker,input,{clock,executeFake:()=>{
  now+=1;
  f.store.revoke(f.approver.id);
  return {draft:'Synthetic result after revocation',modelCalled:false,externalActions:0,paidKrw:0};
 }});
 assert.equal(result.status,'stale');
 assert.equal(result.outputDigest,undefined);
 assert.equal(f.ops.runRow(worker,claim.run.id).result,null);
 assert.equal(f.store.db.prepare('SELECT action FROM run_log WHERE workspace=? AND run_id=? ORDER BY seq DESC LIMIT 1')
  .get(worker.workspace,claim.run.id).action,'p4b_simulation_stale');
});

test('development adapter bounds fixture duration and rejects external or oversized results',async t=>{
 for(const mode of ['timeout','model','external','oversized']){
  const f=fixture(t);
  const approved=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input)));
  const stages=Object.fromEntries(approved.tasks.map(stage=>[stage.stage,stage]));
  f.complete(stages.baseline);
  f.complete(stages.design);
  const stage=stages['build-backend'];
  const worker=f.store.authenticate(f.store.provision({id:'bounded-'+mode,workspace:'A',scopes:['runtime:worker']}));
  syntheticEmployee(f.store,new People(f.store),worker,stage.role,[stage.id]);
  f.ops.enqueue(f.owner,{taskId:stage.id,expectedVersion:1});
  const claim=f.ops.claim(worker);
  const input={provider:'codex',runId:claim.run.id,generation:claim.run.generation,taskVersion:claim.task.version,
   projectVersion:claim.stageContext.projectVersion,briefDigest:claim.stageContext.briefDigest,
   repository:f.input.repositories[0].url,baseCommit:f.input.repositories[0].baseCommit};
  let fixtureSignal;
  const result=await exerciseDevelopmentAdapter(f.store,worker,input,{executeFake:(packet,{signal})=>{
   fixtureSignal=signal;
   if(mode==='timeout')return new Promise(()=>{});
   return {draft:mode==='oversized'?'x'.repeat(8193):'Synthetic',modelCalled:mode==='model',
    externalActions:mode==='external'?1:0,paidKrw:0};
  }});
  assert.equal(result.status,mode==='timeout'?'timed_out':'failed');
  if(mode==='timeout')assert.equal(fixtureSignal.aborted,true);
  assert.equal(f.ops.runRow(worker,claim.run.id).result,null);
 }
});
test('approved development scope creates selected engineering stages and independently accepted dependencies',t=>{
 const f=fixture(t);
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,{...f.input,repositories:[{url:'https://github.com/sunwoo162/chwippo.git',baseCommit:'a'.repeat(40)}]}),{status:400});
 assert.throws(()=>f.flow.propose(f.other,f.project.id,f.input),{status:404});
 const b=f.flow.propose(f.owner,f.project.id,f.input);
 assert.equal(b.repositoryVerifiedBySystem,false);assert.throws(()=>f.flow.approve(f.owner,f.project.id,f.approval(b)),{status:403});
 const a=f.flow.approve(f.approver,f.project.id,f.approval(b)),s=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
 assert.equal(a.tasks.length,7);assert.equal(a.mergeAuthorized,false);assert.equal(a.deploymentAuthorized,false);
 assert.equal(developmentStageGate(f.store.db,'A',s.baseline.id),true);
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:s.design.id,expectedVersion:1}),/development stage/);
 f.complete(s.baseline);f.complete(s.design);
 assert.equal(developmentStageGate(f.store.db,'A',s['build-frontend'].id),true);
 f.complete(s['build-frontend']);assert.equal(developmentStageGate(f.store.db,'A',s.integration.id),false);
 f.complete(s['build-backend']);f.complete(s.integration,(worker,claim)=>{
  const refs=claim.stageContext.predecessors;assert.equal(refs.length,2);
  f.ops.stageHandoff(worker,claim.run.id,{generation:claim.run.generation,artifactId:refs[0].artifactId,digest:refs[0].digest});
  assert.throws(()=>f.ops.finish(worker,claim.run.id,{generation:claim.run.generation,outcome:'result',result:'Incomplete integration'}),/required predecessor handoffs/);
 });f.complete(s.audit);const handoff=f.complete(s.handoff);
 const r=f.flow.list(f.owner,f.project.id);assert.equal(r.briefs[0].tasks.filter(x=>x.status==='completed').length,7);assert.equal(r.deploymentAuthorized,false);
 const link={projectId:f.project.id,digest:handoff.digest};
 assert.deepEqual(acceptedDevelopmentHandoff(f.store.db,'A',link.projectId,link.digest),
  {...link,projectVersion:1,artifactId:handoff.id});
 assert.equal(acceptedDevelopmentHandoff(f.store.db,'B',link.projectId,link.digest),null);
 const contest=f.work.createProject(f.owner,{requestKey:'contest-handoff',project:{
  title:'Synthetic handoff contest',kind:'contest',department:'D',sourceUrl:'https://example.invalid/contest',status:'active'
 }});
 const principal=(id,scopes)=>f.store.authenticate(f.store.provision({id,workspace:'A',scopes}));
 const evidence=new Evidence(f.store),sourceActor=principal('handoff-source',['evidence:record']);
 const source=evidence.record(sourceActor,{projectId:contest.id,sourceUrl:contest.sourceUrl,title:'Synthetic notice',
  excerpt:'Synthetic source',observedAt:Date.now(),limitations:'Fixture only'});
 evidence.review(principal('handoff-source-reviewer',['evidence:review']),source.id,{digest:source.digest,
  checks:{provenance:'PASS',usageRights:'PASS',privacy:'PASS'},reason:'Synthetic independent review'});
 const contestFlow=new ContestWorkflow(f.store);
 const judgingCriteria=[{criterion:'Synthetic criterion',scoring:'unknown',sourceRevision:{sourceId:source.id,digest:source.digest}}];
 const brief={projectVersion:1,officialSourceIds:[source.id],
  deadlineKst:new Date(Date.now()+10*86400000+32400000).toISOString().slice(0,16)+'+09:00',
  eligibility:'Synthetic eligibility',aiRules:'Synthetic permitted use',submissionFormat:'Synthetic format',
  requirements:'Synthetic requirements',outputs:['prototype'],participationNotes:'Synthetic participation',
  productionPolicy:{aiUse:'application_allowed',deferredOutputs:[],notes:'Fixture only'},developmentHandoff:link,judgingCriteria};
 assert.throws(()=>contestFlow.propose(f.owner,contest.id,{...brief,outputs:['document']}),{status:400});
 assert.throws(()=>contestFlow.propose(f.owner,contest.id,{...brief,developmentHandoff:{...link,digest:'0'.repeat(64)}}),{status:409});
 const recorded=contestFlow.propose(f.owner,contest.id,brief);
 assert.equal(recorded.approved,false);
 const data=JSON.parse(f.store.db.prepare('SELECT body FROM contest_brief WHERE workspace=? AND project_id=?').get('A',contest.id).body);
 assert.deepEqual(data.developmentHandoff,link);
 assert.deepEqual(data.judgingCriteria,judgingCriteria);
 f.store.revoke(f.approver.id);
 assert.equal(acceptedDevelopmentHandoff(f.store.db,'A',link.projectId,link.digest),null);
});
test('revoked scope approval and stale project version block work without touching other repositories',t=>{
 const f=fixture(t),a=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input)));
 f.store.revoke(f.approver.id);assert.equal(developmentStageGate(f.store.db,'A',a.tasks[0].id),false);assert.throws(()=>f.ops.enqueue(f.owner,{taskId:a.tasks[0].id,expectedVersion:1}),{status:409});
 const g=fixture(t),b=g.flow.approve(g.approver,g.project.id,g.approval(g.flow.propose(g.owner,g.project.id,g.input)));
 const pr=g.work.getProject(g.owner,g.project.id);g.work.updateProject(g.owner,pr.id,pr.version,{title:pr.title,kind:pr.kind,department:pr.department,sourceUrl:pr.sourceUrl,status:'active',notes:'Changed scope'});
 assert.equal(developmentStageGate(g.store.db,'A',b.tasks[0].id),false);
});

test('development worker receives scoped repository assertions and accepted direct predecessor',t=>{
 const f=fixture(t),a=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input))),s=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
 const baseline=f.complete(s.baseline,(worker,claim)=>{
  assert.equal(claim.stageContext.kind,'development');assert.deepEqual(claim.stageContext.brief.repositories,f.input.repositories);
  assert.equal(claim.stageContext.repositoryVerifiedBySystem,false);assert.deepEqual(claim.stageContext.predecessors,[]);
  assert.match(claim.stageContext.emptyRepositoryProcedure,/initial README, license and ignore-file commit/);
 });
 f.complete(s.design,(worker,claim)=>{
  const ref=claim.stageContext.predecessors[0],args={generation:claim.run.generation,artifactId:ref.artifactId,digest:ref.digest};
  assert.equal(ref.artifactId,baseline.id);assert.equal(f.ops.stageHandoff(worker,claim.run.id,args).body,baseline.body);
  assert.throws(()=>f.ops.stageHandoff(worker,claim.run.id,{...args,artifactId:'ART-foreign'}),{status:404});
 });
});

test('actual fixed baseline worker subprocess produces a draft, then separate live inspection and final review',async t=>{
 const {makeServer}=await import('../src/server.mjs'),{runBaselineOnce}=await import('../src/v1-baseline-worker.mjs'),f=fixture(t);
 const stages=f.flow.approve(f.approver,f.project.id,f.approval(f.flow.propose(f.owner,f.project.id,f.input))).tasks,baseline=stages.find(s=>s.stage==='baseline'),design=stages.find(s=>s.stage==='design');
 const token=f.store.provision({id:'real-baseline-worker',workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token);syntheticEmployee(f.store,new People(f.store),worker,baseline.role,[baseline.id]);
 const staging=join(f.root,'worker-staging');mkdirSync(staging);writeFileSync(join(staging,STAGING_MARKER),'guinyoon-dev-staging-v1');renameSync(f.repo,join(staging,'source'));
 const run=f.ops.enqueue(f.owner,{taskId:baseline.id,expectedVersion:1});
 const server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const config={origin:'http://127.0.0.1:'+server.address().port,token,taskId:baseline.id,stagingRoot:staging,repositories:[{directory:'source',...f.input.repositories[0]}]};
 assert.equal((await runBaselineOnce({...config,taskId:design.id})).status,'idle');
 const result=await runBaselineOnce(config);assert.equal(result.status,'result_ready');assert.equal(result.runId,run.id);
 assert.equal(developmentStageGate(f.store.db,'A',design.id),false);
 const a=f.quality.capture(f.owner,run.id),b=JSON.parse(a.body);assert.match(b.summary,/Local Git baseline probe passed/);assert.deepEqual(b.repositories,config.repositories);
 const folder=join(f.workspaceFolder,a.id);mkdirSync(folder);writeFileSync(join(folder,STAGING_MARKER),'guinyoon-dev-staging-v1');renameSync(join(staging,'source'),join(folder,'source'));
 assert.equal(f.quality.inspectRepository(f.inspector,a.id,{digest:a.digest}).pass,true);
 f.quality.review(f.reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Local synthetic fixture independently inspected'});
 f.quality.decide(f.final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Fixture acceptance'});
 assert.equal(developmentStageGate(f.store.db,'A',design.id),true);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
});
