import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {devlogRoutes} from '../src/ext/devlog.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';

const manifest = JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/extension-manifest/devlog.json', import.meta.url)));
const principal = {id:'ext:devlog',kind:'ext',scopes:['activity:read','team:read']};
const principalsConfig = JSON.stringify([{...principal,kind:undefined,tokenSha256:hashToken('x'.repeat(40))}]);
const now = Date.parse('2026-12-04T03:00:00Z');
const activity = (n, kind='pr', occurredAt='2026-12-03T00:00:00Z') => ({activityId:'event-'+n,kind,occurredAt,
  actorRef:'gh:actor-'+n,url:`https://github.com/org/repo/${kind === 'pr' ? 'pull' : 'actions/runs'}/${n}`,
  projectId:'PRJ-1',taskId:null,source:'github',repo:'org/repo',aiAssisted:'unknown',digest:'digest-'+n,stage:'unknown'});
const body = (intent='devlog.pr_summary', userRef='usr_fixture-user', slots={}) =>
  ({schemaVersion:1,intent,userRef,slots,locale:'ko-KR',outputs:['voice','card']});
function fixture({items=[],projects=['PRJ-1'],readPullRequest=null,summarize=null,pageSize=100,broken=false,activityDb=null,onRead=()=>{}}={}) {
  let lookups=0;
  const read = [{method:'GET',path:/^\/v1\/projects\/[^/]+\/activity$/u,handler({params,query}) {
    lookups++;
    onRead(query);
    if (broken) throw Error('synthetic source failure');
    assert.ok(projects.includes(params[0]));
    const filtered=items.filter(item=>(!query.has('kind')||item.kind===query.get('kind'))
      &&(!query.has('since')||Date.parse(item.occurredAt)>=Date.parse(query.get('since'))));
    const start=Number(query.get('cursor')??0),size=Math.min(Number(query.get('limit')),pageSize);
    return {body:{items:filtered.slice(start,start+size),nextCursor:start+size<filtered.length?String(start+size):null}};
  }}];
  const env={CAREERON_V1_DEVLOG_BINDINGS:JSON.stringify([{principalId:'ext:devlog',userRef:'usr_fixture-user',workspace:'A',projectIds:projects}]),
    CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify(projects.map(projectId=>({principalId:'ext:devlog',projectId,workspace:'A'})))};
  const handler=devlogRoutes({activity:read,db:null,activityDb,env,principalsConfig,
    extensionManifests:JSON.stringify([manifest]),clock:()=>now,readPullRequest,summarize})[0].handler;
  return {call: value=>handler({principal,body:value??body()}).body,lookups:()=>lookups};
}

test('PR facts are deduplicated from F-1; missing head, author and state remain unknown with no model',()=>{
  let calls=0;
  const first=activity(1),samePr={...first,activityId:'event-4',digest:'digest-4'};
  const result=fixture({items:[first,activity(2),activity(3),samePr],summarize(){calls++;}}).call();
  assert.equal(result.data.facts.count,3);
  assert.equal(result.generatedWithAi,false);
  assert.ok(result.speech.includes('PR은 3개'));
  assert.ok(result.data.records.every(record=>record.headSha===null&&record.state==='unknown'&&record.authorRef==='unknown'));
  assert.equal(calls,0);
  assert.equal(result.data.records[0].activityId,'event-4');
});

test('all activity pages share a read snapshot and release it on success or failure',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    let fail=false,pages=0;
    const f=fixture({items:[activity(1),activity(2),activity(3)],pageSize:1,activityDb:db,onRead(query){
      if(query.get('limit')==='100'){
        assert.equal(db.isTransaction,true,'count must read a single consistent snapshot');pages++;
        if(fail) throw Error('synthetic page failure');
      }
    }});
    assert.equal(f.call().data.facts.count,3);assert.equal(pages,3);assert.equal(db.isTransaction,false);
    fail=true;assert.throws(()=>f.call(),/synthetic page failure/);assert.equal(db.isTransaction,false);
  } finally { db.close(); }
});

