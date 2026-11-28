import {offlinePreflight,runOfflinePilot} from '../src/offline-model.mjs';
const stop=new AbortController();for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>stop.abort());
try{
 const args=process.argv.slice(2);
 if(args.length>1||args.length===1&&args[0]!=='--run')throw Error('invalid arguments');
 console.log(JSON.stringify(args.length?await runOfflinePilot({signal:stop.signal}):await offlinePreflight()));
}catch(e){console.error('Offline model pilot blocked or failed: '+(e instanceof Error?e.message:'unknown')+'. No automatic pull, download, retry or external model call.');process.exitCode=1;}
