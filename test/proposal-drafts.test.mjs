import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';
import {validateContract} from '../src/contract-validate.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {draftOpportunityProposals} from '../src/proposal-drafts.mjs';

function fixture(name) {
  return JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/' + name + '.json', import.meta.url), 'utf8'));
}

const scholarship = fixture('opportunity/revision-1');
const request = fixture('prep-request/draft-proposal');
const options = {createdAt: '2026-12-03T09:00:00+09:00'};
const build = (opportunity = scholarship, preparation = request, opts = options) =>
  draftOpportunityProposals(preparation, {get: () => opportunity}, opts);

test('scholarship produces comparable application drafts with evidence and no development stage', () => {
  const {proposals, preparationStages} = build();
  assert.equal(proposals.length, 2);
  assert.equal(new Set(proposals.map(p => p.proposalId)).size, 2);
  assert.equal(new Set(proposals.map(p => p.role)).size, 1);
  assert.equal(new Set(proposals.map(p => p.goal)).size, 1);
  assert.deepEqual(preparationStages.map(stage => stage.id), ['research', 'application_support', 'review']);
  assert.notDeepEqual(proposals[0].trialSteps, proposals[1].trialSteps);
  for (const proposal of proposals) {
    assert.ok(validateContract('proposal', proposal));
    assert.equal(proposal.opportunityRevision, 1);
    assert.ok(proposal.evidence.some(fact => fact.claim.includes('2026-12-14')));
    assert.ok(proposal.evidence.some(fact => fact.claim.includes('2026-12-20')));
    assert.ok(proposal.assumptions.some(fact => fact.includes('팀 인원')));
    assert.equal(JSON.stringify(proposal).includes(request.userRef), false);
    const {digest, ...unsigned} = proposal;
    assert.equal(digest, bodyDigest(unsigned));
  }
});

test('contest drafts compare different design checks without approving development', () => {
  const contest = {...scholarship, category: 'sw_contest', title: '합성 SW 대회'};
  const result = build(contest);
  assert.deepEqual(result.preparationStages.map(stage => stage.id), ['research', 'concept_design', 'review']);
  assert.ok(result.proposals.every(proposal => proposal.scope.out.includes('개발 실행')));
  assert.ok(result.proposals.every(proposal => proposal.contestAiRules.allowed === 'unknown'));
  assert.deepEqual(result, build(contest));
  const revised = build({...contest, revision: 2}, {...request, revision: 2});
  assert.notDeepEqual(result.proposals.map(p => p.proposalId), revised.proposals.map(p => p.proposalId));
  assert.equal(revised.proposals[0].opportunityRevision, 2);
  assert.notEqual(result.proposals[0].digest, revised.proposals[0].digest);
});

test('invalid, stale, unverified and expired inputs never produce drafts', () => {
  assert.throws(() => build(scholarship, {...request, revision: 2}), {status: 409});
  assert.throws(() => build(scholarship, {...request, email: 'fixture@example.invalid'}), {status: 400});
  assert.throws(() => build({...scholarship, verifiedAt: null}), {status: 409});
  assert.throws(() => build({...scholarship, category: 'internship'}), {status: 409});
  assert.throws(() => build(scholarship, request, {createdAt: '2026-12-21T00:00:00+09:00'}), {status: 409});
  assert.doesNotThrow(() => build(scholarship, request, {createdAt: '2026-12-20T23:59:59+09:00'}));
  assert.throws(() => build(scholarship, request, {}), {status: 400});
  assert.throws(() => build(scholarship, request, {createdAt: 'not-a-date'}), {status: 400});
  assert.throws(() => build(scholarship, request, {createdAt: '2026-12-03'}), {status: 400});
  const privateFact = build({...scholarship, eligibility: [{...scholarship.eligibility[0],
    value: 'synthetic@example.invalid'}]});
  assert.equal(privateFact.proposals[0].evidence.some(fact => fact.claim.includes('@')), false);
  assert.ok(privateFact.proposals[0].assumptions.some(fact => fact.includes('학교급')));
});

test('a newly stored revision invalidates an earlier request in the same workspace', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const opportunities = new OpportunityRevisionStore(db, 'synthetic-proposals');
  opportunities.ingest(scholarship);
  assert.equal(draftOpportunityProposals(request, opportunities, options).proposals.length, 2);
  opportunities.ingest(fixture('opportunity/revision-2-deadline-changed'));
  assert.throws(() => draftOpportunityProposals(request, opportunities, options), {status: 409});
  assert.equal(draftOpportunityProposals({...request, revision: 2}, opportunities, options)
    .proposals[0].opportunityRevision, 2);
});

test('missing deadlines remain unknown and minute deadlines preserve the exact cutoff', () => {
  const missing = build({...scholarship, deadlines: []}).proposals;
  assert.ok(missing.every(proposal => proposal.assumptions.some(fact => fact.includes('접수 마감'))));
  assert.ok(missing.every(proposal => proposal.assumptions.some(fact => fact.includes('미산정'))));
  const minute = fixture('opportunity/date-only-and-datetime-deadlines');
  const preparation = {...request, opportunityId: minute.opportunityId};
  assert.doesNotThrow(() => build(minute, preparation, {createdAt: '2026-12-20T08:59:59Z'}));
  assert.throws(() => build(minute, preparation, {createdAt: '2026-12-20T09:00:00Z'}), {status: 409});
});
