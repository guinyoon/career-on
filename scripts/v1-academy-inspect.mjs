import {inspectCurrentAcademyRequest} from '../src/v1-academy-queue.mjs';
import {FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
try{
 const [root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>16384)throw Error('roster limit');}
 const roster=JSON.parse(raw);
 if(roster.workspace!==workspace||!Array.isArray(roster.candidates)||roster.candidates.length!==FIRST_ROLES.length||new Set(roster.candidates.map(x=>x.roleSlot)).size!==FIRST_ROLES.length)throw Error('invalid roster');
 const results=roster.candidates.map(c=>{
  if(!FIRST_ROLES.includes(c.roleSlot))throw Error('unknown role');
  try{const r=inspectCurrentAcademyRequest(root,{workspace,token:c.token});if(r.roleSlot!==c.roleSlot)throw Error('role mismatch');return {roleSlot:r.roleSlot,stage:r.stage,attempt:r.attempt,integrityVerified:true};}
  catch{return {roleSlot:c.roleSlot,integrityVerified:false};}
 });
 console.log(JSON.stringify({workspace,results,verified:results.filter(x=>x.integrityVerified).length,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0}));
 if(results.some(x=>!x.integrityVerified))process.exitCode=1;
}catch{console.error('Academy inspection failed; no model called.');process.exitCode=1;}
