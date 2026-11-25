// Local operator pilot: fixed synthetic adapter only, no external provider calls.
import { WorkerClient } from '../src/worker-client.mjs';
import { runSandbox, PILOT_IMAGE } from '../src/sandbox-runner.mjs';
try{
 let input='';
 for await(const chunk of process.stdin){input+=chunk.toString('utf8');if(input.length>2048)throw Error('input too large');}
 const {origin,token}=JSON.parse(input);
 const client=new WorkerClient({origin,token});
 const result=await client.runOnce((packet,{signal})=>runSandbox(packet,{image:PILOT_IMAGE,signal}));
 process.stdout.write(JSON.stringify(result)+'\n');
}catch{
 process.stderr.write('Sandbox worker failed; inspect local queue. No automatic retry.\n');process.exitCode=1;
}
