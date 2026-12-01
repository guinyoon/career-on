import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';

if(process.argv.length!==3||process.argv[2]!=='--attach')throw Error('explicit --attach required');
const root=resolve('.enterprise-data'),token=readFileSync(join(root,'gpt-founder.token'),'utf8').trim();
const store=new Store(root);
try{
 const principal=store.authenticate(token);
 if(principal.id!=='local-founder-gpt')throw Error('dedicated GPT founder principal required');
 const chat=new CompanyCommunication(store),channels=store.db.prepare("SELECT id FROM company_channel WHERE workspace=? AND archived_at IS NULL ORDER BY created_at,id").all(principal.workspace);
 let added=0,alreadyMember=0;
 for(const channel of channels){
  const result=chat.addMembers(principal,channel.id,{principalIds:[principal.id]});
  added+=result.added;
  if(result.added===0)alreadyMember++;
 }
 const visible=chat.listChannels(principal);
 if(visible.length!==channels.length)throw Error('GPT founder channel membership verification failed');
 console.log(JSON.stringify({status:'attached',principalId:principal.id,channels:channels.length,addedMemberships:added,alreadyMemberChannels:alreadyMember,visibleChannels:visible.length,tokenPrinted:false},null,2));
}finally{store.close();}
