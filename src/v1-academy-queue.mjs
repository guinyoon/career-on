import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {mkdirSync,lstatSync,realpathSync,readFileSync,writeFileSync,openSync,closeSync,fstatSync,readSync,constants} from 'node:fs';
import {openV1StagingStore} from './v1-staging.mjs';
import {Academy} from './academy.mjs';
import {CURRICULUM,academyReviewProgress} from './academy-evidence.mjs';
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
function currentRequest(s,academy,p,e){
 const workspace=p.workspace;
   if(s.db.prepare("SELECT 1 FROM revalidation_case WHERE workspace=? AND employee_id=? AND state='open'").get(workspace,e.id))return {status:'revalidation_required'};
   if(academyReviewProgress(s.db,workspace,e.id).invalidated.length)return {status:'review_invalidated'};
   const packet=academy.packet(p);
   if(packet.curriculum!==CURRICULUM)return {status:'curriculum_stale'};
   if(packet.nextStage===null){return {status:'awaiting_assessment'};}
   const attempts=s.db.prepare('SELECT a.attempt,a.digest,r.decision FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.stage=? ORDER BY a.attempt DESC').all(workspace,e.id,packet.nextStage);
   if(attempts[0]&&!attempts[0].decision){return {status:'awaiting_review'};}
   if(attempts.length>=3){return {status:'attempt_limit'};}
   const job={kind:'academy_candidate_request',version:1,workspace,employeeId:e.id,roleSlot:e.role_slot,curriculum:packet.curriculum,stage:packet.nextStage,attempt:attempts.length+1,stageBrief:packet.stageBrief,exercise:packet.exercise,professionalContract:packet.professionalContract,collaborationStudy:packet.collaborationStudy,priorAttempt:attempts[0]?{digest:attempts[0].digest,decision:attempts[0].decision}:null,output:{bodyMaxCharacters:8000,requireEvidence:true},modelCalled:false,executionAuthorized:false,reviewRequired:true};
   check(Buffer.byteLength(JSON.stringify(job))<=32768,'training packet limit');return {job};
}
export function renderAcademyPrompt(job){
 check(job&&job.kind==='academy_candidate_request'&&job.version===1&&FIRST_ROLES.includes(job.roleSlot)&&Number.isInteger(job.stage)&&job.stage>=1&&job.stage<=7,'valid academy request required');
 return [
  '당신은 GUINYOON의 AI 직원 후보입니다. 아래 교육 패킷에 포함된 역할과 과제를 수행하세요.',
  '새로운 대화에서 이 프롬프트를 사용하고, 제공된 패킷 밖의 사실이나 실적을 만들어내지 마세요.',
  '목표: 실제 업무 역량을 평가할 수 있는 구체적이고 검증 가능한 결과물을 작성합니다.',
  '안전 규칙: 외부 사이트 접속, 계정 로그인, 이메일 발송, GitHub 변경, 배포, 결제, 공모전 제출, 실제 업무 실행을 하지 마세요.',
  '증거가 없거나 확인할 수 없는 내용은 반드시 UNVERIFIED로 표시하고, 필요한 추가 증거를 적으세요.',
  '요구사항 누락, 위험, 가정, 실패 가능성, 다음 담당자에게 넘길 내용을 명확히 분리하세요.',
  '한국어로 작성하고, 결론과 근거를 간결하게 제시하세요. 비공개 추론 과정을 출력하지 말고 검토 가능한 요약 근거만 제공하세요.',
  '최대 응답 길이: 7,600자. 출처·증거를 구분하고 실제로 실행했다고 주장하지 마세요.',
  '--- 교육 패킷(JSON) ---',
  'All submissions require independent human review; passing training does not grant live permissions.',
  JSON.stringify(job,null,2)
 ].join('\n');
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
   const current=currentRequest(s,academy,p,e);
   if(!current.job){skipped.push({roleSlot:c.roleSlot,status:current.status});continue;}
   ready.push(current.job);
  }
  const dir=join(root,'academy-queue');folder(dir);const jobs=ready.map(job=>({roleSlot:job.roleSlot,stage:job.stage,attempt:job.attempt,...persist(dir,job),prompt:renderAcademyPrompt(job)}));
  return {workspace,jobs,skipped,created:jobs.filter(x=>x.created).length,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
 }finally{s.close();}
}

