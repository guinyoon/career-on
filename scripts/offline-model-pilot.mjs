import {offlinePreflight,runOfflinePilot,verifyOfflineModelProfile,MODEL_PILOT,MODEL_PROFILES} from '../src/offline-model.mjs';
const stop=new AbortController();
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop.abort());
try{
 const args=process.argv.slice(2);
 if(args.length===0)console.log(JSON.stringify(await offlinePreflight()));
 else if(args.length===1&&args[0]==='--run')console.log(JSON.stringify(await runOfflinePilot({signal:stop.signal})));
 else if(args.length===2&&['--verify','--preflight'].includes(args[0])){
  const modelId=args[1];
  if(!Object.hasOwn(MODEL_PROFILES,modelId))throw Error('unknown fixed model profile');
  const result=args[0]==='--verify'?await verifyOfflineModelProfile(modelId):await offlinePreflight({modelId});
  console.log(JSON.stringify(result));
  if(args[0]==='--verify'&&!result.digestVerified)process.exitCode=2;
 }else throw Error('usage: offline-model-pilot.mjs [--run | --verify MODEL_ID | --preflight MODEL_ID]');
}catch(e){console.error('Offline model pilot blocked or failed: '+(e instanceof Error?e.message:'unknown')+'. No automatic pull, download, retry or external model call.');process.exitCode=1;}
