import {resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {AgentAccounts} from '../src/agent-accounts.mjs';
import {getPrincipalToken} from '../src/windows-credential-vault.mjs';

const store=new Store(resolve('.enterprise-data'));
try{
 const token=await getPrincipalToken('local-founder-admin');
 if(!token)throw Error('local admin Credential Manager entry missing');
 const p=store.authenticate(token),employee=store.db.prepare("SELECT id FROM employee WHERE workspace=? AND role_slot='H-R001' AND state='service'").get(p.workspace);
 if(!employee)throw Error('technology development service lead not found');
 const accounts=new AgentAccounts(store),existing=accounts.list(p).find(x=>x.employeeId===employee.id&&x.provider==='codex');
 const account=existing??accounts.register(p,{employeeId:employee.id,provider:'codex',accountLabel:'Forge · Codex 개발 계정',accountRef:null,authMethod:'oauth',requestedScopes:['codex:login','codex:usage:read']});
 console.log(JSON.stringify({status:existing?'already_registered':'registered',id:account.id,employeeId:employee.id,roleSlot:'H-R001',provider:'codex',authMethod:'oauth',connectionStatus:account.status,credentialStored:false,loginCommand:'npm.cmd run provider:codex:account -- login '+employee.id+' '+account.id,modelCalled:false,executionAuthorized:false},null,2));
}finally{store.close();}
