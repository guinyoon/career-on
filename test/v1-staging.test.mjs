import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {DevelopmentWorkflow} from '../src/development-workflow.mjs';
import {ContestWorkflow} from '../src/contest-workflow.mjs';
import {Evidence} from '../src/evidence.mjs';
import {Ops} from '../src/ops.mjs';
import {People} from '../src/people.mjs';
import {Quality} from '../src/quality.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {initializeV1Staging,checkV1Staging,openV1Staging,prepareV1ArtifactDirectory,readV1DraftPreviewPlan} from '../src/v1-staging.mjs';
function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'v1-staging-')),root=join(parent,'stage');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 return {parent,root};
}
test('fresh isolated V1 runtime, no provisioned identity or migration, local HTTP smoke',async t=>{
 const f=fixture(t),r=initializeV1Staging(f.root);
 assert.equal(r.integrity,true);assert.equal(r.counts.principal,0);assert.equal(r.counts.project,0);assert.equal(r.externalResearchEnabled,false);
 assert.throws(()=>initializeV1Staging(f.root));
 const child=spawnSync(process.execPath,['scripts/v1-staging.mjs','check',f.root],{encoding:'utf8',timeout:10000});assert.equal(child.status,0,child.stderr);assert.equal(JSON.parse(child.stdout).schema.version,r.schema.version);
 const {store,server}=openV1Staging(f.root);
 try{
  const token=store.provision({workspace:'fixture',id:'fixture-reader',scopes:['work:read']});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/company')).status,200);
  assert.equal((await fetch(base+'/api/company/readiness')).status,401);
  const response=await fetch(base+'/api/company/readiness',{headers:{Authorization:'Bearer '+token}});
  assert.equal(response.status,200);const b=await response.json();assert.equal(b.v1.projectCount,0);assert.equal(b.productionReady,false);
 }finally{await new Promise(ok=>server.close(ok));store.close();}
});
test('isolated V1 staging ignores the normal server preparation database configuration',t=>{
 const f=fixture(t),normal=join(f.parent,'normal-preparation');mkdirSync(normal);initializeV1Staging(f.root);
 const child=spawnSync(process.execPath,['--input-type=module','-e',`
   import {openV1Staging} from './src/v1-staging.mjs';
   openV1Staging(process.argv[1]).store.close();
 `,f.root],{
  encoding:'utf8',timeout:10000,env:{...process.env,CAREERON_V1_PREPARATION_DIR:normal,CAREERON_V1_PREPARATION_WORKSPACE:'normal'}
 });
 assert.equal(child.status,0,child.stderr);
 assert.equal(existsSync(join(normal,'preparation.sqlite')),false);
});
test('ordinary enterprise or unrelated folder never accepted as staging',t=>{
 const f=fixture(t),legacy=join(f.parent,'legacy');const store=new Store(legacy,{initialize:true});store.close();
 assert.throws(()=>checkV1Staging(legacy),/dedicated V1 staging/);
 mkdirSync(f.root);writeFileSync(join(f.root,'sentinel'),'preserve');
 assert.throws(()=>initializeV1Staging(f.root));assert.equal(readFileSync(join(f.root,'sentinel'),'utf8'),'preserve');
});
test('artifact staging allocated only for current exact baseline draft, no automatic copying or approval',t=>{
 const f=fixture(t);initializeV1Staging(f.root);const store=new Store(join(f.root,'db'));
 try{
  const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
  const owner=p('owner',['work:write','workflow:configure']),approver=p('scope',['development:approve','work:write']),worker=p('worker',['runtime:worker']);
  const work=new WorkStore(store),flow=new DevelopmentWorkflow(store),ops=new Ops(store),quality=new Quality(store);
  const project=work.createProject(owner,{requestKey:'dev',project:{title:'Synthetic development',kind:'development',department:'H',status:'active',sourceUrl:'https://github.com/example/fixture'}});
  const repo={url:project.sourceUrl,baseCommit:'a'.repeat(40)},b=flow.propose(owner,project.id,{projectVersion:1,repositories:[repo],goal:'Synthetic',acceptance:'Synthetic',constraints:'No external action',areas:['backend'],dueDay:null});
  const a=flow.approve(approver,project.id,{projectVersion:1,digest:b.digest,checks:{ownership:'PASS',scope:'PASS',baseline:'PASS',isolation:'PASS'},reason:'Synthetic'});
  const task=a.tasks[0];syntheticEmployee(store,new People(store),worker,task.role,[task.id]);
  const run=ops.enqueue(owner,{taskId:task.id,expectedVersion:1}),claim=ops.claim(worker);
  ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result:JSON.stringify({summary:'Synthetic baseline',repositories:[{directory:'source',...repo}]})});
  const draft=quality.capture(owner,run.id);
  assert.throws(()=>prepareV1ArtifactDirectory(f.root,{workspace:'B',artifactId:draft.id}),/current undecided/);
  const out=prepareV1ArtifactDirectory(f.root,{workspace:'A',artifactId:draft.id});
  assert.equal(out.kind,'repository');assert.equal(out.filesCopied,false);assert.equal(out.approvalAuthorized,false);
  assert.equal(readFileSync(join(out.directory,'GUINYOON-DEV-STAGING'),'utf8').trim(),'guinyoon-dev-staging-v1');
  assert.throws(()=>prepareV1ArtifactDirectory(f.root,{workspace:'A',artifactId:draft.id}));
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM artifact_decision').get().n,0);
 }finally{store.close();}
});

