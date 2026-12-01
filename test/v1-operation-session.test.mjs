import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';
import {provisionV1Management} from '../src/v1-company-cycle.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {ManualOperation} from '../src/manual-company-portal.mjs';
import {initializeTrendMonitor} from '../src/v1-trend-monitor.mjs';
import {initializeOpportunityRadar} from '../src/v1-opportunity-radar.mjs';
test('manual operation creates autonomous research tasks only after explicit start and when founder work is empty',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'operation-session-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);initializeTrendMonitor(root);initializeOpportunityRadar(root);const workspace='fixture';
 const s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace,scopes:['work:write']}));
 new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Fixture',kind:'internal',department:'B',status:'active'}});s.close();
 const managementToken=provisionV1Management(root,workspace),candidateRoster=enrollFirstCandidates(root,workspace);
 const cfg={workspace,managementToken,candidateRoster};
 assert.throws(()=>createV1OperationSession(root,{...cfg,workspace:'other'}));
 assert.throws(()=>createV1OperationSession(root,{...cfg,workerTokens:[managementToken]}));
 const workStore=openV1StagingStore(root),workToken=workStore.provision({id:'v1-founder-command-test',workspace,scopes:['work:read','work:write']});workStore.close();
 const rss='<rss><channel><item><title>AI 클라우드 개발자 자동화</title><ht:approx_traffic>10K+</ht:approx_traffic></item></channel></rss>';
 const trendFetcher=async url=>({status:200,url,headers:{get:()=> 'application/rss+xml'},arrayBuffer:async()=>Buffer.from(rss)});
 let now=Date.parse('2026-11-30T05:00:00Z');
 const session=createV1OperationSession(root,{...cfg,trendFetcher,workToken,clock:()=>now});
 assert.equal(session.configuredCandidates,8);assert.equal(session.configuredWorkers,0);
 const op=new ManualOperation({run:session.run});
 op.pulse();assert.equal(existsSync(join(root,'academy-queue')),false);
 op.start();op.pulse();for(let i=0;i<100&&op.status().cycles===0;i++)await delay(5);assert.equal(op.status().cycles,1);assert.equal(existsSync(join(root,'academy-queue')),true);assert.equal(op.status().lastResult.autonomous.status,'autonomous_research_work_created');assert.equal(op.status().lastResult.autonomous.projectsCreated,1);assert.equal(op.status().lastResult.autonomous.tasksCreated,4);
 op.stop();op.pulse();assert.equal(op.status().state,'stopped');
 now+=300000;const next=await session.run();assert.equal(next.replayed,false);assert.equal(next.autonomous.projectsCreated,0);assert.equal(next.modelCalled,false);assert.equal(next.externalAuthorized,false);
 const db=openV1StagingStore(root);try{
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,0);
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 }finally{db.close();}
});

test('stopped operation cannot enter management even when cancelled from a progress callback',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'operation-abort-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);const workspace='fixture';
 const s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace,scopes:['work:write']}));
 new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Fixture',kind:'internal',department:'B',status:'active'}});s.close();
 const managementToken=provisionV1Management(root,workspace);
 let calls=0;
 const session=createV1OperationSession(root,{workspace,managementToken,trendFetcher:async()=>{calls++;throw Error('must not fetch');}});
 const pre=new AbortController();pre.abort();await assert.rejects(session.run({signal:pre.signal}),{name:'AbortError'});
 const during=new AbortController();await assert.rejects(session.run({signal:during.signal,progress:e=>{if(e.stage==='management')during.abort();}}),{name:'AbortError'});
 const db=openV1StagingStore(root);try{
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM management_cycle').get().n,0);
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
  assert.equal(calls,0);
 }finally{db.close();}
});
