import {monitorResources} from '../src/resource-agent.mjs';
const stop=new AbortController();
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>stop.abort());
try{
 let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>2048)throw Error('configuration too long');}
 const summary=await monitorResources(JSON.parse(input),{signal:stop.signal,onReport:r=>console.log(JSON.stringify(r))});
 console.log(JSON.stringify({summary}));
}catch{console.error('Resource monitoring stopped; check authorization or local service.');process.exitCode=1;}
