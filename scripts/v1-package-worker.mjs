import {runPackageOnce} from '../src/v1-package-worker.mjs';
try{
 const chunks=[];let n=0;for await(const b of process.stdin){n+=b.length;if(n>16384)throw Error('input too large');chunks.push(b);}
 console.log(JSON.stringify(await runPackageOnce(JSON.parse(Buffer.concat(chunks).toString('utf8')))));
}catch{console.error('Package worker stopped; inspect local run state. No automatic retry.');process.exitCode=1;}
