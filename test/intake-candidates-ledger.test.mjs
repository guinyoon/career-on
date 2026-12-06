import {COLLECTION_EVENT_SCHEMA} from '../src/collection-event-schema.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { OpportunityRevisionStore } from '../src/opportunity-revision.mjs';
import {
  CANDIDATE_LEDGER_FILE, CandidateLedger, candidateBatchDigest, importCandidateLedgerRows, planCandidateLedgerImport,
  readLegacyCandidateLedger, validateCandidateBatch,
} from '../src/intake/candidate-ledger.mjs';
import { CANDIDATE_LEDGER_SCHEMA } from '../src/candidate-ledger-schema.mjs';
import { parseArgs, parseBatches } from '../src/intake/cli.mjs';

const fixture = (kind, name) => JSON.parse(readFileSync(new URL(`../contracts/v1/fixtures/${kind}/candidate/${name}.json`, import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('../src/intake/cli.mjs', import.meta.url));
const clock = () => Date.parse('2026-12-02T03:00:00Z');

// The ledger tables come from Enterprise schema V14; an in-memory database gets exactly that schema.
function memoryDb(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(CANDIDATE_LEDGER_SCHEMA); db.exec(COLLECTION_EVENT_SCHEMA);
  return db;
}
function memoryLedger(t, workspace = 'synthetic') {
  const db = memoryDb(t);
  return { db, ledger: new CandidateLedger(db, workspace, { clock }) };
}
const count = (db, table) => db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
const listing = (id, title, path = id) => ({
  listingId: 'iseol:' + id, title, sourceUrl: 'https://portal.example/' + path, organizerUrlHint: null, attachments: [], evidenceRefs: [],
});
const batch = (batchId, observedAt, sourceHealth, candidates, producer = 'iseol.collector.wevity') => ({
  schemaVersion: 1, batchId, producer, observedAt, sourceHealth, candidates,
});

test('contract fixture batch is recorded once; identical resend is an idempotent replay', t => {
  const { db, ledger } = memoryLedger(t);
  const input = fixture('valid', 'batch');
  const first = ledger.record(input);
  assert.equal(first.status, 'created');
  assert.equal(first.accepted, 1);
  assert.equal(first.digest, candidateBatchDigest(input));
  // Key order is not part of the payload identity (canonical JSON, as in importIntake).
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  assert.deepEqual(ledger.record(reordered), { status: 'replayed', alreadyImported: true, batchId: input.batchId, digest: first.digest, accepted: 0 });
  assert.equal(count(db, 'candidate_batch_receipt'), 1);
  assert.equal(count(db, 'candidate_observation'), 1);
});

test('same batchId with a changed payload is a 409 conflict and changes nothing', t => {
  const { db, ledger } = memoryLedger(t);
  ledger.record(fixture('valid', 'batch'));
  const before = ledger.exportView();
  const collision = fixture('valid', 'batch-collision-same-id-different-payload');
  assert.throws(() => ledger.record(collision), error => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'idempotency_conflict');
    assert.match(error.existingDigest, /^sha256:[0-9a-f]{64}$/);
    assert.notEqual(error.existingDigest, error.receivedDigest);
    return true;
  });
  assert.deepEqual(ledger.exportView(), before);
  assert.equal(count(db, 'candidate_observation'), 1);
});

test('contract violations are rejected before anything is written', t => {
  const { db, ledger } = memoryLedger(t);
  assert.throws(() => ledger.record(fixture('invalid', 'source-health-failed-with-candidates')), { status: 400 });
  assert.throws(() => ledger.record({ ...fixture('valid', 'batch'), schemaVersion: 2 }), { status: 422, code: 'unsupported_schema_version' });
  assert.throws(() => ledger.record({ ...fixture('valid', 'batch'), extra: true }), { status: 400 });
  const duplicate = batch('B-dup-listing-1', '2026-12-02T09:00:00+09:00', 'complete', [listing('a', 'A'), listing('a', 'A again', 'other')]);
  assert.throws(() => validateCandidateBatch(duplicate), /duplicate listingId/);
  assert.throws(() => ledger.record(duplicate), { status: 400 });
  assert.throws(() => ledger.record([]), { status: 400 });
  assert.equal(count(db, 'candidate_batch_receipt'), 0);
});

