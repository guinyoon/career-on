import {preflightRepositories} from '../src/repository-preflight.mjs';
try{
 const [root,...rest]=process.argv.slice(2);if(!root||rest.length)throw Error('explicit staging root required');
 const chunks=[];let n=0;for await(const b of process.stdin){n+=b.length;if(n>16384)throw Error('plan too large');chunks.push(b);}
 const r=preflightRepositories(root,JSON.parse(Buffer.concat(chunks).toString('utf8')));
 console.log(JSON.stringify(r));if(!r.pass)process.exitCode=1;
}catch{console.error('Repository preflight rejected: isolated root or plan invalid. No remote operation performed.');process.exitCode=1;}
