import {executeResearchOnce} from '../src/research-worker.mjs';
try{
 let data='';for await(const b of process.stdin){data+=b;if(data.length>2048)throw Error('oversized config');}
 console.log(JSON.stringify(await executeResearchOnce(JSON.parse(data))));
}catch{console.error('Research worker stopped; inspect recorded reservation. No retry.');process.exitCode=1;}
