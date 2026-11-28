import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';
import {prepareAcademyQueue,submitQueuedAcademyResponse} from '../src/v1-academy-queue.mjs';
test('manual response imports only current intact candidate request; never claims verified inference or qualification',t=>{
 const parent=mkdtempSync(join(tmpdir(),'academy-response-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 let s=openV1StagingStore(root);
 const p=s.authenticate(s.provision({id:'owner',workspace:'fixture',scopes:['work:write']}));
 new WorkStore(s).createProject(p,{requestKey:'p',project:{title:'Fixture',kind:'internal',department:'B',status:'active'}});s.close();
 const roster=enrollFirstCandidates(root,'fixture'),q=prepareAcademyQueue(root,{workspace:'fixture',roster});
 const [c,other]=roster.candidates,id=q.jobs[0].id;
 const options={workspace:'fixture',token:c.token,id,provider:'claude',body:'Fixture output only'};
 const submit=patch=>submitQueuedAcademyResponse(root,{...options,...patch});
 assert.throws(()=>submit({token:other.token}));assert.throws(()=>submit({provider:'unknown'}));assert.throws(()=>submit({workspace:'other'}));
 const path=join(root,'academy-queue',id+'.json'),original=readFileSync(path);
 writeFileSync(path,'tampered');assert.throws(()=>submit());writeFileSync(path,original);
 const r=submit();assert.equal(r.stage,1);assert.equal(r.provenanceVerified,false);assert.equal(r.reviewRequired,true);assert.equal(r.executionAuthorized,false);
 assert.throws(()=>submit());assert.throws(()=>submit({body:'Different output'}));
 s=openV1StagingStore(root);try{
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_review').get().n,0);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM employee WHERE state='active'").get().n,0);
  assert.match(s.db.prepare('SELECT body FROM academy_attempt').get().body,/provenance and competence unverified/);
 }finally{s.close();}
});
