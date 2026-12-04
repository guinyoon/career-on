import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Evidence} from '../src/evidence.mjs';
import {ContestWorkflow,contestStageGate} from '../src/contest-workflow.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';

async function fixture(t,{policy='application_allowed',approve=true,activityEnabled=true,aiRules='Synthetic application assistance only; review output-specific restrictions.'}={}){
  const root=mkdtempSync(join(tmpdir(),'ai-evidence-'));
  const directory=join(root,'activity');mkdirSync(directory);
  const store=new Store(join(root,'enterprise.sqlite'),{initialize:true});
  let now=Date.parse('2026-12-04T00:00:00Z');const clock=()=>now;
  const principal=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
  const owner=principal('owner',['work:write','work:read','workflow:configure']);
  const sourceActor=principal('source',['evidence:record']);
  const sourceReviewer=principal('source-reviewer',['evidence:review']);
  const approver=principal('brief-approver',['workflow:approve','work:write']);
  const work=new WorkStore(store),evidence=new Evidence(store,{clock}),flow=new ContestWorkflow(store,{clock});
  const project=work.createProject(owner,{requestKey:'project',project:{title:'Synthetic contest',kind:'contest',
    department:'D',sourceUrl:'https://example.invalid/contest',status:'active'}});
  const source=evidence.record(sourceActor,{projectId:project.id,sourceUrl:'https://example.invalid/official',
    title:'Synthetic rules',excerpt:'Synthetic application assistance only; output restrictions require review.',
    observedAt:now,limitations:'Synthetic fixture, not an actual contest'});
  evidence.review(sourceReviewer,source.id,{digest:source.digest,checks:{provenance:'PASS',usageRights:'PASS',privacy:'PASS'},reason:'Synthetic review'});
  const input={projectVersion:1,officialSourceIds:[source.id],deadlineKst:'2026-12-20T18:00+09:00',
    eligibility:'Synthetic eligibility',aiRules,
    submissionFormat:'Synthetic PDF',requirements:'Synthetic requirements',outputs:['document'],
    participationNotes:'Synthetic only',productionPolicy:{aiUse:policy,deferredOutputs:[],notes:'Application assistance only'}};
  const brief=flow.propose(owner,project.id,input);
  let stages=[];
  if(approve){
    stages=flow.approve(approver,project.id,{projectVersion:1,digest:brief.digest,
      checks:{officialRequirements:'PASS',eligibility:'PASS',aiRules:'PASS',deadline:'PASS',submissionFormat:'PASS'},
      reason:'Synthetic independent review'}).tasks;
  }
  for(const [ws,id] of [['A','other-project'],['B',project.id]]) store.db.prepare('INSERT INTO project VALUES(?,?,1,?,NULL,?)').run(ws,id,'{}','2026-12-04');
  const token=randomBytes(32).toString('base64url'),other=randomBytes(32).toString('base64url'),noScope=randomBytes(32).toString('base64url');
  const principalsConfig=JSON.stringify([
    {id:'jebris',scopes:['activity:read','activity:ingest'],tokenSha256:hashToken(token)},
    {id:'discord',scopes:['activity:read'],tokenSha256:hashToken(other)},
    {id:'plugin:other',scopes:['team:read'],tokenSha256:hashToken(noScope)},
  ]);
  const env={CAREERON_V1_ACTIVITY_DIR:directory,CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([
    {principalId:'jebris',workspace:'A',projectId:project.id},{principalId:'discord',workspace:'B',projectId:project.id},
  ])};
  if(!activityEnabled)delete env.CAREERON_V1_ACTIVITY_DIR;
  const server=makeServer(store,{clock,v1:{env,clock,principalsConfig}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  const base='http://127.0.0.1:'+server.address().port;
  const get=(bearer=token,id=project.id)=>fetch(base+'/v1/projects/'+id+'/ai-usage-evidence',{headers:bearer?{Authorization:'Bearer '+bearer}:{}});
  const item=(id,aiAssisted='unknown',kind='commit')=>({
    activityId:id,actorRef:'opaque:synthetic',projectId:project.id,taskId:null,
    source:kind==='design_version'?'figma':'github',...(kind==='design_version'?{file:'synthetic-file'}:{repo:'synthetic/project'}),
    kind,occurredAt:'2026-12-03T12:00:00+09:00',url:'https://example.invalid/'+id,aiAssisted,
  });
  const ingest=async items=>{
    const response=await fetch(base+'/v1/activity',{method:'POST',headers:{Authorization:'Bearer '+token,
      'Content-Type':'application/json','Idempotency-Key':randomBytes(12).toString('hex')},body:JSON.stringify({schemaVersion:1,items})});
    assert.equal(response.status,202);return response.json();
  };
  return {store,project,source,brief,stages,input,get,item,ingest,other,noScope,directory,clock,flow,owner,advance:ms=>now+=ms};
}

test('AI evidence preserves declared tri-state for commits and design outputs, exact citations, and unknown ratio',async t=>{
  const f=await fixture(t);
  const items=[f.item('a-commit',true),f.item('b-commit',false),f.item('c-design','unknown','design_version'),f.item('excluded-pr',true,'pr')];
  await f.ingest(items);
  const duplicate=await f.ingest([items[0],{...items[0],aiAssisted:false}]);
  assert.equal(duplicate.duplicates,1);assert.equal(duplicate.rejected.length,1);
  const response=await f.get();assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const body=await response.json();
  assert.deepEqual(body.items.map(x=>x.aiAssisted),[true,false,'unknown']);
  assert.deepEqual(body.totals,{records:3,assisted:1,unassisted:1,unknown:1});
  assert.deepEqual(body.unknownRatio,{numerator:1,denominator:3,value:1/3});
  assert.equal(body.rules.state,'current_approved');
  assert.equal(body.rules.aiRules,f.input.aiRules);
  assert.equal(body.rules.applicationAiUse,'application_allowed');
  assert.equal(body.rules.briefDigest,f.brief.digest);
  assert.equal(body.rules.projectVersion,1);
  assert.equal(body.rules.sourceReferences[0].digest,f.source.digest);
  assert.equal(body.comparison.status,'needs_review');
  assert.equal(body.comparison.complianceVerified,false);
  assert.equal(body.comparison.outputPermissionVerified,false);
  assert.equal(body.submissionAuthorized,false);assert.equal(body.generatedWithAi,false);
  assert.deepEqual(body.items.map(x=>x.digest),items.slice(0,3).map(bodyDigest));
  assert.equal(body.items.some(x=>Object.hasOwn(x,'actorRef')),false);
  assert.equal(body.coverage,'recorded_commits_and_design_versions');
  assert.equal(body.nativeArtifactCoverage,'not_recorded');
  assert.equal((await(await f.get(f.other)).json()).rules.state,'unavailable');
  assert.equal((await f.get(null)).status,401);
  assert.equal((await f.get(f.noScope)).status,403);
  assert.equal((await f.get(undefined,'other-project')).status,404);
});

test('empty evidence stays unknown and a declared false is never inferred from missing records',async t=>{
  const f=await fixture(t);
  let body=await(await f.get()).json();
  assert.deepEqual(body.unknownRatio,{numerator:0,denominator:0,value:null});
  assert.equal(body.comparison.status,'needs_review');
  await f.ingest([f.item('declared-false',false)]);
  body=await(await f.get()).json();
  assert.equal(body.totals.unassisted,1);
  assert.equal(body.comparison.status,'needs_review');
  assert.equal(body.comparison.complianceVerified,false);
});

test('limited application permission and elapsed deadline never become blanket output or submission permission',async t=>{
  const f=await fixture(t,{policy:'application_allowed_with_limits'});
  await f.ingest([f.item('assisted',true)]);
  let body=await(await f.get()).json();
  assert.equal(body.rules.applicationAiUse,'application_allowed_with_limits');
  assert.equal(body.comparison.status,'needs_review');
  assert.ok(body.comparison.reasons.includes('application_limits_require_review'));
  assert.equal(body.rules.scope,'application_assistance');
  assert.equal(body.submissionAuthorized,false);
  f.advance(30*86400000);
  body=await(await f.get()).json();
  assert.equal(body.rules.state,'current_approved');assert.equal(body.rules.deadlineElapsed,true);
  assert.equal(contestStageGate(f.store.db,'A',f.stages[0].id,f.clock()),false);
  assert.equal(body.submissionAuthorized,false);
  // Approval tampering invalidates the read-only historical projection too.
  f.store.db.prepare('UPDATE contest_brief_approval SET digest=? WHERE workspace=?').run('0'.repeat(64),'A');
  body=await(await f.get()).json();
  assert.equal(body.rules.state,'unavailable');
  assert.equal(body.rules.aiRules,undefined);
});

test('unapproved, prohibited and unknown policy remain unverified and cannot open the production gate',async t=>{
  for(const policy of ['application_allowed','application_prohibited','unknown']){
    await t.test(policy,async t=>{
      const f=await fixture(t,{policy,approve:false});
      await f.ingest([f.item('unverified',true)]);
      const body=await(await f.get()).json();
      assert.equal(body.rules.state,'unavailable');assert.equal(body.rules.aiRules,undefined);
      assert.equal(body.comparison.complianceVerified,false);
      assert.equal(body.submissionAuthorized,false);
    });
  }
});

test('approval revocation, source quarantine, altered source, and superseded project invalidate the rules snapshot',async t=>{
  const f=await fixture(t);
  assert.equal((await(await f.get()).json()).rules.state,'current_approved');
  f.store.db.prepare('UPDATE principal SET active=0 WHERE workspace=? AND id=?').run('A','brief-approver');
  assert.equal((await(await f.get()).json()).rules.state,'unavailable');
  f.store.db.prepare('UPDATE principal SET active=1 WHERE workspace=? AND id=?').run('A','brief-approver');
  f.store.db.prepare('UPDATE evidence_source SET excerpt=? WHERE workspace=? AND id=?').run('tampered','A',f.source.id);
  assert.equal((await(await f.get()).json()).rules.state,'unavailable');
  f.store.db.prepare('UPDATE evidence_source SET excerpt=? WHERE workspace=? AND id=?').run('Synthetic application assistance only; output restrictions require review.','A',f.source.id);
  f.store.db.prepare('INSERT INTO evidence_quarantine VALUES(?,?,?,?,?)').run('A',f.source.id,'source-reviewer','Synthetic quarantine',f.clock());
  assert.equal((await(await f.get()).json()).rules.state,'unavailable');
  f.store.db.prepare('DELETE FROM evidence_quarantine WHERE workspace=? AND source_id=?').run('A',f.source.id);
  f.store.db.prepare('UPDATE project SET version=2 WHERE workspace=? AND id=?').run('A',f.project.id);
  assert.equal((await(await f.get()).json()).rules.state,'unavailable');
});

test('moved tasks and tampered activity fail without returning partial evidence',async t=>{
  const f=await fixture(t);
  const task=f.stages[0].id;
  await f.ingest([{...f.item('bound'),taskId:task}]);
  f.store.db.prepare('UPDATE task SET project_id=? WHERE workspace=? AND id=?').run('other-project','A',task);
  assert.equal((await f.get()).status,404);
  f.store.db.prepare('UPDATE task SET project_id=? WHERE workspace=? AND id=?').run(f.project.id,'A',task);
  const db=new DatabaseSync(join(f.directory,'activity.sqlite'));
  try{db.prepare('UPDATE activity SET digest=? WHERE workspace=?').run('tampered','A');}finally{db.close();}
  const response=await f.get();assert.equal(response.status,500);
  const body=await response.json();assert.equal(body.error.code,'contract_violation');assert.equal(body.items,undefined);
});

test('evidence refuses more than 1000 source rows instead of silently truncating a submission table',async t=>{
  const f=await fixture(t);
  for(let start=0;start<1001;start+=100) await f.ingest(Array.from({length:Math.min(100,1001-start)},(_,i)=>f.item('row-'+(start+i),false,'pr')));
  const response=await f.get();assert.equal(response.status,503);
  const body=await response.json();assert.equal(body.error.code,'unavailable');assert.equal(body.items,undefined);
});

test('evidence refuses responses over 64 KiB rather than returning a partial table',async t=>{
  const f=await fixture(t);
  for(let start=0;start<240;start+=80) await f.ingest(Array.from({length:80},(_,i)=>f.item('large-'+(start+i))));
  const response=await f.get();assert.equal(response.status,503);
  assert.equal((await response.json()).items,undefined);
});


test('missing dedicated activity configuration fails closed',async t=>{
  const f=await fixture(t,{activityEnabled:false});
  const response=await f.get();assert.equal(response.status,503);
  assert.equal((await response.json()).items,undefined);
});


test('oversized valid activity input is refused before JSON materialization and the snapshot is released',async t=>{
  const f=await fixture(t);
  await f.ingest(Array.from({length:90},(_,i)=>({...f.item('large-input-'+i),url:'https://example.invalid/'+ 'x'.repeat(1500)})));
  const response=await f.get();assert.equal(response.status,503);
  assert.equal((await response.json()).items,undefined);
  // A later valid write confirms that failure did not leave an open read transaction.
  await f.ingest([f.item('later-write')]);
});

test('personal contact information in approved rules is not exposed through the activity grant',async t=>{
  const f=await fixture(t,{aiRules:'Synthetic contact fixture@example.invalid for permission'});
  const response=await f.get();assert.equal(response.status,500);
  const body=await response.json();assert.equal(body.error.code,'contract_violation');
  assert.equal(body.rules,undefined);assert.equal(JSON.stringify(body).includes('fixture@'),false);
});
