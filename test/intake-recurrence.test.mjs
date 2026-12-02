// F-6: recurring opportunity detection and expected-timing estimate. Synthetic opportunities only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateRecurrences, groupSeries, normalizeTitle, recurrenceAlerts, seriesKey, shiftYears,
  ledgerSnapshots, recurrenceAlertsFromStore,
} from '../src/intake/recurrence.mjs';
import { DatabaseSync } from 'node:sqlite';
import { OpportunityRevisionStore } from '../src/opportunity-revision.mjs';

const at = iso => Date.parse(iso);

function opp({ id, title = '제12회 합성 청소년 AI 경진대회', host = 'contest.example.org', category = 'contest',
  observedAt, deadlines = [], revision = 1, state = 'open' }) {
  return {
    schemaVersion: 1, opportunityId: id, revision, state, category, title,
    sourceRefs: [
      { kind: 'mirror', url: 'https://mirror.example.net/list/1', checkedAt: observedAt },
      { kind: 'official', url: `https://${host}/notice/${id}`, checkedAt: observedAt },
    ],
    observedAt, verifiedAt: observedAt, eligibility: [],
    deadlines: deadlines.map(([type, date, datetime = null], index) => ({
      deadlineId: `DL-${type}-${id}-${index}`, type, date, datetime, timezone: 'Asia/Seoul',
      precision: datetime ? 'minute' : 'date', evidenceRefs: ['ev:synthetic'], state: 'confirmed', changedAtRevision: revision,
    })),
    revisionReason: revision === 1 ? 'initial' : 'deadline_changed', updatedAt: observedAt,
  };
}

const edition2025 = opp({ id: 'OPP-25', title: '2025 합성 청소년 AI 경진대회', observedAt: '2025-03-02T10:00:00+09:00',
  deadlines: [['application', '2025-04-10']] });

function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
}

test('title normalisation strips year and round tokens but keeps the program name', () => {
  const variants = ['2024 합성 청소년 AI 경진대회', '제12회 합성 청소년 AI 경진대회', '합성 청소년 AI 경진대회 12th',
    '2025년도 합성 청소년 AI경진대회', '제 13 회 합성 청소년 AI 경진대회 (2025~26)', '합성 청소년 AI 경진대회 시즌 3'];
  const keys = variants.map(title => normalizeTitle(title));
  assert.ok(keys.every(item => item.key === '합성청소년ai경진대회' && item.marked), JSON.stringify(keys));
  assert.notEqual(normalizeTitle('합성 청소년 AI 해커톤').key, keys[0].key);
  assert.deepEqual(normalizeTitle('합성 청소년 AI 경진대회'), { key: '합성청소년ai경진대회', marked: false });
  // Words that merely contain 회/기 after a number are not round tokens.
  assert.equal(normalizeTitle('1기업 지원 공모').key, '1기업지원공모');
});

test('groups the same program across years and keeps different hosts and similar titles apart', () => {
  const snapshots = [
    edition2025,
    opp({ id: 'OPP-24', title: '제11회 합성 청소년 AI 경진대회', host: 'www.contest.example.org', observedAt: '2024-03-01T09:00:00+09:00' }),
    opp({ id: 'OPP-23', title: '합성 청소년 AI 경진대회 10th', observedAt: '2023-03-05T09:00:00+09:00' }),
    opp({ id: 'OPP-other-host', title: '2025 합성 청소년 AI 경진대회', host: 'copycat.example.com', observedAt: '2025-03-03T09:00:00+09:00' }),
    opp({ id: 'OPP-hackathon', title: '2025 합성 청소년 AI 해커톤', observedAt: '2025-03-04T09:00:00+09:00' }),
    opp({ id: 'OPP-scholarship', title: '2025 합성 청소년 AI 경진대회', category: 'scholarship', observedAt: '2025-03-04T09:00:00+09:00' }),
    opp({ id: 'OPP-dup', title: '2024 합성 청소년 AI 경진대회', state: 'merged', observedAt: '2024-05-01T09:00:00+09:00' }),
  ];
  const series = groupSeries(snapshots);
  const main = series.find(item => item.key === seriesKey(edition2025));
  assert.deepEqual(main.editions.map(edition => [edition.opportunityId, edition.year]), [['OPP-23', 2023], ['OPP-24', 2024], ['OPP-25', 2025]]);
  assert.equal(main.host, 'contest.example.org');
  assert.equal(series.length, 4, 'other host, hackathon and other category stay separate; merged duplicate ignored');
  assert.ok(series.every(item => item === main || item.editions.length === 1));
});

