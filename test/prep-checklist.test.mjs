import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { hashToken } from '../src/api-v1/principals.mjs';
import { makeServer } from '../src/server.mjs';
import { Store } from '../src/store.mjs';
import { OpportunityRevisionStore } from '../src/opportunity-revision.mjs';
import { buildPreparationChecklist } from '../src/prep-checklist.mjs';

const opportunityFixture = new URL(
  '../contracts/v1/fixtures/valid/opportunity/date-only-and-datetime-deadlines.json', import.meta.url
);
const snapshot = () => JSON.parse(readFileSync(opportunityFixture, 'utf8'));

function documentFact(condition, value = true, evidenceRefs = ['ev:' + condition]) {
  return { condition, value, verification: 'verified', evidenceRefs };
}

function deadlineFact(type, date, datetime = null) {
  return {
    deadlineId: 'DL-' + type, type, date, datetime, timezone: 'Asia/Seoul',
    precision: datetime ? 'minute' : 'date', evidenceRefs: ['ev:' + type], state: 'confirmed'
  };
}

test('projects three verified document requirements from a P1-G revision with distinct related deadlines', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const ledger = new OpportunityRevisionStore(db, 'synthetic', {
    clock: () => Date.parse('2026-12-02T01:00:00Z')
  });
  const notice = snapshot();
  notice.eligibility.push(
    documentFact('certificate'), documentFact('recommendation_letter'), documentFact('consent_form')
  );
  notice.deadlines.push(
    deadlineFact('guardian_consent', '2026-12-16', '2026-12-16T18:00:00+09:00'),
    deadlineFact('document_submission', '2026-12-18')
  );
  ledger.ingest(notice);
  const revision = ledger.get(notice.opportunityId);
  const checklist = buildPreparationChecklist(revision);

  assert.equal(checklist.opportunityId, 'OPP-2');
  assert.equal(checklist.revision, 1);
  assert.deepEqual(checklist.items.map(({ type, status }) => [type, status]), [
    ['recommendation_letter', 'required'], ['consent_form', 'required'], ['certificate', 'required']
  ]);
  assert.deepEqual(checklist.items.map(item => item.relatedDeadlines.map(({ type, date, datetime }) =>
    [type, date, datetime])), [
    [['school_nomination', '2026-12-14', null]],
    [['guardian_consent', '2026-12-16', '2026-12-16T18:00:00+09:00']],
    [['document_submission', '2026-12-18', null]]
  ]);
  assert.deepEqual(checklist.items[0].evidenceRefs, ['ev:recommendation_letter']);
  assert.deepEqual(checklist.schoolNominationDeadlines, [notice.deadlines[0]]);
  checklist.schoolNominationDeadlines[0].evidenceRefs.push('ev:local-edit');
  assert.deepEqual(buildPreparationChecklist(revision).schoolNominationDeadlines, [notice.deadlines[0]]);
});

test('leaves absent document facts and absent typed deadlines unknown without borrowing the application deadline', () => {
  const notice = snapshot();
  notice.eligibility.push(documentFact('recommendation_letter'));
  notice.deadlines = notice.deadlines.filter(deadline => deadline.type === 'application');
  const checklist = buildPreparationChecklist(notice);
  assert.deepEqual(checklist.items.map(({ type, status }) => [type, status]), [
    ['recommendation_letter', 'required'], ['consent_form', 'unknown'], ['certificate', 'unknown']
  ]);
  assert.deepEqual(checklist.schoolNominationDeadlines, [{
    deadlineId: null, type: 'school_nomination', date: null, datetime: null,
    timezone: 'Asia/Seoul', precision: 'unknown', evidenceRefs: [], state: 'unknown'
  }]);
  assert.deepEqual(checklist.items[0].relatedDeadlines, checklist.schoolNominationDeadlines);
});

test('labels conflicting, pending and unrecognized document evidence as unknown', () => {
  const notice = snapshot();
  notice.eligibility.push(
    documentFact('recommendation_letter', true, ['ev:require']),
    documentFact('recommendation_letter', false, ['ev:waive']),
    documentFact('certificate', 'certificate_scan'),
    { condition: 'consent_form', value: null, verification: 'unknown', evidenceRefs: ['ev:pending'] },
  );
  const { items } = buildPreparationChecklist(notice);
  assert.deepEqual(items.map(({ status, evidenceRefs }) => [status, evidenceRefs]), [
    ['unknown', ['ev:require', 'ev:waive']], ['unknown', ['ev:pending']], ['unknown', ['ev:certificate']]
  ]);
  assert.equal(items[0].relatedDeadlines[0].state, 'unknown');
});

