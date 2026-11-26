import test from 'node:test';
import assert from 'node:assert/strict';
import {intakeSnapshot,intakeCandidate,validateIntakeSnapshot} from '../src/v1-intake-candidates.mjs';
test('actual manual source review covers every initial contest and never authorizes work',()=>{
 const s=intakeSnapshot();assert.equal(s.entries.length,8);assert.equal(s.entries.flatMap(x=>x.projectIds).length,9);
 const seoul=intakeCandidate('IN-009','https://www.allforyoung.com/posts/90152');
 assert.equal(seoul.deadlineKst,'2026-11-29T23:59+09:00');assert.deepEqual(seoul.deferredOutputs,['prototype']);assert.equal(seoul.productionAuthorized,false);
 const finance=intakeCandidate('IN-005','https://linkareer.com/activity/361051');assert.deepEqual(finance.projectIds,['IN-003','IN-005']);assert.equal(finance.deadlineKst,null);
 assert.equal(intakeCandidate('IN-009','https://example.invalid/other'),null);
 const nitto=s.entries.find(e=>e.projectIds.includes('IN-008'));assert.equal(nitto.officialUrls.length,0);
 const bad=structuredClone(s);bad.entries.find(e=>e.projectIds.includes('IN-008')).deadlineKst='2026-11-30T18:00+09:00';assert.throws(()=>validateIntakeSnapshot(bad),/unverified exact deadline/);
 s.entries[0].notes='changed';assert.notEqual(intakeSnapshot().entries[0].notes,'changed');
});
