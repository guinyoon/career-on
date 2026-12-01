import test from 'node:test';
import assert from 'node:assert/strict';
import {v1FounderTechnicalView} from '../src/v1-founder-technical-view.mjs';

test('founder technical view exposes detailed operational decisions without credentials or release authority',()=>{
 const report={release:'V1',observedAt:123,security:{noGo:true,unresolved:['review_required']},operations:{openIssues:17},departments:[{department:'D',openTasks:8}],staff:[{id:'private-employee-id',token:'private-token',roleSlot:'D-R004',state:'candidate',recordedPassedStages:1,validatedPassedStages:0,invalidatedStages:[1],nextStage:1,nextAttempt:null,action:'independent_education_review',actualCompetenceVerified:false,executionAuthorized:false}],staffing:{tasks:[{taskId:'IN-002',roleSlot:'D-R004'}],missingRoles:[{roleSlot:'D-R004',taskCount:8}],reviewCapacity:{attemptsWithoutEligibleAssessor:8},executionAuthorized:false},modelPlan:{primary:'gpt',executionAuthorized:false},delivery:{projectCount:10,truncated:false,intakeReview:[{id:'IN-009',missing:['age eligibility'],submissionAuthorized:false}]},business:{state:'V2_DEFERRED'},serviceWorkers:1,modelCalled:false,externalAuthorized:false,productionAuthorized:false,executionAuthorized:false};
 const view=v1FounderTechnicalView(report);
 assert.deepEqual(view.staffing,report.staffing);assert.equal(view.serviceWorkers,1);
 assert.equal(view.staff[0].roleSlot,'D-R004');assert.equal('id' in view.staff[0],false);assert.equal('token' in view.staff[0],false);
 assert.deepEqual(view.modelPlan,report.modelPlan);
 assert.deepEqual(view.delivery,report.delivery);
 assert.equal(view.additionalSpendAuthorizedKrw,0);
 assert.equal(view.modelCalled,false);assert.equal(view.productionAuthorized,false);
 assert.equal('token' in view,false);assert.equal('principal' in view,false);
 assert.throws(()=>v1FounderTechnicalView({...report,modelCalled:true}),/verified read-only V1 report/);
 assert.throws(()=>v1FounderTechnicalView({...report,executionAuthorized:true}),/verified read-only V1 report/);
 assert.throws(()=>v1FounderTechnicalView({...report,delivery:null}),/incomplete founder report/);
});
