import {enrollFirstCandidates,candidateStatus} from '../src/v1-candidate-enrollment.mjs';
try{
 const [cmd,root,w,...extra]=process.argv.slice(2);if(!root||!w||extra.length)throw Error('explicit scope required');
 if(cmd==='enroll')process.stdout.write(JSON.stringify(enrollFirstCandidates(root,w)));
 else if(cmd==='status')console.log(JSON.stringify(candidateStatus(root,w)));
 else throw Error('invalid command');
}catch{console.error('Candidate enrollment rejected; inspect local status, do not repeat enrollment blindly.');process.exitCode=1;}
