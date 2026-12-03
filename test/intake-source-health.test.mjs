import {COLLECTION_EVENT_SCHEMA} from '../src/collection-event-schema.mjs';
// P1-E: per-source collection status derived from the candidate ledger read model. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { CandidateLedger } from '../src/intake/candidate-ledger.mjs';
import { CANDIDATE_LEDGER_SCHEMA } from '../src/candidate-ledger-schema.mjs';
import {
  CLEAN_RUN_PHRASES, DEFAULT_EXPECTED_SOURCES, SOURCE_LABELS, SOURCE_STATUS, deriveSourceHealth, summarizeSourceHealth,
} from '../src/intake/source-health.mjs';
import { parseArgs } from '../src/intake/source-health-cli.mjs';
import { EXPECTED_SOURCES, SOURCE_DISPLAY_NAMES } from '../src/intake/source-registry.mjs';

const cli = fileURLToPath(new URL('../src/intake/source-health-cli.mjs', import.meta.url));
const clock = () => Date.parse('2026-12-02T03:00:00Z');
const RUN1 = '2026-12-01T00:00:00.000Z';
const RUN2 = '2026-12-02T00:00:00.000Z';
const RUN3 = '2026-12-03T00:00:00.000Z';
const P = Object.fromEntries(DEFAULT_EXPECTED_SOURCES.map(p => [p.slice('iseol.collector.'.length), p]));

// Since P1-D2 the ledger tables are Enterprise schema V14; a scratch database gets exactly that schema.
const ledgerDb = () => { const db = new DatabaseSync(':memory:'); db.exec(CANDIDATE_LEDGER_SCHEMA); db.exec(COLLECTION_EVENT_SCHEMA); return db; };
function memoryLedger(t) {
  const db = ledgerDb();
  t.after(() => db.close());
  return new CandidateLedger(db, 'synthetic', { clock });
}
const listing = id => ({
  listingId: 'iseol:' + id, title: '합성 공고 ' + id, sourceUrl: 'https://portal.example/' + id,
  organizerUrlHint: null, attachments: [], evidenceRefs: [],
});
const batch = (producer, observedAt, sourceHealth, ids = []) => ({
  schemaVersion: 1, batchId: 'B-' + producer.split('.').at(-1) + '-' + observedAt.slice(0, 10), producer, observedAt, sourceHealth,
  candidates: ids.map(listing),
});
/** Records one collection run: every expected source complete unless overridden. */
function recordRun(ledger, observedAt, overrides = {}, candidates = {}) {
  for (const producer of DEFAULT_EXPECTED_SOURCES) {
    if (overrides[producer] === 'absent') continue;
    const health = overrides[producer] ?? 'complete';
    ledger.record(batch(producer, observedAt, health, health === 'failed' || health === 'not_run' ? [] : candidates[producer] ?? []));
  }
}
const claimsCleanRun = text => CLEAN_RUN_PHRASES.some(phrase => text.includes(phrase));

test('expected sources are the seven portal collectors and every status has a label', () => {
  assert.equal(DEFAULT_EXPECTED_SOURCES.length, 7);
  assert.deepEqual(DEFAULT_EXPECTED_SOURCES.map(p => SOURCE_LABELS[p]), ['위비티', '씽굿', '콘테스트코리아', '올콘', '링커리어', '대티즌', '스펙토리']);
  assert.deepEqual(SOURCE_STATUS, ['completed', 'partial', 'failed', 'not_run', 'missing']);
});

