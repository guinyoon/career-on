import {readFileSync,lstatSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {Store} from '../src/store.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';

const root=resolve('.enterprise-data'),tokenPath=join(root,'messenger-founder.token'),info=lstatSync(tokenPath);
if(!info.isFile()||info.isSymbolicLink())throw Error('messenger founder token must be a regular file');
const token=readFileSync(tokenPath,'utf8').trim();
if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('messenger founder token invalid');
const store=new Store(root);
try{
 const founder=store.authenticate(token),chat=new CompanyCommunication(store);
 const channels=store.db.prepare("SELECT id,name,kind FROM company_channel WHERE workspace=? AND archived_at IS NULL ORDER BY created_at,id").all(founder.workspace);
 let added=0,alreadyMember=0;
 for(const channel of channels){
  const existing=store.db.prepare('SELECT revoked_at FROM company_channel_member WHERE workspace=? AND channel_id=? AND principal_id=?').get(founder.workspace,channel.id,founder.id);
  if(existing?.revoked_at===null){alreadyMember++;continue;}
  const result=chat.addMembers(founder,channel.id,{principalIds:[founder.id]});
  if(result.added===1)added++;
 }
 console.log(JSON.stringify({status:'messenger_founder_attached',channels:channels.length,added,alreadyMember,founderPrincipalId:founder.id,modelCalled:false,executionAuthorized:false},null,2));
}finally{store.close();}