test('same-title postings stay separate candidates; repeated listing keeps first and last seen', t => {
  const { ledger } = memoryLedger(t);
  ledger.record(batch('B-run1-wevity', '2026-12-01T09:00:00+09:00', 'complete', [
    listing('one', '고등학생 SW 해커톤'), listing('two', '고등학생 SW 해커톤'),
  ]));
  ledger.record(batch('B-run2-wevity', '2026-12-02T09:00:00+09:00', 'complete', [listing('one', '고등학생 SW 해커톤 (수정)')]));
  const view = ledger.exportView();
  assert.deepEqual(view.candidates.map(c => [c.listingId, c.title, c.seenInLatestRun]), [
    ['iseol:one', '고등학생 SW 해커톤 (수정)', true],
    ['iseol:two', '고등학생 SW 해커톤', false],
  ]);
  assert.equal(view.candidates[0].firstSeenAt, '2026-12-01T00:00:00.000Z');
  assert.equal(view.candidates[0].lastSeenAt, '2026-12-02T09:00:00+09:00');
  assert.equal(view.candidates[0].lastBatchId, 'B-run2-wevity');
  assert.equal(view.allSourcesComplete, true);
});

test('duplicate review separates same-title notices sharing an organizer and preserves year and edition', t => {
  const { ledger } = memoryLedger(t);
  const shared = 'https://organizer.example/notices';
  ledger.record(batch('B-review-disambiguate', '2026-12-02T00:00:00Z', 'complete', [
    { ...listing('a', 'Hackathon'), organizerUrlHint: shared },
    { ...listing('b', 'Hackathon'), organizerUrlHint: shared },
    listing('old', '2025 1st Hackathon', 'recurring'),
    listing('new', '2026 2nd Hackathon', 'recurring'),
    listing('previous-edition', '2026 1st Hackathon', 'recurring'),
    listing('c', 'Hackathon', 'notice?id=1'),
    listing('d', 'Hackathon', 'notice?id=2'),
  ]));
  const view = ledger.exportView();
  assert.equal(view.candidates.length, 7);
  assert.deepEqual(view.possibleDuplicates, []);
});

test('duplicate review links a corroborated organizer URL and keeps attachment locators', t => {
  const { ledger } = memoryLedger(t);
  const at = '2026-12-02T00:00:00Z';
  const canonicalUrl = 'https://organizer.example/notices/2026?post=12';
  const official = {
    ...listing('official', 'ＡＩ   Contest 2026'),
    sourceUrl: 'https://ORGANIZER.example:443/notices/2026?post=12',
    attachments: [{ name: 'Guidelines', url: 'https://organizer.example/rules.pdf#page=3', sha256: null }],
  };
  ledger.record(batch('B-review-portal', at, 'complete', [
    { ...listing('syndicated', 'AI Contest 2026'), organizerUrlHint: canonicalUrl },
  ]));
  ledger.record(batch('B-review-organizer', at, 'complete', [official], 'official.capture'));
  ledger.record(batch('B-review-mirror', at, 'complete', [
    { ...listing('mirror', 'AI Contest 2026'), sourceUrl: canonicalUrl, organizerUrlHint: canonicalUrl },
  ], 'linked.capture'));
  const view = ledger.exportView();
  assert.deepEqual(view.possibleDuplicates, [{
    canonicalUrl, normalizedTitle: 'ai contest 2026',
    members: [
      { producer: 'iseol.collector.wevity', listingId: 'iseol:syndicated' },
      { producer: 'linked.capture', listingId: 'iseol:mirror' },
      { producer: 'official.capture', listingId: 'iseol:official' },
    ],
  }]);
  assert.equal(view.candidates.length, 3);
  assert.deepEqual(view.candidates.find(c => c.listingId === official.listingId).attachments, official.attachments);
  assert.equal(view.candidates.find(c => c.listingId === official.listingId).sourceUrl, official.sourceUrl);
});

