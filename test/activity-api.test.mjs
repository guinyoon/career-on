import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, mkdirSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';

const fixture = JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/activity/github-pr-ai-unknown.json', import.meta.url), 'utf8'));
async function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'careeron-activity-test-'));
  const activityDir = join(directory, 'activity');
  mkdirSync(activityDir);
  const store = new Store(join(directory, 'enterprise.sqlite'), {initialize: true});
  for (const [workspace, project] of [['A','PRJ-1'], ['A','PRJ-2'], ['B','PRJ-1']]) {
    store.db.prepare('INSERT INTO project VALUES (?, ?, 1, ?, NULL, ?)').run(workspace, project, '{}', '2026-12-03');
  }
  const token = randomBytes(32).toString('base64url');
  const other = randomBytes(32).toString('base64url');
  const noScope = randomBytes(32).toString('base64url');
  const principalsConfig = JSON.stringify([
    {id:'jebris',scopes:['activity:read','activity:ingest'],tokenSha256:hashToken(token)},
    {id:'discord',scopes:['activity:read'],tokenSha256:hashToken(other)},
    {id:'plugin:other',scopes:['team:read'],tokenSha256:hashToken(noScope)}
  ]);
  const env = {
    CAREERON_V1_ACTIVITY_DIR: activityDir,
    CAREERON_V1_ACTIVITY_PROJECT_GRANTS: JSON.stringify([
      {principalId:'jebris',workspace:'A',projectId:'PRJ-1'},
      {principalId:'discord',workspace:'B',projectId:'PRJ-1'}
    ])
  };
  let server;
  async function open() {
    server = makeServer(store,{v1:{env,principalsConfig}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  }
  async function close() { await new Promise(resolve=>server.close(resolve)); }
  await open();
  t.after(async()=>{ await close(); store.close(); rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}); });
  const request = (path, {body, key='fixture-key-001', auth=token}={}) => fetch('http://127.0.0.1:'+server.address().port+path,{
    method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+auth,...(body?{'Content-Type':'application/json','Idempotency-Key':key}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  return {request,store,env,noScope,emitError(){server.emit('error',new Error('synthetic nonterminal error'));},async restart(){await close();await open();},other};
}
test('normal activity ingest survives reopen and portfolio cites each timeline record', async t=>{
  const {request,restart,store}=await setup(t);
  const items=Array.from({length:10},(_,index)=>({...fixture.items[index%2],activityId:'event-'+index,
    occurredAt:new Date(Date.parse('2026-12-02T00:00:00Z')+index*1000).toISOString()})).reverse();
  const body={schemaVersion:1,items};
  const first=await request('/v1/activity',{body});
  assert.equal(first.status,202);
  assert.equal((await first.json()).accepted,10);
  await restart();
  const replay=await request('/v1/activity',{body});
  assert.equal(replay.status,202);
  assert.equal(replay.headers.get('idempotent-replayed'),'true');
  const timeline=await request('/v1/projects/PRJ-1/activity');
  assert.equal(timeline.status,200);
  const page=await timeline.json();
  assert.equal(page.items.length,10);
  assert.deepEqual(page.items.map(item=>item.activityId),Array.from({length:10},(_,i)=>'event-'+i));
  const portfolio=await (await request('/v1/projects/PRJ-1/portfolio')).json();
  assert.equal(portfolio.sentences.length,10);
  for(const sentence of portfolio.sentences){
    assert.equal(sentence.citations.length,1);
    const source=items.find(item=>item.activityId===sentence.citations[0].activityId);
    assert.equal(sentence.citations[0].url,source.url);
    assert.equal(sentence.aiAssisted,source.aiAssisted);
  }
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='activity'").get().n,0);
});
test('activity authorization, natural identity conflicts, filters and page binding',async t=>{
  const {request,other}=await setup(t);
  const original=fixture.items[0];
  let response=await request('/v1/activity',{body:fixture});
  assert.equal(response.status,202);
  response=await request('/v1/activity',{key:'fixture-key-002',body:{schemaVersion:1,items:[original,{...original,aiAssisted:true}]}});
  assert.equal(response.status,202);
  const mixed=await response.json();
  assert.equal(mixed.duplicates,1);
  assert.deepEqual(mixed.rejected,[{index:1,code:'idempotency_conflict'}]);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[{...original,projectId:'PRJ-2'}]},key:'fixture-key-003'})).status,404);
  assert.equal((await request('/v1/projects/PRJ-2/activity')).status,404);
  assert.equal((await (await request('/v1/projects/PRJ-1/activity',{auth:other})).json()).items.length,0);
  const page=await (await request('/v1/projects/PRJ-1/activity?limit=1')).json();
  assert.ok(page.nextCursor);
  const next=await (await request('/v1/projects/PRJ-1/activity?cursor='+encodeURIComponent(page.nextCursor))).json();
  assert.equal(next.items.length,1);
  assert.equal((await request('/v1/projects/PRJ-1/activity?kind=pr&cursor='+encodeURIComponent(page.nextCursor))).status,400);
  assert.equal((await request('/v1/projects/PRJ-1/activity?limit=101')).status,400);
});


