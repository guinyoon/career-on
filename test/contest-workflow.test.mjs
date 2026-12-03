import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PACKAGE_ROOT_MARKER} from '../src/package-inspection.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Evidence} from '../src/evidence.mjs';
import {Ops} from '../src/ops.mjs';
import {Quality} from '../src/quality.mjs';
import {People} from '../src/people.mjs';
import {ContestWorkflow,contestStageGate} from '../src/contest-workflow.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {syntheticPdf} from '../test-support/pdf-fixture.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'contest-flow-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.now();const clock=()=>now;
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner',['work:write','work:read','workflow:configure']),reviewer=p('reviewer',['work:review']),final=p('final',['work:approve']),sourceActor=p('source',['evidence:record']),sourceReviewer=p('source-reviewer',['evidence:review']),approver=p('brief-approver',['workflow:approve','work:write']),release=p('plan-release',['contest:release-plan']),other=p('other',['work:read','workflow:configure'],'B');
 const inspector=p('package-inspector',['delivery:inspect','work:review','work:approve']),inspectionRoot=join(root,'packages');mkdirSync(inspectionRoot);writeFileSync(join(inspectionRoot,PACKAGE_ROOT_MARKER),'guinyoon-package-staging-v1');
 const workspaceFolder=join(inspectionRoot,createHash('sha256').update('A').digest('hex'));mkdirSync(workspaceFolder);
 const work=new WorkStore(store),evidence=new Evidence(store,{clock}),flow=new ContestWorkflow(store,{clock}),ops=new Ops(store,{clock}),quality=new Quality(store,{clock,inspectionRoot});
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic contest',kind:'contest',department:'D',sourceUrl:'https://example.invalid/contest',status:'active'}});
 const source=evidence.record(sourceActor,{projectId:project.id,sourceUrl:'https://example.invalid/official',title:'Synthetic official notice',excerpt:'Synthetic fixture only. Synthetic feasibility: 30 points. Synthetic originality: no score published.',observedAt:now,limitations:'Not an actual contest'});
 const input={projectVersion:1,officialSourceIds:[source.id],deadlineKst:new Date(now+86400000*10+32400000).toISOString().slice(0,16)+'+09:00',eligibility:'Synthetic eligibility',aiRules:'Synthetic permitted AI use',submissionFormat:'Synthetic PDF and video',requirements:'Synthetic requirements',outputs:['document','prototype','video'],participationNotes:'Synthetic finals and travel; no actual booking',productionPolicy:{aiUse:'application_allowed',deferredOutputs:[],notes:'Synthetic permission for these application deliverables only'}};
 const checks={officialRequirements:'PASS',eligibility:'PASS',aiRules:'PASS',deadline:'PASS',submissionFormat:'PASS'};
 const passSource=()=>evidence.review(sourceReviewer,source.id,{digest:source.digest,checks:{provenance:'PASS',usageRights:'PASS',privacy:'PASS'},reason:'Synthetic review'});
 const approve=(brief)=>flow.approve(approver,project.id,{projectVersion:1,digest:brief.digest,checks,reason:'Synthetic independent official requirements review'});
 const complete=(stage,onClaim=()=>{},onPackage=()=>{})=>{
  const worker=p('worker-'+stage.stage,['runtime:worker']);
  const {grants}=syntheticEmployee(store,new People(store,{clock}),worker,stage.role,[stage.id],clock);
  if(stage.stage==='research'){const grantor=p('fixture-evidence-grantor',['evidence:grant']);evidence.grant(grantor,{sourceId:source.id,taskGrantId:grants[0].id,expiresAt:clock()+120000,reason:'Synthetic official access'});}
  const run=ops.enqueue(owner,{taskId:stage.id,expectedVersion:1}),claim=ops.claim(worker);
  assert.equal(claim.run.id,run.id);onClaim(worker,claim);
  if(stage.stage==='research')assert.equal(evidence.forRun(worker,run.id,{generation:claim.run.generation}).sources.length,1);
  for(const a of claim.stageContext?.predecessors??[])ops.stageHandoff(worker,run.id,{generation:claim.run.generation,artifactId:a.artifactId,digest:a.digest});
  const bytes=syntheticPdf(),hash=createHash('sha256').update(bytes).digest('hex');
  const result=stage.stage==='package'?JSON.stringify({summary:'Synthetic package inventory',files:[{name:'proposal.pdf',format:'pdf',maxBytes:1024,expectedSha256:hash}]}):'Synthetic '+stage.stage+' deliverable';
  ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result});
  const a=quality.capture(owner,run.id);
  if(stage.stage==='package'){
   const folder=join(workspaceFolder,a.id);mkdirSync(folder);const path=join(folder,'proposal.pdf');writeFileSync(path,bytes);
   const approveInput={digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'};
   const reviewInput={digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'};
   assert.throws(()=>quality.review(reviewer,a.id,reviewInput),/current independent package inspection/);
   assert.throws(()=>quality.inspectPackage(owner,a.id,{digest:a.digest}),{status:403});
   assert.throws(()=>quality.inspectPackage(inspector,a.id,{digest:'0'.repeat(64)}),{status:409});
   writeFileSync(path,'bad bytes');assert.equal(quality.inspectPackage(inspector,a.id,{digest:a.digest}).pass,false);
   writeFileSync(path,bytes);const checked=quality.inspectPackage(inspector,a.id,{digest:a.digest});assert.equal(checked.pass,true);assert.equal(checked.report.documentLayoutVerified,false);
   quality.review(reviewer,a.id,reviewInput);
   assert.throws(()=>quality.decide(inspector,a.id,approveInput),/current independent package inspection/);
   writeFileSync(path,'changed after review');assert.throws(()=>quality.decide(final,a.id,approveInput),/current independent package inspection/);
   writeFileSync(path,bytes);onPackage({a,quality,inspector,final,approveInput,path});quality.decide(final,a.id,approveInput);return a;
  }
  quality.review(reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});
  quality.decide(final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'});
  return a;
 };
 return {root,workspaceFolder,store,clock,quality,inspector,advance:ms=>now+=ms,owner,reviewer,final,sourceReviewer,approver,release,other,work,evidence,flow,ops,project,source,input,checks,passSource,approve,complete};
}
test('contest workflow generates only selected deliverables and requires source review, sequential evidence and authorized plan release',t=>{
 const f=fixture(t);
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,f.input),{status:409});
 f.passSource();
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,{...f.input,deadlineKst:'2026-12-01'}),{status:400});
 assert.throws(()=>f.flow.propose(f.other,f.project.id,f.input),{status:404});
 const b=f.flow.propose(f.owner,f.project.id,f.input);
 const approved=f.approve(b),stages=Object.fromEntries(approved.tasks.map(x=>[x.stage,x]));
 const stored=f.store.db.prepare('SELECT body,digest FROM contest_brief WHERE workspace=? AND project_id=?').get('A',f.project.id);
 assert.equal(Object.hasOwn(JSON.parse(stored.body),'judgingCriteria'),false);
 assert.equal(stored.digest,b.digest);
 assert.equal(Object.hasOwn(JSON.parse(stored.body),'stageDueDays'),false);
 const legacyBody=JSON.stringify({...f.input,officialSourceIds:[...f.input.officialSourceIds].sort(),outputs:[...f.input.outputs].sort()});
 assert.equal(stored.body,legacyBody);
 assert.equal(stored.digest,createHash('sha256').update(JSON.stringify([f.project.id,1,legacyBody])).digest('hex'));
 assert.ok(f.work.listTasks(f.owner,f.project.id).every(task=>task.dueDay===f.input.deadlineKst.slice(0,10)));
 assert.equal(JSON.stringify(f.flow.list(f.owner,f.project.id).briefs[0].body),stored.body);
 assert.equal(approved.tasks.length,7);assert.equal(approved.submissionAuthorized,false);
 assert.equal(f.work.listTasks(f.owner,f.project.id).length,7);
 assert.equal(contestStageGate(f.store.db,'A',stages.research.id,f.clock()),true);
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:stages.plan.id,expectedVersion:1}),{status:409});
 f.complete(stages.research);const plan=f.complete(stages.plan);
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:stages['output-document'].id,expectedVersion:1}),{status:409});
 const input={projectVersion:1,artifactId:plan.id,digest:plan.digest,reason:'Synthetic authorized release'};
 assert.throws(()=>f.flow.releasePlan(f.final,f.project.id,input),{status:403});
 assert.throws(()=>f.flow.releasePlan(f.release,f.project.id,{...input,digest:'bad'}),{status:409});
 assert.equal(f.flow.releasePlan(f.release,f.project.id,input).submissionAuthorized,false);
 assert.equal(contestStageGate(f.store.db,'A',stages['output-video'].id,f.clock()),true);
 assert.equal(contestStageGate(f.store.db,'A',stages.audit.id,f.clock()),false);
 for(const stage of ['output-document','output-prototype','output-video'])f.complete(stages[stage]);
 f.complete(stages.audit);f.complete(stages.package);
 assert.equal(f.flow.list(f.owner,f.project.id).submissionAuthorized,false);
 assert.equal(f.flow.list(f.owner,f.project.id).briefs[0].tasks.filter(t=>t.status==='completed').length,7);
});
test('judging criteria keep published scoring, its evidence revision, and explicit unknowns',t=>{
 const f=fixture(t);
 f.passSource();
 const sourceRevision={sourceId:f.source.id,digest:f.source.digest};
 const judgingCriteria=[
  {criterion:'Synthetic feasibility',scoring:'30 points',sourceRevision},
  {criterion:'Synthetic originality',scoring:'unknown',sourceRevision},
  {criterion:'Synthetic audience fit',scoring:'unknown',sourceRevision:null}
 ];
 const proposal=f.flow.propose(f.owner,f.project.id,{...f.input,judgingCriteria});
 const approved=f.approve(proposal);
 const saved=f.flow.list(f.owner,f.project.id).briefs[0];
 assert.equal(saved.current,true);
 assert.deepEqual(saved.body.judgingCriteria,judgingCriteria);
 f.complete(approved.tasks.find(task=>task.stage==='research'),(_worker,claim)=>{
  assert.deepEqual(claim.stageContext.brief.judgingCriteria,judgingCriteria);
  assert.equal(claim.stageContext.sourceExcerptAccessRequiresGrant,true);
  assert.equal(JSON.stringify(claim.stageContext).includes('Synthetic fixture only'),false);
 });
});

