import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Ops} from '../src/ops.mjs';
import {Quality} from '../src/quality.mjs';
import {People} from '../src/people.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {DatabaseSync} from 'node:sqlite';

async function fixture(t,{accepted=true}={}) {
 const root=mkdtempSync(join(tmpdir(),'f4-native-')),directory=join(root,'activity');mkdirSync(directory);
 const store=new Store(join(root,'enterprise.sqlite'),{initialize:true});
 const principal=(id,scopes)=>store.authenticate(store.provision({id,workspace:'A',scopes}));
 const owner=principal('owner',['work:read','work:write']),worker=principal('worker',['runtime:worker']);
 const reviewer=principal('reviewer',['work:review']),approver=principal('final',['work:approve']);
 const work=new WorkStore(store),ops=new Ops(store),quality=new Quality(store);
 const project=work.createProject(owner,{requestKey:'p',project:{title:'Synthetic evidence',kind:'internal',department:'H',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'t',task:{title:'Synthetic output',department:'H',roleSlot:'H-R002',acceptance:'Synthetic proof'}});
 syntheticEmployee(store,new People(store),worker,'H-R002',[task.id]);
 const run=ops.enqueue(owner,{taskId:task.id,expectedVersion:1}),claim=ops.claim(worker);
 ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result:'Synthetic private output, never returned by evidence API'});
 const artifact=quality.capture(owner,run.id);
 if(accepted){quality.review(reviewer,artifact.id,{digest:artifact.digest,checks:{acceptance:'PASS',evidence:'PASS',safety:'PASS'},reason:'Synthetic independent review'});quality.decide(approver,artifact.id,{digest:artifact.digest,expectedVersion:1,decision:'accept',reason:'Synthetic independent final'});}
 const token=randomBytes(32).toString('base64url'),readOnly=randomBytes(32).toString('base64url'),foreign=randomBytes(32).toString('base64url');
 const principalsConfig=JSON.stringify([{id:'jebris',scopes:['activity:read','activity:ingest'],tokenSha256:hashToken(token)},{id:'discord',scopes:['activity:read'],tokenSha256:hashToken(readOnly)},{id:'plugin:other',scopes:['activity:read','activity:ingest'],tokenSha256:hashToken(foreign)}]);
 const env={CAREERON_V1_ACTIVITY_DIR:directory,CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([{principalId:'jebris',workspace:'A',projectId:project.id},{principalId:'discord',workspace:'A',projectId:project.id},{principalId:'plugin:other',workspace:'B',projectId:project.id}])};
 let server,base;
 async function open(){server=makeServer(store,{v1:{env,principalsConfig}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;}
 await open();t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const api='/v1/projects/'+project.id+'/ai-usage-evidence';
 const get=(suffix='',bearer=token)=>fetch(base+api+suffix,{headers:{Authorization:'Bearer '+bearer}});
 const post=(suffix,body,key='request-fixture1',bearer=token)=>fetch(base+api+suffix,{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});
 const ingest=items=>fetch(base+'/v1/activity',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':'activity-key1'},body:JSON.stringify({schemaVersion:1,items})});
 const declaration={schemaVersion:1,artifactId:artifact.id,digest:'sha256:'+artifact.digest,aiAssisted:true};
 const manifest={schemaVersion:1,submissionId:'SUB-fixture1',projectVersion:1,files:[{fileId:'FILE-fixture1',digest:'sha256:'+'a'.repeat(64),artifacts:[{artifactId:artifact.id,digest:'sha256:'+artifact.digest}],activityIds:[]}]};
 return {store,project,artifact,declaration,manifest,get,post,ingest,directory,readOnly,foreign,restart:async()=>{await new Promise(resolve=>server.close(resolve));await open();}};
}

test('native artifact declarations preserve unknown and exact digest without changing artifact bytes',async t=>{
 const f=await fixture(t);let body=await(await f.get()).json();
 assert.equal(body.nativeArtifacts[0].aiAssisted,'unknown');
 assert.equal((await f.post('/artifacts',f.declaration)).status,201);
 body=await(await f.get()).json();assert.equal(body.nativeArtifacts[0].aiAssisted,true);
 assert.equal(body.nativeArtifacts[0].digest,f.declaration.digest);
 assert.equal(body.nativeArtifacts[0].declarationVerifiedBySystem,false);
 assert.equal(body.nativeTotals.assisted,1);assert.equal(body.nativeTotals.unknown,0);
 assert.equal(body.submissionAuthorized,false);assert.equal(body.comparison.complianceVerified,false);
 assert.equal(JSON.stringify(body).includes('Synthetic private output'),false);
 assert.equal(f.store.db.prepare('SELECT digest FROM draft_artifact WHERE id=?').get(f.artifact.id).digest,f.artifact.digest);
 const replay=await f.post('/artifacts',f.declaration);assert.equal(replay.status,201);assert.equal(replay.headers.get('idempotent-replayed'),'true');
 assert.equal((await f.post('/artifacts',{...f.declaration,aiAssisted:false})).status,409);
 assert.equal((await f.post('/artifacts',{...f.declaration,aiAssisted:false},'different-key1')).status,409);
});

test('metadata writes require exact project grant, scope and digest before replay',async t=>{
 const f=await fixture(t);
 assert.equal((await f.post('/artifacts',f.declaration,'readonly-key',f.readOnly)).status,403);
 assert.equal((await f.post('/artifacts',f.declaration,'foreign-key1',f.foreign)).status,404);
 // Scope and workspace cases use explicit tokens returned below through get/post defaults only when provided.
 assert.equal((await f.post('/artifacts',{...f.declaration,digest:'sha256:'+'0'.repeat(64)})).status,409);
 assert.equal((await f.post('/artifacts',{...f.declaration,artifactId:'ART-missing'})).status,404);
 assert.equal((await f.post('/artifacts',{...f.declaration,aiAssisted:'unknown',email:'person@example.invalid'})).status,422);
});

test('immutable draft submission binds exact native artifact and file digest and survives restart',async t=>{
 const f=await fixture(t);
 assert.equal((await f.post('/submissions',f.manifest)).status,201);
 let body=await(await f.get('?submissionId=SUB-fixture1')).json();
 assert.equal(body.submission.submissionId,'SUB-fixture1');
 assert.equal(body.submission.files[0].digest,f.manifest.files[0].digest);
 assert.equal(body.submission.fileDigestVerifiedBySystem,false);
 assert.equal(body.submission.totals.unknown,1);
 await f.restart();assert.equal((await f.post('/submissions',f.manifest)).headers.get('idempotent-replayed'),'true');
 assert.equal((await f.post('/submissions',{...f.manifest,files:[{...f.manifest.files[0],digest:'sha256:'+'b'.repeat(64)}]},'different-key2')).status,409);
 f.store.db.prepare('UPDATE principal SET active=0 WHERE workspace=? AND id=?').run('A','reviewer');
 assert.equal((await f.get('?submissionId=SUB-fixture1')).status,409);
});

test('unaccepted artifact cannot be bound and receipt failure rolls back metadata',async t=>{
 const f=await fixture(t,{accepted:false});
 assert.equal((await f.post('/submissions',f.manifest)).status,409);
 const db=new DatabaseSync(join(f.directory,'activity.sqlite'));
 try{
  db.exec("CREATE TRIGGER fail_f4_receipt BEFORE INSERT ON v1_idempotency BEGIN SELECT RAISE(ABORT,'synthetic receipt failure'); END");
  assert.equal((await f.post('/artifacts',f.declaration)).status,500);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_artifact_declaration').get().n,0);
 }finally{db.close();}
});

test('typed file digests are required and historical native evidence stays readable after project closure',async t=>{
 const f=await fixture(t);
 const malformed={...f.manifest,files:[{...f.manifest.files[0],digest:[f.manifest.files[0].digest]}]};
 assert.equal((await f.post('/submissions',malformed)).status,400);
 assert.equal((await f.post('/artifacts',f.declaration)).status,201);
 const row=f.store.db.prepare('SELECT data FROM project WHERE workspace=? AND id=?').get('A',f.project.id);
 f.store.db.prepare('UPDATE project SET version=2,data=? WHERE workspace=? AND id=?').run(JSON.stringify({...JSON.parse(row.data),status:'completed'}),'A',f.project.id);
 const response=await f.get();assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.nativeArtifacts[0].currentContext,false);
 assert.equal(body.nativeArtifacts[0].aiAssisted,true);assert.equal(body.submissionAuthorized,false);
 assert.equal((await f.post('/submissions',f.manifest)).status,409);
});

const syntheticActivity=f=>({activityId:'name',actorRef:'opaque:synthetic',projectId:f.project.id,taskId:null,source:'github',repo:'synthetic/repo',kind:'commit',occurredAt:'2026-12-04T01:00:00Z',url:'https://example.invalid/commit',aiAssisted:'unknown'});
const activityManifest=f=>({...f.manifest,files:[{...f.manifest.files[0],artifacts:[],activityIds:['name']}]});
test('activity identifiers are values, not personal-field names, across manifest restart',async t=>{
 const f=await fixture(t);assert.equal((await f.ingest([syntheticActivity(f)])).status,202);
 assert.equal((await f.post('/submissions',activityManifest(f))).status,201);
 let response=await f.get('?submissionId=SUB-fixture1');assert.equal(response.status,200);
 assert.equal((await response.json()).submission.totals.unknown,1);
 await f.restart();assert.equal((await f.get('?submissionId=SUB-fixture1')).status,200);
});
test('activity-only submission also requires active project for both bind and read',async t=>{
 const f=await fixture(t);assert.equal((await f.ingest([syntheticActivity(f)])).status,202);
 assert.equal((await f.post('/submissions',activityManifest(f))).status,201);
 const row=f.store.db.prepare('SELECT data FROM project WHERE workspace=? AND id=?').get('A',f.project.id);
 f.store.db.prepare('UPDATE project SET data=? WHERE workspace=? AND id=?').run(JSON.stringify({...JSON.parse(row.data),status:'completed'}),'A',f.project.id);
 assert.equal((await f.post('/submissions',{...activityManifest(f),submissionId:'SUB-fixture2'},'closed-key1')).status,409);
 assert.equal((await f.get('?submissionId=SUB-fixture1')).status,409);
 assert.equal((await f.get()).status,200);
});

test('changed task version cannot receive a new current artifact declaration',async t=>{
 const f=await fixture(t,{accepted:false});
 f.store.db.prepare('UPDATE task SET version=version+1 WHERE workspace=? AND id=?').run('A',f.artifact.task_id);
 assert.equal((await f.post('/artifacts',f.declaration)).status,409);
 const body=await(await f.get()).json();assert.equal(body.nativeArtifacts[0].currentContext,false);
 assert.equal(body.nativeArtifacts[0].aiAssisted,'unknown');
});
