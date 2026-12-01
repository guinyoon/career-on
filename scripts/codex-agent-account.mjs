import {readFileSync,lstatSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {Store} from '../src/store.mjs';
import {AgentAccounts} from '../src/agent-accounts.mjs';
import {prepareAccount,loginInteractive,accountStatus,readContainerUsage,destroyAccountProfile} from '../src/codex-container-account.mjs';

const [command,employeeId,accountId]=process.argv.slice(2);
const fail=message=>{throw Error(message);};
if(!['prepare','login','status','usage','disconnect'].includes(command)||!employeeId||!accountId||!/^[A-Za-z0-9_-]{1,80}$/.test(employeeId)||!/^PAC-[0-9a-f-]{36}$/.test(accountId))fail('Usage: npm run provider:codex:account -- <prepare|login|status|usage|disconnect> <employee-id> <PAC-account-id>');
const root=resolve('.enterprise-data'),tokenPath=join(root,'messenger-founder.token');
const info=lstatSync(tokenPath);
if(!info.isFile()||info.isSymbolicLink())fail('founder token file must be a regular file');
const token=readFileSync(tokenPath,'utf8').trim();
if(!/^[A-Za-z0-9_-]{43}$/.test(token))fail('founder token is invalid');
const store=new Store(root);
try{
 const principal=store.authenticate(token),accounts=new AgentAccounts(store);
 const account=accounts.list(principal).find(x=>x.id===accountId);
 if(!account)fail('provider account not found in the current workspace');
 if(account.employeeId!==employeeId||account.provider!=='codex'||!['oauth','cli_session_reference'].includes(account.authMethod))fail('account, employee and Codex CLI authentication method must match');
 const options={profileId:employeeId};
 if(command==='prepare'||command==='status'){
  const result=await prepareAccount(options);
  const synced=accounts.observeCliSession(principal,accountId,{employeeId,profileId:employeeId,profilePrepared:true,authenticated:result.chatgptLogin,accountType:result.chatgptLogin?'chatgpt':null});
  console.log(JSON.stringify({command,status:synced.status,profilePrepared:true,chatgptLogin:result.chatgptLogin,credentialsPrinted:false,modelCalled:false,executionAuthorized:false},null,2));
 }else if(command==='login'){
  const result=await loginInteractive(options);
  const synced=accounts.observeCliSession(principal,accountId,{employeeId,profileId:employeeId,profilePrepared:true,authenticated:result.chatgptLogin,accountType:result.chatgptLogin?'chatgpt':null});
  console.log(JSON.stringify({command,status:synced.status,chatgptLogin:result.chatgptLogin,credentialsPrinted:false,modelCalled:false,executionAuthorized:false},null,2));
 }else if(command==='usage'){
  const result=await accountStatus(options);
  if(!result.chatgptLogin)fail('interactive login required; run the login command first');
  const usage=await readContainerUsage(options);
  console.log(JSON.stringify({command,usage,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0},null,2));
 }else{
  const result=await destroyAccountProfile(options);
  const synced=accounts.disconnectCliSession(principal,accountId,{employeeId,profileId:employeeId,profileDestroyed:true});
  console.log(JSON.stringify({command,status:synced.status,localProfileDestroyed:result.removed||result.alreadyMissing,providerAccountRevoked:false,credentialsPrinted:false,modelCalled:false},null,2));
 }
}finally{store.close();}
