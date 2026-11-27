import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {mkdirSync,lstatSync,realpathSync,readFileSync,writeFileSync} from 'node:fs';
import {openV1StagingStore} from './v1-staging.mjs';
import {Academy} from './academy.mjs';
import {FIRST_ROLES} from './v1-candidate-enrollment.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function plain(p,dir){try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}}
function folder(p){try{mkdirSync(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}check(plain(p,true),'ordinary education queue required');}
function persist(dir,job){
 const body=JSON.stringify(job,null,2)+'\n',id=sha(JSON.stringify(job)),path=join(dir,id+'.json');
 // Exclusive create with no overwrite. Existing bytes must match exactly; a torn file needs reconciliation.
 try{writeFileSync(path,body,{flag:'wx',mode:0o600});return {id,created:true};}
 catch(e){if(e.code!=='EEXIST')throw e;check(plain(path,false)&&lstatSync(path).size<=65536&&readFileSync(path,'utf8')===body,'education queue reconciliation required');return {id,created:false};}
}
export function prepareAcademyQueue(input,{workspace,roster}){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit workspace required');
 check(roster?.workspace===workspace&&Array.isArray(roster.candidates)&&roster.candidates.length===FIRST_ROLES.length,'exact candidate roster required');
 const root=resolve(input),s=openV1StagingStore(root),academy=new Academy(s);
 try{
  const ready=[],skipped=[],seen=new Set();
  for(const c of roster.candidates){
   check(c&&FIRST_ROLES.includes(c.roleSlot)&&!seen.has(c.roleSlot)&&c.principalId==='v1-candidate-'+c.roleSlot.toLowerCase()&&/^EMP-[a-f0-9-]{36}$/.test(c.employeeId),'invalid candidate identity');
   seen.add(c.roleSlot);
   const p=s.authenticate(c.token);
   check(p.workspace===workspace&&p.id===c.principalId&&p.scopes==='["runtime:worker"]','candidate authorization mismatch');
   const e=s.db.prepare('SELECT id,role_slot,state,principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,c.employeeId);
   check(e&&e.role_slot===c.roleSlot&&e.principal_id===p.id,'candidate binding mismatch');
   if(e.state!=='candidate'){skipped.push({roleSlot:c.roleSlot,status:e.state});continue;}
   const packet=academy.packet(p);
   if(packet.nextStage===null){skipped.push({roleSlot:c.roleSlot,status:'awaiting_assessment'});continue;}
   const attempts=s.db.prepare('SELECT a.attempt,a.digest,r.decision FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.stage=? ORDER BY a.attempt DESC').all(workspace,e.id,packet.nextStage);
   if(attempts[0]&&!attempts[0].decision){skipped.push({roleSlot:c.roleSlot,status:'awaiting_review'});continue;}
   if(attempts.length>=3){skipped.push({roleSlot:c.roleSlot,status:'attempt_limit'});continue;}
   const job={kind:'academy_candidate_request',version:1,workspace,employeeId:e.id,roleSlot:e.role_slot,curriculum:packet.curriculum,stage:packet.nextStage,attempt:attempts.length+1,stageBrief:packet.stageBrief,exercise:packet.exercise,professionalContract:packet.professionalContract,collaborationStudy:packet.collaborationStudy,priorAttempt:attempts[0]?{digest:attempts[0].digest,decision:attempts[0].decision}:null,output:{bodyMaxCharacters:8000,requireEvidence:true},modelCalled:false,executionAuthorized:false,reviewRequired:true};
   check(Buffer.byteLength(JSON.stringify(job))<=32768,'training packet limit');ready.push(job);
  }
  const dir=join(root,'academy-queue');folder(dir);const jobs=ready.map(job=>({roleSlot:job.roleSlot,stage:job.stage,attempt:job.attempt,...persist(dir,job)}));
  return {workspace,jobs,skipped,created:jobs.filter(x=>x.created).length,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
 }finally{s.close();}
}