test('a grouped GPT lead remains a candidate and cannot change a verified revision', t => {
  const { db, ledger } = memoryLedger(t);
  const opportunities = new OpportunityRevisionStore(db, 'synthetic', { clock });
  const input = JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/opportunity/revision-1.json', import.meta.url), 'utf8'));
  const { snapshot } = opportunities.ingest(input);
  const canonicalUrl = snapshot.sourceRefs[0].url;
  const official = { ...listing('official', snapshot.title), sourceUrl: canonicalUrl, evidenceRefs: ['ev:official-1'] };
  const lead = { ...official, evidenceRefs: ['lead:reported-2026-12-25'] };
  ledger.record(batch('B-review-official', '2026-12-02T00:00:00Z', 'complete', [official], 'official.capture'));
  ledger.record(batch('B-review-gpt', '2026-12-03T00:00:00Z', 'complete', [lead], 'iseol.collector.gpt-research'));
  const view = ledger.exportView();
  assert.deepEqual(view.possibleDuplicates, [{
    canonicalUrl, normalizedTitle: snapshot.title,
    members: [
      { producer: 'iseol.collector.gpt-research', listingId: official.listingId },
      { producer: 'official.capture', listingId: official.listingId },
    ],
  }]);
  assert.deepEqual(view.candidates.map(c => c.evidenceRefs), [lead.evidenceRefs, official.evidenceRefs]);
  const persisted = opportunities.get(snapshot.opportunityId);
  assert.deepEqual(persisted, snapshot);
  assert.equal(persisted.deadlines.find(d => d.type === 'application').date, '2026-12-20');
  assert.equal(count(db, 'opportunity_revision_entry'), 1);
});

test('a GPT source URL does not corroborate another candidate’s organizer hint', t => {
  const { ledger } = memoryLedger(t);
  const at = '2026-12-02T00:00:00Z';
  const url = 'https://organizer.example/notices/2026';
  ledger.record(batch('B-review-hint', at, 'complete', [
    { ...listing('portal', 'Hackathon'), organizerUrlHint: url },
  ]));
  ledger.record(batch('B-review-unverified', at, 'complete', [
    { ...listing('gpt', 'Hackathon'), sourceUrl: url },
  ], 'iseol.collector.gpt-research'));
  assert.deepEqual(ledger.exportView().possibleDuplicates, []);
});

test('failed or partial runs are kept as source status, never as "no new postings"', t => {
  const { ledger } = memoryLedger(t);
  assert.equal(ledger.exportView().allSourcesComplete, false, 'an empty ledger proves nothing');
  ledger.record(batch('B-run1-wevity', '2026-12-01T09:00:00+09:00', 'complete', [listing('one', 'A')]));
  ledger.record(batch('B-run1-linkareer', '2026-12-01T09:00:00+09:00', 'complete', [listing('l1', 'L')], 'iseol.collector.linkareer'));
  ledger.record(batch('B-run2-wevity', '2026-12-02T09:00:00+09:00', 'failed', []));
  ledger.record(batch('B-run2-linkareer-0', '2026-12-02T09:00:00+09:00', 'partial', [listing('l1', 'L')], 'iseol.collector.linkareer'));
  ledger.record(batch('B-run2-linkareer-1', '2026-12-02T09:00:00+09:00', 'partial', [listing('l2', 'L2')], 'iseol.collector.linkareer'));
  const view = ledger.exportView();
  assert.equal(view.allSourcesComplete, false);
  assert.deepEqual(view.incompleteSources, ['iseol.collector.linkareer', 'iseol.collector.wevity']);
  const wevity = view.sources.find(s => s.producer === 'iseol.collector.wevity');
  assert.deepEqual({ ...wevity }, {
    producer: 'iseol.collector.wevity', sourceHealth: 'failed', latestObservedAt: '2026-12-02T09:00:00+09:00',
    latestBatchIds: ['B-run2-wevity'], latestCandidateCount: 0,
    lastAttemptAt: '2026-12-02T09:00:00+09:00', lastCompleteAt: '2026-12-01T09:00:00+09:00', lastPartialAt: null,
    lastFailedAt: '2026-12-02T09:00:00+09:00', consecutiveIncompleteRuns: 1, newInLatestRun: 0, inLatestRun: true,
  });
  assert.equal(view.sources.find(s => s.producer === 'iseol.collector.linkareer').latestCandidateCount, 2);
  // The failed source's earlier listing is kept (not closed) and marked as not seen in the latest run.
  assert.deepEqual(view.candidates.find(c => c.listingId === 'iseol:one').seenInLatestRun, false);
});