test('published scoring requires a citation to an exact reviewed evidence revision on the brief',t=>{
 const f=fixture(t);
 f.passSource();
 const criterion={criterion:'Synthetic feasibility',scoring:'30 points'};
 const propose=sourceRevision=>f.flow.propose(f.owner,f.project.id,{...f.input,judgingCriteria:[{...criterion,sourceRevision}]});
 assert.throws(()=>propose(null),{status:400});
 assert.throws(()=>propose({sourceId:f.source.id,digest:'0'.repeat(64)}),{status:409});
 assert.throws(()=>propose({sourceId:'synthetic-unlisted-source',digest:f.source.digest}),{status:409});
 assert.deepEqual(f.flow.list(f.owner,f.project.id).briefs,[]);
});

test('source quarantine and deadline expire generated task authorization without modifying legacy projects',t=>{
 const f=fixture(t);f.passSource();const b=f.flow.propose(f.owner,f.project.id,f.input),a=f.approve(b),research=a.tasks.find(x=>x.stage==='research');
 f.evidence.quarantine(f.sourceReviewer,f.source.id,{reason:'Synthetic official correction'});
 assert.equal(contestStageGate(f.store.db,'A',research.id,f.clock()),false);
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:research.id,expectedVersion:1}),{status:409});
 const g=fixture(t);g.passSource();const x=g.approve(g.flow.propose(g.owner,g.project.id,g.input));g.advance(86400000*11);
 assert.equal(contestStageGate(g.store.db,'A',x.tasks[0].id,g.clock()),false);
 assert.equal(g.flow.list(g.owner,g.project.id).briefs[0].current,false);
});

