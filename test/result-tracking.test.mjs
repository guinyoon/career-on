// F-11: result announcement tracking. Synthetic opportunities, workspaces and actor references only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {
  DEFAULT_DUE_SOON_DAYS, DEFAULT_OVERDUE_AFTER_DAYS, RECORDS_FILE, ResultTrackingError, ResultTrackingStore,
  normalizeOutcome, outcomeFollowUps, resultDeadlines, resultTrackingState, trackResults, trackedAnnouncement,
} from '../src/result-tracking.mjs';

const WS = 'ws-synthetic';
const at = iso => Date.parse(iso);

function deadline(over) {
  return {deadlineId: 'DL-a', type: 'announcement', date: '2026-12-20', datetime: null, timezone: 'Asia/Seoul',
    precision: 'date', evidenceRefs: ['ev:1'], state: 'confirmed', ...over};
}

function opportunity(deadlines, over = {}) {
  return {
    schemaVersion: 1, opportunityId: 'OPP-1', revision: 1, state: 'open', category: 'contest', title: '합성 공모전',
    sourceRefs: [{kind: 'official', url: 'https://example.org/contest/1', checkedAt: '2026-11-01T09:00:00+09:00'}],
    observedAt: '2026-11-01T09:00:00+09:00', verifiedAt: '2026-11-01T09:00:00+09:00', eligibility: [],
    deadlines: [
      {deadlineId: 'DL-sub', type: 'submission', date: '2026-12-05', datetime: null, timezone: 'Asia/Seoul',
        precision: 'date', evidenceRefs: ['ev:1'], state: 'confirmed', changedAtRevision: 1},
      ...deadlines,
    ],
    revisionReason: 'initial', updatedAt: '2026-11-01T09:00:00+09:00', ...over,
  };
}

const application = {opportunityId: 'OPP-1', appliedBy: 'actor:synthetic-1', appliedAt: '2026-12-04T10:00:00+09:00',
  revision: null, basisRef: null};

const state = (opp, now, extra = {}) => resultTrackingState({workspace: WS, opportunity: opp, application, now: at(now), ...extra});

test('result deadline detection uses the announcement type and tracks the latest dated one', () => {
  const opp = opportunity([
    deadline({deadlineId: 'DL-first', date: '2026-12-10'}),
    deadline({deadlineId: 'DL-final', date: '2026-12-20'}),
    deadline({deadlineId: 'DL-tbd', state: 'unknown', precision: 'unknown', date: null, evidenceRefs: []}),
  ]);
  assert.deepEqual(resultDeadlines(opp).map(d => d.deadlineId), ['DL-first', 'DL-final', 'DL-tbd']);
  const tracked = trackedAnnouncement(opp);
  assert.equal(tracked.deadline.deadlineId, 'DL-final');
  assert.equal(tracked.others, 2);
  assert.equal(trackedAnnouncement(opportunity([])), null);
  const s = state(opp, '2026-12-01T12:00:00+09:00');
  assert.equal(s.announcement.deadlineId, 'DL-final');
  assert.equal(s.otherAnnouncements, 2);
});

test('no dated announcement gives date_unknown, missing or removed opportunity gives opportunity_unavailable', () => {
  const unknown = opportunity([deadline({state: 'unknown', precision: 'unknown', date: null, evidenceRefs: []})]);
  assert.equal(state(unknown, '2026-12-01T00:00:00Z').status, 'date_unknown');
  assert.equal(state(opportunity([]), '2026-12-01T00:00:00Z').status, 'date_unknown');
  assert.equal(state(null, '2026-12-01T00:00:00Z').status, 'opportunity_unavailable');
  const tombstone = {schemaVersion: 1, opportunityId: 'OPP-1', revision: 3, state: 'tombstone'};
  assert.equal(state(tombstone, '2026-12-01T00:00:00Z').status, 'opportunity_unavailable');
  const cancelled = opportunity([deadline({})], {state: 'cancelled'});
  assert.equal(state(cancelled, '2026-12-01T00:00:00Z').status, 'opportunity_unavailable');
  const broken = {...opportunity([deadline({})]), deadlines: 'nope'};
  const s = state(broken, '2026-12-01T00:00:00Z');
  assert.equal(s.status, 'opportunity_unavailable');
  assert.ok(s.notes.some(n => n.includes('failed the v1 contract')));
});