test('P1-D3 source fields: last attempt/complete/partial/failed, consecutive incomplete runs, new in latest run', t => {
  const { ledger } = memoryLedger(t);
  const at = day => `2026-12-0${day}T09:00:00+09:00`;
  const linkareer = 'iseol.collector.linkareer';
  ledger.record(batch('B-d1-wevity', at(1), 'complete', [listing('a', 'A')]));
  ledger.record(batch('B-d2-wevity', at(2), 'partial', [listing('a', 'A'), listing('b', 'B')]));
  ledger.record(batch('B-d3-wevity', at(3), 'failed', []));
  ledger.record(batch('B-d4-wevity', at(4), 'not_run', []));
  // linkareer: one run made of two batches (complete + partial) is a partial run; then a clean run with two new listings.
  ledger.record(batch('B-d3-linkareer-0', at(3), 'complete', [listing('l1', 'L1')], linkareer));
  ledger.record(batch('B-d3-linkareer-1', at(3), 'partial', [listing('l2', 'L2')], linkareer));
  ledger.record(batch('B-d4-linkareer', at(4), 'complete', [listing('l1', 'L1'), listing('l3', 'L3'), listing('l4', 'L4')], linkareer));
  const bySource = Object.fromEntries(ledger.exportView().sources.map(s => [s.producer, s]));
  const pick = s => ({
    sourceHealth: s.sourceHealth, lastAttemptAt: s.lastAttemptAt, lastCompleteAt: s.lastCompleteAt, lastPartialAt: s.lastPartialAt,
    lastFailedAt: s.lastFailedAt, consecutiveIncompleteRuns: s.consecutiveIncompleteRuns, newInLatestRun: s.newInLatestRun,
  });
  assert.deepEqual(pick(bySource['iseol.collector.wevity']), {
    // A not_run batch is a record, not an attempt: lastAttemptAt stays on the failed run.
    sourceHealth: 'not_run', lastAttemptAt: at(3), lastCompleteAt: at(1), lastPartialAt: at(2),
    lastFailedAt: at(3), consecutiveIncompleteRuns: 3, newInLatestRun: 0,
  });
  assert.deepEqual(pick(bySource[linkareer]), {
    sourceHealth: 'complete', lastAttemptAt: at(4), lastCompleteAt: at(4), lastPartialAt: at(3),
    lastFailedAt: null, consecutiveIncompleteRuns: 0, newInLatestRun: 2,
  });

  // The day-2 partial run brought listing b; a run of only partial/failed batches since day 1 counts each run once.
  const { ledger: second } = memoryLedger(t);
  second.record(batch('B-second-1', at(1), 'partial', [listing('a', 'A')]));
  second.record(batch('B-second-2a', at(2), 'failed', []));
  second.record(batch('B-second-2b', at(2), 'partial', [listing('b', 'B')]));
  const only = second.exportView().sources[0];
  assert.equal(only.sourceHealth, 'failed', 'a run reports its least healthy batch');
  assert.equal(only.consecutiveIncompleteRuns, 2, 'never complete: every recorded run counts, batches of one run count once');
  assert.equal(only.lastCompleteAt, null);
  assert.equal(only.newInLatestRun, 1);
});