test('contest claim includes approved requirements and exact direct stage handoff only',t=>{
 const f=fixture(t);f.passSource();const a=f.approve(f.flow.propose(f.owner,f.project.id,f.input)),s=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
 const research=f.complete(s.research,(worker,claim)=>{
  assert.equal(claim.stageContext.brief.requirements,f.input.requirements);
  assert.equal(claim.stageContext.brief.deadlineKst,f.input.deadlineKst);
  assert.equal(claim.stageContext.sourceExcerptAccessRequiresGrant,true);
  assert.deepEqual(claim.stageContext.predecessors,[]);
  assert.equal(claim.stageContext.officialFactsVerifiedBySystem,false);
  assert.equal(JSON.stringify(claim.stageContext).includes('Synthetic fixture only'),false);
 });
 let claimed;
 const plan=f.complete(s.plan,(worker,claim)=>{
  claimed={worker,claim};
  const c=claim.stageContext,ref=c.predecessors[0];
  assert.equal(ref.artifactId,research.id);assert.equal(ref.digest,research.digest);assert.equal(Object.hasOwn(ref,'body'),false);
  const args={generation:claim.run.generation,artifactId:ref.artifactId,digest:ref.digest};
  assert.throws(()=>f.ops.stageHandoff(f.owner,claim.run.id,args),{status:403});
  assert.throws(()=>f.ops.stageHandoff(worker,claim.run.id,{...args,generation:args.generation+1}),{status:409});
  assert.throws(()=>f.ops.stageHandoff(worker,claim.run.id,{...args,digest:'0'.repeat(64)}),{status:404});
  assert.throws(()=>f.ops.finish(worker,claim.run.id,{generation:args.generation,outcome:'result',result:'Premature synthetic plan'}),/required predecessor handoffs/);
  const hand=f.ops.stageHandoff(worker,claim.run.id,args);
  assert.equal(hand.body,research.body);assert.equal(hand.verifiedClaim,false);assert.equal(hand.untrustedData,true);
  assert.deepEqual(f.ops.stageHandoff(worker,claim.run.id,args),hand);
  assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM run_log WHERE workspace='A' AND run_id=? AND action='stage_handoff'").get(claim.run.id).n,1);
 });
 assert.throws(()=>f.ops.stageHandoff(claimed.worker,claimed.claim.run.id,{generation:claimed.claim.run.generation,artifactId:research.id,digest:research.digest}),{status:409});
 f.flow.releasePlan(f.release,f.project.id,{projectVersion:1,artifactId:plan.id,digest:plan.digest,reason:'Synthetic release'});
 f.complete(s['output-document'],(worker,claim)=>{
  assert.deepEqual(claim.stageContext.predecessors.map(x=>x.artifactId),[plan.id]);
  assert.throws(()=>f.ops.stageHandoff(worker,claim.run.id,{generation:claim.run.generation,artifactId:research.id,digest:research.digest}),{status:404});
 });
});