test('all sources completed: lastSuccessAt, lastAttemptAt and candidate counts; clean-run wording allowed', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, {}, { [P.wevity]: ['w1', 'w2'], [P.linkareer]: ['l1'] });
  const first = deriveSourceHealth(ledger.exportView());
  assert.equal(first.allExpectedCompleted, true);
  assert.equal(first.sources.length, 7);
  const wevity = first.sources.find(s => s.producer === P.wevity);
  assert.equal(wevity.status, 'completed');
  assert.equal(wevity.lastSuccessAt, RUN1);
  assert.equal(wevity.lastAttemptAt, RUN1);
  assert.equal(wevity.candidateCount, 2);
  assert.equal(wevity.newCandidateCount, 2);
  assert.equal(wevity.pagesFetched, null, 'the ledger does not carry page counts without collector stats');
  assert.equal(first.newCandidateCount, 3);
  assert.deepEqual(summarizeSourceHealth(first), {
    level: 'ok', canReportNoNewPostings: true, text: '모든 출처 확인 완료 · 새 공고 3건', unverifiedSources: [],
  });

  // Second run sees the same listings again: nothing new, every source completed → "새 공고 없음".
  recordRun(ledger, RUN2, {}, { [P.wevity]: ['w1', 'w2'], [P.linkareer]: ['l1'] });
  const second = deriveSourceHealth(ledger.exportView());
  assert.equal(second.newCandidateCount, 0);
  assert.equal(second.candidateCount, 3);
  assert.equal(second.sources.find(s => s.producer === P.wevity).knownCandidateCount, 2);
  assert.equal(summarizeSourceHealth(second).text, '모든 출처 확인 완료 · 새 공고 없음');
});

test('a failed source (503) keeps its lastSuccessAt, is named, and blocks "새 공고 없음"', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1);
  recordRun(ledger, RUN2, { [P.thinkcontest]: 'failed' });
  const report = deriveSourceHealth(ledger.exportView());
  const failed = report.sources.find(s => s.producer === P.thinkcontest);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.lastSuccessAt, RUN1, 'a failed run must not erase the last success');
  assert.equal(failed.lastAttemptAt, RUN2);
  assert.equal(failed.candidateCount, 0);
  assert.equal(report.sources.filter(s => s.status === 'completed').length, 6, 'the other six sources keep their own status');
  assert.equal(report.allExpectedCompleted, false);
  const summary = summarizeSourceHealth(report);
  assert.equal(summary.canReportNoNewPostings, false);
  assert.equal(summary.text, '일부 출처 확인 못 함 (1/7): 씽굿 실패. 확인하지 못한 출처가 있어 새 공고 여부를 단정하지 않습니다.');
  assert.equal(claimsCleanRun(summary.text), false);
  assert.deepEqual(summary.unverifiedSources, [P.thinkcontest]);
});

test('partial source keeps its candidates and new postings are reported without a clean-run claim', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, { [P.wevity]: 'partial' }, { [P.wevity]: ['w1', 'w2'] });
  const report = deriveSourceHealth(ledger.exportView());
  const wevity = report.sources.find(s => s.producer === P.wevity);
  assert.equal(wevity.status, 'partial');
  assert.equal(wevity.candidateCount, 2);
  assert.equal(wevity.lastSuccessAt, null);
  const summary = summarizeSourceHealth(report);
  assert.equal(summary.text, '일부 출처 확인 못 함 (1/7): 위비티 부분 수집. 확인된 출처에서 새 공고 2건.');
  assert.equal(claimsCleanRun(summary.text), false);
});

test('not_run batches, sources absent from the latest run, and never-recorded sources are all unverified', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, { [P.spectory]: 'absent' });
  recordRun(ledger, RUN2, { [P.detizen]: 'not_run', [P.allcon]: 'absent', [P.spectory]: 'absent' });
  const report = deriveSourceHealth(ledger.exportView());
  const byProducer = Object.fromEntries(report.sources.map(s => [s.producer, s]));
  assert.equal(byProducer[P.detizen].status, 'not_run');
  assert.equal(byProducer[P.allcon].status, 'not_run');
  assert.equal(byProducer[P.allcon].reason, 'absent_from_latest_run');
  assert.equal(byProducer[P.allcon].ledgerHealth, 'complete', 'the last recorded health is still reported');
  assert.equal(byProducer[P.allcon].lastSuccessAt, RUN1);
  assert.equal(byProducer[P.spectory].status, 'missing');
  assert.equal(byProducer[P.spectory].lastAttemptAt, null);
  const summary = summarizeSourceHealth(report);
  assert.equal(summary.text, '일부 출처 확인 못 함 (3/7): 올콘 미실행, 대티즌 미실행, 스펙토리 기록 없음. 확인하지 못한 출처가 있어 새 공고 여부를 단정하지 않습니다.');
});

