// RFC 5545 serializer for the opportunity deadline feed (X-2, docs/program/API.md §2.2.11).
// Pure and deterministic: the same opportunities and `now` always give the same bytes, so the feed
// route can use a digest of the body as its ETag.
//
// - CRLF line endings; content lines folded at 75 octets (UTF-8, never inside a multi-byte character).
// - TEXT values escape backslash, semicolon, comma and newlines; other control characters are dropped.
// - One VEVENT per dated deadline. UID `<deadlineId>@career-on`, SEQUENCE = opportunity revision,
//   DTSTAMP = opportunity updatedAt in UTC.
// - precision `date`:   DTSTART;VALUE=DATE:YYYYMMDD and DTEND;VALUE=DATE:<next day> (all-day, RFC 5545 §3.6.1).
// - precision `minute`: DTSTART;TZID=Asia/Seoul:YYYYMMDDTHHMMSS (point in time, no DTEND), with a VTIMEZONE
//   for Asia/Seoul (fixed +09:00, no DST since 1988) emitted whenever a timed event is present.
// - Deadlines without a date (state unknown/conflict) are omitted: there is nothing to put on a calendar.
// - A deadline that had a date in an earlier revision and is removed, or no longer dated, in the latest revision
//   is sent as STATUS:CANCELLED with its last date (SEQUENCE = latest revision) for 30 days after the revision
//   that dropped the date (withdrawnDeadlines), so subscribed calendars remove it instead of keeping a stale date.
// - Opportunities in state `cancelled` or `merged` keep their events as STATUS:CANCELLED for 30 days after
//   updatedAt, then disappear. Tombstones carry no deadlines and are skipped.
// Only the opportunity title, deadline and official link are written: no personal data.

export const ICS_TZID = 'Asia/Seoul';
export const CANCELLED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const PRODID = '-//Career On//Opportunity Deadlines//KO';
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const encoder = new TextEncoder();

const deadlineLabels = Object.freeze({
  application: '접수 마감',
  submission: '제출 마감',
  school_nomination: '학교 추천 마감',
  document: '서류 마감',
  announcement: '결과 발표',
});

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(value) {
  return String(value)
    .replace(/\r\n|\r|\n/gu, '\n')
    // Control characters other than TAB and the newline handled below are not allowed in TEXT.
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/gu, '')
    .replace(/\\/gu, '\\\\')
    .replace(/;/gu, '\\;')
    .replace(/,/gu, '\\,')
    .replace(/\n/gu, '\\n');
}

/**
 * Fold one content line (RFC 5545 §3.1): no physical line longer than 75 octets excluding CRLF; continuation
 * lines start with a single space, which counts towards their 75 octets. Splits only between code points.
 */
export function foldLine(line) {
  const parts = [];
  let current = '', size = 0, limit = 75;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > limit) {
      parts.push(current);
      current = ' ';
      size = 1;
      limit = 75;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n');
}

const pad = (n, width = 2) => String(n).padStart(width, '0');

function utcStamp(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
}

function seoulLocal(ms) {
  const d = new Date(ms + SEOUL_OFFSET_MS);
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
}

function dateValue(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  const format = ms => { const t = new Date(ms); return pad(t.getUTCFullYear(), 4) + pad(t.getUTCMonth() + 1) + pad(t.getUTCDate()); };
  return {start: format(start), end: format(start + 24 * 60 * 60 * 1000)};
}

function timeOf(value) {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw new TypeError('invalid timestamp');
  return ms;
}

