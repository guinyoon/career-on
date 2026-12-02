// Per-source collection status (P1-E, REQ-OPP-003/004/005, FLOWS §2).
//
// Derives, for every expected collector source, a status (completed / partial / failed / not_run /
// missing), lastSuccessAt, lastAttemptAt, pages fetched and candidate counts. Since P1-D3 the per-source
// instants, consecutive incomplete runs and new-listing counts come from the ledger view itself, and the
// expected sources come from the backend registry (source-registry.mjs). Input is the read model
// returned by CandidateLedger#exportView() (P1-D) — the ledger is treated as an interface, never queried
// directly, so the storage move into the Enterprise schema (P1-D2) does not change this module.
//
// Rules only: deterministic, no network, no model calls. Fail-closed: anything that is not a recorded,
// completed run of an expected source blocks the "새 공고 없음" / "모든 출처 확인 완료" wording.

import { EXPECTED_SOURCES, SOURCE_DISPLAY_NAMES, sourceDisplayName } from './source-registry.mjs';

export const SOURCE_STATUS = Object.freeze(['completed', 'partial', 'failed', 'not_run', 'missing']);

// Expected sources and display names come from the backend registry (source-registry.mjs, P1-D3). The two
// exports below keep their P1-E names for existing callers.
export const DEFAULT_EXPECTED_SOURCES = EXPECTED_SOURCES;
export const SOURCE_LABELS = SOURCE_DISPLAY_NAMES;

const STATUS_LABELS = Object.freeze({
  completed: '완료', partial: '부분 수집', failed: '실패', not_run: '미실행', missing: '기록 없음',
});

// Ledger health → user-facing status. Anything unknown is not a success.
const FROM_LEDGER = Object.freeze({ complete: 'completed', partial: 'partial', failed: 'failed', not_run: 'not_run' });

/** Phrases that claim a clean run. They may appear only when every expected source completed. */
export const CLEAN_RUN_PHRASES = Object.freeze(['새 공고 없음', '새 공고 0건', '모든 출처 확인 완료']);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const toMs = value => (typeof value === 'string' ? Date.parse(value) : NaN);
const isInstantOrNull = value => value === null || Number.isFinite(toMs(value));
const isCount = value => Number.isInteger(value) && value >= 0;
const sameInstant = (a, b) => Number.isFinite(toMs(a)) && toMs(a) === toMs(b);

/** Display name from the registry; an unknown producer keeps its raw id. */
export const sourceLabel = sourceDisplayName;

function assertLedgerView(view) {
  if (!isObject(view) || view.kind !== 'candidate-ledger-export' || view.schemaVersion !== 1
      || !Array.isArray(view.sources) || !Array.isArray(view.candidates)) {
    throw new TypeError('expected a candidate-ledger-export (schemaVersion 1) from CandidateLedger#exportView()');
  }
  for (const source of view.sources) {
    if (!isObject(source) || typeof source.producer !== 'string' || typeof source.inLatestRun !== 'boolean') {
      throw new TypeError('candidate-ledger-export has a malformed source row');
    }
    // P1-D3 per-source fields. An export written before them cannot say what is new; re-export instead of guessing.
    if (!['lastAttemptAt', 'lastCompleteAt', 'lastPartialAt', 'lastFailedAt'].every(key => isInstantOrNull(source[key]))
        || !isCount(source.consecutiveIncompleteRuns) || !isCount(source.newInLatestRun)) {
      throw new TypeError('candidate-ledger-export source row lacks the P1-D3 fields; export the ledger again');
    }
  }
}

/**
 * Optional collector metrics (`sourceStats` from the Discord collector export). The v1 candidate
 * contract does not carry page counts, so they are joined here by producer and only when the stats
 * describe the same run (observedAt) as the source's latest ledger batch; otherwise pagesFetched is null.
 */
function indexCollectorStats(collectorStats) {
  const byProducer = new Map();
  if (collectorStats == null) return byProducer;
  if (!isObject(collectorStats) || !Array.isArray(collectorStats.sourceStats) || typeof collectorStats.observedAt !== 'string') {
    throw new TypeError('collector stats must be a collector export with observedAt and sourceStats[]');
  }
  for (const stat of collectorStats.sourceStats) {
    if (!isObject(stat) || typeof stat.producer !== 'string' || !Number.isInteger(stat.pagesFetched) || stat.pagesFetched < 0) continue;
    byProducer.set(stat.producer, { ...stat, observedAt: collectorStats.observedAt });
  }
  return byProducer;
}