test('date-only announcement: awaiting -> due soon -> due through its Seoul day -> announced -> overdue', () => {
  const opp = opportunity([deadline({date: '2026-12-20'})]);
  assert.equal(DEFAULT_DUE_SOON_DAYS, 3);
  assert.equal(DEFAULT_OVERDUE_AFTER_DAYS, 3);
  const cases = [
    ['2026-12-16T23:59:00+09:00', 'awaiting_result', 4],
    ['2026-12-16T15:00:00Z', 'due_soon', 3], // 2026-12-17 00:00 Seoul
    ['2026-12-20T00:00:00+09:00', 'due_soon', 0],
    ['2026-12-20T14:59:59Z', 'due_soon', 0], // 23:59:59 Seoul on the date
    ['2026-12-20T15:00:00Z', 'announced', -1], // next Seoul day
    ['2026-12-22T23:59:00+09:00', 'announced', -2],
    ['2026-12-23T00:00:00+09:00', 'overdue', -3],
  ];
  for (const [now, status, days] of cases) {
    const s = state(opp, now);
    assert.equal(s.status, status, now);
    assert.equal(s.daysUntil, days, now);
    assert.equal(s.needsOutcome, status === 'announced' || status === 'overdue', now);
    assert.deepEqual(s.followUps, [], 'no follow-ups without an outcome');
  }
});

test('timed announcement passes at its minute in Seoul time; thresholds are configurable', () => {
  const opp = opportunity([deadline({precision: 'minute', date: '2026-12-20', datetime: '2026-12-20T14:00:00+09:00'})]);
  assert.equal(state(opp, '2026-12-20T13:59:00+09:00').status, 'due_soon');
  assert.equal(state(opp, '2026-12-20T05:00:00Z').status, 'announced'); // 14:00 Seoul
  assert.equal(state(opp, '2026-12-21T00:00:00+09:00', {overdueAfterDays: 1}).status, 'overdue');
  assert.equal(state(opp, '2026-12-10T00:00:00+09:00', {dueSoonDays: 10}).status, 'due_soon');
  assert.throws(() => state(opp, '2026-12-10T00:00:00+09:00', {overdueAfterDays: 0}), ResultTrackingError);
});

test('a recorded outcome wins over every date rule and only person-entered outcomes are accepted', () => {
  const opp = opportunity([deadline({date: '2026-12-20'})]);
  const outcome = {...normalizeOutcome({opportunityId: 'OPP-1', outcome: 'not_selected', recordedBy: 'actor:synthetic-1',
    source: 'manual'}), recordedAt: '2026-12-19T09:00:00.000Z'};
  const s = state(opp, '2026-12-30T00:00:00+09:00', {outcome});
  assert.equal(s.status, 'recorded');
  assert.equal(s.needsOutcome, false);

  const valid = {opportunityId: 'OPP-1', outcome: 'selected', recordedBy: 'actor:synthetic-1', source: 'manual'};
  assert.equal(normalizeOutcome(valid).outcome, 'selected');
  for (const bad of [
    {...valid, source: 'inferred'},
    {...valid, source: undefined},
    {...valid, outcome: 'won'},
    {...valid, recordedBy: ''},
    {...valid, amountKrw: 1000000},
    {...valid, outcome: 'not_selected', awardLabel: '대상'},
    {...valid, awardLabel: 'x'.repeat(81)},
    {...valid, note: 42},
  ]) assert.throws(() => normalizeOutcome(bad), ResultTrackingError, JSON.stringify(bad));
});