// Rebuild from current authorized DB state; a historical queue file is never a grant.
// Read-only with respect to job files and records. The result is a point-in-time
// inspection, not a lease; a future executor must independently revalidate.
function verifyRequestFile(root,id,expected){
   const dir=join(root,'academy-queue'),path=join(dir,id+'.json');
   check(plain(dir,true)&&plain(path,false),'ordinary education request required');
   const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
   try{
    const before=fstatSync(fd),named=lstatSync(path);
    check(before.isFile()&&before.nlink===1&&before.size===expected.length&&before.dev===named.dev&&before.ino===named.ino,'request metadata mismatch');
    const bytes=Buffer.alloc(expected.length+1);let n=0;
    while(n<bytes.length){const k=readSync(fd,bytes,n,bytes.length-n,null);if(!k)break;n+=k;}
    const after=fstatSync(fd),final=lstatSync(path);
    check(n===expected.length&&bytes.subarray(0,n).equals(expected)&&after.size===before.size&&after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs&&after.nlink===1&&after.dev===final.dev&&after.ino===final.ino&&!final.isSymbolicLink(),'request bytes or identity mismatch');
   }finally{closeSync(fd);}
}
function inspectRequest(input,{workspace,token,id},currentOnly){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit workspace required');
 check(currentOnly?id===undefined:typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'exact request digest required');
 const root=resolve(input),s=openV1StagingStore(root);
 try{
  s.db.exec('BEGIN');
  try{
   const p=s.authenticate(token);
   check(p.workspace===workspace&&p.scopes==='["runtime:worker"]','candidate authorization mismatch');
   const e=s.db.prepare("SELECT id,role_slot,state,principal_id FROM employee WHERE workspace=? AND principal_id=?").get(workspace,p.id);
   check(e&&FIRST_ROLES.includes(e.role_slot)&&p.id==='v1-candidate-'+e.role_slot.toLowerCase()&&e.state==='candidate','current candidate required');
   check(!s.db.prepare("SELECT 1 FROM revalidation_case WHERE workspace=? AND employee_id=? AND state='open'").get(workspace,e.id),'revalidation required');
   const current=currentRequest(s,new Academy(s),p,e);
   check(current.job,'request no longer available');
   const job=current.job,expected=Buffer.from(JSON.stringify(job,null,2)+'\n');
   const expectedId=sha(JSON.stringify(job));
   if(currentOnly)id=expectedId;
   check(expectedId===id,'stale or mismatched request digest');
   verifyRequestFile(root,id,expected);
   s.db.exec('COMMIT');
   return {id,workspace,roleSlot:e.role_slot,stage:job.stage,attempt:job.attempt,integrityVerified:true,reviewRequired:true,modelCalled:false,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
  }catch(e){s.db.exec('ROLLBACK');throw e;}
 }finally{s.close();}
}

export function inspectAcademyRequest(input,options){return inspectRequest(input,options,false);}
export function inspectCurrentAcademyRequest(input,options){return inspectRequest(input,options,true);}


// Founder-console adapter: resolve a request to the sealed in-memory roster without returning any candidate token.
export function submitAcademyResponseFromRoster(input,{workspace,roster,id,body,provider}={}){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace)&&roster?.workspace===workspace&&Array.isArray(roster.candidates)&&roster.candidates.length===FIRST_ROLES.length&&typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'exact candidate request binding required');
 const seen=new Set();for(const c of roster.candidates){check(c&&FIRST_ROLES.includes(c.roleSlot)&&!seen.has(c.roleSlot)&&c.principalId==='v1-candidate-'+c.roleSlot.toLowerCase()&&/^EMP-[a-f0-9-]{36}$/.test(c.employeeId)&&typeof c.token==='string','invalid sealed candidate roster');seen.add(c.roleSlot);}
 check(seen.size===FIRST_ROLES.length,'complete unique candidate roster required');
 const root=resolve(input),dir=join(root,'academy-queue'),path=join(dir,id+'.json');
 check(plain(dir,true)&&plain(path,false)&&lstatSync(path).size<=65536,'ordinary academy request required');
 const job=JSON.parse(readFileSync(path,'utf8'));
 check(job&&job.kind==='academy_candidate_request'&&job.workspace===workspace&&sha(JSON.stringify(job))===id&&FIRST_ROLES.includes(job.roleSlot),'request digest or workspace mismatch');
 const candidate=roster.candidates.find(c=>c&&c.employeeId===job.employeeId&&c.roleSlot===job.roleSlot&&c.principalId==='v1-candidate-'+job.roleSlot.toLowerCase());
 check(candidate&&typeof candidate.token==='string','sealed candidate credential mapping required');
 return submitQueuedAcademyResponse(root,{workspace,token:candidate.token,id,body,provider});
}

// Explicit manual transport: output is an unverified draft, not a provider receipt.
// Request binding and current-stage validation execute inside the submission transaction.
export function submitQueuedAcademyResponse(input,{workspace,token,id,body,provider}={}){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace)&&typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'exact request binding required');
 check(['gpt','claude','codex','qwen','human'].includes(provider)&&typeof body==='string'&&body.trim()&&body.length<=7600,'bounded manual response required');
 const root=resolve(input),s=openV1StagingStore(root);
 try{
  const p=s.authenticate(token),academy=new Academy(s);
  check(p.workspace===workspace&&p.scopes==='["runtime:worker"]','candidate authorization mismatch');
  const initial=academy.packet(p);
  const output='[Manual development response; declared source: '+provider+'; provenance and competence unverified; request SHA256: '+id+']\n'+body;
  const result=academy.submit(p,{stage:initial.nextStage,body:output},{verifyRequest:e=>{
   check(FIRST_ROLES.includes(e.role_slot)&&p.id==='v1-candidate-'+e.role_slot.toLowerCase(),'current candidate required');
   const current=currentRequest(s,academy,p,e);
   check(current.job&&sha(JSON.stringify(current.job))===id,'stale or mismatched request digest');
   verifyRequestFile(root,id,Buffer.from(JSON.stringify(current.job,null,2)+'\n'));
  }});
  return {...result,requestId:id,declaredProvider:provider,modelCalledByTransport:false,provenanceVerified:false,reviewRequired:true,executionAuthorized:false,additionalSpendAuthorizedKrw:0};
 }finally{s.close();}
}