test('several revisions of one opportunity form one edition: first seen date, latest deadlines', () => {
  const first = opp({ id: 'OPP-25', observedAt: '2025-03-02T10:00:00+09:00', deadlines: [['application', '2025-04-10']] });
  const second = opp({ id: 'OPP-25', revision: 2, observedAt: '2025-03-20T10:00:00+09:00', deadlines: [['application', '2025-04-17']] });
  const [series] = groupSeries([second, first]);
  assert.equal(series.editions.length, 1);
  assert.equal(series.editions[0].noticeDate, '2025-03-02');
  assert.equal(series.editions[0].revision, 2);
  assert.deepEqual(series.editions[0].deadlines, [{ type: 'application', date: '2025-04-17', time: null }]);
});

test('single past edition gives an explicitly marked low-confidence estimate one year later', () => {
  const [result] = estimateRecurrences([edition2025], { now: at('2026-01-15T12:00:00+09:00') });
  assert.equal(result.status, 'estimated');
  const { estimate } = result;
  assert.equal(estimate.estimated, true);
  assert.equal(estimate.official, false);
  assert.equal(estimate.label, '예상');
  assert.equal(estimate.targetYear, 2026);
  assert.deepEqual(estimate.notice, { from: '2026-03-02', to: '2026-03-02' });
  assert.deepEqual(estimate.deadlines, [{ type: 'application', from: '2026-04-10', to: '2026-04-10', precision: 'date', typicalTime: null }]);
  assert.deepEqual(estimate.basis, [{ opportunityId: 'OPP-25', revision: 1, year: 2025, noticeDate: '2025-03-02', title: '2025 합성 청소년 AI 경진대회' }]);
  assert.equal(estimate.confidence, 'low');
  assert.deepEqual(estimate.confidenceReasons, ['single_edition']);
});

test('29 February maps to 28 February and a timed deadline is estimated at date precision', () => {
  assert.equal(shiftYears('2024-02-29', 1), '2025-02-28');
  assert.equal(shiftYears('2024-02-29', 4), '2028-02-29');
  const leap = opp({ id: 'OPP-L', title: '2024 합성 수학 경시', observedAt: '2024-02-29T09:00:00+09:00',
    deadlines: [['application', '2024-02-29', '2024-02-29T18:00:00+09:00']] });
  const [{ estimate }] = estimateRecurrences([leap], { now: at('2024-12-01T00:00:00+09:00') });
  assert.equal(estimate.targetYear, 2025);
  assert.deepEqual(estimate.notice, { from: '2025-02-28', to: '2025-02-28' });
  assert.deepEqual(estimate.deadlines, [{ type: 'application', from: '2025-02-28', to: '2025-02-28', precision: 'date', typicalTime: '18:00' }]);
});