test('exportPage walks every candidate once in stable (producer, listingId) order with exact first/last seen', t => {
  const { ledger } = memoryLedger(t);
  const linkareer = 'iseol.collector.linkareer';
  ledger.record(batch('B-p1-wevity', '2026-12-01T00:00:00Z', 'complete', ['w3', 'w1', 'w2'].map(id => listing(id, id))));
  ledger.record(batch('B-p1-linkareer', '2026-12-01T00:00:00Z', 'complete', ['l2', 'l1'].map(id => listing(id, id)), linkareer));
  ledger.record(batch('B-p2-wevity', '2026-12-02T00:00:00Z', 'failed', []));
  ledger.record(batch('B-p2-linkareer', '2026-12-02T00:00:00Z', 'complete', [listing('l1', 'l1 수정')], linkareer));
  const full = ledger.exportView();
  const seen = [];
  let after = null;
  let pages = 0;
  do {
    const page = ledger.exportPage({ limit: 2, after });
    assert.equal(page.kind, 'candidate-ledger-page');
    assert.deepEqual(page.sources, full.sources, 'every page carries the full source summary');
    assert.equal(page.allSourcesComplete, false);
    assert.ok(page.items.length <= 2);
    seen.push(...page.items);
    after = page.next;
    pages++;
  } while (after);
  assert.equal(pages, 3);
  assert.deepEqual(seen, full.candidates, 'pages concatenate to the full export, same order and same rows');
  assert.deepEqual(seen.map(c => c.listingId), ['iseol:l1', 'iseol:l2', 'iseol:w1', 'iseol:w2', 'iseol:w3']);
  assert.equal(seen[0].firstSeenAt, '2026-12-01T00:00:00.000Z', 'the keyset filter never cuts a listing history');
  assert.equal(seen[0].title, 'l1 수정');
  const exact = ledger.exportPage({ limit: 5 });
  assert.equal(exact.items.length, 5);
  assert.equal(exact.next, null, 'a page that ends exactly at the last row has no next key');
  assert.deepEqual(ledger.exportPage({ limit: 1, after: { producer: 'zzz', listingId: 'x' } }).items, []);
  for (const limit of [0, 101, 1.5, '2']) assert.throws(() => ledger.exportPage({ limit }), /limit/);
  assert.throws(() => ledger.exportPage({ limit: 1, after: { producer: 'p' } }), /position/);
});

test('a source missing from the newest run counts as unchecked', t => {
  const { ledger } = memoryLedger(t);
  ledger.record(batch('B-run1-wevity', '2026-12-01T09:00:00+09:00', 'complete', []));
  ledger.record(batch('B-run2-linkareer', '2026-12-02T09:00:00+09:00', 'complete', [], 'iseol.collector.linkareer'));
  const view = ledger.exportView();
  assert.equal(view.allSourcesComplete, false);
  assert.deepEqual(view.incompleteSources, ['iseol.collector.wevity']);
  assert.equal(view.sources.find(s => s.producer === 'iseol.collector.wevity').inLatestRun, false);
});

test('workspaces are isolated in one database', t => {
  const db = memoryDb(t);
  const a = new CandidateLedger(db, 'A', { clock }), b = new CandidateLedger(db, 'B', { clock });
  a.record(fixture('valid', 'batch'));
  assert.equal(b.exportView().candidates.length, 0);
  // The same batchId in another workspace is independent, not a conflict.
  assert.equal(b.record(fixture('valid', 'batch-collision-same-id-different-payload')).status, 'created');
  assert.equal(a.exportView().candidates[0].title, '합성 장학금 공고');
});