test('verified head SHA plus intent/facts/user scopes cache a fake summary; a changed head invalidates it',()=>{
  let calls=0,sha='a'.repeat(40),state='open';
  const f=fixture({items:[activity(1),activity(2),activity(3)],
    readPullRequest:item=>({headSha:sha,state,authorRef:item.actorRef}),summarize({lines,maxTokens}){calls++;assert.equal(maxTokens,300);return [...lines].reverse();}});
  assert.equal(f.call().generatedWithAi,true);
  assert.equal(f.call().generatedWithAi,true);
  assert.equal(calls,1);
  sha='b'.repeat(40);
  f.call();assert.equal(calls,2);
  state='merged';f.call();assert.equal(calls,3);
  assert.ok(f.lookups()>=8,'authorization and source rechecked even on summary hit');
});

test('invented facts, missing facts, exceptions and malformed enrichment use honest fallback',()=>{
  for(const summarize of [()=>['999 PRs'],()=>[],()=>{throw Error('synthetic model failure');},()=>Promise.resolve([])]){
    const result=fixture({items:[activity(1)],readPullRequest:()=>({headSha:'a'.repeat(40),state:'closed',authorRef:'gh:owner'}),summarize}).call();
    assert.equal(result.generatedWithAi,false);
    assert.ok(result.speech.includes('1개'));assert.ok(!result.speech.includes('999'));
  }
  assert.throws(()=>fixture({items:[activity(1)],readPullRequest:()=>({headSha:'not-a-sha',state:'open',authorRef:'gh:a'})}).call(),/unavailable/);
});

test('KST Monday boundary, future exclusion and complete pagination determine weekly counts',()=>{
  const dates=['2026-11-30T14:59:59+09:00','2026-11-29T23:59:59+09:00',
    '2026-11-30T00:00:00+09:00','2026-12-03T22:00:00+09:00','2026-12-04T11:59:00+09:00',
    '2026-12-04T12:00:00+09:00','2026-12-04T12:00:01+09:00'];
  const f=fixture({items:dates.map((date,i)=>activity(i,'commit',date)),pageSize:2});
  assert.equal(f.call(body('devlog.team_activity')).data.facts.count,5);
  assert.throws(()=>fixture({items:Array.from({length:1001},(_,i)=>activity(i))}).call(),/unavailable/);
});

test('design view includes late records and is isolated by user; restart honestly reports a first check',()=>{
  const items=[{...activity(1,'design_version'),source:'figma'}],f=fixture({items});
  let result=f.call(body('devlog.design_changes'));
  assert.equal(result.data.facts.firstCheck,true);assert.equal(result.data.facts.count,1);
  assert.equal(f.call(body('devlog.design_changes')).data.facts.count,0);
  items.push({...activity(2,'design_version','2026-11-01T00:00:00Z'),source:'figma'});
  assert.equal(f.call(body('devlog.design_changes')).data.facts.count,1);
  assert.equal(fixture({items}).call(body('devlog.design_changes')).data.facts.firstCheck,true);
  assert.throws(()=>f.call(body('devlog.design_changes','usr_someone-else')),/not found/);
});

test('ambiguous project choices, slots and backend failures never guess a project or empty success',()=>{
  const f=fixture({projects:['PRJ-1','PRJ-2']});
  assert.equal(f.call().data.needsProject,true);
  assert.deepEqual(f.call().data.projectIds,['PRJ-1','PRJ-2']);
  assert.equal(f.call(body(undefined,undefined,{projectId:'PRJ-2'})).data.projectId,'PRJ-2');
  assert.throws(()=>f.call(body(undefined,undefined,{projectId:'PRJ-3'})),/not found/);
  assert.throws(()=>f.call({...body(),slots:{utterance:'private'}}),/invalid/);
  assert.throws(()=>fixture({broken:true}).call(),/synthetic source failure/);
  assert.ok(fixture({items:[activity(1,'ci')]}).call(body('devlog.ci_status')).speech.includes('확인하지 못했어요'));
});
