// X-2: RFC 5545 serializer for the opportunity deadline feed. Synthetic opportunities only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CANCELLED_RETENTION_MS, escapeText, foldLine, renderCalendar, withdrawnDeadlines} from '../src/notify/ics.mjs';
import {validateContract} from '../src/contract-validate.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/opportunity/' + name, import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-02T12:00:00+09:00');
const octets = line => Buffer.byteLength(line, 'utf8');
const unfold = text => text.replace(/\r\n /gu, '');

function opportunity(overrides = {}) {
  return {
    schemaVersion: 1, opportunityId: 'OPP-9', revision: 3, state: 'open', category: 'contest', title: '합성 공모전',
    sourceRefs: [{kind: 'mirror', url: 'https://example.org/mirror/9', checkedAt: '2026-12-01T09:00:00+09:00'},
      {kind: 'official', url: 'https://example.org/contest/9?a=1&b=2', checkedAt: '2026-12-01T09:00:00+09:00'}],
    observedAt: '2026-12-01T09:00:00+09:00', verifiedAt: '2026-12-01T09:00:00+09:00', eligibility: [],
    deadlines: [
      {deadlineId: 'DL-submission-9', type: 'submission', date: '2026-12-31', datetime: null, timezone: 'Asia/Seoul',
        precision: 'date', evidenceRefs: ['ev:1'], state: 'confirmed', changedAtRevision: 3},
      {deadlineId: 'DL-application-9', type: 'application', date: '2026-12-20', datetime: '2026-12-20T09:00:00Z',
        timezone: 'Asia/Seoul', precision: 'minute', evidenceRefs: ['ev:1'], state: 'confirmed', changedAtRevision: 1},
      {deadlineId: 'DL-result-9', type: 'result', date: null, datetime: null, timezone: 'Asia/Seoul',
        precision: 'unknown', evidenceRefs: [], state: 'unknown'},
    ],
    revisionReason: 'deadline_changed', updatedAt: '2026-12-02T09:30:00+09:00',
    ...overrides,
  };
}

test('synthetic inputs satisfy the v1 opportunity contract', () => {
  assert.ok(validateContract('opportunity', opportunity()));
  assert.ok(validateContract('opportunity', opportunity({state: 'cancelled'})));
});

test('golden calendar: CRLF, header, VTIMEZONE, date-only vs timed events, sequence and status', () => {
  const expected = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Career On//Opportunity Deadlines//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'NAME:Career On 마감',
    'X-WR-CALNAME:Career On 마감',
    'X-WR-TIMEZONE:Asia/Seoul',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'END:STANDARD',
    'END:VTIMEZONE',
    // Sorted by UID: DL-application-9 before DL-submission-9.
    'BEGIN:VEVENT',
    'UID:DL-application-9@career-on',
    'DTSTAMP:20261202T003000Z',
    'SEQUENCE:3',
    'DTSTART;TZID=Asia/Seoul:20261220T180000',
    'SUMMARY:[접수 마감] 합성 공모전',
    'URL:https://example.org/contest/9?a=1&b=2',
    'DESCRIPTION:공식 공고: https://example.org/contest/9?a=1&b=2',
    'STATUS:CONFIRMED',
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:DL-submission-9@career-on',
    'DTSTAMP:20261202T003000Z',
    'SEQUENCE:3',
    'DTSTART;VALUE=DATE:20261231',
    'DTEND;VALUE=DATE:20270101',
    'SUMMARY:[제출 마감] 합성 공모전',
    'URL:https://example.org/contest/9?a=1&b=2',
    'DESCRIPTION:공식 공고: https://example.org/contest/9?a=1&b=2',
    'STATUS:CONFIRMED',
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n';
  const ics = renderCalendar([opportunity()], {now: NOW});
  assert.equal(ics, expected);
  // Every line ends in CRLF; no bare LF or CR anywhere.
  assert.equal(ics.replace(/\r\n/gu, '').includes('\n') || ics.replace(/\r\n/gu, '').includes('\r'), false);
  // Deterministic: the same input renders the same bytes (the route's ETag depends on it).
  assert.equal(renderCalendar([opportunity()], {now: NOW}), ics);
});