test('activity batch and request receipt roll back together; changed request key body conflicts',async t=>{
  const {request,env}=await setup(t);
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(join(env.CAREERON_V1_ACTIVITY_DIR,'activity.sqlite'));
  try {
  db.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON v1_idempotency BEGIN SELECT RAISE(ABORT,'synthetic receipt failure'); END");
  assert.equal((await request('/v1/activity',{body:fixture})).status,500);
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity').get().n,0);
  db.exec('DROP TRIGGER reject_receipt');
  assert.equal((await request('/v1/activity',{body:fixture})).status,202);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[fixture.items[0]]}})).status,409);
  } finally { db.close(); }
});
test('activity validation and authorization occur before replay and storage',async t=>{
  const {request,store}=await setup(t);
  const item={...fixture.items[0],taskId:'TASK-1'};
  store.db.prepare('INSERT INTO task VALUES (?, ?, ?, 1, ?, ?, ?, ?)').run('A','TASK-1','PRJ-1','{}',null,'open','2026-12-03');
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[item]}})).status,202);
  store.db.prepare('UPDATE task SET project_id=? WHERE workspace=? AND id=?').run('PRJ-2','A','TASK-1');
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[item]}})).status,404);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[]},key:'empty-batch-key'})).status,400);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[{...fixture.items[0],email:'person@example.invalid'}]},key:'personal-body-key'})).status,422);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[{...fixture.items[0],occurredAt:'2026-02-30T00:00:00Z'}]},key:'invalid-date-key'})).status,400);
});


test('activity remains usable after a server error while still listening', async t=>{
  const {request,emitError}=await setup(t);
  emitError();
  assert.equal((await request('/v1/projects/PRJ-1/activity')).status,200);
});

test('activity enforces scopes, batch bounds and invalid grant configuration', async t => {
  const {request,env,restart,noScope} = await setup(t);
  assert.equal((await request('/v1/projects/PRJ-1/activity',{auth:''})).status,401);
  assert.equal((await request('/v1/projects/PRJ-1/activity',{auth:noScope})).status,403);
  const items=Array.from({length:500},(_,i)=>({...fixture.items[0],activityId:'bulk-'+i}));
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items},key:'bulk-five-hundred'})).status,202);
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[...items,{...fixture.items[0],activityId:'overflow'}]},key:'bulk-overflow-key'})).status,400);
  const grants=JSON.parse(env.CAREERON_V1_ACTIVITY_PROJECT_GRANTS);
  env.CAREERON_V1_ACTIVITY_PROJECT_GRANTS=JSON.stringify([...grants,grants[0]]);
  await restart();
  assert.equal((await request('/v1/projects/PRJ-1/activity')).status,503);
});
test('activity stage is projected only from the current matching contest task',async t=>{
  const {request,store}=await setup(t);
  store.db.prepare('UPDATE project SET data=? WHERE workspace=? AND id=?').run(JSON.stringify({kind:'contest'}),'A','PRJ-1');
  store.db.prepare('INSERT INTO task VALUES (?, ?, ?, 1, ?, ?, ?, ?)').run('A','TASK-1','PRJ-1','{}',null,'open','2026-12-03');
  store.db.prepare('INSERT INTO contest_brief VALUES (?, ?, ?, ?, ?, ?, ?)').run('A','PRJ-1',1,'{}','synthetic-digest','synthetic-actor',0);
  store.db.prepare('INSERT INTO contest_stage VALUES (?, ?, ?, ?, ?)').run('A','TASK-1','PRJ-1',1,'research');
  assert.equal((await request('/v1/activity',{body:{schemaVersion:1,items:[{...fixture.items[0],taskId:'TASK-1'}]}})).status,202);
  assert.equal((await (await request('/v1/projects/PRJ-1/activity')).json()).items[0].stage,'research');
  store.db.prepare('UPDATE project SET version=2 WHERE workspace=? AND id=?').run('A','PRJ-1');
  assert.equal((await (await request('/v1/projects/PRJ-1/activity')).json()).items[0].stage,'unknown');
});