test('the clean-run wording never appears unless every expected source completed (all single and paired failures)', t => {
  const ledgerStatuses = ['partial', 'failed', 'not_run', 'absent', 'missing'];
  const cases = [];
  for (const a of DEFAULT_EXPECTED_SOURCES) {
    for (const s of ledgerStatuses) cases.push({ [a]: s });
    for (const b of DEFAULT_EXPECTED_SOURCES) if (a < b) cases.push({ [a]: 'failed', [b]: 'partial' });
  }
  let checked = 0;
  for (const overrides of cases) {
    for (const withNew of [false, true]) {
      const db = ledgerDb();
      try {
        const ledger = new CandidateLedger(db, 'synthetic', { clock });
        const missing = Object.entries(overrides).filter(([, s]) => s === 'missing').map(([p]) => p);
        recordRun(ledger, RUN1, Object.fromEntries(missing.map(p => [p, 'absent'])), { [P.linkareer]: ['old'] });
        const run2 = Object.fromEntries(Object.entries(overrides).map(([p, s]) => [p, s === 'missing' ? 'absent' : s]));
        recordRun(ledger, RUN2, run2, { [P.linkareer]: withNew ? ['old', 'new'] : ['old'], [P.wevity]: ['w'] });
        if (!withNew) recordRun(ledger, RUN3, run2, { [P.linkareer]: ['old'], [P.wevity]: ['w'] });
        const report = deriveSourceHealth(ledger.exportView());
        const summary = summarizeSourceHealth(report);
        assert.equal(summary.canReportNoNewPostings, false, JSON.stringify(overrides));
        assert.equal(claimsCleanRun(summary.text), false, summary.text);
        for (const producer of Object.keys(overrides)) assert.ok(summary.text.includes(SOURCE_LABELS[producer]), summary.text);
        checked++;
      } finally {
        db.close();
      }
    }
  }
  assert.equal(checked, (7 * 5 + 21) * 2);
});

test('an empty ledger, an empty expected list, or an unknown ledger health never claims a clean run', t => {
  const empty = summarizeSourceHealth(deriveSourceHealth(memoryLedger(t).exportView()));
  assert.equal(empty.canReportNoNewPostings, false);
  assert.equal(empty.text, '수집 기록이 없어 새 공고 여부를 확인하지 못했습니다.');

  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1);
  const none = summarizeSourceHealth(deriveSourceHealth(ledger.exportView(), { expectedSources: [] }));
  assert.equal(none.canReportNoNewPostings, false);
  assert.equal(claimsCleanRun(none.text), false);

  const view = ledger.exportView();
  view.sources[0].sourceHealth = 'skipped';
  const unknown = deriveSourceHealth(view);
  assert.equal(unknown.sources.find(s => s.producer === view.sources[0].producer).status, 'failed');
  assert.equal(summarizeSourceHealth(unknown).canReportNoNewPostings, false);

  assert.throws(() => deriveSourceHealth({ kind: 'something-else' }), TypeError);
  assert.throws(() => summarizeSourceHealth({ kind: 'candidate-source-health' }), TypeError);
});

test('an extra source blocks only when it took part in the latest run and did not complete', t => {
  const research = 'iseol.collector.gpt-research';
  const ledger = memoryLedger(t);
  ledger.record(batch(research, RUN1, 'partial', ['g1']));
  recordRun(ledger, RUN2);
  const stale = deriveSourceHealth(ledger.exportView());
  assert.equal(stale.sources.find(s => s.producer === research).expected, false);
  assert.equal(stale.allExpectedCompleted, true, 'an old research batch does not block a later clean run');

  ledger.record(batch(research, RUN3, 'partial', ['g2']));
  recordRun(ledger, RUN3);
  const current = summarizeSourceHealth(deriveSourceHealth(ledger.exportView()));
  assert.equal(current.canReportNoNewPostings, false);
  assert.match(current.text, /GPT 리서치 부분 수집/);
});

