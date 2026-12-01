import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { OpportunityRevisionStore } from '../src/opportunity-revision.mjs';

function fixture(name) {
  return JSON.parse(readFileSync(new URL(`../contracts/v1/fixtures/valid/opportunity/${name}.json`, import.meta.url)));
}

function inMemoryStore(t, options) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return new OpportunityRevisionStore(db, 'synthetic', options);
}

test('ingestion preserves distinct deadline types and precision in the revision snapshot', t => {
  const ledger = inMemoryStore(t, { clock: () => Date.parse('2026-12-02T01:00:00Z') });
  const input = fixture('date-only-and-datetime-deadlines');
  input.deadlines.push({
    deadlineId: 'DL-finals-2', type: 'finals', date: null, datetime: null,
    timezone: 'Asia/Seoul', precision: 'unknown', evidenceRefs: [], state: 'unknown'
  });
  const { snapshot, event } = ledger.ingest(input);
  assert.deepEqual(ledger.get(input.opportunityId), snapshot);
  assert.deepEqual(snapshot.deadlines, [
    ...input.deadlines.slice(0, 2),
    { ...input.deadlines[2], changedAtRevision: 1 }
  ]);
  assert.equal(snapshot.revision, 1);
  assert.equal(event.type, 'opportunity.created');
  assert.equal(snapshot.updatedAt, '2026-12-02T01:00:00.000Z');
  assert.equal(event.occurredAt, snapshot.updatedAt);
});

test('A to B to A appends immutable revisions and distinct revision events across a restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opportunity-revision-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'synthetic.sqlite');
  const initial = fixture('revision-1');
  const modified = fixture('revision-2-deadline-changed');
  const firstDb = new DatabaseSync(file);
  let first;
  try {
    first = new OpportunityRevisionStore(firstDb, 'synthetic').ingest(initial).snapshot;
  } finally {
    firstDb.close();
  }

  const db = new DatabaseSync(file);
  try {
    const ledger = new OpportunityRevisionStore(db, 'synthetic');
    const second = ledger.ingest(modified);
    assert.equal(ledger.ingest(initial).event, null);
    const third = ledger.ingest({ ...initial, observedAt: '2026-12-02T12:00:00+09:00' });
    assert.deepEqual(ledger.get(initial.opportunityId, 1), first);
    assert.deepEqual(ledger.get(initial.opportunityId, 2), second.snapshot);
    assert.deepEqual(ledger.get(initial.opportunityId), third.snapshot);
    assert.deepEqual(second.snapshot.deadlines.map(deadline => deadline.changedAtRevision), [1, 2]);
    assert.deepEqual(third.snapshot.deadlines.map(deadline => deadline.changedAtRevision), [1, 3]);
    assert.deepEqual(ledger.eventsAfter(1), [second.event, third.event]);
    assert.deepEqual(second.event.subjectRef, { kind: 'opportunity', id: 'OPP-1', revision: 2 });
    assert.deepEqual(second.event.payload, { schemaVersion: 1, revisionReason: 'deadline_changed', previousRevision: 1 });
    assert.deepEqual(third.event.payload, { schemaVersion: 1, revisionReason: 'deadline_changed', previousRevision: 2 });
    assert.deepEqual([second.event.sequence, third.event.sequence], [2, 3]);
    assert.equal(second.event.type, 'opportunity.revised');
    assert.notEqual(second.event.eventId, third.event.eventId);
    assert.equal(ledger.ingest(modified).event, null);
    assert.equal(ledger.get(initial.opportunityId).revision, 3);
    assert.equal(ledger.eventsAfter(0).length, 3);
  } finally {
    db.close();
  }
});

test('rollover, source rechecks, list order and equivalent offsets create no revision', t => {
  const ledger = inMemoryStore(t);
  const input = fixture('date-only-and-datetime-deadlines');
  input.deadlines[0].dDay = 'D-12';
  const original = ledger.ingest(input).snapshot;
  assert.equal('dDay' in original.deadlines[0], false);
  input.observedAt = '2026-12-03T00:30:00+09:00';
  input.verifiedAt = input.observedAt;
  input.sourceRefs[0].checkedAt = input.observedAt;
  input.deadlines[0].dDay = 'D-11';
  input.deadlines[0].evidenceRefs = ['ev:recaptured-source'];
  input.deadlines[1].datetime = '2026-12-20T09:00:00Z';
  input.deadlines.reverse();
  input.eligibility.reverse();
  const unchanged = ledger.ingest(input);
  assert.equal(unchanged.event, null);
  assert.deepEqual(unchanged.snapshot, original);
  assert.deepEqual(ledger.eventsAfter(1), []);
  const stale = ledger.ingest({
    ...input, title: 'Older notice', observedAt: '2026-12-02T13:00:00+09:00'
  });
  assert.equal(stale.event, null);
  assert.deepEqual(stale.snapshot, original);
});