test('CLI argument and input parsing fail closed', () => {
  assert.throws(() => parseArgs([]), /Usage/);
  assert.throws(() => parseArgs(['record', '--out', 'x.json']), /Usage/);
  assert.throws(() => parseArgs(['export', '--root']), /Usage/);
  assert.deepEqual(parseArgs(['export', '--root', 'r', '--out', 'o.json']), { command: 'export', root: 'r', tokenFile: null, out: 'o.json' });
  assert.throws(() => parseBatches('not json'), /valid JSON/);
  assert.throws(() => parseBatches('[]'), /1 to 100/);
  assert.equal(parseBatches('﻿{"a":1}').length, 1);
});

function runCli(args, input) {
  const result = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8', windowsHide: true });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

test('CLI records batches from stdin with idempotent resend, 409 exit code and atomic export', t => {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-ledger-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'enterprise');
  const store = new Store(root, { initialize: true });
  const writer = store.provision({ id: 'collector', workspace: 'W', scopes: ['work:read', 'work:write'] });
  const reader = store.provision({ id: 'feed', workspace: 'W', scopes: ['work:read'] });
  store.close();
  writeFileSync(join(root, 'founder.token'), writer);
  const readerToken = join(dir, 'reader.token');
  writeFileSync(readerToken, reader);

  const run = [fixture('valid', 'batch'), batch('B-run1-detizen', '2026-12-02T09:00:00+09:00', 'failed', [], 'iseol.collector.detizen')];
  const validated = runCli(['validate'], JSON.stringify(run));
  assert.equal(validated.status, 0, validated.err);
  assert.deepEqual(JSON.parse(validated.out).results.map(r => r.status), ['valid', 'valid']);

  const first = runCli(['record', '--root', root], JSON.stringify(run));
  assert.equal(first.status, 0, first.err);
  assert.deepEqual(JSON.parse(first.out).results.map(r => r.status), ['created', 'created']);
  const again = runCli(['record', '--root', root], JSON.stringify(run));
  assert.equal(again.status, 0, again.err);
  assert.deepEqual(JSON.parse(again.out).results.map(r => r.status), ['replayed', 'replayed']);

  const conflict = runCli(['record', '--root', root], JSON.stringify(fixture('valid', 'batch-collision-same-id-different-payload')));
  assert.equal(conflict.status, 3);
  assert.equal(JSON.parse(conflict.out).results[0].error, 'idempotency_conflict');
  const invalid = runCli(['record', '--root', root], JSON.stringify(fixture('invalid', 'source-health-failed-with-candidates')));
  assert.equal(invalid.status, 2);

  // A read-only principal cannot record.
  const denied = runCli(['record', '--root', root, '--token-file', readerToken], JSON.stringify(run));
  assert.equal(denied.status, 1);

  const out = join(dir, 'ledger-export.json');
  const exported = runCli(['export', '--root', root, '--token-file', readerToken, '--out', out], '');
  assert.equal(exported.status, 0, exported.err);
  const view = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(view.kind, 'candidate-ledger-export');
  assert.equal(view.candidates.length, 1);
  assert.equal(view.candidates[0].title, '합성 장학금 공고');
  assert.equal(view.allSourcesComplete, false);
  assert.deepEqual(view.incompleteSources, ['iseol.collector.detizen', 'iseol.contest-feed@2.0.0']);
});

test('ledger refuses a database without the V14 tables and never creates them or changes user_version', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA user_version=13');
  assert.throws(() => new CandidateLedger(db, 'W'), /Enterprise schema V15 required/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'candidate_%'").get().n, 0);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 13);
  assert.throws(() => new CandidateLedger(memoryDb(t), 'bad workspace'), { status: 400 });
});

