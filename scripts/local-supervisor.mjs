import {runLocalSupervisor} from '../src/local-supervisor.mjs';
const stop=new AbortController();
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>stop.abort());
try{
 let data='';for await(const b of process.stdin){data+=b;if(data.length>4096)throw Error('oversized configuration');}
 const report=await runLocalSupervisor(JSON.parse(data),{signal:stop.signal,onCycle:r=>console.log(JSON.stringify(r))});
 console.log(JSON.stringify({summary:report}));
}catch{console.error('Local supervisor stopped; inspect management and run state. No automatic retry.');process.exitCode=1;}
