// Recurring opportunity detection and expected-next-timing estimate (F-6, REQ-FEAT-007).
//
// Rules only: deterministic, no network, no model calls. Input is a list of opportunity revision
// snapshots (contracts/v1 opportunity, as stored by OpportunityRevisionStore, P1-G); several revisions of
// the same opportunityId may be passed. Output never claims an official date: every estimate carries
// `estimated: true`, the label '예상', the past revisions it was derived from and a rule-based confidence.
// As soon as an official notice for the current cycle exists, the estimate is superseded by it.
//
// Grouping rules (a "series" is the same program across years):
//   1. Title normalisation: NFKC, lower case, year tokens removed ("2025", "2025년", "2025학년도",
//      "2025-2026", "2025~26"), round tokens removed ("제12회", "12회", "12회차", "제3기", "12th",
//      "season 3", "시즌3"), then every character that is not a letter or digit removed.
//   2. Host: the hostname of the `official` source ref (else the first source ref), lower case, without
//      a leading "www.". Opportunities without a parseable source URL are not grouped.
//   3. Series key = category + host + normalised title, compared exactly. No fuzzy matching: similar but
//      different titles, or the same title on a different host, stay separate.
//   4. Opportunities in state `merged` (duplicates) or `cancelled` are not evidence of timing.
//   5. A series is treated as recurring when it has editions in two or more distinct years, or a single
//      edition whose raw title carries a year or round token (it announces itself as a series).
//      Two editions in the same year means the program is not annual: no estimate (`irregular`).
//
// Timing rules:
//   - Edition year = Seoul year of the notice date. Notice date = Seoul date of the earliest `observedAt`
//     among that opportunity's revisions (the first time the notice was seen; a proxy for publication).
//   - Deadlines = confirmed, dated deadlines of the latest revision, by type. Timed deadlines are
//     estimated at date precision; a typical Seoul time is reported only when every basis deadline of that
//     type had the same time.
//   - A date is shifted to the target cycle by the year difference, keeping month and day and its offset
//     from the edition year (a January deadline of a December notice stays in the following January).
//     29 February becomes 28 February in a non-leap year.
//   - Basis = the latest up to three editions. Several editions give a range (earliest..latest shifted date).
//   - Target cycle = the first year after the latest edition whose estimated window has not ended by `now`.
//   - If the latest edition's window (notice date .. last deadline) has not ended by `now`, the current cycle
//     already has an official notice: status `superseded`, no estimate.
//   - Confidence: `high` = 3 consecutive annual editions ending the year before the target and notice
//     range at most 14 days; `medium` = at least 2 consecutive editions and range at most 31 days;
//     otherwise `low` (single edition, missed years, wide range).

export const ESTIMATE_LABEL = '예상';
export const DEFAULT_ALERT_WINDOW_DAYS = 30;
export const MAX_BASIS_EDITIONS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

const YEAR_TOKEN = /(?<!\d)(?:19|20)\d{2}(?:\s*[-~]\s*(?:(?:19|20)\d{2}|\d{2}))?(?!\d)\s*(?:학년도|년도|년)?/gu;
const ROUND_TOKENS = [
  /제\s*\d+\s*(?:회차|회|기)/gu,
  /(?<!\d)\d+\s*(?:회차|회|기)(?![가-힣])/gu,
  /(?<![a-z0-9])\d+\s*(?:st|nd|rd|th)(?![a-z])/gu,
  /(?:season|시즌)\s*\d+/gu,
];

/** Normalised series title and whether the raw title carried a year or round token. */
export function normalizeTitle(title) {
  let text = String(title ?? '').normalize('NFKC').toLowerCase();
  let marked = false;
  for (const pattern of [YEAR_TOKEN, ...ROUND_TOKENS]) {
    text = text.replace(pattern, () => { marked = true; return ' '; });
  }
  return { key: text.replace(/[^\p{L}\p{N}]+/gu, ''), marked };
}

