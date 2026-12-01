import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {putPrincipalToken,getPrincipalToken,deletePrincipalToken,newWorkerToken} from '../src/windows-credential-vault.mjs';

test('Windows Credential Manager stores, retrieves and deletes a service token without printing it',{skip:process.env.GUINYOON_CREDENTIAL_VAULT_TEST!=='1',timeout:20000},async()=>{
 const id='vault-test-'+randomUUID(),token=newWorkerToken();
 try{
  const put=await putPrincipalToken(id,token);assert.equal(put.stored,true);assert.equal(put.secretReturned,false);
  assert.equal(await getPrincipalToken(id),token);
  const deleted=await deletePrincipalToken(id);assert.equal(deleted.removed,true);
  assert.equal(await getPrincipalToken(id),null);
 }finally{await deletePrincipalToken(id).catch(()=>{});}
});
