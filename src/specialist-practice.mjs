import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {Academy} from './academy.mjs';
import {academyGate} from './academy-evidence.mjs';
import {departmentExpertise,expertiseIndex} from './department-expertise.mjs';
const bank=JSON.parse(readFileSync(new URL('./specialist-practice.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const sha=s=>createHash('sha256').update(s).digest('hex');
const bankDigest=sha(JSON.stringify(bank)),curriculumDigest=expertiseIndex().digest;
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const depts=expertiseIndex().departments.map(d=>d.department);
if(Object.keys(bank).sort().join(',')!==[...depts].sort().join(','))throw Error('incomplete practice bank');
for(const d of depts){const units=new Set(departmentExpertise(d).units.map(u=>u.id));if(bank[d].length!==4||bank[d].some((x,i)=>x.id!==d+'-Q'+(i+1)||!units.has(x.unit)||!x.scenario||x.choices.length!==3||new Set(x.choices).size!==3||x.choices.some(c=>typeof c!=='string'||!c)||!Number.isInteger(x.correct)||x.correct<0||x.correct>2))throw Error('invalid practice bank');}
function questions(a){
 return bank[a.role_slot[0]].slice((a.variant-1)*2,a.variant*2).map(x=>{
  const order=[0,1,2].sort((i,j)=>sha(a.id+x.id+i).localeCompare(sha(a.id+x.id+j)));
  return {id:x.id,scenario:x.scenario,unit:x.unit,choices:order.map(i=>x.choices[i]),correct:order.indexOf(x.correct)};
 });
}
function packet(a){return {id:a.id,variant:a.variant,roleSlot:a.role_slot,curriculumDigest,bankDigest,questions:questions(a).map(({correct,...x})=>x),practiceOnly:true,verifiedCompetence:false};}
export class SpecialistPractice{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 worker(p){
  p=this.store.require(p,'runtime:worker');
  if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated worker required');
  const e=this.db.prepare("SELECT * FROM employee WHERE workspace=? AND principal_id=? AND state IN ('candidate','active')").get(p.workspace,p.id);
  if(!e)fail(403,'eligible employee required');
  if(e.state==='candidate'){const s=new Academy(this.store,{clock:this.clock}).state(p,e.id);if(s.nextStage!==null&&s.nextStage<5)fail(409,'complete common education first');}
  else if(!academyGate(this.db,p.workspace,e.id))fail(409,'current common education required');
  return {p,e};
 }
 start(p){
  return this.people.tx(()=>{
   const {p:actor,e}=this.worker(p);
   const attempts=this.db.prepare('SELECT a.*,r.attempt_id AS completed FROM specialist_attempt a LEFT JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.curriculum_digest=? AND a.bank_digest=? ORDER BY a.variant').all(actor.workspace,e.id,curriculumDigest,bankDigest);
   const pending=attempts.find(a=>!a.completed);
   if(pending)return packet(pending);
   if(attempts.length>=2)fail(409,'practice variants exhausted; retain results for improvement review');
   const a={id:'SP-'+randomUUID(),role_slot:e.role_slot,variant:attempts.length+1};
   this.db.prepare('INSERT INTO specialist_attempt VALUES(?,?,?,?,?,?,?,?,?)').run(actor.workspace,a.id,e.id,e.role_slot,curriculumDigest,bankDigest,a.variant,actor.id,this.clock());
   return packet(a);
  });
 }
 submit(p,input){
  if(!exact(input,['attemptId','answers'])||!Array.isArray(input.answers)||input.answers.length!==2||input.answers.some(x=>!exact(x,['id','choice'])||typeof x.id!=='string'||!Number.isInteger(x.choice)||x.choice<0||x.choice>2)||new Set(input.answers.map(x=>x.id)).size!==2)fail(400,'two unique valid answers required');
  return this.people.tx(()=>{
   const {p:actor,e}=this.worker(p),id=text(input.attemptId,80,'attempt id');
   const a=this.db.prepare('SELECT * FROM specialist_attempt WHERE workspace=? AND id=? AND employee_id=? AND actor=?').get(actor.workspace,id,e.id,actor.id);
   if(!a)fail(404,'attempt not found');
   if(a.role_slot!==e.role_slot||a.curriculum_digest!==curriculumDigest||a.bank_digest!==bankDigest)fail(409,'stale practice version');
   if(this.db.prepare('SELECT 1 FROM specialist_result WHERE workspace=? AND attempt_id=?').get(actor.workspace,id))fail(409,'result immutable');
   const qs=questions(a),answers=new Map(input.answers.map(x=>[x.id,x.choice]));
   if(qs.some(x=>!answers.has(x.id)))fail(400,'question mismatch');
   const feedback=qs.map(x=>({id:x.id,unit:x.unit,correct:answers.get(x.id)===x.correct,expectedDecision:x.choices[x.correct]}));
   const correct=feedback.filter(x=>x.correct).length;
   this.db.prepare('INSERT INTO specialist_result VALUES(?,?,?,?,?,?,?,?)').run(actor.workspace,id,actor.id,JSON.stringify(input.answers),JSON.stringify(feedback),correct,qs.length,this.clock());
   return {id,correct,total:qs.length,feedback,revisitUnits:[...new Set(feedback.filter(x=>!x.correct).map(x=>x.unit))],practiceOnly:true,verifiedCompetence:false,authorityChanged:false};
  });
 }
 own(p){const {p:actor,e}=this.worker(p);return {attempts:this.db.prepare('SELECT a.id,a.variant,a.curriculum_digest,a.bank_digest,r.correct_count,r.total,r.feedback FROM specialist_attempt a LEFT JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? ORDER BY a.issued_at,a.id LIMIT 100').all(actor.workspace,e.id).map(x=>({...x,feedback:x.feedback?JSON.parse(x.feedback):null})),practiceOnly:true,verifiedCompetence:false};}
 report(p){
  p=this.store.require(p,'work:read');
  const rows=this.db.prepare('SELECT a.employee_id,a.role_slot,a.variant,r.correct_count,r.total,r.feedback FROM specialist_attempt a JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.curriculum_digest=? AND a.bank_digest=? ORDER BY a.employee_id,a.variant').all(p.workspace,curriculumDigest,bankDigest);
  const departments=depts.map(d=>{const items=rows.filter(x=>x.role_slot[0]===d),misses={};for(const x of items)for(const f of JSON.parse(x.feedback))if(!f.correct)misses[f.unit]=(misses[f.unit]??0)+1;return {department:d,completedAttempts:items.length,participants:new Set(items.map(x=>x.employee_id)).size,correct:items.reduce((n,x)=>n+x.correct_count,0),total:items.reduce((n,x)=>n+x.total,0),revisitUnits:misses};});
  return {curriculumDigest,bankDigest,questionCount:56,departments,completedAttempts:rows.length,verifiedCompetence:false,improvementVerified:null,practiceOnly:true};
 }
}
