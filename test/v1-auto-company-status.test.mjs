import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {readV1AutoCompanyBrief,readV1AutoCompanyStatus} from '../src/v1-auto-company-status.mjs';

function fixture(){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-auto-status-'));
 writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1');
 const dir=join(root,'automation');mkdirSync(dir);
 const brief='# Daily brief\n';
 const digest=createHash('sha256').update(brief).digest('hex');
 writeFileSync(join(dir,'scheduler-state.json'),JSON.stringify({
  installedAt:'2026-11-29T00:00:00+09:00',taskName:'GUINYOON-V1-AutoCompany',enabled:true,
  intervalMinutes:5,trigger:'current_user_logon_and_daily_repetition',runOnlyWhileLoggedIn:true,
  acPowerRequired:true,wakeToRun:false,startWhenAvailable:false,dailyOfficialIntake:true,
  trendCaptureIntervalHours:6,opportunityResearchCandidateGeneration:true,dailyManagementBrief:true,
  scope:'isolated V1 staging / v1-rehearsal',modelCalled:false,externalModelExecutionAuthorized:false,
  externalSubmissionAuthorized:false,additionalSpendAuthorizedKrw:0
 }));
 writeFileSync(join(dir,'company-cycle.jsonl'),JSON.stringify({
  at:'2026-11-29T00:10:00+09:00',status:'completed',queued:0,openIssues:17,
  configuredWorkers:0,availableWorkers:0,academyAwaitingReview:8,intakeStatus:'completed',
  intake:{review:5},trendStatus:'candidates_for_review',trendCandidates:10,
  opportunityStatus:'no_relevant_candidates',opportunitiesCreated:0,
  briefPath:'automation/daily-brief-latest.md',briefDigest:digest,modelCalled:false,
  externalAuthorized:false,additionalSpendAuthorizedKrw:0,productionAuthorized:false
 })+'\n');
 writeFileSync(join(dir,'daily-brief-latest.md'),brief);
 return root;
}
test('automation status reports recent observed cycles without claiming live Task Scheduler state',t=>{
 const root=fixture();t.after(()=>rmSync(root,{recursive:true,force:true}));
 const status=readV1AutoCompanyStatus(root,{now:Date.parse('2026-11-29T00:12:00+09:00')});
 assert.equal(status.state,'ACTIVE_OBSERVED');assert.equal(status.enabledAtInstall,true);
 assert.equal(status.liveTaskStateVerified,false);assert.equal(status.wakeToRun,false);
 assert.equal(status.startWhenAvailable,false);assert.equal(status.acPowerRequired,true);
 assert.equal(status.intakeReviewCount,5);assert.equal(status.trendCandidates,10);
 assert.equal(status.opportunitiesCreated,0);assert.equal(status.briefMatchesLastCycle,true);
 assert.equal(readV1AutoCompanyBrief(root).available,true);
});
test('automation status flags stale cycle and rejects wrong staging scope',t=>{
 const root=fixture();t.after(()=>rmSync(root,{recursive:true,force:true}));
 const status=readV1AutoCompanyStatus(root,{now:Date.parse('2026-11-29T01:00:00+09:00')});
 assert.equal(status.state,'STALE_REVIEW_REQUIRED');
 assert.throws(()=>readV1AutoCompanyStatus(tmpdir()));
});
