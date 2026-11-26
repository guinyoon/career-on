import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {DevelopmentWorkflow} from '../src/development-workflow.mjs';
import {Ops} from '../src/ops.mjs';
import {People} from '../src/people.mjs';
import {Quality} from '../src/quality.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {initializeV1Staging,checkV1Staging,openV1Staging,prepareV1ArtifactDirectory} from '../src/v1-staging.mjs';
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
