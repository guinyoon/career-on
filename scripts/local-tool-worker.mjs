// Foreground one-shot pilot. Input credentials via stdin; no shell or external provider.
import {WorkerClient} from '../src/worker-client.mjs';
try{
 let input='';
 for await(const chunk of process.stdin){input+=chunk.toString('utf8');if(input.length>2048)throw Error('input too large');}
 const {origin,token}=JSON.parse(input);
 const result=await new WorkerClient({origin,token}).runToolOnce();
 process.stdout.write(JSON.stringify(result)+'\n');
}catch{process.stderr.write('Local tool worker failed; inspect queue. No automatic retry.\n');process.exitCode=1;}
