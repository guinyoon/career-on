import {openV1StagingStore} from '../src/v1-staging.mjs';
import {prepareV1HumanAuthority,activateV1HumanAuthority,abortV1HumanAuthority} from '../src/v1-review-authority.mjs';

const [root,workspace,mode,...extra]=process.argv.slice(2);
let raw='';
for await(const chunk of process.stdin){raw+=chunk;if(raw.length>16384)throw Error('authority input limit');}
try{
 if(!root||!workspace||extra.length||!['prepare','activate','abort'].includes(mode))throw Error('explicit V1 staging scope and operation required');
 const input=JSON.parse(raw||'{}');raw='';
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('object input required');
 const store=openV1StagingStore(root);
 try{
  let result;
  if(mode==='prepare')result=prepareV1HumanAuthority(store,{root,workspace,...input});
  else if(mode==='activate')result=activateV1HumanAuthority(store,{root,workspace,...input});
  else result=abortV1HumanAuthority(store,{root,workspace,...input});
  process.stdout.write(JSON.stringify(result)+'\n');
 }finally{store.close();}
}catch(error){
 console.error('V1 human authority operation blocked: '+(error?.message??'invalid request'));
 process.exitCode=1;
}
