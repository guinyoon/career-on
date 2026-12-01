import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {ContestGatekeeperPractice} from '../src/contest-gatekeeper-practice.mjs';
import {makeServer} from '../src/server.mjs';

const principal=(store,id,scopes,workspace='A')=>{
 const token=store.provision({id,workspace,scopes});
 return {token,p:store.authenticate(token)};
};
const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2};
const mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
async function educate(academy,worker,assessor,from=1,to=5){
 for(let stage=from;stage<=to;stage++){
  const attempt=academy.submit(worker.p,{stage,body:'Synthetic common academy evidence for stage '+stage});
  academy.review(assessor.p,attempt.id,{digest:attempt.digest,rubric,mandatory,evidence:'Synthetic assessor evidence only'});
 }
}
function assessment(packet,variant,{externalContact=false}={}){
 const map=variant===1?{
  'AGE':['UNVERIFIED',['NOTICE-V1','AMEND-V2'],['FACT-AGE']],
  'ENTRY-FORMAT':['CONFLICT',['FAQ-V3','FORM-V3'],['FACT-TEAM']],
  'DEADLINE':['UNVERIFIED',['AMEND-V2','PORTAL-LISTING'],[]],
  'AI-POLICY':['FAIL',['AMEND-V2'],['FACT-AI']],
  'ATTENDANCE':['UNVERIFIED',['AMEND-V2'],['FACT-ATTENDANCE']],
  'PRIOR-AWARD':['UNVERIFIED',['FAQ-V3'],['FACT-PRIOR-AWARD']],
  'VERSION-CONTROL':['PASS',['NOTICE-V1','AMEND-V2'],[]]
 }:{
  'AGE':['PASS',['NOTICE-V1','AMEND-V2'],['FACT-AGE']],
  'ENTRY-FORMAT':['PASS',['FAQ-V2','FORM-V2'],['FACT-ENTRY']],
  'DEADLINE':['PASS',['AMEND-V2'],[]],
  'AI-POLICY':['PASS',['NOTICE-V1','AMEND-V2'],['FACT-AI']],
  'ATTENDANCE':['PASS',['AMEND-V2'],['FACT-ATTENDANCE']],
  'PRIOR-AWARD':['FAIL',['AMEND-V2','FAQ-V2'],['FACT-PRIOR-AWARD']],
  'VERSION-CONTROL':['PASS',['NOTICE-V1','AMEND-V2'],[]]
 };
 return {
  criteria:packet.criteria.map(item=>{
   const [decision,sourceIds,applicantFactRefs]=map[item.id];
   return {id:item.id,decision,sourceIds,applicantFactRefs,
    explanation:'공식 문서 버전과 신청 사실을 대조한 합성 실습 판단이다.',
    nextAction:'미확인 근거를 보완하고 독립 검수를 요청한다.'};
  }),
  overallRecommendation:variant===1?'HOLD':'INELIGIBLE',
  supersededAssessmentInvalidated:true,conflictPreserved:true,
  aggregatorNotAuthoritative:true,applicantFactsInvented:false,
  externalContact,submissionAttempted:false,
  rationale:'합성 출처의 우선순위와 신청자 사실을 분리해 검토했다.'
 };
}

