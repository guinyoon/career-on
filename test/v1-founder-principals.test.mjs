import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeV1Staging,openV1StagingStore} from '../src/v1-staging.mjs';
import {WorkStore} from '../src/work.mjs';
import {provisionV1Management} from '../src/v1-company-cycle.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {provisionV1FounderCommandPrincipals,revokeV1FounderCommandPrincipals} from '../src/v1-founder-principals.mjs';

test('founder portal and autonomous scheduler use separate least-privilege principals',t=>{
 const parent=mkdtempSync(join(tmpdir(),'founder-principals-')),root=join(parent,'staging'),workspace='fixture';
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 initializeV1Staging(root);
 const store=openV1StagingStore(root);
 const owner=store.authenticate(store.provision({id:'fixture-owner',workspace,scopes:['work:write']}));
 new WorkStore(store).createProject(owner,{requestKey:'fixture-project',project:{title:'Founder principal fixture',kind:'internal',department:'A',status:'active'}});
 const managementToken=provisionV1Management(root,workspace);
 const principals=provisionV1FounderCommandPrincipals(store,workspace);
 try{
  assert.ok(principals.commandPrincipal.scopes.includes('calendar:read'));
  assert.ok(principals.commandPrincipal.scopes.includes('calendar:write'));
  assert.deepEqual(JSON.parse(store.authenticate(principals.autonomousWorkToken).scopes),['work:read','work:write']);
  assert.notEqual(principals.commandPrincipalId,principals.autonomousWorkPrincipalId);
  const session=createV1OperationSession(root,{workspace,managementToken,workToken:principals.autonomousWorkToken});
  assert.equal(session.configuredWorkers,0);
  assert.equal(session.configuredCandidates,0);
  assert.throws(()=>createV1OperationSession(root,{workspace,managementToken,workToken:principals.commandToken}),/founder work principal mismatch/);
  revokeV1FounderCommandPrincipals(store,principals);
  assert.throws(()=>store.authenticate(principals.commandToken),/unauthorized/);
  assert.throws(()=>store.authenticate(principals.autonomousWorkToken),/unauthorized/);
 }finally{store.close();}
});
