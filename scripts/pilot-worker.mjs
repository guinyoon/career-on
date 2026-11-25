// Synthetic worker subprocess, intended only for the isolated pilot.
import { WorkerClient } from '../src/worker-client.mjs';
let input='';
for await(const chunk of process.stdin){
 input+=chunk.toString('utf8');if(input.length>2048)throw Error('input too large');
}
try{
 const {origin,token}=JSON.parse(input);
 const client=new WorkerClient({origin,token});
 const result=await client.runOnce(({task,project})=>{
  if(project.kind!=='internal'||project.title!=='SYNTHETIC WORKER PILOT'||task.title!=='SYNTHETIC PACKET CHECK')return {outcome:'unknown',result:'Not a synthetic pilot task; no execution performed'};
  return {outcome:'result',result:JSON.stringify({kind:'synthetic_transport_test',taskId:task.id,version:task.version,acceptance:task.acceptance,verified:['packet received','acceptance copied'],modelCalled:false,externalActions:0})};
 });
 process.stdout.write(JSON.stringify(result)+'\n');
}catch{
 process.stderr.write('Pilot worker failed; inspect local server state. No automatic retry.\n');process.exitCode=1;
}