// URI values are written unescaped (RFC 5545 §3.3.13), so anything that could break the line is refused.
const safeUrl = url => typeof url === 'string' && /^https?:\/\/[^\s\u0000-\u001F\u007F"<>\\]+$/u.test(url) ? url : null;

function officialLink(opportunity) {
  const refs = Array.isArray(opportunity.sourceRefs) ? opportunity.sourceRefs : [];
  const official = refs.find(ref => ref?.kind === 'official' && safeUrl(ref.url)) ?? refs.find(ref => safeUrl(ref?.url));
  return official ? official.url : null;
}

function statusOf(opportunity, now) {
  if (opportunity.state === 'cancelled' || opportunity.state === 'merged') {
    return now - timeOf(opportunity.updatedAt) <= CANCELLED_RETENTION_MS ? 'CANCELLED' : null;
  }
  if (opportunity.state === 'needs_review') return 'TENTATIVE';
  if (opportunity.state === 'open' || opportunity.state === 'closed') return 'CONFIRMED';
  return null; // tombstone or unknown state
}

const dated = deadline => deadline?.state === 'confirmed' &&
  ((deadline.precision === 'date' && typeof deadline.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(deadline.date)) ||
   (deadline.precision === 'minute' && typeof deadline.datetime === 'string'));

// One VEVENT for a dated deadline, presented with the (latest) opportunity snapshot's title, link and revision.
function deadlineEvent(opportunity, deadline, status) {
  if (!dated(deadline)) return null;
  let when;
  if (deadline.precision === 'date') {
    const {start, end} = dateValue(deadline.date);
    when = ['DTSTART;VALUE=DATE:' + start, 'DTEND;VALUE=DATE:' + end];
  } else {
    when = ['DTSTART;TZID=' + ICS_TZID + ':' + seoulLocal(timeOf(deadline.datetime))];
  }
  const link = officialLink(opportunity);
  const label = deadlineLabels[deadline.type] ?? deadline.type + ' 마감';
  return {
    uid: deadline.deadlineId + '@career-on',
    timed: deadline.precision === 'minute',
    lines: [
      'BEGIN:VEVENT',
      'UID:' + deadline.deadlineId + '@career-on',
      'DTSTAMP:' + utcStamp(timeOf(opportunity.updatedAt)),
      'SEQUENCE:' + opportunity.revision,
      ...when,
      'SUMMARY:' + escapeText('[' + label + '] ' + opportunity.title),
      ...(link ? ['URL:' + link, 'DESCRIPTION:' + escapeText('공식 공고: ' + link)] : []),
      'STATUS:' + status,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ],
  };
}

/** Content lines (unfolded) for the VEVENTs of one opportunity snapshot. */
export function opportunityEventLines(opportunity, {now}) {
  const status = statusOf(opportunity, now);
  if (status === null || !Array.isArray(opportunity.deadlines)) return [];
  return opportunity.deadlines.map(deadline => deadlineEvent(opportunity, deadline, status)).filter(Boolean);
}

/**
 * Deadlines that had a date in an earlier revision but are removed, `unknown` or `conflict` in the latest one.
 * `revisions` is the history of one opportunity, newest first (latest revision first). Each result is
 * `{opportunity: latest snapshot, deadline: the last dated version, withdrawnAt: ms}`, where `withdrawnAt` is
 * the updatedAt of the revision that dropped the date. Withdrawals older than CANCELLED_RETENTION_MS before
 * `now` are omitted; since revisions are read newest first, reading stops at the first revision that is too
 * old to matter, so a lazy iterable is consumed only as far as the retention window.
 */
export function withdrawnDeadlines(revisions, {now}) {
  if (!Number.isFinite(now)) throw new TypeError('now is required');
  const withdrawn = [];
  let latest = null, newer = null;
  const settled = new Set();
  for (const revision of revisions) {
    const deadlines = Array.isArray(revision?.deadlines) ? revision.deadlines : [];
    if (latest === null) {
      latest = revision;
      for (const deadline of deadlines) if (dated(deadline)) settled.add(deadline.deadlineId);
    } else {
      // A date this revision had and every newer one lacks was dropped by `newer`, at newer.updatedAt.
      const withdrawnAt = timeOf(newer.updatedAt);
      for (const deadline of deadlines) {
        if (!dated(deadline) || settled.has(deadline.deadlineId)) continue;
        settled.add(deadline.deadlineId);
        withdrawn.push({opportunity: latest, deadline, withdrawnAt});
      }
    }
    newer = revision;
    // Anything older could only have been dropped by this revision or an older one: outside the window.
    if (now - timeOf(newer.updatedAt) > CANCELLED_RETENTION_MS) break;
  }
  return withdrawn;
}

const vtimezone = [
  'BEGIN:VTIMEZONE',
  'TZID:' + ICS_TZID,
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0900',
  'TZOFFSETTO:+0900',
  'TZNAME:KST',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/**
 * Render a VCALENDAR from opportunity snapshots (contracts/v1 opportunity). Events are ordered by UID and a
 * repeated UID keeps only its first occurrence. `now` (ms) decides the cancellation window. `withdrawn`
 * (from withdrawnDeadlines) adds STATUS:CANCELLED events for dates an earlier revision had published.
 */
export function renderCalendar(opportunities, {now, name = 'Career On 마감', withdrawn = []} = {}) {
  if (!Number.isFinite(now)) throw new TypeError('now is required');
  const events = [];
  for (const opportunity of opportunities) events.push(...opportunityEventLines(opportunity, {now}));
  for (const {opportunity, deadline, withdrawnAt} of withdrawn) {
    const event = now - withdrawnAt <= CANCELLED_RETENTION_MS ? deadlineEvent(opportunity, deadline, 'CANCELLED') : null;
    if (event) events.push(event);
  }
  events.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const seen = new Set();
  const unique = events.filter(event => !seen.has(event.uid) && seen.add(event.uid));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:' + PRODID,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'NAME:' + escapeText(name),
    'X-WR-CALNAME:' + escapeText(name),
    'X-WR-TIMEZONE:' + ICS_TZID,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...(unique.some(event => event.timed) ? vtimezone : []),
    ...unique.flatMap(event => event.lines),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
