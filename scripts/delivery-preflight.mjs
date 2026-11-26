import {preflightDelivery} from '../src/delivery-preflight.mjs';
try{
 const [root,...extra]=process.argv.slice(2);if(!root||extra.length)throw Error('explicit staging directory required');
 const chunks=[];let n=0;for await(const b of process.stdin){n+=b.length;if(n>16384)throw Error('plan too large');chunks.push(b);}
 const report=preflightDelivery(root,JSON.parse(Buffer.concat(chunks).toString('utf8')));
 console.log(JSON.stringify(report));if(!report.pass)process.exitCode=1;
}catch{console.error('Delivery preflight rejected: invalid plan or staging directory. No files changed.');process.exitCode=1;}
