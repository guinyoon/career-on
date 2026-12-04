import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';

const actorRef='opaque:actor-a';
async function setup(t,configured=true){
  const root=mkdtempSync(join(tmpdir(),'careeron-scrum-draft-'));
  const directory=join(root,'activity');mkdirSync(directory);
  const store=new Store(join(root,'enterprise.sqlite'),{initialize:true});
  store.db.prepare('INSERT INTO project VALUES(?,?,1,?,NULL,?)').run('A','PRJ-1','{}','2026-12-04');
  const token=randomBytes(32).toString('base64url');
  const env={CAREERON_V1_ACTIVITY_DIR:directory,CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([{principalId:'jebris',workspace:'A',projectId:'PRJ-1'}])};
  if(configured)env.CAREERON_V1_ACTIVITY_SCRUM_ACTOR_GRANTS=JSON.stringify([{principalId:'jebris',workspace:'A',projectId:'PRJ-1',actorRef}]);
  const principalsConfig=JSON.stringify([{id:'jebris',scopes:['activity:ingest','activity:read'],tokenSha256:hashToken(token)}]);
  const server=makeServer(store,{clock:()=>Date.parse('2026-12-04T03:00:00Z'),v1:{env,principalsConfig}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  const base='http://127.0.0.1:'+server.address().port;
  const item=(id,changes={})=>({activityId:id,actorRef,projectId:'PRJ-1',taskId:null,source:'github',repo:'synthetic/project',kind:'commit',occurredAt:'2026-12-03T12:00:00+09:00',url:'https://example.invalid/'+id,aiAssisted:'unknown',...changes});
  const ingest=async items=>{
    const response=await fetch(base+'/v1/activity',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':randomBytes(12).toString('hex')},body:JSON.stringify({schemaVersion:1,items})});
    assert.equal(response.status,202);
  };
  const get=(actor=actorRef,date='2026-12-04')=>fetch(base+'/v1/projects/PRJ-1/scrum-draft?'+new URLSearchParams({actorRef:actor,date}),{headers:{Authorization:'Bearer '+token}});
  return {get,ingest,item};
}
test('scrum draft uses exact actor and yesterday KST interval with cited records',async t=>{
  const f=await setup(t);
  await f.ingest([
    f.item('start',{occurredAt:'2026-12-02T15:00:00Z'}),
    f.item('pr',{kind:'pr'}),
    f.item('design',{source:'figma',repo:undefined,file:'synthetic-file',kind:'design_version'}),
    f.item('other',{actorRef:'opaque:other'}),
    f.item('today',{occurredAt:'2026-12-03T15:00:00Z'}),
    f.item('before',{occurredAt:'2026-12-02T14:59:59Z'}),
    f.item('ci',{kind:'ci'}),
  ]);
  const response=await f.get();assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.sourceDate,'2026-12-03');
  assert.equal(body.generatedWithAi,false);
  assert.equal(body.truncated,false);
  assert.deepEqual(body.did.map(line=>line.citations[0].activityId),['start','design','pr']);
  assert.ok(body.did.every(line=>line.citations.length===1));
  assert.equal((await f.get('opaque:other')).status,404);
  assert.equal((await f.get(actorRef,'2026-12-03')).status,400);
});
test('missing actor grants disable draft and 21 matching records report truncation',async t=>{
  const disabled=await setup(t,false);
  assert.equal((await disabled.get()).status,503);
  await disabled.ingest([disabled.item('ordinary')]);
  const f=await setup(t);
  await f.ingest(Array.from({length:21},(_,i)=>f.item('event-'+String(i).padStart(2,'0'))));
  const body=await(await f.get()).json();
  assert.equal(body.did.length,20);
  assert.equal(body.truncated,true);
});

test('F-3 shared consumer fixture exactly matches the actual HTTP activity projection',async t=>{
  const fixture=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/command-io/scrum-result.json',import.meta.url),'utf8')).value;
  const f=await setup(t);
  await f.ingest(fixture.did.map((line,index)=>f.item(line.citations[0].activityId,{
    occurredAt:`2026-12-03T0${index+1}:00:00+09:00`,
    url:line.citations[0].url,
    ...(index===1?{kind:'pr'}:index===2?{source:'figma',kind:'design_version',repo:undefined,file:'synthetic-file'}:{}),
  })));
  const response=await f.get();assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{...fixture,projectId:'PRJ-1'});
});
