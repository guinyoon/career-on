import {openV1StagingStore} from '../src/v1-staging.mjs';
import {Academy} from '../src/academy.mjs';
import {roleSlot} from '../src/roster.mjs';
import {FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
import {DEVELOPMENT_TRAINING_DRAFTS} from './v1-development-training-drafts.mjs';
const check=(x,m)=>{if(!x)throw Error(m);};
try{
 const [root,workspace,apply,...extra]=process.argv.slice(2);
 if(!root||!workspace||apply!=='--apply-development'||extra.length)throw Error('explicit staging, workspace and --apply-development required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>32768)throw Error('roster limit');}
 const roster=JSON.parse(raw);raw='';
 check(roster.workspace===workspace&&Array.isArray(roster.candidates)&&roster.candidates.length===FIRST_ROLES.length,'exact candidate roster required');
 check(Object.keys(DEVELOPMENT_TRAINING_DRAFTS).sort().join(',')===[...FIRST_ROLES].sort().join(','),'exact training role set required');
 const seen=new Set(),prepared=[];
 const s=openV1StagingStore(root);
 let results=[];
 try{
  const academy=new Academy(s);
  for(const c of roster.candidates){
   check(c&&FIRST_ROLES.includes(c.roleSlot)&&!seen.has(c.roleSlot)&&c.principalId==='v1-candidate-'+c.roleSlot.toLowerCase(),'candidate identity required');seen.add(c.roleSlot);
   const p=s.authenticate(c.token);c.token='';const scopes=JSON.parse(p.scopes);const e=s.db.prepare('SELECT id,role_slot,state,principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,c.employeeId);
   check(p.workspace===workspace&&p.id===c.principalId&&scopes.length===1&&scopes[0]==='runtime:worker'&&e&&e.role_slot===c.roleSlot&&e.principal_id===p.id,'candidate scope mismatch');
   check(e.state==='candidate','candidate not eligible');
   const packet=academy.packet(p);
   const priorAttempts=s.db.prepare('SELECT count(*) AS n FROM academy_attempt WHERE workspace=? AND employee_id=?').get(workspace,e.id).n;
   check(priorAttempts===0&&packet.nextStage===1&&packet.curriculum==='v3.1-pilot-1'&&packet.passed.length===0,'candidate already has training progress');
   const draft=DEVELOPMENT_TRAINING_DRAFTS[c.roleSlot];
   check(Buffer.byteLength(draft)<=8000&&draft.includes('GPT-6.2')&&draft.includes('\uB3C5\uB9BD \uAC80\uC218 \uB300\uAE30'),'development draft marker missing');
   prepared.push({roleSlot:c.roleSlot,role:roleSlot(c.roleSlot).role,employeeId:e.id,principal:p,draft});
  }
  check(prepared.length===FIRST_ROLES.length,'all candidates required');
  const submissions=academy.submitBatch(prepared.map(x=>({principal:x.principal,input:{stage:1,body:x.draft}})));
  results=prepared.map((x,i)=>({roleSlot:x.roleSlot,role:x.role,employeeId:x.employeeId,stage:submissions[i].stage,attemptId:submissions[i].id,digest:submissions[i].digest,reviewRequired:true,qualificationGranted:false,executionAuthorized:false,generator:'GPT-6.2 conversation training draft'}));

 }finally{s.close();}
 check(results.length===FIRST_ROLES.length,'all candidates required');
 console.log(JSON.stringify({workspace,submitted:results.length,results,modelCalledByLocalEngine:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0,qualificationGranted:false}));
}catch{console.error('Development training submission blocked; no candidate was activated.');process.exitCode=1;}