test('CLI stores the ledger in the Enterprise database (covered by snapshots), not in a side file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-ledger-enterprise-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'enterprise');
  const store = new Store(root, { initialize: true });
  writeFileSync(join(root, 'founder.token'), store.provision({ id: 'collector', workspace: 'W', scopes: ['work:read', 'work:write'] }));
  store.close();
  const recorded = runCli(['record', '--root', root], JSON.stringify(fixture('valid', 'batch')));
  assert.equal(recorded.status, 0, recorded.err);
  assert.equal(existsSync(join(root, CANDIDATE_LEDGER_FILE)), false);
  const db = new DatabaseSync(join(root, 'enterprise.sqlite'), { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 17);
    assert.deepEqual({ ...db.prepare('SELECT workspace, batch_id, candidate_count FROM candidate_batch_receipt').get() },
      { workspace: 'W', batch_id: fixture('valid', 'batch').batchId, candidate_count: 1 });
  } finally {
    db.close();
  }
});

// A P1-D standalone ledger file, built the way P1-D wrote it (own schema, user_version 1).
function legacyFile(dir, batches, workspace = 'W') {
  const file = join(dir, CANDIDATE_LEDGER_FILE);
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    db.exec(CANDIDATE_LEDGER_SCHEMA);
    db.exec('PRAGMA user_version=1');
    const ledger = new CandidateLedger(db, workspace, { clock });
    for (const item of batches) ledger.record(item);
  } finally {
    db.close();
  }
  return file;
}

test('legacy ledger file imports row for row, keeps replay/409 behaviour, is idempotent and refuses conflicts', t => {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-ledger-import-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runs = [fixture('valid', 'batch'), batch('B-run1-detizen', '2026-12-02T09:00:00+09:00', 'complete', [listing('d1', 'D1'), listing('d2', 'D2')], 'iseol.collector.detizen')];
  const file = legacyFile(dir, runs);
  const rows = readLegacyCandidateLedger(file);
  assert.equal(rows.receipts.length, 2);
  assert.equal(rows.observations.length, 3);

  const db = memoryDb(t);
  assert.deepEqual(planCandidateLedgerImport(db, rows), { receipts: { add: 2, present: 0 }, observations: { add: 3, present: 0 }, conflicts: [] });
  assert.deepEqual(importCandidateLedgerRows(db, rows), { receipts: { add: 2, present: 0 }, observations: { add: 3, present: 0 } });
  // Same rows again: nothing added.
  assert.deepEqual(importCandidateLedgerRows(db, rows), { receipts: { add: 0, present: 2 }, observations: { add: 0, present: 3 } });
  const ledger = new CandidateLedger(db, 'W', { clock });
  assert.equal(ledger.record(runs[0]).status, 'replayed');
  assert.throws(() => ledger.record(fixture('valid', 'batch-collision-same-id-different-payload')), { status: 409 });
  assert.equal(ledger.exportView().candidates.length, 3);

  // A different payload already recorded under the same batchId in the target: the whole import is refused.
  const target = memoryDb(t);
  new CandidateLedger(target, 'W', { clock }).record(fixture('valid', 'batch-collision-same-id-different-payload'));
  const before = count(target, 'candidate_observation');
  assert.throws(() => importCandidateLedgerRows(target, rows), error => error.conflicts.length >= 1);
  assert.equal(count(target, 'candidate_observation'), before);
  assert.equal(count(target, 'candidate_batch_receipt'), 1);
  assert.equal(target.isTransaction, false);
});

test('legacy ledger reader refuses wrong versions and unexpected schemas', t => {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-ledger-legacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = legacyFile(dir, []);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version=2');
  db.close();
  assert.throws(() => readLegacyCandidateLedger(file), /unsupported candidate ledger file version 2/);
  const other = join(dir, 'other.db');
  const odd = new DatabaseSync(other);
  odd.exec('CREATE TABLE candidate_batch_receipt(x); PRAGMA user_version=1');
  odd.close();
  assert.throws(() => readLegacyCandidateLedger(other), /unexpected schema/);
});