/** Lower-case hostname of the official (else first) source ref without a leading "www.", or null. */
export function officialHost(opportunity) {
  const refs = Array.isArray(opportunity?.sourceRefs) ? opportunity.sourceRefs : [];
  const ref = refs.find(item => item?.kind === 'official' && URL.canParse(item.url ?? '')) ??
    refs.find(item => URL.canParse(item?.url ?? ''));
  if (!ref) return null;
  const host = new URL(ref.url).hostname.toLowerCase().replace(/^www\./u, '');
  return host || null;
}

/** Series key, or null when the opportunity cannot be grouped. */
export function seriesKey(opportunity) {
  const host = officialHost(opportunity);
  const { key } = normalizeTitle(opportunity?.title);
  if (!host || !key || typeof opportunity?.category !== 'string') return null;
  return `${opportunity.category}|${host}|${key}`;
}

// ---- calendar helpers (date strings are Seoul calendar dates, YYYY-MM-DD) ----

const pad = (n, width = 2) => String(n).padStart(width, '0');
const isLeap = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Seoul calendar date of an instant (ms or ISO timestamp). */
export function seoulDate(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) throw new TypeError('invalid timestamp');
  const d = new Date(ms + SEOUL_OFFSET_MS);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const dayNumber = date => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};
const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

/** Shift a date by whole years keeping month and day; 29 Feb becomes 28 Feb in a non-leap year. */
export function shiftYears(date, years) {
  const [y, m, d] = date.split('-').map(Number);
  const year = y + years;
  const day = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
  return `${pad(year, 4)}-${pad(m)}-${pad(day)}`;
}

const minDate = dates => dates.reduce((a, b) => (b < a ? b : a));
const maxDate = dates => dates.reduce((a, b) => (b > a ? b : a));