test('a title edit revises the opportunity while retaining each deadline occurrence', t => {
  const ledger = inMemoryStore(t);
  const input = fixture('revision-1');
  ledger.ingest(input);
  const { snapshot, event } = ledger.ingest({
    ...input, title: 'Updated synthetic title', observedAt: '2026-12-02T10:00:00+09:00'
  });
  assert.equal(snapshot.revision, 2);
  assert.equal(snapshot.title, 'Updated synthetic title');
  assert.equal(event.type, 'opportunity.revised');
  assert.deepEqual(snapshot.deadlines.map(deadline => deadline.changedAtRevision), [1, 1]);
});

test('confirmed deadlines need evidence and a calendar date matching Seoul time', t => {
  const ledger = inMemoryStore(t);
  const input = fixture('date-only-and-datetime-deadlines');
  input.deadlines[1].datetime = '2026-12-20T16:00:00Z';
  assert.throws(() => ledger.ingest(input), /Seoul date/);
  input.deadlines[1].datetime = '2026-12-20T09:00:00Z';
  input.deadlines[1].evidenceRefs = [];
  assert.throws(() => ledger.ingest(input), /evidence/);
  assert.equal(ledger.get(input.opportunityId), null);
  assert.deepEqual(ledger.eventsAfter(0), []);
});

test('conflicted deadline alternatives revise the snapshot when the evidence set changes', t => {
  const ledger = inMemoryStore(t);
  const input = fixture('deadline-conflict');
  const { snapshot } = ledger.ingest(input);
  assert.deepEqual(snapshot.deadlines[1], input.deadlines[1]);
  const invalid = structuredClone(input);
  invalid.observedAt = '2026-12-03T00:30:00+09:00';
  invalid.deadlines[1].evidenceRefs = ['ev:official-1', 'ev:official-1'];
  assert.throws(() => ledger.ingest(invalid), /evidence/);
  const reordered = structuredClone(input);
  reordered.deadlines[1].evidenceRefs.reverse();
  assert.equal(ledger.ingest(reordered).event, null);
  reordered.deadlines[1].evidenceRefs[0] = 'ev:revised-alternative';
  const changed = ledger.ingest(reordered);
  assert.equal(changed.event.payload.revisionReason, 'deadline_changed');
  assert.equal(changed.snapshot.deadlines[1].changedAtRevision, 2);
  assert.equal(changed.snapshot.deadlines[1].date, null);
  assert.deepEqual(changed.snapshot.deadlines[1].evidenceRefs, ['ev:revised-alternative', 'ev:official-1']);
});

test('source references preserve valid URLs and reject malformed or credentialed ones', t => {
  const ledger = inMemoryStore(t);
  const input = fixture('revision-1');
  for (const url of ['https:///example.org', 'https://user:pass@example.org', 'https://example.org/%xx', 'https://example.org/#part#other']) {
    input.sourceRefs[0].url = url;
    assert.throws(() => ledger.ingest(input), /source URL/);
  }
  const url = 'https://[::1]/file%20name?filter=one/two#page=3';
  input.sourceRefs[0].url = url;
  assert.equal(ledger.ingest(input).snapshot.sourceRefs[0].url, url);
});

test('an opportunity and its events are isolated by workspace', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const first = new OpportunityRevisionStore(db, 'synthetic-a');
  const second = new OpportunityRevisionStore(db, 'synthetic-b');
  const input = fixture('revision-1');
  first.ingest(input);
  assert.equal(second.get(input.opportunityId), null);
  assert.deepEqual(second.eventsAfter(0), []);
  const separate = second.ingest({ ...input, title: 'Separate synthetic workspace' });
  assert.equal(separate.snapshot.revision, 1);
  assert.equal(separate.event.sequence, 1);
  assert.equal(first.get(input.opportunityId).title, input.title);
});

test('a failed write rolls back the observation so the same revision can be retried', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const ledger = new OpportunityRevisionStore(db, 'synthetic');
  const input = fixture('revision-1');
  ledger.ingest(input);
  db.exec(`
    CREATE TRIGGER fail_revision_insert BEFORE INSERT ON opportunity_revision_entry
    BEGIN SELECT RAISE(ABORT, 'synthetic write failure'); END;
  `);
  const changed = fixture('revision-2-deadline-changed');
  assert.throws(() => ledger.ingest(changed), /synthetic write failure/);
  assert.equal(ledger.get(input.opportunityId).revision, 1);
  assert.deepEqual(ledger.eventsAfter(1), []);
  db.exec('DROP TRIGGER fail_revision_insert');
  assert.equal(ledger.ingest(changed).snapshot.revision, 2);
  assert.equal(ledger.eventsAfter(1).length, 1);
});
