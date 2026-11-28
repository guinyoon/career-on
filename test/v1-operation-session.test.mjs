import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {enrollFirstCandidates} from '../src/v1-candidate-enrollment.mjs';
import {provisionV1Management} from '../src/v1-company-cycle.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {ManualOperation} from '../src/manual-company-portal.mjs';
test('manual operation connects candidate roster and management without work before start',t=>{
 const parent=mkdtempSync(join(tmpdir(),'operation-session-')),root=join(parent,'staging');
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);const workspace='fixture';
 const s=openV1StagingStore(root),owner=s.authenticate(s.provision({id:'owner',workspace,scopes:['work:write']}));
 new WorkStore(s).createProject(owner,{requestKey:'p',project:{title:'Fixture',kind:'internal',department:'B',status:'active'}});s.close();
 const managementToken=provisionV1Management(root,workspace),candidateRoster=enrollFirstCandidates(root,workspace);
 const cfg={workspace,managementToken,candidateRoster};
 assert.throws(()=>createV1OperationSession(root,{...cfg,workspace:'other'}));
 assert.throws(()=>createV1OperationSession(root,{...cfg,workerTokens:[managementToken]}));
 const session=createV1OperationSession(root,cfg);
 assert.equal(session.configuredCandidates,8);assert.equal(session.configuredWorkers,0);
 const op=new ManualOperation({run:session.run});
 op.pulse();assert.equal(existsSync(join(root,'academy-queue')),false);
 op.start();op.pulse();assert.equal(op.status().cycles,1);assert.equal(existsSync(join(root,'academy-queue')),true);
 op.stop();op.pulse();assert.equal(op.status().state,'stopped');
 const db=openV1StagingStore(root);try{
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM academy_attempt').get().n,0);
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 }finally{db.close();}
});