test('V1 worker transport collects actual scoped official evidence and predecessor across loopback API',async t=>{
 const {makeServer}=await import('../src/server.mjs'),{WorkerClient}=await import('../src/worker-client.mjs');
 const f=fixture(t);f.passSource();
 const judgingCriteria=[{criterion:'Synthetic feasibility',scoring:'30 points',sourceRevision:{sourceId:f.source.id,digest:f.source.digest}}];
 const a=f.approve(f.flow.propose(f.owner,f.project.id,{...f.input,judgingCriteria})),s=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const origin='http://127.0.0.1:'+server.address().port;
 const client=(stage)=>{
  const token=f.store.provision({id:'http-'+stage.stage,workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token);
  const {grants}=syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,stage.role,[stage.id],f.clock);
  return {client:new WorkerClient({origin,token}),worker,grant:grants[0]};
 };
 const research=client(s.research),plan=client(s.plan);
 const grantor=f.store.authenticate(f.store.provision({id:'http-grantor',workspace:'A',scopes:['evidence:grant']}));
 f.evidence.grant(grantor,{sourceId:f.source.id,taskGrantId:research.grant.id,expiresAt:f.clock()+120000,reason:'Synthetic exact source permission'});
 const r=f.ops.enqueue(f.owner,{taskId:s.research.id,expectedVersion:1});
 let called=0;
 assert.equal((await research.client.runV1Once(packet=>{
  called++;assert.equal(packet.stage,'research');assert.equal(packet.professionalContract.id,s.research.role);
  assert.deepEqual(packet.brief.judgingCriteria,judgingCriteria);
  assert.equal(packet.sources.length,1);assert.equal(packet.sources[0].digest,f.source.digest);assert.deepEqual(packet.missingOfficialSourceIds,[]);
  assert.equal(packet.sources[0].verifiedClaim,false);assert.equal(Object.isFrozen(packet.sources[0]),true);
  assert.equal(JSON.stringify(packet).includes(research.client.token),false);
  return {outcome:'result',result:'Synthetic HTTP research transport'};
 })).status,'result_ready');
 assert.equal(called,1);const artifact=f.quality.capture(f.owner,r.id);
 f.quality.review(f.reviewer,artifact.id,{digest:artifact.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic transport'});
 f.quality.decide(f.final,artifact.id,{digest:artifact.digest,expectedVersion:1,decision:'accept',reason:'Synthetic transport'});
 f.ops.enqueue(f.owner,{taskId:s.plan.id,expectedVersion:1});
 const result=await plan.client.runV1Once(packet=>{
  assert.equal(packet.stage,'plan');assert.deepEqual(packet.sources,[]);assert.deepEqual(packet.missingOfficialSourceIds,[f.source.id]);
  assert.equal(packet.predecessors[0].body,artifact.body);assert.equal(packet.predecessors[0].digest,artifact.digest);
  return {outcome:'result',result:'Synthetic HTTP planning transport'};
 });
 assert.equal(result.status,'result_ready');assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM run_log WHERE action='stage_handoff'").get().n,1);
 assert.equal((await plan.client.runV1Once(()=>{throw Error('Unexpected call');})).status,'idle');
});
test('V1 research without official source access does not invoke adapter or silently fabricate research',async t=>{
 const {makeServer}=await import('../src/server.mjs'),{WorkerClient}=await import('../src/worker-client.mjs');
 const f=fixture(t);f.passSource();const s=f.approve(f.flow.propose(f.owner,f.project.id,f.input)).tasks[0];
 const token=f.store.provision({id:'no-source-worker',workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token);
 syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,s.role,[s.id],f.clock);
 f.ops.enqueue(f.owner,{taskId:s.id,expectedVersion:1});
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const client=new WorkerClient({origin:'http://127.0.0.1:'+server.address().port,token});let called=false;
 const r=await client.runV1Once(()=>{called=true;return {outcome:'result',result:'Must not run'};});
 assert.equal(r.status,'retry_wait');assert.equal(called,false);assert.equal(f.store.db.prepare('SELECT result FROM run WHERE id=?').get(r.runId).result,null);
});

test('fixed local package worker hashes exact staged files and requires independent inspection',async t=>{
 const {makeServer}=await import('../src/server.mjs'),{runPackageOnce,PACKAGE_WORKER_MARKER}=await import('../src/v1-package-worker.mjs'),f=fixture(t);
 f.passSource();const b=f.flow.propose(f.owner,f.project.id,f.input),stages=f.approve(b).tasks,s=Object.fromEntries(stages.map(x=>[x.stage,x]));
 f.complete(s.research);const plan=f.complete(s.plan);f.flow.releasePlan(f.release,f.project.id,{projectVersion:1,artifactId:plan.id,digest:plan.digest,reason:'Synthetic release'});
 for(const x of ['output-document','output-prototype','output-video','audit'])f.complete(s[x]);
 const token=f.store.provision({id:'real-package-worker',workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token);syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,s.package.role,[s.package.id],f.clock);
 const root=join(f.root,'package-worker'),files=join(root,'files');mkdirSync(files,{recursive:true});writeFileSync(join(root,PACKAGE_WORKER_MARKER),'guinyoon-package-worker-v1');
 const bytes=syntheticPdf();writeFileSync(join(files,'proposal.pdf'),bytes);
 const run=f.ops.enqueue(f.owner,{taskId:s.package.id,expectedVersion:1});
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const cfg={origin:'http://127.0.0.1:'+server.address().port,token,taskId:s.package.id,briefDigest:b.digest,stagingRoot:root,files:[{name:'proposal.pdf',format:'pdf',maxBytes:1024,expectedSha256:null}]};
 assert.equal((await runPackageOnce({...cfg,taskId:s.audit.id})).status,'idle');
 assert.equal((await runPackageOnce(cfg)).status,'result_ready');
 const a=f.quality.capture(f.owner,run.id),body=JSON.parse(a.body);
 assert.equal(body.files[0].expectedSha256,createHash('sha256').update(bytes).digest('hex'));
 const review={digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'};
 assert.throws(()=>f.quality.review(f.reviewer,a.id,review),/current independent package inspection/);
 const folder=join(f.workspaceFolder,a.id);mkdirSync(folder);writeFileSync(join(folder,'proposal.pdf'),bytes);
 assert.equal(f.quality.inspectPackage(f.inspector,a.id,{digest:a.digest}).pass,true);
 f.quality.review(f.reviewer,a.id,review);f.quality.decide(f.final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'});
 assert.equal(f.flow.list(f.owner,f.project.id).submissionAuthorized,false);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
});

test('direct finish cannot bypass exact official source access; revoked grant and erased receipt block approval',t=>{
 const f=fixture(t);f.passSource();const s=f.approve(f.flow.propose(f.owner,f.project.id,f.input)).tasks[0];
 const p=(id,scopes)=>f.store.authenticate(f.store.provision({id,workspace:'A',scopes}));
 const worker=p('receipt-worker',['runtime:worker']),grantor=p('receipt-grantor',['evidence:grant']);
 const {grants}=syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,s.role,[s.id],f.clock);
 const run=f.ops.enqueue(f.owner,{taskId:s.id,expectedVersion:1}),claim=f.ops.claim(worker),args={generation:claim.run.generation,outcome:'result',result:'Synthetic research'};
 assert.throws(()=>f.ops.finish(worker,run.id,args),/required official source access/);
 const grant=()=>f.evidence.grant(grantor,{sourceId:f.source.id,taskGrantId:grants[0].id,expiresAt:f.clock()+120000,reason:'Synthetic source permission'});
 const g=grant();assert.throws(()=>f.ops.finish(worker,run.id,args),/required official source access/);
 f.evidence.forRun(worker,run.id,{generation:args.generation});f.evidence.forRun(worker,run.id,{generation:args.generation});
 assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM run_log WHERE action='official_source_access'").get().n,1);
 f.evidence.revoke(grantor,g.id);assert.throws(()=>f.ops.finish(worker,run.id,args),/required official source access/);
 grant();assert.throws(()=>f.ops.finish(worker,run.id,args),/required official source access/);
 f.evidence.forRun(worker,run.id,{generation:args.generation});assert.equal(f.ops.finish(worker,run.id,args).status,'result_ready');
 f.advance(120001);const a=f.quality.capture(f.owner,run.id); // Historical permission, expiry after successful finish is not retroactive.
 f.quality.review(f.reviewer,a.id,{digest:a.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic review'});
 f.store.db.prepare("DELETE FROM run_log WHERE workspace='A' AND run_id=? AND action='official_source_access'").run(run.id);
 assert.throws(()=>f.quality.decide(f.final,a.id,{digest:a.digest,expectedVersion:1,decision:'accept',reason:'Synthetic final'}),/required official source access/);
});

test('approved current contest deadline is projected into calendar with KST time; revoked source removes projection without changing history',async t=>{
 const {makeServer}=await import('../src/server.mjs'),f=fixture(t);
 const token=f.store.provision({id:'calendar-reader',workspace:'A',scopes:['calendar:read','work:read']}),reader=f.store.authenticate(token);
 const calendarOnly=f.store.provision({id:'calendar-only',workspace:'A',scopes:['calendar:read']});
 const writer=f.store.authenticate(f.store.provision({id:'calendar-writer',workspace:'A',scopes:['calendar:write']}));
 const other=f.store.provision({id:'calendar-other',workspace:'B',scopes:['calendar:read','work:read']});
 const month=f.input.deadlineKst.slice(0,7),original=f.store.create(writer,{projectId:f.project.id,title:'Portal estimate',kind:'application_deadline',dateKind:'unknown',sourceType:'portal',sourceUrl:'https://example.invalid/portal',status:'tentative'});
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const get=async credential=>{const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/calendar?month='+month,{headers:{Authorization:'Bearer '+credential}});assert.equal(res.status,200);return (await res.json()).events;};
 assert.equal((await get(token)).some(e=>e.origin==='contest_brief'),false);
 f.passSource();const brief=f.flow.propose(f.owner,f.project.id,f.input);f.approve(brief);
 const all=await get(token),event=all.find(e=>e.origin==='contest_brief');
 assert.equal(event.start,new Date(f.input.deadlineKst).toISOString());assert.equal(event.startDay,f.input.deadlineKst.slice(0,10));assert.equal(event.status,'confirmed');assert.equal(event.officialFactsVerifiedBySystem,false);assert.equal(event.briefDigest,brief.digest);assert.equal(event.sourceReferences[0].sourceId,f.source.id);
 assert.equal(all.find(e=>e.id===original.id).supersededByApprovedBrief,true);
 assert.equal((await get(calendarOnly)).some(e=>e.origin==='contest_brief'),false);assert.deepEqual(await get(other),[]);
 f.advance(86400000*11);assert.equal((await get(token)).find(e=>e.origin==='contest_brief').deadlineElapsed,true);
 f.evidence.quarantine(f.sourceReviewer,f.source.id,{reason:'Synthetic correction'});
 const after=await get(token);assert.equal(after.some(e=>e.origin==='contest_brief'),false);assert.equal(after.find(e=>e.id===original.id).supersededByApprovedBrief,undefined);
 assert.equal(f.store.history(reader,original.id).length,1);assert.equal(f.store.history(reader,original.id)[0].data.status,'tentative');
});

test('application production scope excludes on-site-only work and fails closed for unknown or prohibited AI assistance',t=>{
 const f=fixture(t);f.passSource();
 const {productionPolicy,...legacy}=f.input;
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,legacy),{status:400});
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,{...f.input,productionPolicy:{aiUse:'application_allowed_with_limits',deferredOutputs:['prototype'],notes:'On-site only'}}),{status:400});
 const b=f.flow.propose(f.owner,f.project.id,{...f.input,outputs:['document'],productionPolicy:{aiUse:'application_allowed_with_limits',deferredOutputs:['prototype','video'],notes:'Synthetic: only application document allowed; prototype and video deferred'}});
 assert.deepEqual(b.deferredOutputs,['prototype','video']);assert.equal(b.productionBlocked,false);
 const a=f.approve(b);assert.deepEqual(a.tasks.map(x=>x.stage),['research','plan','output-document','audit','package']);
 assert.deepEqual(a.deferredOutputs,['prototype','video']);assert.equal(a.submissionAuthorized,false);
 for(const aiUse of ['unknown','application_prohibited']){
  const g=fixture(t);g.passSource();const proposed=g.flow.propose(g.owner,g.project.id,{...g.input,productionPolicy:{aiUse,deferredOutputs:[],notes:'Synthetic restriction unresolved or prohibited'}});
  assert.equal(proposed.productionBlocked,true);assert.deepEqual(proposed.stages,[]);
  assert.throws(()=>g.approve(proposed),/application AI assistance not established/);
  assert.equal(g.work.listTasks(g.owner,g.project.id).length,0);
 }
});

test('V1 synthetic full delivery through scoped worker, real five-format render and independent package checks',{skip:process.env.GUINYOON_SYNTHETIC_DELIVERY_TEST!=='1'},async t=>{
 const {makeServer}=await import('../src/server.mjs'),{WorkerClient}=await import('../src/worker-client.mjs'),{prepareStageRequest}=await import('../src/v1-stage-request.mjs'),{renderDraftPreview}=await import('../src/v1-draft-render.mjs'),{runPackageOnce,PACKAGE_WORKER_MARKER}=await import('../src/v1-package-worker.mjs'),{copyFileSync,readFileSync}=await import('node:fs');
 const f=fixture(t);f.passSource();const outputs=['document','presentation','data','design','video'],b=f.flow.propose(f.owner,f.project.id,{...f.input,outputs,submissionFormat:'Synthetic DOCX/PPTX/XLSX/PNG/MP4'}),a=f.approve(b),stages=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+server.address().port,grantor=f.store.authenticate(f.store.provision({id:'delivery-source-grantor',workspace:'A',scopes:['evidence:grant']}));
 const packageRoot=join(f.root,'generated-package');mkdirSync(packageRoot);writeFileSync(join(packageRoot,PACKAGE_WORKER_MARKER),'guinyoon-package-worker-v1');mkdirSync(join(packageRoot,'files'));
 const previewDirs=[];t.after(()=>previewDirs.forEach(p=>rmSync(p,{recursive:true,force:true})));
 const manifests=[];
 try{
  const client=stage=>{
   const token=f.store.provision({id:'delivery-'+stage.stage,workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token),{grants}=syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,stage.role,[stage.id],f.clock);
   f.evidence.grant(grantor,{sourceId:f.source.id,taskGrantId:grants[0].id,expiresAt:f.clock()+120000,reason:'Synthetic source grant for this stage'});
   return {token,client:new WorkerClient({origin,token})};
  };
  const accept=d=>{f.quality.review(f.reviewer,d.id,{digest:d.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic assertions only; not real contest quality'});f.quality.decide(f.final,d.id,{digest:d.digest,expectedVersion:1,decision:'accept',reason:'Synthetic rehearsal acceptance'});};
  async function stage(name,body,review=true){
   const s=stages[name],c=client(s),run=f.ops.enqueue(f.owner,{taskId:s.id,expectedVersion:1});
   const result=await c.client.runV1Once(packet=>{
    const request=prepareStageRequest(packet);
    assert.equal(request.stage,name);assert.equal(request.briefDigest,b.digest);assert.equal(request.sources.length,1);assert.equal(request.externalAuthorized,false);assert.equal(request.executionAuthorized,false);assert.ok(!request.blockers.includes('official_source_grants_missing'));
    assert.equal(JSON.stringify(packet).includes(c.token),false);
    return {outcome:'result',result:body};
   });
   assert.equal(result.status,'result_ready');assert.equal(result.runId,run.id);
   const d=f.quality.capture(f.owner,run.id);
   if(review)accept(d);
   return d;
  }
  await stage('research','Synthetic official source summary');const p=await stage('plan','Synthetic plan and selected outputs');
  f.flow.releasePlan(f.release,f.project.id,{projectVersion:1,artifactId:p.id,digest:p.digest,reason:'Synthetic founder release'});
  const format={document:'docx',presentation:'pptx',data:'xlsx',design:'png',video:'mp4'};
  for(const kind of outputs){
   const draft=await stage('output-'+kind,JSON.stringify({kind,title:'GUINYOON SYNTHETIC '+kind,sections:[{heading:'Problem',body:'Synthetic fixture; not a real application.'},{heading:'Review',body:'Independent review required.'}]}),false);
   assert.equal(createHash('sha256').update(draft.body).digest('hex'),draft.digest);
   const r=renderDraftPreview(JSON.parse(draft.body));previewDirs.push(join(process.cwd(),'.enterprise-staging',r.directory));assert.equal(r.kind,kind);assert.equal(r.basicCheckPassed,true);assert.equal(r.modelCalled,false);assert.equal(r.submissionAuthorized,false);
   const src=join(process.cwd(),'.enterprise-staging',r.directory,r.name),dest=join(packageRoot,'files',r.name);
   copyFileSync(src,dest);assert.equal(createHash('sha256').update(readFileSync(dest)).digest('hex'),r.sha256);
   manifests.push({name:r.name,format:format[kind],maxBytes:Math.max(r.bytes+1024,2048),expectedSha256:r.sha256});
   accept(draft);
  }
  await stage('audit','Synthetic generated file hashes matched; visual/official review not claimed.');
  const c=client(stages.package),run=f.ops.enqueue(f.owner,{taskId:stages.package.id,expectedVersion:1});
  const result=await runPackageOnce({origin,token:c.token,taskId:stages.package.id,briefDigest:b.digest,stagingRoot:packageRoot,files:manifests});
  assert.equal(result.status,'result_ready');
  const draft=f.quality.capture(f.owner,run.id),folder=join(f.workspaceFolder,draft.id);mkdirSync(folder);
  for(const m of manifests)copyFileSync(join(packageRoot,'files',m.name),join(folder,m.name));
  const report=f.quality.inspectPackage(f.inspector,draft.id,{digest:draft.digest});assert.equal(report.pass,true);assert.equal(report.report.documentLayoutVerified,false);
  accept(draft);
  assert.equal(f.flow.list(f.owner,f.project.id).briefs[0].tasks.filter(t=>t.status==='completed').length,9);
  assert.equal(f.flow.list(f.owner,f.project.id).submissionAuthorized,false);
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 }finally{await new Promise(ok=>server.close(ok));}
});

test('supervisor automatically queues approved package work and captures result for review',async t=>{
 const {makeServer}=await import('../src/server.mjs'),{runLocalSupervisor,normalizeSupervisor}=await import('../src/local-supervisor.mjs'),{PACKAGE_WORKER_MARKER}=await import('../src/v1-package-worker.mjs');
 const f=fixture(t);f.passSource();const b=f.flow.propose(f.owner,f.project.id,f.input),s=Object.fromEntries(f.approve(b).tasks.map(x=>[x.stage,x]));
 f.complete(s.research);const p=f.complete(s.plan);f.flow.releasePlan(f.release,f.project.id,{projectVersion:1,artifactId:p.id,digest:p.digest,reason:'Synthetic release'});
 for(const x of ['output-document','output-prototype','output-video','audit'])f.complete(s[x]);
 const token=f.store.provision({id:'auto-package',workspace:'A',scopes:['runtime:worker']}),worker=f.store.authenticate(token);syntheticEmployee(f.store,new People(f.store,{clock:f.clock}),worker,s.package.role,[s.package.id],f.clock);
 const managementToken=f.store.provision({id:'auto-manager',workspace:'A',scopes:['management:operate']});
 const root=join(f.root,'auto-package'),files=join(root,'files');mkdirSync(files,{recursive:true});writeFileSync(join(root,PACKAGE_WORKER_MARKER),'guinyoon-package-worker-v1');writeFileSync(join(files,'proposal.pdf'),syntheticPdf());
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{
  const job={kind:'package',token,taskId:s.package.id,briefDigest:b.digest,stagingRoot:root,files:[{name:'proposal.pdf',format:'pdf',maxBytes:1024,expectedSha256:null}]};
  const cfg={origin:'http://127.0.0.1:'+server.address().port,managementToken,workerTokens:[],v1Jobs:[job],intervalMs:5000,maxCycles:2};
  assert.throws(()=>normalizeSupervisor({...cfg,v1Jobs:[job,job]}));
  assert.throws(()=>normalizeSupervisor({...cfg,v1Jobs:[{...job,kind:'model'}]}));
  const report=await runLocalSupervisor(cfg,{sleep:async()=>f.advance(300001),clock:f.clock});
  assert.equal(report.v1Results,1);assert.equal(report.cycles,2);assert.equal(report.externalAuthorized,false);
  const run=f.store.db.prepare('SELECT id,status FROM run WHERE task_id=?').get(s.package.id);assert.equal(run.status,'result_ready');
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM draft_artifact WHERE run_id=?').get(run.id).n,1);
  assert.equal(f.store.db.prepare('SELECT status FROM task WHERE id=?').get(s.package.id).status,'open');
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 }finally{await new Promise(ok=>server.close(ok));}
});

test('judging self-check cites official revisions and current contest artifacts without predicting scores',async t=>{
 const f=fixture(t);
 f.passSource();
 const sourceRevision={sourceId:f.source.id,digest:f.source.digest};
 const brief=f.flow.propose(f.owner,f.project.id,{...f.input,judgingCriteria:[
  {criterion:'Synthetic feasibility',scoring:'30 points',sourceRevision},
  {criterion:'Synthetic originality',scoring:'unknown',sourceRevision},
  {criterion:'Unconfirmed criterion',scoring:'unknown',sourceRevision:null},
 ]});
 assert.throws(()=>f.flow.judgingSelfCheck(f.owner,f.project.id,{briefDigest:brief.digest,checks:[]}),{status:409});
 const stages=Object.fromEntries(f.approve(brief).tasks.map(stage=>[stage.stage,stage]));
 f.complete(stages.research);
 const plan=f.complete(stages.plan);
 const check={criterionNumber:1,artifactId:plan.id,digest:plan.digest,location:'plan §2'};
 const input={briefDigest:brief.digest,checks:[check]};
 const review=f.flow.judgingSelfCheck(f.owner,f.project.id,input);
 assert.deepEqual(review.rows.map(x=>x.status),['evidence_linked','missing_evidence','source_unknown']);
 assert.deepEqual(review.rows[0].officialSource,{...sourceRevision,url:'https://example.invalid/official'});
 assert.deepEqual(review.rows[0].evidence,{artifactId:plan.id,digest:plan.digest,stage:'plan',location:'plan §2'});
 assert.equal(review.rows[1].scoring,'unknown');
 assert.equal(review.scoresPredicted,false);
 assert.throws(()=>f.flow.judgingSelfCheck(f.owner,f.project.id,{...input,briefDigest:'0'.repeat(64)}),{status:409});
 assert.throws(()=>f.flow.judgingSelfCheck(f.owner,f.project.id,{...input,checks:[{...check,digest:'0'.repeat(64)}]}),{status:409});
 assert.throws(()=>f.flow.judgingSelfCheck(f.owner,f.project.id,{...input,checks:[check,check]}),{status:400});
 assert.throws(()=>f.flow.judgingSelfCheck(f.other,f.project.id,input),{status:404});
 const {makeServer}=await import('../src/server.mjs');
 const server=makeServer(f.store,{clock:f.clock});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const token=f.store.provision({id:'judge-check-reader',workspace:'A',scopes:['work:read']});
 const url='http://127.0.0.1:'+server.address().port+'/api/contest-workflow/'+f.project.id+'/judging-self-check';
 const run=()=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input)});
 const response=await run();
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),review);
 f.store.revoke(f.final.id);
 assert.equal((await run()).status,409);
});