test('pages fetched are joined from collector stats only for the same run', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, { [P.thinkcontest]: 'failed' });
  const stats = {
    observedAt: RUN1,
    sourceStats: [
      { producer: P.wevity, sourceHealth: 'complete', pagesFetched: 3, listingsFound: 12, detailFailures: 0 },
      { producer: P.thinkcontest, sourceHealth: 'failed', pagesFetched: 0, listingsFound: 0, detailFailures: 0 },
      { producer: P.allcon, pagesFetched: -1 },
    ],
  };
  const report = deriveSourceHealth(ledger.exportView(), { collectorStats: stats });
  const byProducer = Object.fromEntries(report.sources.map(s => [s.producer, s]));
  assert.equal(byProducer[P.wevity].pagesFetched, 3);
  assert.equal(byProducer[P.thinkcontest].pagesFetched, 0);
  assert.equal(byProducer[P.allcon].pagesFetched, null, 'invalid stat rows are ignored');
  const older = deriveSourceHealth(ledger.exportView(), { collectorStats: { ...stats, observedAt: '2026-11-30T00:00:00.000Z' } });
  assert.equal(older.sources.find(s => s.producer === P.wevity).pagesFetched, null, 'stats from another run are not applied');
  assert.throws(() => deriveSourceHealth(ledger.exportView(), { collectorStats: { sourceStats: 'x' } }), TypeError);
});

function runCli(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

test('CLI reads the ledger with a read-only principal and prints JSON; exit 4 while a source is unverified', t => {
  const dir = mkdtempSync(join(tmpdir(), 'source-health-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'enterprise');
  const store = new Store(root, { initialize: true });
  const reader = store.provision({ id: 'health', workspace: 'W', scopes: ['work:read'] });
  const outsider = store.provision({ id: 'other', workspace: 'W', scopes: ['calendar:read'] });
  store.close();
  const readerToken = join(dir, 'reader.token');
  writeFileSync(readerToken, reader);
  const outsiderToken = join(dir, 'outsider.token');
  writeFileSync(outsiderToken, outsider);

  const ledgerStore = new Store(root);
  const ledger = new CandidateLedger(ledgerStore.db, 'W', { clock });
  recordRun(ledger, RUN1, { [P.wevity]: 'partial' }, { [P.wevity]: ['w1'] });
  const exportFile = join(dir, 'ledger-export.json');
  writeFileSync(exportFile, JSON.stringify(ledger.exportView()));
  ledgerStore.close();

  const statsFile = join(dir, 'collector.json');
  writeFileSync(statsFile, JSON.stringify({ observedAt: RUN1, sourceStats: [{ producer: P.wevity, pagesFetched: 2 }] }));

  const live = runCli(['--root', root, '--token-file', readerToken, '--collector-stats', statsFile]);
  assert.equal(live.status, 4, live.err);
  const report = JSON.parse(live.out);
  assert.equal(report.kind, 'candidate-source-health');
  assert.equal(report.summary.canReportNoNewPostings, false);
  assert.equal(claimsCleanRun(report.summary.text), false);
  assert.equal(report.sources.find(s => s.producer === P.wevity).pagesFetched, 2);

  const offline = runCli(['--from-export', exportFile]);
  assert.equal(offline.status, 4, offline.err);
  assert.equal(JSON.parse(offline.out).summary.text, report.summary.text);

  assert.equal(runCli(['--root', root, '--token-file', outsiderToken]).status, 1, 'a principal without work:read is refused');
  assert.equal(runCli(['--bogus', 'x']).status, 1);
  assert.throws(() => parseArgs(['--from-export', 'a', '--root', 'b']), /Usage/);
  assert.deepEqual(parseArgs([]), { root: '.enterprise-data', tokenFile: null, fromExport: null, collectorStats: null });

  // Once every source completes, the CLI exits 0 with the clean-run wording.
  const clean = join(dir, 'clean.json');
  const cleanDb = ledgerDb();
  const cleanLedger = new CandidateLedger(cleanDb, 'W', { clock });
  recordRun(cleanLedger, RUN2);
  writeFileSync(clean, JSON.stringify(cleanLedger.exportView()));
  cleanDb.close();
  const ok = runCli(['--from-export', clean]);
  assert.equal(ok.status, 0, ok.err);
  assert.equal(JSON.parse(ok.out).summary.text, '모든 출처 확인 완료 · 새 공고 없음');
});

test('P1-D3: per-source instants, incomplete-run streak and new counts are read from the ledger view, not re-derived', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, {}, { [P.wevity]: ['w1'] });
  recordRun(ledger, RUN2, { [P.wevity]: 'partial' }, { [P.wevity]: ['w1', 'w2'] });
  recordRun(ledger, RUN3, { [P.wevity]: 'failed' });
  const view = ledger.exportView();
  const wevity = deriveSourceHealth(view).sources.find(s => s.producer === P.wevity);
  assert.deepEqual(
    [wevity.status, wevity.lastAttemptAt, wevity.lastSuccessAt, wevity.lastPartialAt, wevity.lastFailedAt, wevity.consecutiveIncompleteRuns],
    ['failed', RUN3, RUN1, RUN2, RUN3, 2],
  );
  // The values are the view's own: a changed view row changes the report.
  const row = view.sources.find(s => s.producer === P.linkareer);
  Object.assign(row, { newInLatestRun: 4, lastAttemptAt: RUN1, consecutiveIncompleteRuns: 0 });
  const linkareer = deriveSourceHealth(view).sources.find(s => s.producer === P.linkareer);
  assert.equal(linkareer.newCandidateCount, 4);
  assert.equal(linkareer.lastAttemptAt, RUN1);
  // A never-recorded source has no instants and no streak.
  const missing = deriveSourceHealth(view, { expectedSources: [...DEFAULT_EXPECTED_SOURCES, 'iseol.collector.future'] })
    .sources.find(s => s.producer === 'iseol.collector.future');
  assert.deepEqual([missing.status, missing.lastFailedAt, missing.consecutiveIncompleteRuns], ['missing', null, 0]);
});

test('P1-D3: an export without the per-source fields is refused instead of guessing what is new', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1);
  for (const key of ['lastAttemptAt', 'lastPartialAt', 'lastFailedAt', 'consecutiveIncompleteRuns', 'newInLatestRun']) {
    const view = ledger.exportView();
    delete view.sources[0][key];
    assert.throws(() => deriveSourceHealth(view), /P1-D3/, key);
  }
  const bad = ledger.exportView();
  bad.sources[0].newInLatestRun = -1;
  assert.throws(() => deriveSourceHealth(bad), TypeError);
});