function seoulTime(datetime) {
  const d = new Date(Date.parse(datetime) + SEOUL_OFFSET_MS);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// ---- grouping ----

function editionOf(revisions) {
  const latest = revisions.reduce((a, b) => ((b.revision ?? 0) > (a.revision ?? 0) ? b : a));
  const firstSeen = minDate(revisions.map(item => seoulDate(item.observedAt)));
  const deadlines = (Array.isArray(latest.deadlines) ? latest.deadlines : [])
    .filter(item => item?.state === 'confirmed' && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(item.date))
    .map(item => ({
      type: item.type,
      date: item.date,
      time: item.precision === 'minute' && typeof item.datetime === 'string' ? seoulTime(item.datetime) : null,
    }));
  const end = maxDate([firstSeen, ...deadlines.map(item => item.date)]);
  return {
    opportunityId: latest.opportunityId,
    revision: latest.revision ?? null,
    title: latest.title,
    state: latest.state,
    year: Number(firstSeen.slice(0, 4)),
    noticeDate: firstSeen,
    deadlines,
    end,
    marked: normalizeTitle(latest.title).marked,
  };
}

/**
 * Group opportunity revision snapshots into series of the same program across years.
 * Returns [{ key, host, category, editions: [edition sorted by year] }], sorted by key.
 */
export function groupSeries(snapshots) {
  const byOpportunity = new Map();
  for (const snapshot of Array.isArray(snapshots) ? snapshots : []) {
    if (!snapshot || typeof snapshot.opportunityId !== 'string') continue;
    const list = byOpportunity.get(snapshot.opportunityId) ?? [];
    list.push(snapshot);
    byOpportunity.set(snapshot.opportunityId, list);
  }
  const series = new Map();
  for (const revisions of byOpportunity.values()) {
    const latest = revisions.reduce((a, b) => ((b.revision ?? 0) > (a.revision ?? 0) ? b : a));
    if (latest.state === 'merged' || latest.state === 'cancelled') continue;
    const key = seriesKey(latest);
    if (!key) continue;
    const valid = revisions.filter(item => Number.isFinite(Date.parse(item.observedAt)));
    if (!valid.length) continue;
    const entry = series.get(key) ?? { key, host: officialHost(latest), category: latest.category, editions: [] };
    entry.editions.push(editionOf(valid));
    series.set(key, entry);
  }
  return [...series.values()]
    .map(entry => ({ ...entry, editions: entry.editions.sort((a, b) => a.year - b.year || a.noticeDate.localeCompare(b.noticeDate)) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

// ---- estimate ----

function shiftedWindow(editions, targetYear) {
  const notice = editions.map(edition => shiftYears(edition.noticeDate, targetYear - edition.year));
  const types = new Map();
  for (const edition of editions) {
    for (const deadline of edition.deadlines) {
      const entry = types.get(deadline.type) ?? { dates: [], times: [] };
      entry.dates.push(shiftYears(deadline.date, targetYear - edition.year));
      entry.times.push(deadline.time);
      types.set(deadline.type, entry);
    }
  }
  const deadlines = [...types.entries()].map(([type, { dates, times }]) => {
    const sameTime = times.every(time => time !== null && time === times[0]);
    return { type, from: minDate(dates), to: maxDate(dates), precision: 'date', typicalTime: sameTime ? times[0] : null };
  }).sort((a, b) => a.from.localeCompare(b.from) || a.type.localeCompare(b.type));
  const noticeRange = { from: minDate(notice), to: maxDate(notice) };
  const end = maxDate([noticeRange.to, ...deadlines.map(item => item.to)]);
  return { notice: noticeRange, deadlines, end };
}

function confidenceOf(editions, targetYear, noticeSpan) {
  let consecutive = 0;
  for (let year = targetYear - 1; editions.some(edition => edition.year === year); year -= 1) consecutive += 1;
  const reasons = [];
  if (consecutive === 0) reasons.push('missed_years');
  if (editions.length === 1) reasons.push('single_edition');
  if (noticeSpan > 31) reasons.push('wide_range');
  let confidence = 'low';
  if (consecutive >= 3 && noticeSpan <= 14) confidence = 'high';
  else if (consecutive >= 2 && noticeSpan <= 31) confidence = 'medium';
  return { confidence, reasons, consecutiveYears: consecutive };
}

/**
 * Status of one series at `now`:
 *   { status: 'estimated', estimate } – no official notice for the coming cycle yet
 *   { status: 'superseded', supersededBy } – the current cycle's official notice exists
 *   { status: 'not_recurring' | 'irregular', estimate: null }
 */
export function estimateSeries(series, { now }) {
  const today = seoulDate(now);
  const { editions } = series;
  const years = new Set(editions.map(edition => edition.year));
  const base = { key: series.key, host: series.host, category: series.category, title: editions.at(-1)?.title ?? null };
  if (years.size !== editions.length) return { ...base, status: 'irregular', estimate: null };
  if (editions.length < 2 && !editions.some(edition => edition.marked)) return { ...base, status: 'not_recurring', estimate: null };

  const latest = editions.at(-1);
  if (latest.end >= today) {
    return {
      ...base, status: 'superseded', estimate: null,
      supersededBy: { opportunityId: latest.opportunityId, revision: latest.revision, year: latest.year },
    };
  }

  const basis = editions.slice(-MAX_BASIS_EDITIONS);
  let targetYear = latest.year + 1;
  let window = shiftedWindow(basis, targetYear);
  while (window.end < today) {
    targetYear += 1;
    window = shiftedWindow(basis, targetYear);
  }
  const { confidence, reasons, consecutiveYears } = confidenceOf(editions, targetYear, daysBetween(window.notice.from, window.notice.to));
  return {
    ...base,
    status: 'estimated',
    estimate: {
      estimated: true,
      official: false,
      label: ESTIMATE_LABEL,
      targetYear,
      notice: window.notice,
      deadlines: window.deadlines,
      basis: basis.map(({ opportunityId, revision, year, noticeDate, title }) => ({ opportunityId, revision, year, noticeDate, title })),
      confidence,
      confidenceReasons: reasons,
      consecutiveYears,
    },
  };
}

/** Recurrence status for every series found in the snapshots. */
export function estimateRecurrences(snapshots, { now }) {
  return groupSeries(snapshots).map(series => estimateSeries(series, { now }));
}

const deadlineLabels = Object.freeze({
  application: '접수 마감', submission: '제출 마감', school_nomination: '학교 추천 마감',
  document: '서류 마감', announcement: '결과 발표',
});

function alertMessage(title, estimate) {
  const { notice, targetYear } = estimate;
  const when = notice.from === notice.to ? `${notice.from} 무렵` : `${notice.from}~${notice.to} 무렵`;
  const first = estimate.deadlines[0];
  const deadline = first
    ? ` 마감(${deadlineLabels[first.type] ?? first.type})도 ${first.from === first.to ? first.from : `${first.from}~${first.to}`} 무렵으로 예상됩니다.`
    : '';
  return `[${ESTIMATE_LABEL}] ${title}: ${targetYear}년 공고가 ${when} 나올 것으로 예상됩니다.${deadline}` +
    ' 지난 공고 기록으로 추정한 시기이며 공식 일정이 아닙니다. 공식 공고가 올라오면 그 일정으로 바뀝니다.';
}

/**
 * Alert candidates for the notification path: series without a current-cycle notice whose estimated
 * notice window starts within `withinDays` of `now` (Seoul), including windows already open but not
 * over. Pure: nothing is sent. `dedupeKey` is stable per series and target year.
 */
export function recurrenceAlerts(snapshots, { now, withinDays = DEFAULT_ALERT_WINDOW_DAYS } = {}) {
  if (!Number.isInteger(withinDays) || withinDays < 0) throw new TypeError('invalid withinDays');
  const today = seoulDate(now);
  const alerts = [];
  for (const item of estimateRecurrences(snapshots, { now })) {
    if (item.status !== 'estimated') continue;
    const { estimate } = item;
    const startsInDays = daysBetween(today, estimate.notice.from);
    // The target cycle is chosen so its estimated window has not ended; a window already open still alerts.
    if (startsInDays > withinDays) continue;
    alerts.push({
      kind: 'recurrence.expected',
      dedupeKey: `recurrence:${item.key}:${estimate.targetYear}`,
      seriesKey: item.key,
      title: item.title,
      estimated: true,
      label: ESTIMATE_LABEL,
      startsInDays: Math.max(0, startsInDays),
      estimate,
      message: alertMessage(item.title, estimate),
    });
  }
  return alerts.sort((a, b) => a.estimate.notice.from.localeCompare(b.estimate.notice.from) || a.seriesKey.localeCompare(b.seriesKey));
}

// ---- ledger read path (P1-G2) ----

/**
 * Snapshots for the functions above, read from an OpportunityRevisionStore (P1-G): the latest revision of
 * every opportunity plus its first revision when there are several. That pair is all the rules use: the
 * edition's deadlines come from the latest revision and its notice date from the earliest observedAt, which
 * is the first revision's, because the ledger ignores observations older than one it has already recorded
 * (observedAt never decreases across revisions). Reading two rows per opportunity keeps memory bounded by the
 * number of opportunities rather than revisions. The store is read page by page (list cursor, capped limit).
 */
export function* ledgerSnapshots(ledger) {
  for (const latest of ledger.eachLatest()) {
    if (latest.revision > 1) {
      const first = ledger.get(latest.opportunityId, 1);
      if (first) yield first;
    }
    yield latest;
  }
}

/** recurrenceAlerts over the ledger's stored snapshots. Pure read: nothing is sent or written. */
export function recurrenceAlertsFromStore(ledger, options = {}) {
  return recurrenceAlerts([...ledgerSnapshots(ledger)], options);
}
