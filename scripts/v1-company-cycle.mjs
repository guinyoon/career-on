import {provisionV1Management,runV1ManagementCycle,readV1CompanyCycle} from '../src/v1-company-cycle.mjs';
try{
 const [command,root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit root and workspace required');
 if(command==='provision'){
  // Intended only for the local encrypted-token installation script's captured stdout.
  process.stdout.write(provisionV1Management(root,workspace));
 }else if(command==='run'){
  let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>2048)throw Error('credential input limit');}
  const s=raw.trim(),cfg=s.startsWith('{')?JSON.parse(s):{token:s,workerTokens:[]};
  if(!cfg||Array.isArray(cfg)||Object.keys(cfg).sort().join(',')!=='token,workerTokens')throw Error('invalid credential envelope');
  console.log(JSON.stringify(runV1ManagementCycle(root,{workspace,token:cfg.token,workerTokens:cfg.workerTokens})));
 }else if(command==='status')console.log(JSON.stringify(readV1CompanyCycle(root,workspace)));
 else throw Error('unsupported operation');
}catch{console.error('V1 company cycle rejected; inspect staging scope, credentials, or DB state.');process.exitCode=1;}