test('follow-up candidates per outcome; none for unknown or no outcome; amounts never invented', () => {
  const opp = opportunity([deadline({date: '2026-12-20'})]);
  const recorded = (input) => ({...normalizeOutcome({opportunityId: 'OPP-1', recordedBy: 'actor:synthetic-1', source: 'manual', ...input}),
    recordedAt: '2026-12-21T01:00:00.000Z'});

  const selected = state(opp, '2026-12-21T12:00:00+09:00', {outcome: recorded({outcome: 'selected', awardLabel: '장려상', evidenceRef: 'ev:result-1'})});
  assert.deepEqual(selected.followUps.map(f => f.kind), ['finance_inflow_candidate', 'portfolio_entry_candidate']);
  const [finance, portfolio] = selected.followUps;
  assert.equal(finance.amountKrw, null);
  assert.equal(finance.projectId, null);
  assert.equal(finance.financeKind, 'inflow');
  assert.equal(finance.written, false);
  assert.equal(finance.status, 'needs_person_confirmation');
  assert.equal(finance.evidenceRef, 'ev:result-1');
  assert.equal(portfolio.awardLabel, '장려상');
  assert.equal(portfolio.announcedOn, '2026-12-20');
  assert.equal(portfolio.title, '합성 공모전');

  const notSelected = state(opp, '2026-12-21T12:00:00+09:00', {outcome: recorded({outcome: 'not_selected'})});
  assert.deepEqual(notSelected.followUps.map(f => f.kind), ['retrospective_note_candidate']);

  assert.deepEqual(state(opp, '2026-12-21T12:00:00+09:00', {outcome: recorded({outcome: 'unknown'})}).followUps, []);
  assert.deepEqual(outcomeFollowUps(null), []);
  assert.deepEqual(outcomeFollowUps({outcome: null}), []);
});

test('announcement changed after the applied revision is flagged', () => {
  const opp = opportunity([deadline({date: '2026-12-27', changedAtRevision: 3})], {revision: 3, revisionReason: 'deadline_changed'});
  const s = resultTrackingState({workspace: WS, opportunity: opp, application: {...application, revision: 2},
    now: at('2026-12-01T00:00:00Z')});
  assert.equal(s.changedSinceApplied, true);
  assert.equal(state(opp, '2026-12-01T00:00:00Z').changedSinceApplied, false, 'unknown applied revision: no claim');
});

test('store: applied and outcome records validate, replay, conflict, and need an applied record', () => {
  const clock = () => clock.now; clock.now = at('2026-12-21T03:00:00Z');
  const store = new ResultTrackingStore({clock});
  const outcome = {opportunityId: 'OPP-1', outcome: 'selected', recordedBy: 'actor:synthetic-1', source: 'manual'};
  assert.throws(() => store.recordOutcome(WS, outcome), e => e.code === 'not_found');
  assert.throws(() => store.recordApplication(WS, {opportunityId: 'OPP-1', appliedBy: 'actor:synthetic-1'}), e => e.code === 'invalid_field');
  assert.throws(() => store.recordApplication(WS, {...application, appliedAt: '2026-12-04'}), e => e.code === 'invalid_field');

  assert.equal(store.recordApplication(WS, {...application, basisRef: 'prep:req-1'}).replayed, false);
  assert.equal(store.recordApplication(WS, {...application, basisRef: 'prep:req-1'}).replayed, true);
  assert.throws(() => store.recordApplication(WS, {...application, appliedBy: 'actor:synthetic-2'}), e => e.code === 'conflict');
  assert.deepEqual(store.applications('ws-other'), [], 'workspaces are separate');

  const first = store.recordOutcome(WS, {...outcome, outcome: 'unknown'});
  assert.equal(first.outcome.recordedAt, '2026-12-21T03:00:00.000Z');
  assert.equal(store.recordOutcome(WS, {...outcome, outcome: 'unknown'}).replayed, true);
  clock.now += 60_000;
  store.recordOutcome(WS, outcome); // correction
  assert.deepEqual(store.outcomeHistory(WS, 'OPP-1').map(o => o.outcome), ['unknown', 'selected']);
  assert.equal(store.latestOutcome(WS, 'OPP-1').outcome, 'selected');
  assert.throws(() => store.recordOutcome(WS, {...outcome, source: 'rule'}), e => e.code === 'invalid_field');
});