test('date-only deadlines are all-day events; the contract fixture renders both precisions', () => {
  const ics = unfold(renderCalendar([fixture('date-only-and-datetime-deadlines.json')], {now: NOW}));
  assert.match(ics, /UID:DL-school_nomination-2@career-on\r\nDTSTAMP:20261202T000000Z\r\nSEQUENCE:1\r\nDTSTART;VALUE=DATE:20261214\r\nDTEND;VALUE=DATE:20261215\r\n/u);
  assert.match(ics, /UID:DL-application-2@career-on\r\nDTSTAMP:20261202T000000Z\r\nSEQUENCE:1\r\nDTSTART;TZID=Asia\/Seoul:20261220T180000\r\nSUMMARY/u);
  // Event starts are never floating or UTC (only the VTIMEZONE rule has a plain DTSTART).
  for (const event of ics.split('BEGIN:VEVENT').slice(1)) assert.doesNotMatch(event, /DTSTART:\d/u);
  // A calendar with only date-only events has no VTIMEZONE.
  const dateOnly = renderCalendar([opportunity({deadlines: [opportunity().deadlines[0]]})], {now: NOW});
  assert.doesNotMatch(dateOnly, /VTIMEZONE/u);
  // Month and leap-year boundaries for DTEND.
  const leap = renderCalendar([opportunity({deadlines: [{...opportunity().deadlines[0], date: '2028-02-28'}]})], {now: NOW});
  assert.match(leap, /DTSTART;VALUE=DATE:20280228\r\nDTEND;VALUE=DATE:20280229\r\n/u);
});

test('deadlines without a date, tombstones and invalid sources produce no event', () => {
  const ics = renderCalendar([opportunity(), fixture('tombstone.json'), fixture('deadline-conflict.json')], {now: NOW});
  assert.doesNotMatch(ics, /DL-result-9/u);
  assert.equal((ics.match(/BEGIN:VEVENT/gu) ?? []).length, 2 + 1); // deadline-conflict.json keeps its one confirmed deadline
  const empty = renderCalendar([], {now: NOW});
  assert.match(empty, /^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/u);
  assert.doesNotMatch(empty, /VEVENT|VTIMEZONE/u);
  // An unsafe URL is never written unescaped; the event keeps no URL.
  const unsafe = renderCalendar([opportunity({sourceRefs: [{kind: 'official', url: 'https://example.org/a\r\nX-INJECT:1', checkedAt: '2026-12-01T09:00:00+09:00'}]})], {now: NOW});
  assert.doesNotMatch(unsafe, /X-INJECT|URL:/u);
  assert.throws(() => renderCalendar([], {}), /now/u);
});

test('cancelled and merged opportunities stay as STATUS:CANCELLED for 30 days, then disappear', () => {
  const updated = Date.parse('2026-12-02T09:30:00+09:00');
  const cancelled = opportunity({state: 'cancelled', revision: 4});
  const within = renderCalendar([cancelled], {now: updated + CANCELLED_RETENTION_MS});
  assert.equal((within.match(/STATUS:CANCELLED/gu) ?? []).length, 2);
  assert.match(within, /SEQUENCE:4/u);
  assert.doesNotMatch(within, /STATUS:CONFIRMED/u);
  assert.doesNotMatch(renderCalendar([cancelled], {now: updated + CANCELLED_RETENTION_MS + 1}), /VEVENT/u);
  const merged = opportunity({state: 'merged', mergedInto: 'OPP-1'});
  assert.match(renderCalendar([merged], {now: NOW}), /STATUS:CANCELLED/u);
  assert.match(renderCalendar([opportunity({state: 'needs_review'})], {now: NOW}), /STATUS:TENTATIVE/u);
  assert.match(renderCalendar([opportunity({state: 'closed'})], {now: NOW}), /STATUS:CONFIRMED/u);
});

test('TEXT escaping: backslash, semicolon, comma, newlines; control characters dropped', () => {
  assert.equal(escapeText('a\\b;c,d\ne\r\nf\rg'), 'a\\\\b\\;c\\,d\\ne\\nf\\ng');
  assert.equal(escapeText('x\u0000\u0007y\tz'), 'xy\tz');
  const ics = unfold(renderCalendar([opportunity({title: '공모전, 1차; 본선\\결선\n안내'})], {now: NOW}));
  assert.match(ics, /SUMMARY:\[제출 마감\] 공모전\\, 1차\\; 본선\\\\결선\\n안내\r\n/u);
});

