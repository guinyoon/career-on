import test from 'node:test';
import assert from 'node:assert/strict';
import {renderV1CompanyBrief} from '../src/v1-company-brief.mjs';

const report={
 release:'V1',observedAt:1795878600000,executionAuthorized:false,externalAuthorized:false,
 productionAuthorized:false,modelCalled:false,additionalSpendAuthorizedKrw:0,
 security:{unresolved:['tool_inventory','billing']},
 operations:{queued:0,running:0,openIssues:17,recentCycleObserved:true,accepted:0},
 staff:[{state:'candidate',recordedActiveEligible:false}],
 staffing:{missingRoles:[{roleSlot:'D-R004',taskCount:2}],reviewCapacity:{
  pendingEducationAttempts:8,activeAssessorIdentities:0,attemptsWithoutEligibleAssessor:8,
  activeGrantApproverIdentities:0,activeArtifactReviewerIdentities:0,activeFinalApproverIdentities:0
 }},
 delivery:{projectCount:1,intakeReview:[{
  id:'IN-001',candidateTitle:'합성 공모전',candidateDeadlineDay:'2026-12-01',
  candidateDeadlineKst:null,missing:['official_form','AI_policy'],reviewStatus:'PENDING_INDEPENDENT_REVIEW'
 }]},
 business:{state:'V2_DEFERRED',marketValidated:false}
};
const trend={status:'candidates_for_review',items:[{title:'축구 검색어',tags:['sports'],companyRelevance:'LOW',departmentHints:['trend'],approxTraffic:'500+',priorSnapshotCount:1}],summary:{items:1,repeatedItems:1,sourceCount:1},marketDemandValidated:false};
const opportunity={status:'candidates_created',created:1,ignoredLowRelevance:2,candidates:[{id:'OPP-123',title:'AI 검색',relevance:'MEDIUM',departments:['technology','business']}]};
const intake={
 day:'2026-11-29',ageBand:'under19',status:'completed',modelCalled:false,
 submissionAuthorized:false,additionalSpendAuthorizedKrw:0,productionAuthorized:false,
 items:[{projectId:'IN-001',title:'합성 공모전',status:'changed_bytes_review',captureId:'NOTICE-SYNTHETIC'}],
 summary:{collected:1,review:1,skipped:0}
};

test('daily brief distinguishes candidate dates, changed source bytes and human staffing blockers',()=>{
 const text=renderV1CompanyBrief({report,intake,trend,opportunity,day:'2026-11-29'});
 assert.match(text,/2026-11-29 KST/);
 assert.match(text,/시각 미확인/);
 assert.match(text,/PENDING_INDEPENDENT_REVIEW/);
 assert.match(text,/changed_bytes_review/);
 assert.match(text,/트렌드 레이더/);
 assert.match(text,/축구 검색어/);
 assert.match(text,/이전 스냅샷 반복/);
 assert.match(text,/사업 기회 후보/);
 assert.match(text,/OPP-123/);
 assert.match(text,/모든 후보는 HOLD/);
 assert.match(text,/공식 공고 판정/);
 assert.match(text,/활성 독립 평가자: 0/);
 assert.match(text,/D-R004/);
 assert.match(text,/시장 검증: 검증되지 않음/);
 assert.match(text,/모델 호출: 없음/);
 assert.match(text,/추가 지출 한도: 0 KRW/);
 assert.doesNotMatch(text,/https?:\/\//);
});

test('daily brief refuses a report that claims external authority or a different day',()=>{
 assert.throws(()=>renderV1CompanyBrief({report:{...report,externalAuthorized:true},intake,day:'2026-11-29'}));
 assert.throws(()=>renderV1CompanyBrief({report,intake,day:'29-11-2026'}));
});