test('P1-D3: "새 공고 없음" still needs every expected source complete, also when one run mixes batch outcomes', t => {
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1, {}, { [P.wevity]: ['w1'] });
  recordRun(ledger, RUN2, {}, { [P.wevity]: ['w1'] });
  // A second wevity batch in the same run reports partial: the run is partial, so no clean-run claim.
  ledger.record({ ...batch(P.wevity, RUN2, 'partial', ['w9']), batchId: 'B-wevity-second-page' });
  const report = deriveSourceHealth(ledger.exportView());
  const wevity = report.sources.find(s => s.producer === P.wevity);
  assert.equal(wevity.status, 'partial');
  assert.equal(wevity.lastSuccessAt, RUN2, 'the complete batch of the run is still its last complete batch');
  assert.equal(wevity.newCandidateCount, 1);
  const summary = summarizeSourceHealth(report);
  assert.equal(summary.canReportNoNewPostings, false);
  assert.equal(claimsCleanRun(summary.text), false, summary.text);

  // Next clean run with nothing new: every source complete → "새 공고 없음" is allowed again.
  recordRun(ledger, RUN3, {}, { [P.wevity]: ['w1', 'w9'] });
  const clean = summarizeSourceHealth(deriveSourceHealth(ledger.exportView()));
  assert.equal(clean.text, '모든 출처 확인 완료 · 새 공고 없음');
});

test('P1-D3: expected sources and labels come from the backend registry; unknown producers are still shown', t => {
  assert.deepEqual(DEFAULT_EXPECTED_SOURCES, EXPECTED_SOURCES);
  assert.deepEqual(SOURCE_LABELS, SOURCE_DISPLAY_NAMES);
  const ledger = memoryLedger(t);
  recordRun(ledger, RUN1);
  ledger.record(batch('plugin.collector.unlisted', RUN1, 'failed'));
  const report = deriveSourceHealth(ledger.exportView());
  const unknown = report.sources.find(s => s.producer === 'plugin.collector.unlisted');
  assert.deepEqual([unknown.expected, unknown.label, unknown.status], [false, 'plugin.collector.unlisted', 'failed']);
  const summary = summarizeSourceHealth(report);
  assert.equal(summary.canReportNoNewPostings, false, 'an unknown producer that failed the latest run still blocks');
  assert.match(summary.text, /plugin\.collector\.unlisted 실패/);
});