test('preserves an explicit waiver and keeps independent school nomination information', () => {
  const notice = snapshot();
  notice.eligibility.push(documentFact('recommendation_letter', false));
  const checklist = buildPreparationChecklist(notice);
  assert.deepEqual(checklist.items[0], {
    type: 'recommendation_letter', status: 'not_required',
    evidenceRefs: ['ev:recommendation_letter'], relatedDeadlines: []
  });
  assert.equal(checklist.schoolNominationDeadlines[0].date, '2026-12-14');
});

test('retains distinct school nomination occurrences and evidence for contested dates', () => {
  const notice = snapshot();
  notice.eligibility.push(documentFact('recommendation_letter'));
  notice.deadlines.push({
    deadlineId: 'DL-school-nomination-second', type: 'school_nomination', date: null, datetime: null,
    timezone: 'Asia/Seoul', precision: 'unknown', evidenceRefs: ['ev:school-a', 'ev:school-b'],
    state: 'conflict'
  });
  const checklist = buildPreparationChecklist(notice);
  assert.deepEqual(checklist.schoolNominationDeadlines.map(({ state, date, evidenceRefs }) =>
    [state, date, evidenceRefs]), [
    ['confirmed', '2026-12-14', ['ev:official-1']],
    ['unknown', null, ['ev:school-a', 'ev:school-b']]
  ]);
  assert.deepEqual(checklist.items[0].relatedDeadlines, checklist.schoolNominationDeadlines);
});

test('withholds document and deadline assertions without a verified official revision', () => {
  const notice = snapshot();
  notice.eligibility.push(documentFact('recommendation_letter'));
  const projections = [
    buildPreparationChecklist({ ...notice, verifiedAt: null, state: 'needs_review' }),
    buildPreparationChecklist({ ...notice, sourceRefs: [{ ...notice.sourceRefs[0], kind: 'unofficial' }] })
  ];
  for (const checklist of projections) {
    assert.ok(checklist.items.every(item => item.status === 'unknown' && item.evidenceRefs.length === 0));
    assert.equal(checklist.schoolNominationDeadlines[0].state, 'unknown');
    assert.equal(checklist.schoolNominationDeadlines[0].date, null);
    assert.deepEqual(checklist.schoolNominationDeadlines[0].evidenceRefs, []);
  }
});

test('rejects malformed and tombstoned opportunity snapshots', () => {
  const notice = snapshot();
  const malformed = { ...notice, eligibility: [documentFact('recommendation_letter', true, [])] };
  const tombstone = { schemaVersion: 1, opportunityId: notice.opportunityId, revision: 2, state: 'tombstone' };
  for (const input of [malformed, tombstone]) {
    assert.throws(() => buildPreparationChecklist(input), /invalid opportunity revision/);
  }
});

test('the server reads the current verified checklist from its preparation workspace', async t => {
  const root = mkdtempSync(join(tmpdir(), 'prep-checklist-server-'));
  const preparation = join(root, 'preparation');
  mkdirSync(preparation);
  const store = new Store(join(root, 'enterprise'), {initialize: true});
  const token = randomBytes(32).toString('base64url');
  const env = {CAREERON_V1_PREPARATION_DIR: preparation, CAREERON_V1_PREPARATION_WORKSPACE: 'synthetic'};
  const principalsConfig = JSON.stringify([{id: 'jebris', tokenSha256: hashToken(token), scopes: ['opportunity:read']}]);
  const server = makeServer(store, {v1: {env, principalsConfig}});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    rmSync(root, {recursive: true, force: true});
  });

  const notice = snapshot();
  notice.eligibility.push(documentFact('recommendation_letter'));
  const endpoint = 'http://127.0.0.1:' + server.address().port +
    '/v1/opportunities/' + notice.opportunityId + '/preparation-checklist';
  const headers = {Authorization: 'Bearer ' + token};
  const db = new DatabaseSync(join(preparation, 'preparation.sqlite'));
  let current;
  try {
    new OpportunityRevisionStore(db, 'other').ingest(notice);
    assert.equal((await fetch(endpoint, {headers})).status, 404);
    const ledger = new OpportunityRevisionStore(db, 'synthetic');
    ledger.ingest(notice);
    current = ledger.get(notice.opportunityId);
  } finally {
    db.close();
  }

  assert.equal((await fetch(endpoint)).status, 401);
  const response = await fetch(endpoint, {headers});
  assert.equal(response.status, 200);
  const checklist = await response.json();
  assert.deepEqual(checklist, buildPreparationChecklist(current));
  assert.equal(checklist.items[0].status, 'required');
  assert.equal(checklist.items[1].status, 'unknown');
  assert.equal(checklist.schoolNominationDeadlines[0].date, '2026-12-14');
});