test('a deadline in the following January stays after the notice across the year boundary', () => {
  const winter = opp({ id: 'OPP-W', title: '제5회 합성 겨울 공모전', observedAt: '2025-11-30T16:00:00Z', // 2025-12-01 in Seoul
    deadlines: [['submission', '2026-01-15', '2026-01-15T14:59:00Z']] });
  const [{ estimate }] = estimateRecurrences([winter], { now: at('2026-06-01T00:00:00+09:00') });
  assert.equal(estimate.targetYear, 2026);
  assert.deepEqual(estimate.notice, { from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(estimate.deadlines[0], { type: 'submission', from: '2027-01-15', to: '2027-01-15', precision: 'date', typicalTime: '23:59' });
});

test('several past years give a range and higher confidence from consecutive editions', () => {
  const editions = [
    opp({ id: 'OPP-23', observedAt: '2023-03-05T09:00:00+09:00', deadlines: [['application', '2023-04-10', '2023-04-10T18:00:00+09:00']] }),
    opp({ id: 'OPP-24', observedAt: '2024-03-01T09:00:00+09:00', deadlines: [['application', '2024-04-05', '2024-04-05T17:00:00+09:00']] }),
    opp({ id: 'OPP-25', observedAt: '2025-03-10T09:00:00+09:00', deadlines: [['application', '2025-04-12', '2025-04-12T18:00:00+09:00']] }),
  ];
  const now = at('2026-01-10T00:00:00+09:00');
  const [{ estimate }] = estimateRecurrences(editions, { now });
  assert.deepEqual(estimate.notice, { from: '2026-03-01', to: '2026-03-10' });
  assert.deepEqual(estimate.deadlines, [{ type: 'application', from: '2026-04-05', to: '2026-04-12', precision: 'date', typicalTime: null }]);
  assert.deepEqual(estimate.basis.map(item => item.opportunityId), ['OPP-23', 'OPP-24', 'OPP-25']);
  assert.equal(estimate.confidence, 'high');
  assert.equal(estimate.consecutiveYears, 3);

  const [{ estimate: two }] = estimateRecurrences(editions.slice(1), { now });
  assert.equal(two.confidence, 'medium');

  const [{ estimate: gap }] = estimateRecurrences(editions.slice(0, 2), { now });
  assert.equal(gap.targetYear, 2026, 'a missed year rolls forward to the current cycle');
  assert.equal(gap.confidence, 'low');
  assert.deepEqual(gap.confidenceReasons, ['missed_years']);
});

test('the target cycle skips a year whose estimated window has already passed', () => {
  const [{ estimate }] = estimateRecurrences([edition2025], { now: at('2026-05-01T00:00:00+09:00') });
  assert.equal(estimate.targetYear, 2027);
  assert.deepEqual(estimate.notice, { from: '2027-03-02', to: '2027-03-02' });
});

test('an official notice for the current cycle supersedes the estimate', () => {
  const now = at('2026-02-10T09:00:00+09:00');
  assert.equal(recurrenceAlerts([edition2025], { now }).length, 1);
  const official = opp({ id: 'OPP-26', title: '2026 합성 청소년 AI 경진대회', observedAt: '2026-02-05T09:00:00+09:00',
    deadlines: [['application', '2026-04-08']] });
  const [result] = estimateRecurrences([edition2025, official], { now });
  assert.equal(result.status, 'superseded');
  assert.equal(result.estimate, null);
  assert.deepEqual(result.supersededBy, { opportunityId: 'OPP-26', revision: 1, year: 2026 });
  assert.deepEqual(recurrenceAlerts([edition2025, official], { now }), []);

  // Once that cycle is over, the next estimate uses both editions.
  const [later] = estimateRecurrences([edition2025, official], { now: at('2026-05-01T00:00:00+09:00') });
  assert.equal(later.status, 'estimated');
  assert.equal(later.estimate.targetYear, 2027);
  assert.deepEqual(later.estimate.notice, { from: '2027-02-05', to: '2027-03-02' });
});

test('non-recurring and irregular programs give no estimate', () => {
  const oneOff = opp({ id: 'OPP-1', title: '합성 지역 아이디어 공모', observedAt: '2025-05-01T09:00:00+09:00' });
  const twice = [
    opp({ id: 'OPP-a', title: '2025 합성 모의 창업', observedAt: '2025-03-01T09:00:00+09:00' }),
    opp({ id: 'OPP-b', title: '2025 합성 모의 창업', observedAt: '2025-09-01T09:00:00+09:00' }),
  ];
  const statuses = estimateRecurrences([oneOff, ...twice], { now: at('2026-01-01T00:00:00+09:00') })
    .map(item => [item.title, item.status, item.estimate]);
  assert.deepEqual(statuses.sort(), [['2025 합성 모의 창업', 'irregular', null], ['합성 지역 아이디어 공모', 'not_recurring', null]].sort());
});

test('alerts list only estimates whose notice window starts within the window, marked as estimates', () => {
  assert.deepEqual(recurrenceAlerts([edition2025], { now: at('2026-01-15T00:00:00+09:00') }), [], '46 days ahead');
  const [early] = recurrenceAlerts([edition2025], { now: at('2026-01-15T00:00:00+09:00'), withinDays: 60 });
  assert.equal(early.startsInDays, 46);

  const [alert] = recurrenceAlerts([edition2025], { now: at('2026-02-01T00:00:00+09:00') });
  assert.equal(alert.kind, 'recurrence.expected');
  assert.equal(alert.estimated, true);
  assert.equal(alert.label, '예상');
  assert.equal(alert.startsInDays, 29);
  assert.equal(alert.dedupeKey, `recurrence:${seriesKey(edition2025)}:2026`);
  assert.match(alert.message, /^\[예상\] /u);
  assert.match(alert.message, /공식 일정이 아닙니다/u);
  assert.doesNotMatch(alert.message, /확정/u);

  // The estimated notice date has passed without a notice but the estimated deadline has not: still alerted.
  const [open] = recurrenceAlerts([edition2025], { now: at('2026-03-20T00:00:00+09:00') });
  assert.equal(open.startsInDays, 0);
  assert.throws(() => recurrenceAlerts([edition2025], { now: at('2026-03-20T00:00:00+09:00'), withinDays: -1 }), TypeError);
});

test('pure and deterministic: frozen input, same output on repeat', () => {
  const input = deepFreeze([edition2025, opp({ id: 'OPP-24', observedAt: '2024-03-01T09:00:00+09:00' })].map(item => structuredClone(item)));
  const now = at('2026-02-20T00:00:00+09:00');
  assert.deepEqual(recurrenceAlerts(input, { now }), recurrenceAlerts(input, { now }));
  assert.equal(recurrenceAlerts(input, { now }).length, 1);
});

// P1-G2: the same rules over snapshots read from the opportunity revision ledger.
test('recurrenceAlertsFromStore reads latest and first revisions from the ledger and matches the full history', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let clock = at('2024-03-02T10:00:00+09:00');
  const ledger = new OpportunityRevisionStore(db, 'synthetic', { clock: () => clock });
  const input = ({ id, title, observedAt, date, state = 'open' }) => ({
    schemaVersion: 1, opportunityId: id, state, category: 'contest', title,
    sourceRefs: [{ kind: 'official', url: `https://contest.example.org/notice/${id}`, checkedAt: observedAt }],
    observedAt, verifiedAt: observedAt, eligibility: [],
    deadlines: [{ deadlineId: `DL-application-${id}`, type: 'application', date, datetime: null, timezone: 'Asia/Seoul',
      precision: 'date', evidenceRefs: ['ev:synthetic'], state: 'confirmed' }],
  });
  const ingest = item => { clock = at(item.observedAt); return ledger.ingest(input(item)).snapshot; };
  ingest({ id: 'OPP-24', title: '2024 합성 청소년 AI 경진대회', observedAt: '2024-03-02T10:00:00+09:00', date: '2024-04-08' });
  ingest({ id: 'OPP-24', title: '2024 합성 청소년 AI 경진대회', observedAt: '2024-03-20T10:00:00+09:00', date: '2024-04-12' });
  ingest({ id: 'OPP-24', title: '2024 합성 청소년 AI 경진대회', observedAt: '2024-04-13T10:00:00+09:00', date: '2024-04-12', state: 'closed' });
  ingest({ id: 'OPP-25', title: '2025 합성 청소년 AI 경진대회', observedAt: '2025-03-03T10:00:00+09:00', date: '2025-04-11' });
  ingest({ id: 'OPP-other', title: '합성 해커톤', observedAt: '2025-06-01T10:00:00+09:00', date: '2025-07-01' });

  const snapshots = [...ledgerSnapshots(ledger)];
  assert.deepEqual(snapshots.map(item => [item.opportunityId, item.revision]),
    [['OPP-24', 1], ['OPP-24', 3], ['OPP-25', 1], ['OPP-other', 1]]);
  const now = at('2026-02-20T09:00:00+09:00');
  const fullHistory = ['OPP-24', 'OPP-25', 'OPP-other'].flatMap(id => [...ledger.eachRevision(id)]);
  assert.equal(fullHistory.length, 5);
  const alerts = recurrenceAlertsFromStore(ledger, { now });
  assert.deepEqual(alerts, recurrenceAlerts(fullHistory, { now }));
  assert.equal(alerts.length, 1);
  const [alert] = alerts;
  assert.equal(alert.estimated, true);
  assert.equal(alert.estimate.targetYear, 2026);
  // Notice date from the first revision's observedAt; deadline from the latest revision.
  assert.deepEqual(alert.estimate.basis.map(item => [item.opportunityId, item.revision, item.noticeDate]),
    [['OPP-24', 3, '2024-03-02'], ['OPP-25', 1, '2025-03-03']]);
  assert.deepEqual(alert.estimate.notice, { from: '2026-03-02', to: '2026-03-03' });
  assert.deepEqual(alert.estimate.deadlines.map(item => [item.type, item.from, item.to]), [['application', '2026-04-11', '2026-04-12']]);
  assert.deepEqual(recurrenceAlertsFromStore(new OpportunityRevisionStore(db, 'synthetic-empty'), { now }), []);
});