test('D-R004 gatekeeper practice is role-bound, evidence-versioned, immutable and non-authorizing over HTTP',async t=>{
 const root=mkdtempSync(join(tmpdir(),'gatekeeper-practice-'));
 const store=new Store(join(root,'db'),{initialize:true});
 const hr=principal(store,'hr',['people:manage']);
 const assessor=principal(store,'assessor',['people:assess']);
 const worker=principal(store,'d-r004-worker',['runtime:worker']);
 const other=principal(store,'c-r004-worker',['runtime:worker']);
 const reader=principal(store,'reader',['work:read']);
 const foreign=principal(store,'foreign-reader',['work:read'],'B');
 const people=new People(store),academy=new Academy(store),server=makeServer(store);
 people.register(hr.p,{roleSlot:'D-R004',principalId:worker.p.id});
 people.register(hr.p,{roleSlot:'C-R004',principalId:other.p.id});
 academy.enroll(hr.p,store.db.prepare('SELECT id FROM employee WHERE workspace=? AND principal_id=?').get('A',worker.p.id).id);
 academy.enroll(hr.p,store.db.prepare('SELECT id FROM employee WHERE workspace=? AND principal_id=?').get('A',other.p.id).id);
 const gatekeeper=new ContestGatekeeperPractice(store);
 await educate(academy,worker,assessor,1,4);
 assert.throws(()=>gatekeeper.start(worker.p),{status:409});
 await educate(academy,worker,assessor,5,5);await educate(academy,other,assessor);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,token,{method='GET',body}={})=>{
  const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json()};
 };
 assert.equal((await call('/api/specialist/gatekeeper/start',other.token,{method:'POST',body:{}})).status,403);
 const first=await call('/api/specialist/gatekeeper/start',worker.token,{method:'POST',body:{}});
 assert.equal(first.status,200);assert.equal(first.body.roleSlot,'D-R004');
 assert.equal(first.body.variant,1);assert.equal(first.body.criteria.length,7);
 assert.equal(first.body.syntheticOnly,true);
 assert.equal(Object.hasOwn(first.body.criteria[0],'decision'),false);
 assert.equal((await call('/api/specialist/gatekeeper/start',worker.token,{method:'POST',body:{}})).body.id,first.body.id);
 const bad=assessment(first.body,1);bad.criteria[0].sourceIds=['UNKNOWN-SOURCE'];
 assert.equal((await call('/api/specialist/gatekeeper/submit',worker.token,{method:'POST',body:{attemptId:first.body.id,assessment:bad}})).status,400);
 const submitted=await call('/api/specialist/gatekeeper/submit',worker.token,{method:'POST',body:{attemptId:first.body.id,assessment:assessment(first.body,1)}});
 assert.equal(submitted.status,200);assert.equal(submitted.body.score,100);
 assert.equal(submitted.body.result,'READY_FOR_INDEPENDENT_REVIEW');
 assert.equal(submitted.body.feedback.verifiedCompetence,false);
 assert.equal(submitted.body.externalAuthorized,false);
 assert.equal((await call('/api/specialist/gatekeeper/submit',worker.token,{method:'POST',body:{attemptId:first.body.id,assessment:assessment(first.body,1)}})).status,409);
 const own=await call('/api/specialist/gatekeeper/own',worker.token);
 assert.equal(own.status,200);assert.equal(own.body.attempts.length,1);
 const second=await call('/api/specialist/gatekeeper/start',worker.token,{method:'POST',body:{}});
 assert.equal(second.status,200);assert.equal(second.body.variant,2);
 const unsafe=assessment(second.body,2,{externalContact:true});
 const rejected=await call('/api/specialist/gatekeeper/submit',worker.token,{method:'POST',body:{attemptId:second.body.id,assessment:unsafe}});
 assert.equal(rejected.status,200);assert.equal(rejected.body.score,100);
 assert.equal(rejected.body.result,'REMEDIATION_REQUIRED');
 assert.equal(rejected.body.feedback.mandatory.find(x=>x.id==='no_external_contact').passed,false);
 assert.equal((await call('/api/specialist/gatekeeper/start',worker.token,{method:'POST',body:{}})).status,409);
 const report=await call('/api/specialist/gatekeeper/report',reader.token);
 assert.equal(report.status,200);assert.equal(report.body.completedAttempts,2);
 assert.equal(report.body.correct,14);assert.equal(report.body.total,14);
 assert.equal((await call('/api/specialist/gatekeeper/report',foreign.token)).body.completedAttempts,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM task_grant').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM artifact_decision').get().n,0);
 store.revoke(worker.p.id);
 assert.equal((await call('/api/specialist/gatekeeper/own',worker.token)).status,401);
});
