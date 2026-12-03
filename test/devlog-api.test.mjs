import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';

const manifest=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/extension-manifest/devlog.json',import.meta.url)));
const base=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/activity/github-pr-ai-unknown.json',import.meta.url))).items[0];
async function fixture(t,{multiple=false,scopedTasks=true}={}){
  const directory=mkdtempSync(join(tmpdir(),'careeron-devlog-'));
  mkdirSync(join(directory,'activity'));
  const store=new Store(join(directory,'enterprise.sqlite'),{initialize:true});
  for(const [workspace,project] of [['A','PRJ-1'],['A','PRJ-2'],['B','PRJ-1']]){
    store.db.prepare('INSERT INTO project VALUES (?, ?, 1, ?, NULL, ?)').run(workspace,project,'{}','2026-12-04');
  }
  const tokens=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
  const principals=JSON.stringify([
    {id:'ext:devlog',scopes:['activity:read',...(scopedTasks?['team:read']:[])],tokenSha256:hashToken(tokens[0])},
    {id:'jebris',scopes:['activity:ingest'],tokenSha256:hashToken(tokens[1])},
    {id:'discord',scopes:['activity:read','team:read'],tokenSha256:hashToken(tokens[2])}
  ]);
  const env={CAREERON_V1_ACTIVITY_DIR:join(directory,'activity'),CAREERON_V1_EXTENSION_MANIFESTS:JSON.stringify([manifest]),
    CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([
      ...['PRJ-1','PRJ-2'].flatMap(projectId=>[{principalId:'ext:devlog',workspace:'A',projectId},
        {principalId:'jebris',workspace:'A',projectId}]),{principalId:'discord',workspace:'B',projectId:'PRJ-1'}]),
    CAREERON_V1_PROJECT_TASK_GRANTS:scopedTasks?JSON.stringify([{principalId:'ext:devlog',workspace:'A',projectId:'PRJ-1'}]):undefined,
    CAREERON_V1_DEVLOG_BINDINGS:JSON.stringify([
      {principalId:'ext:devlog',userRef:'usr_fixture-user',workspace:'A',projectIds:multiple?['PRJ-1','PRJ-2']:['PRJ-1']},
      {principalId:'discord',userRef:'usr_fixture-user',workspace:'B',projectIds:['PRJ-1']}])};
  let server;
  async function open(){server=makeServer(store,{clock:()=>Date.parse('2026-12-04T12:00:00+09:00'),v1:{env,principalsConfig:principals}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));}
  async function close(){await new Promise(resolve=>server.close(resolve));}
  await open();
  t.after(async()=>{await close();store.close();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  const request=(path,body,token=tokens[0],headers={})=>fetch('http://127.0.0.1:'+server.address().port+path,
    {method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  const query=(intent='devlog.pr_summary',slots={},userRef='usr_fixture-user',token=tokens[0])=>request('/v1/ext/devlog',
    {schemaVersion:1,intent,userRef,slots,locale:'ko-KR',outputs:['voice','card']},token);
  const ingest=(items,key='fixture-ingest-key')=>request('/v1/activity',{schemaVersion:1,items},tokens[1],{'Idempotency-Key':key});
  return {query,ingest,store,env,tokens,request,async restart(){await close();await open();}};
}

test('ordinary server connects F-1 metadata to devlog, isolates workspace/user, and rereads on repeated POST',async t=>{
  const {query,ingest,restart,tokens,request}=await fixture(t);
  assert.equal((await ingest([{...base,projectId:'PRJ-1',taskId:null}])).status,202);
  let result=await query();assert.equal(result.status,200);
  let value=await result.json();assert.equal(value.data.facts.count,1);assert.equal(value.generatedWithAi,false);
  assert.equal(result.headers.get('idempotent-replayed'),null,'read-only POST needs no key/replay');
  assert.equal((await query(undefined,{},'usr_other-user')).status,404);
  assert.equal((await query(undefined,{projectId:'PRJ-2'})).status,404);
  assert.equal((await query(undefined,{},undefined,tokens[2])).status,200);
  assert.equal((await (await query(undefined,{},undefined,tokens[2])).json()).data.facts.count,0);
  assert.equal((await query(undefined,{},undefined,'invalid')).status,401);
  assert.equal((await query(undefined,{},undefined,tokens[1])).status,403);
  assert.equal((await request('/v1/ext/devlog',{schemaVersion:1,intent:'devlog.pr_summary',userRef:'usr_fixture-user',
    slots:{utterance:'private'},locale:'ko-KR',outputs:['voice']})).status,422);
  await restart();
  value=await (await query()).json();assert.equal(value.data.facts.count,1);
  assert.ok(value.speech.includes('미확인'));
});

test('authorized tasks return exact completion/remaining counts and require independent task scope',async t=>{
  const {query,store}=await fixture(t);
  for(let i=0;i<5;i++)store.db.prepare('INSERT INTO task(workspace,id,project_id,version,status,data,due_day,updated_at) VALUES(?,?,?,1,?,?,?,?)')
    .run('A','TASK-'+i,'PRJ-1',i<2?'completed':'open',JSON.stringify({title:'fixture task '+i}),'2026-12-10','2026-12-04');
  let value=await (await query('devlog.progress')).json();
  assert.deepEqual(value.data.facts,{total:5,completed:2});assert.ok(value.speech.includes('5개 중 2개'));
  store.db.prepare("UPDATE project SET data=? WHERE workspace='A' AND id='PRJ-1'").run(JSON.stringify({kind:'contest'}));
  store.db.prepare('INSERT INTO contest_brief VALUES(?,?,?,?,?,?,?)').run('A','PRJ-1',1,'{}','fixture-digest','fixture',0);
  store.db.prepare('INSERT INTO contest_stage VALUES(?,?,?,?,?)').run('A','TASK-0','PRJ-1',1,'research');
  store.db.prepare('INSERT INTO contest_stage VALUES(?,?,?,?,?)').run('A','TASK-2','PRJ-1',1,'plan');
  value=await (await query('devlog.progress')).json();
  assert.deepEqual(value.data.stages,[{stage:'research',total:1,completed:1},{stage:'unknown',total:3,completed:1},{stage:'plan',total:1,completed:0}]);
  value=await (await query('devlog.remaining')).json();
  assert.equal(value.data.facts.remaining,3);assert.equal(value.data.tasks.length,3);
  assert.equal(value.data.facts.nearestDeadline,'2026-12-10');
  assert.ok(value.data.tasks.every(task=>task.status!=='completed'));
  store.db.prepare("UPDATE task SET due_day='2026-12-20' WHERE workspace='A' AND id='TASK-4'").run();
  store.db.prepare("UPDATE task SET due_day='2026-12-01' WHERE workspace='A' AND id='TASK-3'").run();
  value=await (await query('devlog.remaining')).json();
  assert.equal(value.data.facts.nearestDeadline,'2026-12-10');
  assert.equal(value.data.facts.overdue,1);assert.equal(value.data.facts.remaining,2);
  assert.equal(value.data.facts.allRemaining,3);assert.ok(!value.data.tasks.some(task=>task.taskId==='TASK-4'));
  const without=await fixture(t,{scopedTasks:false});
  assert.equal((await without.query('devlog.progress')).status,403);
});

test('more than 1000 old irrelevant activities do not block current week, recent PR, or task lookup',async t=>{
  const {query,ingest}=await fixture(t);
  for(let batch=0;batch<3;batch++){
    const count=batch<2?500:1;
    const items=Array.from({length:count},(_,index)=>({...base,projectId:'PRJ-1',taskId:null,
      activityId:'old-'+(batch*500+index),occurredAt:'2020-01-01T00:00:00Z'}));
    assert.equal((await ingest(items,'fixture-old-batch-'+batch)).status,202);
  }
  for(const intent of ['devlog.team_activity','devlog.pr_summary','devlog.progress','devlog.remaining']){
    const result=await query(intent);assert.equal(result.status,200,intent);
    const value=await result.json();
    assert.equal(value.data.facts.count??value.data.facts.total,0);
  }
});

test('project ambiguity and disabled source fail honestly without stale empty success',async t=>{
  const {query,env,restart}=await fixture(t,{multiple:true});
  let value=await (await query()).json();assert.equal(value.data.needsProject,true);
  assert.deepEqual(value.data.projectIds,['PRJ-1','PRJ-2']);
  assert.equal((await query(undefined,{projectId:'PRJ-1'})).status,200);
  env.CAREERON_V1_ACTIVITY_DIR='';await restart();
  const result=await query(undefined,{projectId:'PRJ-1'});assert.equal(result.status,503);
  value=await result.json();assert.ok(!JSON.stringify(value).includes('새 공고 없음'));
  env.CAREERON_V1_DEVLOG_BINDINGS='invalid';await restart();
  assert.equal((await query()).status,503);
});

test('same project ID with activity/task grants in different workspaces is refused',async t=>{
  const {query,env,restart}=await fixture(t);
  env.CAREERON_V1_PROJECT_TASK_GRANTS=JSON.stringify([{principalId:'ext:devlog',projectId:'PRJ-1',workspace:'B'}]);
  await restart();
  assert.equal((await query('devlog.progress')).status,503);
  assert.equal((await query('devlog.remaining')).status,503);
  env.CAREERON_V1_ACTIVITY_PROJECT_GRANTS=JSON.stringify([{principalId:'ext:devlog',projectId:'PRJ-1',workspace:'B'}]);
  await restart();
  assert.equal((await query()).status,503);
});