test('contest output preview plan binds current draft and exact approved stage',t=>{
 const f=fixture(t);initializeV1Staging(f.root);const store=new Store(join(f.root,'db'));
 try{
  const p=(id,scopes)=>store.authenticate(store.provision({id,workspace:'A',scopes}));
  const owner=p('owner',['work:write','workflow:configure']),approver=p('scope',['workflow:approve','work:write']),sr=p('source',['evidence:record']),rv=p('source-review',['evidence:review']),gr=p('grantor',['evidence:grant']),review=p('reviewer',['work:review']),final=p('final',['work:approve']),release=p('release',['contest:release-plan']);
  const work=new WorkStore(store),flow=new ContestWorkflow(store),evidence=new Evidence(store),ops=new Ops(store),quality=new Quality(store);
  const project=work.createProject(owner,{requestKey:'contest',project:{title:'Synthetic render',kind:'contest',department:'D',status:'active',sourceUrl:'https://example.invalid/contest'}});
  const source=evidence.record(sr,{projectId:project.id,sourceUrl:'https://example.invalid/official',title:'Synthetic notice',excerpt:'Synthetic only',observedAt:Date.now(),limitations:'Synthetic fixture'});
  evidence.review(rv,source.id,{digest:source.digest,checks:{provenance:'PASS',usageRights:'PASS',privacy:'PASS'},reason:'Synthetic'});
  const b=flow.propose(owner,project.id,{projectVersion:1,officialSourceIds:[source.id],deadlineKst:new Date(Date.now()+864000000+32400000).toISOString().slice(0,16)+'+09:00',eligibility:'Synthetic',aiRules:'Synthetic allowed',submissionFormat:'Synthetic DOCX',requirements:'Synthetic',outputs:['document'],participationNotes:'Synthetic',productionPolicy:{aiUse:'application_allowed',deferredOutputs:[],notes:'Synthetic'}});
  const a=flow.approve(approver,project.id,{projectVersion:1,digest:b.digest,checks:{officialRequirements:'PASS',eligibility:'PASS',aiRules:'PASS',deadline:'PASS',submissionFormat:'PASS'},reason:'Synthetic'});
  const stages=Object.fromEntries(a.tasks.map(x=>[x.stage,x]));
  function finish(stage,result,accept){
   const task=stages[stage],worker=p('worker-'+stage,['runtime:worker']),{grants}=syntheticEmployee(store,new People(store),worker,task.role,[task.id]);
   if(stage==='research')evidence.grant(gr,{sourceId:source.id,taskGrantId:grants[0].id,expiresAt:Date.now()+120000,reason:'Synthetic'});
   const run=ops.enqueue(owner,{taskId:task.id,expectedVersion:1}),claim=ops.claim(worker);
   if(stage==='research')evidence.forRun(worker,run.id,{generation:claim.run.generation});
   for(const h of claim.stageContext.predecessors)ops.stageHandoff(worker,run.id,{generation:claim.run.generation,artifactId:h.artifactId,digest:h.digest});
   ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result});const d=quality.capture(owner,run.id);
   if(accept){quality.review(review,d.id,{digest:d.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic'});quality.decide(final,d.id,{digest:d.digest,expectedVersion:1,decision:'accept',reason:'Synthetic'});}
   return d;
  }
  finish('research','Synthetic research',true);const plan=finish('plan','Synthetic plan',true);
  flow.releasePlan(release,project.id,{projectVersion:1,artifactId:plan.id,digest:plan.digest,reason:'Synthetic release'});
  const draft=finish('output-document',JSON.stringify({kind:'document',title:'Synthetic draft',sections:[{heading:'Problem',body:'Synthetic'}]}),false);
  assert.throws(()=>readV1DraftPreviewPlan(f.root,{workspace:'B',artifactId:draft.id}),/current undecided/);
  const r=readV1DraftPreviewPlan(f.root,{workspace:'A',artifactId:draft.id});assert.equal(r.artifactDigest,draft.digest);assert.equal(r.briefDigest,b.digest);assert.equal(r.plan.kind,'document');
  quality.review(review,draft.id,{digest:draft.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic'});quality.decide(final,draft.id,{digest:draft.digest,expectedVersion:1,decision:'accept',reason:'Synthetic'});
  assert.throws(()=>readV1DraftPreviewPlan(f.root,{workspace:'A',artifactId:draft.id}),/current undecided/);
 }finally{store.close();}
});