function deriveOne(producer, entry, candidates, stats, expected) {
  if (!entry) {
    return {
      producer, label: sourceLabel(producer), expected, status: 'missing', reason: 'no_batch_recorded',
      ledgerHealth: null, inLatestRun: false, lastAttemptAt: null, lastSuccessAt: null,
      lastPartialAt: null, lastFailedAt: null, consecutiveIncompleteRuns: 0,
      pagesFetched: null, candidateCount: 0, newCandidateCount: 0, knownCandidateCount: 0, batchIds: [],
    };
  }
  const mapped = Object.hasOwn(FROM_LEDGER, entry.sourceHealth) ? FROM_LEDGER[entry.sourceHealth] : null;
  let status = mapped ?? 'failed';
  let reason = mapped ? null : 'unrecognized_ledger_health';
  // A source absent from the newest run was not checked in that run (exportView: inLatestRun=false).
  if (!entry.inLatestRun) { status = 'not_run'; reason = 'absent_from_latest_run'; }
  const own = candidates.filter(c => c.producer === producer);
  const stat = stats.get(producer);
  return {
    producer, label: sourceLabel(producer), expected, status, reason,
    ledgerHealth: entry.sourceHealth ?? null,
    inLatestRun: entry.inLatestRun,
    // Read from the ledger view (P1-D3), never re-derived here.
    lastAttemptAt: entry.lastAttemptAt,
    // Only a complete batch counts as success; failed / partial runs keep the previous value (REQ-OPP-005).
    lastSuccessAt: entry.lastCompleteAt,
    lastPartialAt: entry.lastPartialAt,
    lastFailedAt: entry.lastFailedAt,
    consecutiveIncompleteRuns: entry.consecutiveIncompleteRuns,
    pagesFetched: stat && sameInstant(stat.observedAt, entry.latestObservedAt) ? stat.pagesFetched : null,
    candidateCount: Number.isInteger(entry.latestCandidateCount) ? entry.latestCandidateCount : 0,
    // Listings first seen in this source's latest run, counted by the ledger.
    newCandidateCount: entry.newInLatestRun,
    knownCandidateCount: own.length,
    batchIds: Array.isArray(entry.latestBatchIds) ? [...entry.latestBatchIds] : [],
  };
}

/**
 * @param view CandidateLedger#exportView() result (or its JSON from `cli.mjs export`).
 * @param options.expectedSources producers that must complete before a clean run may be claimed.
 * @param options.collectorStats optional collector export ({observedAt, sourceStats[]}) for page counts.
 */
export function deriveSourceHealth(view, { expectedSources = DEFAULT_EXPECTED_SOURCES, collectorStats = null } = {}) {
  assertLedgerView(view);
  if (!Array.isArray(expectedSources) || expectedSources.some(p => typeof p !== 'string')) {
    throw new TypeError('expectedSources must be an array of producer ids');
  }
  const expected = [...new Set(expectedSources)];
  const entries = new Map(view.sources.map(source => [source.producer, source]));
  const stats = indexCollectorStats(collectorStats);
  const sources = expected.map(producer => deriveOne(producer, entries.get(producer), view.candidates, stats, true));
  for (const [producer, entry] of entries) {
    if (!expected.includes(producer)) sources.push(deriveOne(producer, entry, view.candidates, stats, false));
  }
  // Expected sources block on any non-completed status. An unexpected source (e.g. GPT research leads,
  // which only appear when supplied) blocks only when it took part in the latest run and did not complete.
  const unverified = sources.filter(s => s.status !== 'completed' && (s.expected || s.inLatestRun));
  const counted = sources.filter(s => s.inLatestRun);
  return {
    schemaVersion: 1,
    kind: 'candidate-source-health',
    generatedAt: typeof view.generatedAt === 'string' ? view.generatedAt : null,
    latestRunAt: typeof view.latestRunAt === 'string' ? view.latestRunAt : null,
    expectedSources: expected,
    allExpectedCompleted: expected.length > 0 && unverified.length === 0,
    unverifiedSources: unverified.map(s => ({ producer: s.producer, label: s.label, status: s.status })),
    candidateCount: counted.reduce((n, s) => n + s.candidateCount, 0),
    newCandidateCount: counted.reduce((n, s) => n + s.newCandidateCount, 0),
    sources,
  };
}

/**
 * Rule-based user-facing summary. "새 공고 없음" / "모든 출처 확인 완료" only when every expected source
 * completed the latest run; otherwise the message names each unverified source and its status.
 */
export function summarizeSourceHealth(report) {
  if (!isObject(report) || report.kind !== 'candidate-source-health' || !Array.isArray(report.unverifiedSources)) {
    throw new TypeError('expected a candidate-source-health report from deriveSourceHealth()');
  }
  const total = report.expectedSources.length;
  const fresh = report.newCandidateCount;
  let level;
  let text;
  if (total === 0) {
    level = 'unknown';
    text = '확인할 출처가 지정되지 않아 새 공고 여부를 판단하지 못했습니다.';
  } else if (report.latestRunAt === null) {
    level = 'unknown';
    text = '수집 기록이 없어 새 공고 여부를 확인하지 못했습니다.';
  } else if (!report.allExpectedCompleted) {
    level = 'warning';
    const named = report.unverifiedSources.map(s => `${s.label} ${STATUS_LABELS[s.status] ?? s.status}`).join(', ');
    const missingCount = report.unverifiedSources.filter(s => report.expectedSources.includes(s.producer)).length;
    text = `일부 출처 확인 못 함 (${missingCount}/${total}): ${named}.`
      + (fresh > 0 ? ` 확인된 출처에서 새 공고 ${fresh}건.` : ' 확인하지 못한 출처가 있어 새 공고 여부를 단정하지 않습니다.');
  } else {
    level = 'ok';
    text = fresh > 0 ? `모든 출처 확인 완료 · 새 공고 ${fresh}건` : '모든 출처 확인 완료 · 새 공고 없음';
  }
  const canReportNoNewPostings = level === 'ok';
  // Defence in depth: a wording change above must never leak a clean-run phrase on failure.
  if (!canReportNoNewPostings && CLEAN_RUN_PHRASES.some(phrase => text.includes(phrase))) {
    throw new Error('source health summary would claim a clean run while sources are unverified');
  }
  return {
    level,
    canReportNoNewPostings,
    text,
    unverifiedSources: report.unverifiedSources.map(s => s.producer),
  };
}
