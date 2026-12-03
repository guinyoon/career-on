import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';

async function setup(t){
  const root=mkdtempSync(join(tmpdir(),'activity-contributions-'));
  const directory=join(root,'activity');mkdirSync(directory);
  const store=new Store(join(root,'enterprise.sqlite'),{initialize:true});
  for(const [ws,project] of [['A','PRJ-1'],['A','PRJ-2'],['B','PRJ-1']]){
    store.db.prepare('INSERT INTO project VALUES(?,?,1,?,NULL,?)').run(ws,project,'{}','2026-12-04');
  }
  const token=randomBytes(32).toString('base64url');
  const other=randomBytes(32).toString('base64url');
  const noScope=randomBytes(32).toString('base64url');
  const principalsConfig=JSON.stringify([
    {id:'jebris',scopes:['activity:ingest','activity:read'],tokenSha256:hashToken(token)},
    {id:'discord',scopes:['activity:read'],tokenSha256:hashToken(other)},
    {id:'plugin:other',scopes:['team:read'],tokenSha256:hashToken(noScope)},
  ]);
  const env={CAREERON_V1_ACTIVITY_DIR:directory,CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([
    {principalId:'jebris',workspace:'A',projectId:'PRJ-1'},{principalId:'discord',workspace:'B',projectId:'PRJ-1'},
  ])};
  const server=makeServer(store,{v1:{env,principalsConfig}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  const base='http://127.0.0.1:'+server.address().port;
  const item=(id,actorRef='opaque:actor-a',kind='commit')=>({
    activityId:id,actorRef,projectId:'PRJ-1',taskId:null,source:kind==='design_version'?'figma':'github',
    ...(kind==='design_version'?{file:'synthetic-file'}:{repo:'synthetic/project'}),
    kind,occurredAt:'2026-12-03T12:00:00+09:00',url:'https://example.invalid/'+id,aiAssisted:'unknown',
  });
  const ingest=async items=>{
    const response=await fetch(base+'/v1/activity',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':randomBytes(12).toString('hex')},body:JSON.stringify({schemaVersion:1,items})});
    assert.equal(response.status,202);
    return response.json();
  };
  const get=(bearer=token,project='PRJ-1')=>fetch(base+'/v1/projects/'+project+'/activity-contributions',{headers:bearer?{Authorization:'Bearer '+bearer}:{}});
  return {get,ingest,item,store,other,noScope,directory};
}
test('contributions aggregate every recorded commit/design version beyond one activity page',async t=>{
  const f=await setup(t);
  const items=[
    ...Array.from({length:60},(_,i)=>f.item('commit-a-'+i)),
    ...Array.from({length:40},(_,i)=>f.item('commit-b-'+i,'opaque:actor-b')),
    ...Array.from({length:20},(_,i)=>f.item('design-a-'+i,'opaque:actor-a','design_version')),
    f.item('not-counted-pr','opaque:actor-c','pr'),
    f.item('not-counted-ci','opaque:actor-c','ci'),
    f.item('not-counted-comment','opaque:actor-c','comment'),
  ];
  await f.ingest(items);
  const replay=await f.ingest([items[0],{...items[0],aiAssisted:true}]);
  assert.equal(replay.duplicates,1);
  assert.equal(replay.rejected.length,1);
  const response=await f.get();assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(body.actors,[
    {actorRef:'opaque:actor-a',commitCount:60,designVersionCount:20},
    {actorRef:'opaque:actor-b',commitCount:40,designVersionCount:0},
  ]);
  assert.deepEqual(body.totals,{commitCount:100,designVersionCount:20});
  assert.equal(body.countBasis,'recorded_events');
  assert.equal(body.generatedWithAi,false);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual((await(await f.get(f.other)).json()).actors,[]);
  assert.equal((await f.get(null)).status,401);
  assert.equal((await f.get(f.noScope)).status,403);
  assert.equal((await f.get(undefined,'PRJ-2')).status,404);
});
test('contribution summary fails closed for moved tasks and tampered activity without partial output',async t=>{
  const f=await setup(t);
  f.store.db.prepare('INSERT INTO task VALUES(?,?,?,1,?,?,?,?)').run('A','TASK-1','PRJ-1','{}',null,'open','2026-12-04');
  await f.ingest([{...f.item('bound-task'),taskId:'TASK-1'}]);
  f.store.db.prepare('UPDATE task SET project_id=? WHERE workspace=? AND id=?').run('PRJ-2','A','TASK-1');
  assert.equal((await f.get()).status,404);
  f.store.db.prepare('UPDATE task SET project_id=? WHERE workspace=? AND id=?').run('PRJ-1','A','TASK-1');
  const db=new DatabaseSync(join(f.directory,'activity.sqlite'));
  try { db.prepare('UPDATE activity SET digest=? WHERE workspace=?').run('sha256:tampered','A'); }
  finally { db.close(); }
  const response=await f.get();assert.equal(response.status,500);
  const body=await response.json();
  assert.equal(body.error.code,'contract_violation');
  assert.equal(body.actors,undefined);
});
