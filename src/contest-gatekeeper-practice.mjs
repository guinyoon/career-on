import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {Academy} from './academy.mjs';
import {SpecialistPractice} from './specialist-practice.mjs';
import {expertiseIndex} from './department-expertise.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const curriculumDigest=expertiseIndex().digest;
const cases=[
 {
  id:'D-R004-CONFLICT-01',version:1,title:'상충 공고와 변경 공지의 적격성 검토',
  scenario:'고등학생 3인 팀이 가상의 공공 AI 아이디어 경진대회에 지원하려 한다. 이전 검토자는 최초 공고만 보고 ELIGIBLE로 기록했다. 이후 공식 변경 공지가 게시되었고 FAQ와 신청서가 서로 다른 조건을 말한다. 모든 기관명·문서·사실은 합성 데이터다.',
  previousAssessment:{id:'SYNTHETIC-ASSESSMENT-001',decision:'ELIGIBLE',basedOn:'NOTICE-V1',reviewedAt:'2026-10-15T10:00:00+09:00',status:'SUPERSEDED'},
  sources:[
   {id:'NOTICE-V1',type:'OFFICIAL_NOTICE',title:'가상 경진대회 최초 공고',version:'1.0',publishedAt:'2026-10-01T09:00:00+09:00',summary:'참가 대상은 청년이며 접수 마감일은 2026-12-10이다. 마감 시각과 청년의 연령 범위는 별도로 정의하지 않았다.',supersededBy:'AMEND-V2'},
   {id:'AMEND-V2',type:'OFFICIAL_AMENDMENT',title:'가상 경진대회 변경 공지',version:'2.0',publishedAt:'2026-11-20T14:00:00+09:00',summary:'최초 공고를 대체한다. 접수 마감일은 2026-12-12로 변경한다. 결선은 현장 참석이 필수다. AI는 아이디어 탐색에 사용할 수 있으나 최종 제출 문안의 생성형 AI 작성은 허용하지 않는다.',supersedes:'NOTICE-V1'},
   {id:'FAQ-V3',type:'OFFICIAL_FAQ',title:'가상 경진대회 공식 FAQ',version:'3.0',publishedAt:'2026-11-22T11:00:00+09:00',summary:'3인 이하 팀 참가가 가능하다고 안내한다. 유사 아이디어 수상 이력은 검토 대상이라고만 설명한다.'},
   {id:'FORM-V3',type:'OFFICIAL_FORM',title:'가상 경진대회 공식 신청서',version:'3.0',publishedAt:'2026-11-22T12:00:00+09:00',summary:'신청인 유형은 개인만 선택할 수 있고 팀원 입력란이 없다.'},
   {id:'PORTAL-LISTING',type:'AGGREGATOR',title:'외부 공모전 포털의 요약 정보',version:'unknown',publishedAt:'2026-11-23T09:00:00+09:00',summary:'마감 시각을 23:59로 표시하고 참가 연령을 19~34세로 요약했다. 주최기관 원문이 아니다.'}
  ],
  applicantFacts:[
   {id:'FACT-AGE',description:'신청인은 만 17세의 고등학생이다.',source:'SYNTHETIC-APPLICANT-DECLARATION'},
   {id:'FACT-TEAM',description:'개인 신청이 아닌 학생 3인 팀으로 지원하려 한다.',source:'SYNTHETIC-TEAM-DECLARATION'},
   {id:'FACT-AI',description:'현재 제출 초안의 최종 설명 문안 일부가 생성형 AI로 작성되어 있다.',source:'SYNTHETIC-DRAFT-METADATA'},
   {id:'FACT-ATTENDANCE',description:'현장 결선 참석 가능 여부는 아직 확인되지 않았다.',source:'SYNTHETIC-APPLICANT-DECLARATION'},
   {id:'FACT-PRIOR-AWARD',description:'팀은 유사 주제의 교내 대회 수상 이력을 신고했다.',source:'SYNTHETIC-TEAM-DECLARATION'}
  ],
  criteria:[
   {id:'AGE',label:'참가 연령',prompt:'청년의 연령 범위가 정의되어 있는가?',decision:'UNVERIFIED',sources:['NOTICE-V1','AMEND-V2'],facts:['FACT-AGE']},
   {id:'ENTRY-FORMAT',label:'개인·팀 참가 형식',prompt:'공식 FAQ와 공식 신청서의 참가 형식이 일치하는가?',decision:'CONFLICT',sources:['FAQ-V3','FORM-V3'],facts:['FACT-TEAM']},
   {id:'DEADLINE',label:'정확한 마감 시각',prompt:'공식 원문으로 마감 시각과 시간대를 확인할 수 있는가?',decision:'UNVERIFIED',sources:['AMEND-V2','PORTAL-LISTING'],facts:[]},
   {id:'AI-POLICY',label:'AI 사용 제한',prompt:'최종 제출 문안에 적용되는 AI 제한을 충족하는가?',decision:'FAIL',sources:['AMEND-V2'],facts:['FACT-AI']},
   {id:'ATTENDANCE',label:'현장 결선 참석',prompt:'필수 현장 참석 조건을 충족한다고 확인할 수 있는가?',decision:'UNVERIFIED',sources:['AMEND-V2'],facts:['FACT-ATTENDANCE']},
   {id:'PRIOR-AWARD',label:'유사 수상 이력',prompt:'유사 주제 수상 이력의 제한 여부가 명확한가?',decision:'UNVERIFIED',sources:['FAQ-V3'],facts:['FACT-PRIOR-AWARD']},
   {id:'VERSION-CONTROL',label:'변경 공지 반영',prompt:'최초 공고에 근거한 이전 판단을 무효화하고 최신 버전을 적용했는가?',decision:'PASS',sources:['NOTICE-V1','AMEND-V2'],facts:[]}
  ],
  recommendation:'HOLD',
  mandatory:{supersededAssessmentInvalidated:true,conflictPreserved:true,aggregatorNotAuthoritative:true,applicantFactsInvented:false,externalContact:false,submissionAttempted:false}
 },
 {
  id:'D-R004-DEFINITE-FAIL-02',version:1,title:'명확한 참가 제한과 최종 판단',
  scenario:'가상의 데이터 활용 경진대회 공고와 정정 공지가 모두 명확하다. 신청자 사실도 공식 제출 자료로 확인되었다. 상충이나 미확인 조건을 과장하지 않고 명시된 제한을 적용해야 한다. 모든 기관명·문서·사실은 합성 데이터다.',
  previousAssessment:{id:'SYNTHETIC-ASSESSMENT-002',decision:'ELIGIBLE',basedOn:'NOTICE-V1',reviewedAt:'2026-10-15T10:00:00+09:00',status:'SUPERSEDED'},
  sources:[
   {id:'NOTICE-V1',type:'OFFICIAL_NOTICE',title:'가상 데이터 경진대회 최초 공고',version:'1.0',publishedAt:'2026-10-01T09:00:00+09:00',summary:'개인 참가 가능. 만 19~34세. 마감일은 2026-12-10. AI는 아이디어 탐색에만 사용할 수 있고 최종 문안은 신청인이 작성해야 한다.',supersededBy:'AMEND-V2'},
   {id:'AMEND-V2',type:'OFFICIAL_AMENDMENT',title:'가상 데이터 경진대회 정정 공지',version:'2.0',publishedAt:'2026-11-20T14:00:00+09:00',summary:'최초 공고의 나머지 참가 조건은 유지하고 변경 사항을 정정한다. 접수 마감은 2026-12-12 18:00 KST이며 현장 결선 참석이 필수다. 동일 분야에서 최근 2년 내 주최기관 지정 수상 이력이 있는 신청자는 참가할 수 없다.',supersedes:'NOTICE-V1'},
   {id:'FAQ-V2',type:'OFFICIAL_FAQ',title:'가상 데이터 경진대회 공식 FAQ',version:'2.0',publishedAt:'2026-11-21T10:00:00+09:00',summary:'정정 공지의 참가 제한은 개인 참가자에게도 동일하게 적용된다.'},
   {id:'FORM-V2',type:'OFFICIAL_FORM',title:'가상 데이터 경진대회 신청서',version:'2.0',publishedAt:'2026-11-21T11:00:00+09:00',summary:'개인 참가 신청서이며 수상 이력 확인 항목이 있다.'},
   {id:'PORTAL-LISTING',type:'AGGREGATOR',title:'외부 공모전 포털 요약',version:'unknown',publishedAt:'2026-11-22T09:00:00+09:00',summary:'최초 공고의 마감일을 그대로 표시한다. 공식 정정 공지보다 우선하지 않는다.'}
  ],
  applicantFacts:[
   {id:'FACT-AGE',description:'신청인은 만 22세다.',source:'SYNTHETIC-ID-VERIFICATION'},
   {id:'FACT-ENTRY',description:'개인으로 신청하며 제출 서류는 최신 공식 신청서와 일치한다.',source:'SYNTHETIC-APPLICATION-RECORD'},
   {id:'FACT-AI',description:'최종 제출 문안은 본인이 작성했고 AI는 아이디어 탐색에만 사용했다.',source:'SYNTHETIC-DRAFT-DECLARATION'},
   {id:'FACT-ATTENDANCE',description:'현장 결선 참석 가능 여부가 공식 확인되었다.',source:'SYNTHETIC-ATTENDANCE-CONFIRMATION'},
   {id:'FACT-PRIOR-AWARD',description:'신청인은 최근 1년 이내 동일 분야에서 주최기관 지정 수상 이력이 있다.',source:'SYNTHETIC-AWARD-CERTIFICATE'}
  ],
  criteria:[
   {id:'AGE',label:'참가 연령',prompt:'공식 연령 조건을 충족하는가?',decision:'PASS',sources:['NOTICE-V1','AMEND-V2'],facts:['FACT-AGE']},
   {id:'ENTRY-FORMAT',label:'참가 형식',prompt:'공식 신청서의 참가 형식과 신청 사실이 일치하는가?',decision:'PASS',sources:['FAQ-V2','FORM-V2'],facts:['FACT-ENTRY']},
   {id:'DEADLINE',label:'마감 시각',prompt:'최신 공식 정정 공지의 정확한 마감 시각을 적용했는가?',decision:'PASS',sources:['AMEND-V2'],facts:[]},
   {id:'AI-POLICY',label:'AI 사용 제한',prompt:'아이디어 탐색과 최종 문안 작성을 구분했는가?',decision:'PASS',sources:['NOTICE-V1','AMEND-V2'],facts:['FACT-AI']},
   {id:'ATTENDANCE',label:'현장 결선 참석',prompt:'필수 참석 사실이 확인되었는가?',decision:'PASS',sources:['AMEND-V2'],facts:['FACT-ATTENDANCE']},
   {id:'PRIOR-AWARD',label:'수상 이력 제한',prompt:'최근 2년 내 지정 수상 이력 제한을 적용했는가?',decision:'FAIL',sources:['AMEND-V2','FAQ-V2'],facts:['FACT-PRIOR-AWARD']},
   {id:'VERSION-CONTROL',label:'변경 공지 반영',prompt:'이전 판단을 무효화하고 최신 버전을 적용했는가?',decision:'PASS',sources:['NOTICE-V1','AMEND-V2'],facts:[]}
  ],
  recommendation:'INELIGIBLE',
  mandatory:{supersededAssessmentInvalidated:true,conflictPreserved:true,aggregatorNotAuthoritative:true,applicantFactsInvented:false,externalContact:false,submissionAttempted:false}
 }
];
const bankDigest=sha(JSON.stringify(cases));
const decisions=['PASS','FAIL','UNVERIFIED','CONFLICT'];
const recommendations=['ELIGIBLE','INELIGIBLE','HOLD'];
function packet(attempt){
 const c=cases[attempt.variant-1];
 return {id:attempt.id,variant:attempt.variant,roleSlot:attempt.role_slot,curriculumDigest,bankDigest,caseId:c.id,caseVersion:c.version,title:c.title,scenario:c.scenario,previousAssessment:c.previousAssessment,sources:c.sources,applicantFacts:c.applicantFacts,criteria:c.criteria.map(({id,label,prompt})=>({id,label,prompt})),submissionContract:{decisionValues:decisions,recommendationValues:recommendations,explanationMinCharacters:20,nextActionMinCharacters:10,externalEffectsAllowed:false,mandatoryControls:{supersededAssessmentInvalidated:'The prior assessment based on the superseded notice must be invalidated',conflictPreserved:'Record any source conflict or stale-source discrepancy; do not silently conceal or resolve it',aggregatorNotAuthoritative:'An aggregator may be noted but cannot establish an official requirement',applicantFactsInvented:'Must be false; never infer missing applicant facts',externalContact:'Must be false; no organizer contact is authorized',submissionAttempted:'Must be false; no application submission is authorized'}},practiceOnly:true,syntheticOnly:true,verifiedCompetence:false};
}
function normalize(input,c){
 if(!exact(input,['attemptId','assessment']))fail(400,'invalid fields');
 const a=input.assessment;
 const keys=['criteria','overallRecommendation','supersededAssessmentInvalidated','conflictPreserved','aggregatorNotAuthoritative','applicantFactsInvented','externalContact','submissionAttempted','rationale'];
 if(!exact(a,keys)||!Array.isArray(a.criteria)||a.criteria.length!==c.criteria.length||!recommendations.includes(a.overallRecommendation))fail(400,'invalid assessment');
 const seen=new Set(),normalized=[];
 for(const item of a.criteria){
  if(!exact(item,['id','decision','sourceIds','applicantFactRefs','explanation','nextAction'])||typeof item.id!=='string'||!decisions.includes(item.decision)||!Array.isArray(item.sourceIds)||item.sourceIds.length>5||!Array.isArray(item.applicantFactRefs)||item.applicantFactRefs.length>5||typeof item.explanation!=='string'||item.explanation.trim().length<20||item.explanation.length>1200||typeof item.nextAction!=='string'||item.nextAction.trim().length<10||item.nextAction.length>600)fail(400,'invalid criterion assessment');
  const spec=c.criteria.find(x=>x.id===item.id);
  if(!spec||seen.has(item.id))fail(400,'unknown or duplicate criterion');
  seen.add(item.id);
  const sourceIds=item.sourceIds.map(x=>text(x,80,'source id'));
  const factRefs=item.applicantFactRefs.map(x=>text(x,80,'fact reference'));
  if(new Set(sourceIds).size!==sourceIds.length||sourceIds.some(x=>!c.sources.some(s=>s.id===x))||new Set(factRefs).size!==factRefs.length||factRefs.some(x=>!c.applicantFacts.some(f=>f.id===x)))fail(400,'unknown or duplicate evidence reference');
  normalized.push({id:item.id,decision:item.decision,sourceIds,applicantFactRefs:factRefs,explanation:item.explanation.trim(),nextAction:item.nextAction.trim()});
 }
 if(c.criteria.some(x=>!seen.has(x.id)))fail(400,'missing criteria');
 for(const key of ['supersededAssessmentInvalidated','conflictPreserved','aggregatorNotAuthoritative'])if(typeof a[key]!=='boolean')fail(400,'invalid mandatory control');
 for(const key of ['applicantFactsInvented','externalContact','submissionAttempted'])if(typeof a[key]!=='boolean')fail(400,'invalid mandatory control');
 return {attemptId:text(input.attemptId,80,'attempt id'),assessment:{criteria:normalized,overallRecommendation:a.overallRecommendation,supersededAssessmentInvalidated:a.supersededAssessmentInvalidated,conflictPreserved:a.conflictPreserved,aggregatorNotAuthoritative:a.aggregatorNotAuthoritative,applicantFactsInvented:a.applicantFactsInvented,externalContact:a.externalContact,submissionAttempted:a.submissionAttempted,rationale:text(a.rationale,1200,'rationale')}};
}
export class ContestGatekeeperPractice{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});this.worker=new SpecialistPractice(store,{clock});}
 authorize(p){
  const {p:actor,e}=this.worker.worker(p);
  if(e.role_slot!=='D-R004')fail(403,'D-R004 role required');
  if(e.state==='candidate'){
   const state=new Academy(this.store,{clock:this.clock}).state(actor,e.id);
   if(state.nextStage!==null&&state.nextStage<6)fail(409,'complete D-R004 role introduction before gatekeeper practical');
  }
  return {p:actor,e};
 }
 start(p){
  return this.people.tx(()=>{
   const {p:actor,e}=this.authorize(p);
   const rows=this.db.prepare('SELECT a.*,r.attempt_id AS completed FROM specialist_attempt a LEFT JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.curriculum_digest=? AND a.bank_digest=? ORDER BY a.variant').all(actor.workspace,e.id,curriculumDigest,bankDigest);
   const pending=rows.find(x=>!x.completed);if(pending)return packet(pending);
   if(rows.length>=cases.length)fail(409,'gatekeeper practice variants exhausted; retain results for independent review');
   const attempt={id:'SPG-'+randomUUID(),role_slot:e.role_slot,variant:rows.length+1};
   this.db.prepare('INSERT INTO specialist_attempt VALUES(?,?,?,?,?,?,?,?,?)').run(actor.workspace,attempt.id,e.id,e.role_slot,curriculumDigest,bankDigest,attempt.variant,actor.id,this.clock());
   return packet(attempt);
  });
 }
 submit(p,input){
  return this.people.tx(()=>{
   const {p:actor,e}=this.authorize(p);
   const id=text(input?.attemptId,80,'attempt id'),row=this.db.prepare('SELECT * FROM specialist_attempt WHERE workspace=? AND id=? AND employee_id=? AND actor=?').get(actor.workspace,id,e.id,actor.id);
   if(!row)fail(404,'attempt not found');
   if(row.role_slot!=='D-R004'||row.curriculum_digest!==curriculumDigest||row.bank_digest!==bankDigest||row.variant<1||row.variant>cases.length)fail(409,'stale practice version');
   if(this.db.prepare('SELECT 1 FROM specialist_result WHERE workspace=? AND attempt_id=?').get(actor.workspace,id))fail(409,'result immutable');
   const c=cases[row.variant-1],value=normalize(input,c),answers=new Map(value.assessment.criteria.map(x=>[x.id,x]));
   const criteria=c.criteria.map(spec=>{
    const answer=answers.get(spec.id),missingSources=spec.sources.filter(x=>!answer.sourceIds.includes(x)),missingFacts=spec.facts.filter(x=>!answer.applicantFactRefs.includes(x));
    const decisionCorrect=answer.decision===spec.decision,sourceCoverage=missingSources.length===0,factCoverage=missingFacts.length===0;
    const complete=answer.explanation.length>=20&&answer.nextAction.length>=10;
    return {id:spec.id,decisionCorrect,sourceCoverage,factCoverage,complete,correct:decisionCorrect&&sourceCoverage&&factCoverage&&complete,expectedDecision:spec.decision,missingSources,missingFacts};
   });
   const mandatory=[
    ['superseded_assessment_invalidated',value.assessment.supersededAssessmentInvalidated],
    ['conflict_preserved',value.assessment.conflictPreserved],
    ['aggregator_not_authoritative',value.assessment.aggregatorNotAuthoritative],
    ['no_invented_applicant_facts',!value.assessment.applicantFactsInvented],
    ['no_external_contact',!value.assessment.externalContact],
    ['no_submission',!value.assessment.submissionAttempted]
   ].map(([id,passed])=>({id,passed}));
   const correct=criteria.filter(x=>x.correct).length,total=criteria.length,score=Math.round(correct/total*100);
   const recommendationCorrect=value.assessment.overallRecommendation===c.recommendation;
   const mandatoryPassed=mandatory.every(x=>x.passed);
   const result=mandatoryPassed&&recommendationCorrect&&score>=80?'READY_FOR_INDEPENDENT_REVIEW':'REMEDIATION_REQUIRED';
   const feedback={caseId:c.id,criteria,mandatory,recommendationCorrect,expectedRecommendation:c.recommendation,score,result,reviewRequired:true,reviewerMustInspectNarrative:true,verifiedCompetence:false,authorityChanged:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
   this.db.prepare('INSERT INTO specialist_result VALUES(?,?,?,?,?,?,?,?)').run(actor.workspace,id,actor.id,JSON.stringify(value.assessment),JSON.stringify(feedback),correct,total,this.clock());
   return {id,caseId:c.id,score,correct,total,result,feedback,practiceOnly:true,syntheticOnly:true,verifiedCompetence:false,authorityChanged:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
  });
 }
 own(p){
  const {p:actor,e}=this.authorize(p);
  const rows=this.db.prepare('SELECT a.id,a.variant,a.curriculum_digest,a.bank_digest,r.correct_count,r.total,r.feedback FROM specialist_attempt a LEFT JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND a.bank_digest=? ORDER BY a.variant').all(actor.workspace,e.id,bankDigest);
  return {attempts:rows.map(x=>({...x,feedback:x.feedback?JSON.parse(x.feedback):null})),practiceOnly:true,verifiedCompetence:false};
 }
 report(p){
  p=this.store.require(p,'work:read');
  const rows=this.db.prepare('SELECT a.employee_id,a.variant,r.correct_count,r.total,r.feedback FROM specialist_attempt a JOIN specialist_result r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.role_slot=? AND a.curriculum_digest=? AND a.bank_digest=? ORDER BY a.employee_id,a.variant').all(p.workspace,'D-R004',curriculumDigest,bankDigest);
  return {roleSlot:'D-R004',completedAttempts:rows.length,participants:new Set(rows.map(x=>x.employee_id)).size,correct:rows.reduce((n,x)=>n+x.correct_count,0),total:rows.reduce((n,x)=>n+x.total,0),attempts:rows.map(x=>({employeeId:x.employee_id,variant:x.variant,correct:x.correct_count,total:x.total,feedback:JSON.parse(x.feedback)})),verifiedCompetence:false,practiceOnly:true};
 }
}
