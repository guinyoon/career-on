import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync,unlinkSync,linkSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {initializeV1Staging,openV1StagingStore,readV1CompanyNextActions} from '../src/v1-staging.mjs';import {WorkStore} from '../src/work.mjs';import {Academy} from '../src/academy.mjs';import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';import {prepareAcademyQueue,inspectAcademyRequest,inspectCurrentAcademyRequest} from '../src/v1-academy-queue.mjs';
test('candidate queue durable, repeat-safe, scoped and never fabricates submissions',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-academy-queue-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));initializeV1Staging(root);
 let s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:write']}));new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Test',kind:'internal',department:'B',status:'active'}});s.close();
 const roster=enrollFirstCandidates(root,'fixture'),run=()=>prepareAcademyQueue(root,{workspace:'fixture',roster});
 assert.equal(run().created,8);assert.equal(run().created,0);assert.throws(()=>prepareAcademyQueue(root,{workspace:'other',roster}));
 const paths=readdirSync(join(root,'academy-queue'));assert.equal(paths.length,8);for(const f of paths){const body=readFileSync(join(root,'academy-queue',f),'utf8');assert.ok(roster.candidates.every(c=>!body.includes(c.token)));assert.equal(JSON.parse(body).executionAuthorized,false);}
 s=openV1StagingStore(root);assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,0);const a=new Academy(s);a.submit(s.authenticate(roster.candidates[0].token),{stage:1,body:'Synthetic submission for queue test only.'});s.close();
 const r=run();assert.equal(r.jobs.length,7);assert.equal(r.skipped[0].status,'awaiting_review');
});

test('inspection rejects tampering, stale requests, foreign credentials and revoked candidate',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-academy-inspect-')),root=join(parent,'staging');t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));initializeV1Staging(root);
 let s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:write']}));
 new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Test',kind:'internal',department:'B',status:'active'}});s.close();
 const roster=enrollFirstCandidates(root,'fixture'),q=prepareAcademyQueue(root,{workspace:'fixture',roster}),[c,other]=roster.candidates,id=q.jobs[0].id;
 const opts={workspace:'fixture',token:c.token,id},inspect=patch=>inspectAcademyRequest(root,{...opts,...patch});
 assert.equal(inspect().integrityVerified,true);assert.equal(inspect().executionAuthorized,false);
 assert.deepEqual(inspectCurrentAcademyRequest(root,{workspace:'fixture',token:c.token}),inspect());
 assert.throws(()=>inspect({token:other.token}));assert.throws(()=>inspect({workspace:'other'}));assert.throws(()=>inspect({id:'../secret'}));
 const path=join(root,'academy-queue',id+'.json'),original=readFileSync(path);
 writeFileSync(path,original.toString().replace('false','true'));assert.throws(()=>inspect());
 writeFileSync(path,original);const alias=path+'.alias';linkSync(path,alias);assert.throws(()=>inspect());unlinkSync(alias);
 assert.equal(inspect().integrityVerified,true);
 s=openV1StagingStore(root);new Academy(s).submit(s.authenticate(c.token),{stage:1,body:'Synthetic pending'});s.close();
 assert.throws(()=>inspect());
 s=openV1StagingStore(root);s.revoke(other.principalId);s.close();
 assert.throws(()=>inspect({token:other.token,id:q.jobs[1].id}));
});

test('revoked education assessor invalidates progress and prevents stale or replacement queue admission',t=>{
 const parent=mkdtempSync(join(tmpdir(),'v1-academy-invalidated-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 let s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:write']}));
 new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Test',kind:'internal',department:'B',status:'active'}});
 const reviewerToken=s.provision({id:'reviewer',workspace:'fixture',scopes:['people:assess']});s.close();
 const roster=enrollFirstCandidates(root,'fixture'),c=roster.candidates[0],opts={workspace:'fixture',roster},inspect=()=>inspectCurrentAcademyRequest(root,{workspace:'fixture',token:c.token});
 prepareAcademyQueue(root,opts);
 s=openV1StagingStore(root);const a=new Academy(s),actor=s.authenticate(c.token),reviewer=s.authenticate(reviewerToken);
 const sub=a.submit(actor,{stage:1,body:'Synthetic evidence'});
 const review=a.review(reviewer,sub.id,{digest:sub.digest,rubric:{accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory:{security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'},evidence:'Synthetic review'});
 assert.equal(review.decision,'PASS');s.close();
 const stage2=prepareAcademyQueue(root,opts);assert.equal(stage2.jobs.find(j=>j.roleSlot===c.roleSlot).stage,2);
 assert.equal(inspect().stage,2);
 const report=()=>readV1CompanyNextActions(root,'fixture').staff.find(x=>x.roleSlot===c.roleSlot);
 assert.equal(report().validatedPassedStages,1);
 s=openV1StagingStore(root);s.revoke('reviewer');s.close();
 const invalid=report();assert.equal(invalid.recordedPassedStages,1);assert.equal(invalid.validatedPassedStages,0);
 assert.deepEqual(invalid.invalidatedStages,[1]);assert.equal(invalid.nextStage,1);assert.equal(invalid.nextAttempt,null);
 assert.equal(invalid.action,'education_review_invalidated');assert.equal(invalid.executionAuthorized,false);
 assert.throws(inspect);
 const q=prepareAcademyQueue(root,opts);
 assert.equal(q.created,0);assert.equal(q.jobs.length,7);
 assert.deepEqual(q.skipped,[{roleSlot:c.roleSlot,status:'review_invalidated'}]);
 s=openV1StagingStore(root);try{assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_review').get().n,1);}finally{s.close();}
});