test('judging self-check applies the deadline before opening a legacy brief with no criteria',t=>{
 const f=fixture(t);
 f.passSource();
 const brief=f.flow.propose(f.owner,f.project.id,f.input);
 f.approve(brief);
 const input={briefDigest:brief.digest,checks:[]};
 const report=f.flow.judgingSelfCheck(f.owner,f.project.id,input);
 assert.equal(report.criteriaStatus,'unknown');
 assert.deepEqual(report.rows,[]);
 f.advance(11*86400000);
 assert.throws(()=>f.flow.judgingSelfCheck(f.owner,f.project.id,input),{status:409});
});


test('approved internal milestones flow through stage execution and retain the official calendar deadline',async t=>{
 const f=fixture(t);f.passSource();
 const deadline=f.input.deadlineKst.slice(0,10);
 const earlier=offset=>new Date(Date.parse(deadline+'T00:00:00Z')-offset*86400000).toISOString().slice(0,10);
 const stageDueDays={research:earlier(8),plan:earlier(7),'output-document':earlier(4),'output-prototype':earlier(4),'output-video':earlier(3),audit:earlier(2),package:earlier(1)};
 const b=f.flow.propose(f.owner,f.project.id,{...f.input,stageDueDays});
 const stages=Object.fromEntries(f.approve(b).tasks.map(x=>[x.stage,x]));
 for(const [stage,due] of Object.entries(stageDueDays)){
  const task=f.work.listTasks(f.owner,f.project.id).find(x=>x.id===stages[stage].id);
  assert.equal(task.dueDay,due);
 }
 assert.deepEqual(f.flow.list(f.owner,f.project.id).briefs[0].body.stageDueDays,stageDueDays);
 assert.throws(()=>f.flow.propose(f.owner,f.project.id,{...f.input,stageDueDays}),/immutable contest brief/);
 const {makeServer}=await import('../src/server.mjs');
 const server=makeServer(f.store,{clock:f.clock});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const token=f.store.provision({id:'milestone-calendar',workspace:'A',scopes:['calendar:read','work:read']});
 const call=month=>fetch('http://127.0.0.1:'+server.address().port+'/api/calendar?month='+month,{headers:{Authorization:'Bearer '+token}});
 const events=[];
 for(const month of new Set([deadline,...Object.values(stageDueDays)].map(x=>x.slice(0,7)))){
  const response=await call(month);assert.equal(response.status,200);
  const payload=await response.json();events.push(...payload.events);
 }
 const official=events.find(x=>x.origin==='contest_brief');
 assert.equal(official.start,new Date(f.input.deadlineKst).toISOString());
 for(const [stage,due] of Object.entries(stageDueDays)){
  const event=events.find(x=>x.id===stages[stage].id);assert.equal(event.startDay,due);assert.equal(event.sourceType,'internal');
 }
 // An elapsed internal target is visible as overdue; only the official deadline expires execution.
 f.advance(3*86400000);
 f.complete(stages.research,(_worker,claim)=>assert.deepEqual(claim.stageContext.brief.stageDueDays,stageDueDays));
 const plan=f.complete(stages.plan);
 f.flow.releasePlan(f.release,f.project.id,{projectVersion:1,artifactId:plan.id,digest:plan.digest,reason:'Synthetic milestone plan release'});
 for(const stage of ['output-document','output-prototype','output-video','audit','package'])f.complete(stages[stage]);
 assert.equal(f.flow.list(f.owner,f.project.id).briefs[0].tasks.filter(x=>x.status==='completed').length,7);
});

