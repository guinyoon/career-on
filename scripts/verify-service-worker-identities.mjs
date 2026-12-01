import {resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {getPrincipalToken} from '../src/windows-credential-vault.mjs';

const store=new Store(resolve('.enterprise-data'));
try{
 const adminToken=await getPrincipalToken('local-founder-admin');
 if(!adminToken)throw Error('admin Credential Manager entry missing');
 const admin=store.authenticate(adminToken),people=new People(store),workers=people.listServiceWorkers(admin);
 const results=[];
 for(const w of workers){
  const token=await getPrincipalToken(w.principalId);
  if(!token){results.push({employeeId:w.id,roleSlot:w.roleSlot,credential:'missing'});continue;}
  const p=store.authenticate(token),employee=store.db.prepare('SELECT id,role_slot,state FROM employee WHERE workspace=? AND principal_id=?').get(admin.workspace,p.id);
  results.push({employeeId:w.id,principalId:w.principalId,roleSlot:w.roleSlot,state:w.state,credential:'verified',principalActive:!!p.id,employeeMatch:employee?.id===w.id&&employee?.role_slot===w.roleSlot,scopeSet:JSON.parse(p.scopes).join(',')});
 }
 const failed=results.filter(x=>x.credential!=='verified'||!x.employeeMatch||x.scopeSet!=='runtime:worker');
 console.log(JSON.stringify({status:failed.length?'failed':'verified',serviceWorkerCount:workers.length,verifiedCredentialCount:results.length-failed.length,failed,workers:results.map(({scopeSet,...x})=>x),executionAuthorized:false,modelCalled:false},null,2));
 if(failed.length)process.exitCode=1;
}finally{store.close();}