test('folding: at most 75 octets per line, continuation starts with one space, multi-byte characters intact', () => {
  assert.equal(foldLine('SUMMARY:short'), 'SUMMARY:short');
  const ascii = 'X'.repeat(75);
  assert.equal(foldLine(ascii), ascii);
  assert.equal(foldLine(ascii + 'Y'), ascii + '\r\n Y');
  // 8 ASCII octets + 40 Hangul syllables (3 octets each): 74 octets fit on the first line (22 syllables),
  // then 1 + 24*3 = 73 octets per continuation line.
  const korean = 'SUMMARY:' + '가'.repeat(40);
  const folded = foldLine(korean);
  assert.equal(folded, 'SUMMARY:' + '가'.repeat(22) + '\r\n ' + '가'.repeat(18));
  // Emoji (4 octets, surrogate pair in JS) and mixed text.
  const mixed = 'DESCRIPTION:' + 'ab가😀'.repeat(30);
  const lines = foldLine(mixed).split('\r\n');
  for (const [index, line] of lines.entries()) {
    assert.ok(octets(line) <= 75, 'line ' + index + ' has ' + octets(line) + ' octets');
    if (index > 0) assert.equal(line[0], ' ');
    assert.ok(line.isWellFormed(), 'line ' + index + ' splits a surrogate pair');
  }
  assert.ok(lines.length > 2);
  assert.equal(unfold(lines.join('\r\n')), mixed);
  // Whole calendars: every physical line within 75 octets, unfolding restores the long Korean title.
  const title = '아주 긴 합성 공모전 제목 '.repeat(12).trim();
  const ics = renderCalendar([opportunity({title})], {now: NOW});
  for (const line of ics.split('\r\n')) assert.ok(octets(line) <= 75);
  assert.ok(unfold(ics).includes('SUMMARY:[제출 마감] ' + title + '\r\n'));
});

test('feed contains only title, deadline and official link (no eligibility, evidence or personal fields)', () => {
  const ics = unfold(renderCalendar([fixture('date-only-and-datetime-deadlines.json')], {now: NOW}));
  assert.doesNotMatch(ics, /school_level|high_school|ev:official|eligibility|verifiedAt|ATTENDEE|ORGANIZER|usr_/u);
  const properties = new Set(ics.split('\r\n').filter(Boolean).map(line => line.split(/[:;]/u)[0]));
  assert.deepEqual([...properties].sort(), ['BEGIN', 'CALSCALE', 'DESCRIPTION', 'DTEND', 'DTSTAMP', 'DTSTART', 'END', 'METHOD', 'NAME', 'PRODID',
    'REFRESH-INTERVAL', 'SEQUENCE', 'STATUS', 'SUMMARY', 'TRANSP', 'TZID', 'TZNAME', 'TZOFFSETFROM', 'TZOFFSETTO', 'UID', 'URL', 'VERSION',
    'X-PUBLISHED-TTL', 'X-WR-CALNAME', 'X-WR-TIMEZONE']);
});

// P1-G2: dates withdrawn by a later revision (removed, unknown or conflict) become STATUS:CANCELLED.
const DAY = 24 * 60 * 60 * 1000;
const dl = (deadlineId, date, changedAtRevision = 1) => ({deadlineId, type: 'submission', date, datetime: null,
  timezone: 'Asia/Seoul', precision: 'date', evidenceRefs: ['ev:1'], state: 'confirmed', changedAtRevision});
const undated = (deadlineId, state = 'unknown') => ({deadlineId, type: 'application', date: null, datetime: null,
  timezone: 'Asia/Seoul', precision: 'unknown', evidenceRefs: state === 'conflict' ? ['ev:1', 'ev:2'] : [], state});
const revisionAt = (revision, updatedAt, deadlines, overrides = {}) =>
  opportunity({revision, updatedAt, deadlines, revisionReason: revision === 1 ? 'initial' : 'deadline_changed', ...overrides});

