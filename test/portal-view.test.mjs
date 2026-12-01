import test from 'node:test';
import assert from 'node:assert/strict';
import {renderRuntime} from '../web/portal-view.mjs';
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.className='';this.open=false;this._text='';}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=[...nodes];this._text='';}
}
const doc={createElement:tag=>new Element(tag)};
const fixture={
 security:{noGo:true,unresolved:['relay_filesystem_isolation_unverified'],independentReviewRequired:true},
 operations:{lastCycleAt:1795780713403,recentCycleObserved:false,queued:0,running:0,accepted:0,openIssues:17},
 departments:[{department:'D',slots:14,registered:1,recordedActiveEligible:0,openTasks:9,openIssues:8}],
 staff:[{roleSlot:'D-R004',state:'candidate',recordedPassedStages:1,validatedPassedStages:0,invalidatedStages:[1],nextStage:1,nextAttempt:null,action:'independent_education_review',actualCompetenceVerified:false,executionAuthorized:false}],
 staffing:{missingRoles:[{roleSlot:'D-R004',department:'D',role:'?? ??? ??',taskCount:8,projectIds:['IN-002','IN-009']}],reviewCapacity:{pendingEducationAttempts:8,activeAssessorIdentities:0,attemptsWithoutEligibleAssessor:8,activeGrantApproverIdentities:0,activeArtifactReviewerIdentities:0,activeFinalApproverIdentities:0,actualIndependenceVerified:false},tasks:[{taskId:'INTAKE-IN-009-VERIFY',roleSlot:'D-R004',action:'recruit_exact_role',currentGrant:false}]},
 modelPlan:{primary:'gpt',development:'codex',offlineAuxiliary:'qwen',providers:[{provider:'codex',status:'no_go'}],accountConnectionAuthorized:false,automaticFallback:false,paidFallback:false,additionalSpendKrw:0,executionAuthorized:false},
 delivery:{projectCount:10,truncated:false,intakeReview:[{id:'IN-009',candidateTitle:'???? ????',candidateDeadlineKst:'2026-11-29T23:59+09:00',daysUntilCandidateDay:1,reviewStatus:'PENDING_INDEPENDENT_REVIEW',missing:['age_eligibility','application_ai_policy'],officialUrls:['https://prompt2026.sto.or.kr/'],eligibilityVerified:false,deadlineApproved:false,submissionAuthorized:false}]},
 business:{state:'V2_DEFERRED',recordedSignals:0,recordedHypotheses:0,recordedIntakes:0,marketValidated:false},
 modelCalled:false,externalAuthorized:false,productionAuthorized:false,additionalSpendAuthorizedKrw:0
};
test('founder runtime view exposes actionable operational evidence in structured, text-only elements',()=>{
 const root=new Element('div');renderRuntime(doc,root,fixture);
 const text=root.textContent;
 for(const v of ['출시 전 검증 중','파일 접근 격리 검증 필요','독립 교육 평가 대기','D-R004','?? ??? ??','IN-009','2026-11-29T23:59+09:00','age_eligibility','PENDING_INDEPENDENT_REVIEW','V2_DEFERRED','추가 지출 승인','0원','개발자용 원본 진단 데이터 보기','relay_filesystem_isolation_unverified'])assert.ok(text.includes(v),'missing '+v);
 assert.ok(root.children.some(x=>x.tagName==='details'));
 assert.equal(root.textContent.includes('undefined'),false);
});
test('untrusted contest title is rendered as text, never interpreted as markup',()=>{
 const root=new Element('div');const unsafe={...fixture,delivery:{...fixture.delivery,intakeReview:[{...fixture.delivery.intakeReview[0],candidateTitle:'<img src=x onerror=alert(1)>'}]}};
 renderRuntime(doc,root,unsafe);
 const nodes=[];const walk=n=>{nodes.push(n);for(const c of n.children)walk(c);};walk(root);
 assert.equal(nodes.some(n=>n.tagName==='img'),false);
 assert.ok(root.textContent.includes('<img src=x onerror=alert(1)>'));
});
