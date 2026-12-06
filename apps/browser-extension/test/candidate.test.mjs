import test from 'node:test';
import assert from 'node:assert/strict';
import {validateContract} from '../../../src/contract-validate.mjs';
import {validateCandidateBatch} from '../../../src/intake/candidate-ledger.mjs';
import {buildCandidateBatch, listingIdFor, newBatchId, readPage, samePendingSubmission, CandidateError, PRODUCER, SOURCE_HEALTH} from '../extension/lib/candidate.js';

const now = new Date('2026-12-05T01:02:03Z');

test('one confirmed page becomes one contract-valid candidate batch with a stable listing id', async () => {
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/contest/12?x=1#frag', title: ' 2026 AI 공모전 ', organizerUrlHint: 'https://organizer.example.org', batchId: 'bx-fixture-0001', now});
  assert.ok(validateContract('candidate', batch));
  validateCandidateBatch(batch); // the ledger's own validation (throws on failure)
  assert.deepEqual(Object.keys(batch).sort(), ['batchId', 'candidates', 'observedAt', 'producer', 'schemaVersion', 'sourceHealth']);
  assert.equal(batch.producer, PRODUCER);
  assert.equal(batch.sourceHealth, SOURCE_HEALTH);
  assert.equal(batch.sourceHealth, 'partial');
  assert.equal(batch.observedAt, '2026-12-05T01:02:03.000Z');
  assert.equal(batch.candidates.length, 1);
  const [candidate] = batch.candidates;
  assert.deepEqual(candidate, {
    listingId: await listingIdFor('https://example.org/contest/12?x=1'),
    title: '2026 AI 공모전',
    sourceUrl: 'https://example.org/contest/12?x=1',
    organizerUrlHint: 'https://organizer.example.org/',
    attachments: [],
    evidenceRefs: [],
  });
  assert.match(candidate.listingId, /^url:sha256:[0-9a-f]{64}$/u);
  // Nothing in the batch claims verification.
  assert.doesNotMatch(JSON.stringify(batch), /verif/iu);
});

test('batch ids are fresh request keys; invalid input is refused before any network use', async () => {
  const a = newBatchId(), b = newBatchId();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{8,80}$/u);
  const base = {sourceUrl: 'https://example.org/1', title: 't', now};
  await assert.rejects(buildCandidateBatch({...base, sourceUrl: 'javascript:alert(1)'}), e => e instanceof CandidateError && e.code === 'invalid_url');
  await assert.rejects(buildCandidateBatch({...base, title: String.fromCodePoint(0x202e) + ' \n'}), e => e.code === 'title_required');
  await assert.rejects(buildCandidateBatch({...base, organizerUrlHint: 'ftp://x'}), e => e.code === 'invalid_hint');
  await assert.rejects(buildCandidateBatch({...base, batchId: 'short'}), e => e.code === 'invalid_batch');
  const batch = await buildCandidateBatch({...base, organizerUrlHint: '  '});
  assert.equal(batch.candidates[0].organizerUrlHint, null);
  assert.ok(validateContract('candidate', batch));
});

test('readPage sanitises the active tab and samePendingSubmission matches only identical confirmations', async () => {
  const page = readPage({url: 'https://example.org/n?token=abc', title: 'T' + String.fromCodePoint(0x200b), selection: 'sel\n'});
  assert.deepEqual({...page}, {sourceUrl: 'https://example.org/n', title: 'T', selection: 'sel'});
  assert.equal(readPage({url: 'about:blank', title: '', selection: ''}).sourceUrl, null);
  const pending = await buildCandidateBatch({sourceUrl: 'https://example.org/n', title: 'T', now});
  assert.equal(samePendingSubmission(pending, {sourceUrl: 'https://example.org/n', title: ' T '}), true);
  assert.equal(samePendingSubmission(pending, {sourceUrl: 'https://example.org/n', title: 'T2'}), false);
  assert.equal(samePendingSubmission(pending, {sourceUrl: 'https://example.org/m', title: 'T'}), false);
  assert.equal(samePendingSubmission(pending, {sourceUrl: 'https://example.org/n', title: 'T', organizerUrlHint: 'https://o.example'}), false);
  assert.equal(samePendingSubmission(null, {sourceUrl: 'https://example.org/n', title: 'T'}), false);
});