test('withdrawnDeadlines: removed, unknown and conflicting dates are withdrawn at the revision that dropped them', () => {
  const history = [ // newest first
    revisionAt(4, '2026-12-10T09:00:00+09:00', [dl('DL-kept', '2026-12-31'), undated('DL-unknown'), undated('DL-conflict', 'conflict')],
      {title: '합성 공모전 (제목 수정)'}),
    revisionAt(3, '2026-12-08T09:00:00+09:00', [dl('DL-kept', '2026-12-31'), undated('DL-unknown'), undated('DL-conflict', 'conflict')]),
    revisionAt(2, '2026-12-05T09:00:00+09:00', [dl('DL-kept', '2026-12-31'), dl('DL-removed', '2026-12-15'), dl('DL-unknown', '2026-12-21', 2),
      dl('DL-conflict', '2026-12-22')]),
    revisionAt(1, '2026-12-01T09:00:00+09:00', [dl('DL-kept', '2026-12-30'), dl('DL-removed', '2026-12-14'), dl('DL-unknown', '2026-12-20'),
      dl('DL-never-dated', null)].map(item => (item.date === null ? undated(item.deadlineId) : item))),
  ];
  for (const item of history) assert.ok(validateContract('opportunity', item), 'synthetic revision ' + item.revision);
  const now = Date.parse('2026-12-11T09:00:00+09:00');
  const withdrawn = withdrawnDeadlines(history, {now});
  assert.deepEqual(withdrawn.map(item => [item.deadline.deadlineId, item.deadline.date, new Date(item.withdrawnAt).toISOString()]), [
    // Last dated version (revision 2), withdrawn by revision 3.
    ['DL-removed', '2026-12-15', '2026-12-08T00:00:00.000Z'],
    ['DL-unknown', '2026-12-21', '2026-12-08T00:00:00.000Z'],
    ['DL-conflict', '2026-12-22', '2026-12-08T00:00:00.000Z'],
  ]);
  assert.ok(withdrawn.every(item => item.opportunity === history[0]));

  const ics = unfold(renderCalendar([history[0]], {now, withdrawn}));
  const event = uid => ics.slice(ics.indexOf('UID:' + uid + '@career-on'), ics.indexOf('END:VEVENT', ics.indexOf('UID:' + uid + '@career-on')));
  assert.match(event('DL-kept'), /DTSTART;VALUE=DATE:20261231[\s\S]*STATUS:CONFIRMED/u);
  for (const [uid, date] of [['DL-removed', '20261215'], ['DL-unknown', '20261221'], ['DL-conflict', '20261222']]) {
    const lines = event(uid);
    assert.match(lines, new RegExp('DTSTART;VALUE=DATE:' + date), uid);
    assert.match(lines, /SEQUENCE:4\r\n/u, uid);
    assert.match(lines, /DTSTAMP:20261210T000000Z/u, uid);
    assert.match(lines, /SUMMARY:\[제출 마감\] 합성 공모전 \(제목 수정\)/u, uid);
    assert.match(lines, /STATUS:CANCELLED/u, uid);
  }
  assert.doesNotMatch(ics, /DL-never-dated/u);
  assert.equal((ics.match(/BEGIN:VEVENT/gu) ?? []).length, 4);

  // Retention: kept for 30 days after the withdrawing revision, then gone (in both the scan and the renderer).
  const withdrawnAt = Date.parse('2026-12-08T09:00:00+09:00');
  assert.equal(withdrawnDeadlines(history, {now: withdrawnAt + CANCELLED_RETENTION_MS}).length, 3);
  assert.deepEqual(withdrawnDeadlines(history, {now: withdrawnAt + CANCELLED_RETENTION_MS + 1}), []);
  const late = renderCalendar([history[0]], {now: withdrawnAt + CANCELLED_RETENTION_MS + 1, withdrawn});
  assert.equal((late.match(/BEGIN:VEVENT/gu) ?? []).length, 1);
  assert.doesNotMatch(late, /STATUS:CANCELLED/u);
});

test('withdrawnDeadlines: a re-dated deadline uses its last date; a single revision or a dated latest withdraws nothing', () => {
  const history = [
    revisionAt(4, '2026-12-20T09:00:00+09:00', []),
    revisionAt(3, '2026-12-15T09:00:00+09:00', [dl('DL-x', '2027-01-10', 3)]),
    revisionAt(2, '2026-12-10T09:00:00+09:00', [undated('DL-x')]),
    revisionAt(1, '2026-12-05T09:00:00+09:00', [dl('DL-x', '2027-01-05')]),
  ];
  const now = Date.parse('2026-12-21T09:00:00+09:00');
  assert.deepEqual(withdrawnDeadlines(history, {now}).map(item => [item.deadline.date, item.withdrawnAt]),
    [['2027-01-10', Date.parse('2026-12-20T09:00:00+09:00')]]);
  assert.deepEqual(withdrawnDeadlines(history.slice(1), {now}), [], 'the latest revision dates it again');
  assert.deepEqual(withdrawnDeadlines(history.slice(3), {now}), []);
  assert.deepEqual(withdrawnDeadlines([], {now}), []);
  assert.throws(() => withdrawnDeadlines(history, {}), /now/u);
});

test('withdrawnDeadlines stops reading history at the retention cut-off', () => {
  const latest = revisionAt(3, '2026-12-01T09:00:00+09:00', []);
  const old = revisionAt(2, '2026-09-01T09:00:00+09:00', []);
  let read = 0;
  function* lazy() {
    for (const item of [latest, old]) { read += 1; yield item; }
    throw new Error('read past the retention window');
  }
  assert.deepEqual(withdrawnDeadlines(lazy(), {now: Date.parse('2026-12-02T09:00:00+09:00')}), []);
  assert.equal(read, 2, 'stops before the third revision');
  assert.equal(DAY * 30, CANCELLED_RETENTION_MS);
});