test('milestone validation rejects unknown stages, invalid days, official overruns and reversed dependencies',t=>{
 const f=fixture(t);f.passSource();const deadline=f.input.deadlineKst.slice(0,10);
 const before=new Date(Date.parse(deadline+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const after=new Date(Date.parse(deadline+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 for(const stageDueDays of [null,[],new Date(),{unknown:before},{'output-design':before},{research:'2027-02-29'},{research:before+'T00:00:00Z'},{research:null},{research:after},{research:deadline,plan:before},{plan:before},{audit:before},{package:before}]){
  assert.throws(()=>f.flow.propose(f.owner,f.project.id,{...f.input,stageDueDays}),{status:400});
 }
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM contest_brief').get().n,0);
 const b=f.flow.propose(f.owner,f.project.id,{...f.input,stageDueDays:{research:before}});
 const stages=f.approve(b).tasks;
 const research=stages.find(x=>x.stage==='research');
 const task=f.work.listTasks(f.owner,f.project.id).find(x=>x.id===research.id);
 assert.equal(task.dueDay,before);
 assert.equal(f.work.listTasks(f.owner,f.project.id).find(x=>x.id===stages.find(x=>x.stage==='plan').id).dueDay,deadline);
 f.work.updateTask(f.owner,research.id,1,{title:task.title,department:task.department,roleSlot:task.roleSlot,description:task.description,acceptance:task.acceptance,dueDay:deadline});
 assert.equal(contestStageGate(f.store.db,'A',research.id,f.clock()),false);
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:research.id,expectedVersion:2}),{status:409});
});
