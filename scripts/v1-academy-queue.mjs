import {prepareAcademyQueue} from '../src/v1-academy-queue.mjs';
try{
 const [root,workspace,...extra]=process.argv.slice(2);if(!root||!workspace||extra.length)throw Error('explicit scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>16384)throw Error('roster limit');}
 console.log(JSON.stringify(prepareAcademyQueue(root,{workspace,roster:JSON.parse(raw)})));
}catch{console.error('Academy queue stopped; inspect roster or staging state. No model called.');process.exitCode=1;}
