import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {roleSlot} from '../src/roster.mjs';
import {toolCandidatesForRole} from '../src/tool-catalog.mjs';
import {getPrincipalToken,putPrincipalToken,deletePrincipalToken} from '../src/windows-credential-vault.mjs';

const args=process.argv.slice(2),roleIndex=args.indexOf('--role-slot'),toolsIndex=args.indexOf('--tools');
if(roleIndex<0||!args[roleIndex+1]||args.some((x,i)=>x.startsWith('--')&&!['--role-slot','--tools'].includes(x)))throw Error('Usage: npm run service-worker:provision -- --role-slot D-R001 [--tools tool-a,tool-b]');
const slotId=args[roleIndex+1],slot=roleSlot(slotId);
if(!slot)throw Error('unknown role slot');
const candidates=toolCandidatesForRole(slotId).map(x=>x.tool);
const allowedTools=toolsIndex<0?candidates:args[toolsIndex+1]?.split(',').map(x=>x.trim()).filter(Boolean);
if(!allowedTools?.length||allowedTools.length>10||new Set(allowedTools).size!==allowedTools.length||allowedTools.some(x=>!candidates.includes(x)))throw Error('tools must be a non-empty subset of this role slot deterministic allowlist');
const store=new Store(resolve('.enterprise-data'));
let principalId=null,employeeId=null,credentialStored=false;
try{
 const adminToken=await getPrincipalToken('local-founder-admin');
 if(!adminToken)throw Error('run npm run admin:bootstrap first');
 const admin=store.authenticate(adminToken),people=new People(store);
 if(store.db.prepare("SELECT 1 FROM employee WHERE workspace=? AND role_slot=? AND state IN ('active','service')").get(admin.workspace,slotId))throw Error('this role slot already has an active employee or service worker');
 principalId='svc-'+randomUUID();
 const token=store.provision({workspace:admin.workspace,id:principalId,scopes:['runtime:worker']});
 try{
  const vault=await putPrincipalToken(principalId,token);
  if(!vault.stored)throw Error('service token was not stored in Windows Credential Manager');
  credentialStored=true;
  const worker=people.registerServiceWorker(admin,{roleSlot:slotId,principalId,allowedTools});
  employeeId=worker.id;
  console.log(JSON.stringify({status:'provisioned',employeeId,principalId,roleSlot:slotId,department:slot.department,alias:slot.alias,role:slot.role,allowedTools,credentialStore:'Windows Credential Manager',credentialStored:true,executionAuthorized:false,taskGrantRequired:true,modelCalled:false},null,2));
 }catch(e){
  if(credentialStored)await deletePrincipalToken(principalId).catch(()=>{});
  store.revoke(principalId);
  throw e;
 }
}finally{store.close();}
