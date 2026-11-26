import {runBaselineOnce} from '../src/v1-baseline-worker.mjs';
try{
 const chunks=[];let n=0;for await(const b of process.stdin){n+=b.length;if(n>16384)throw Error('input too large');chunks.push(b);}
 const result=await runBaselineOnce(JSON.parse(Buffer.concat(chunks).toString('utf8')));
 console.log(JSON.stringify(result));
}catch{console.error('Baseline worker stopped; inspect local run state. No automatic retry.');process.exitCode=1;}