test('persistence round-trip under the data root, and an unreadable file fails closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'careeron-f11-'));
  try {
    const clock = () => at('2026-12-21T03:00:00Z');
    const store = ResultTrackingStore.atDataRoot(root, {clock});
    store.recordApplication(WS, application);
    store.recordOutcome(WS, {opportunityId: 'OPP-1', outcome: 'not_selected', recordedBy: 'actor:synthetic-1', source: 'manual',
      note: '합성 메모'});
    const file = join(root, RECORDS_FILE);
    assert.ok(existsSync(file));
    const reopened = ResultTrackingStore.atDataRoot(root, {clock});
    assert.equal(reopened.state, 'ok');
    assert.deepEqual(reopened.applications(WS), store.applications(WS));
    assert.deepEqual(reopened.outcomeHistory(WS, 'OPP-1'), store.outcomeHistory(WS, 'OPP-1'));
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).schemaVersion, 1);

    writeFileSync(file, '{"schemaVersion":1,"records":[{"kind":"outcome","workspace":"ws","opportunityId":"OPP-1","outcome":"selected","recordedBy":"a","source":"inferred","recordedAt":"2026-12-21T03:00:00Z"}]}');
    const tampered = ResultTrackingStore.atDataRoot(root, {clock});
    assert.equal(tampered.state, 'unreadable');
    assert.throws(() => tampered.applications(WS), e => e.code === 'unavailable');
    assert.throws(() => tampered.recordApplication(WS, application), e => e.code === 'unavailable');
    assert.ok(readFileSync(file, 'utf8').includes('inferred'), 'unreadable file is not overwritten');

    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, 'not json');
    assert.equal(ResultTrackingStore.atDataRoot(root, {clock}).state, 'unreadable');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('trackResults reads the latest snapshot from the P1-G revision ledger', () => {
  const db = new DatabaseSync(':memory:');
  const ledger = new OpportunityRevisionStore(db, WS, {clock: () => at('2026-11-01T00:00:00Z')});
  const base = opportunity([deadline({date: '2026-12-20'})]);
  const {revision: _r, revisionReason: _rr, updatedAt: _u, ...input} = base;
  input.deadlines = input.deadlines.map(({changedAtRevision: _c, ...d}) => d);
  ledger.ingest(input);
  ledger.ingest({...input, observedAt: '2026-11-10T09:00:00+09:00',
    deadlines: input.deadlines.map(d => (d.type === 'announcement' ? {...d, date: '2026-12-27'} : d))});

  const records = new ResultTrackingStore({clock: () => at('2026-12-21T00:00:00Z')});
  records.recordApplication(WS, {...application, revision: 1});
  records.recordApplication(WS, {...application, opportunityId: 'OPP-missing'});
  const items = trackResults({workspace: WS, records, ledger, now: at('2026-12-24T12:00:00+09:00')});
  assert.deepEqual(items.map(i => [i.opportunityId, i.status]), [['OPP-1', 'due_soon'], ['OPP-missing', 'opportunity_unavailable']]);
  assert.equal(items[0].announcement.date, '2026-12-27');
  assert.equal(items[0].revision, 2);
  assert.equal(items[0].changedSinceApplied, true);
  assert.ok(items[1].notes.some(n => n.includes('entered manually')));
  assert.throws(() => trackResults({workspace: WS, records: {}, ledger, now: 0}), TypeError);
  db.close();
});
