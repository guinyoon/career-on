import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';import {WorkStore} from '../src/work.mjs';import {Academy} from '../src/academy.mjs';import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';import {prepareAcademyQueue} from '../src/v1-academy-queue.mjs';
test('candidate queue durable, repeat-safe, scoped and never fabricates submissions',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-academy-queue-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));initializeV1Staging(root);
 let s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:write']}));new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Test',kind:'internal',department:'B',status:'active'}});s.close();
 const roster=enrollFirstCandidates(root,'fixture'),run=()=>prepareAcademyQueue(root,{workspace:'fixture',roster});
 assert.equal(run().created,8);assert.equal(run().created,0);assert.throws(()=>prepareAcademyQueue(root,{workspace:'other',roster}));
 const paths=readdirSync(join(root,'academy-queue'));assert.equal(paths.length,8);for(const f of paths){const body=readFileSync(join(root,'academy-queue',f),'utf8');assert.ok(roster.candidates.every(c=>!body.includes(c.token)));assert.equal(JSON.parse(body).executionAuthorized,false);}
 s=openV1StagingStore(root);assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,0);const a=new Academy(s);a.submit(s.authenticate(roster.candidates[0].token),{stage:1,body:'Synthetic submission for queue test only.'});s.close();
 const r=run();assert.equal(r.jobs.length,7);assert.equal(r.skipped[0].status,'awaiting_review');
});
