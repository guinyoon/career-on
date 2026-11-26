import {provisionV1Management,runV1ManagementCycle,readV1CompanyCycle} from '../src/v1-company-cycle.mjs';
try{
 const [command,root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit root and workspace required');
 if(command==='provision'){
  // Intended only for the local encrypted-token installation script's captured stdout.
  process.stdout.write(provisionV1Management(root,workspace));
 }else if(command==='run'){
  let token='';for await(const b of process.stdin){token+=b;if(token.length>128)throw Error('token limit');}
  console.log(JSON.stringify(runV1ManagementCycle(root,{workspace,token:token.trim()})));
 }else if(command==='status')console.log(JSON.stringify(readV1CompanyCycle(root,workspace)));
 else throw Error('unsupported operation');
}catch{console.error('V1 company cycle rejected; inspect staging scope, credentials, or DB state.');process.exitCode=1;}
