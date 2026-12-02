import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { CandidateLedger, candidateBatchDigest, validateCandidateBatch } from '../src/intake/candidate-ledger.mjs';
import { parseArgs, parseBatches } from '../src/intake/cli.mjs';

const fixture = (kind, name) => JSON.parse(readFileSync(new URL(`../contracts/v1/fixtures/${kind}/candidate/${name}.json`, import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('../src/intake/cli.mjs', import.meta.url));
const clock = () => Date.parse('2026-12-02T03:00:00Z');

function memoryLedger(t, workspace = 'synthetic') {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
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
    latestBatchIds: ['B-run2-wevity'], latestCandidateCount: 0, lastCompleteAt: '2026-12-01T09:00:00+09:00', inLatestRun: true,
  });
  assert.equal(view.sources.find(s => s.producer === 'iseol.collector.linkareer').latestCandidateCount, 2);
  // The failed source's earlier listing is kept (not closed) and marked as not seen in the latest run.
  assert.deepEqual(view.candidates.find(c => c.listingId === 'iseol:one').seenInLatestRun, false);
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
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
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

test('ledger file refuses an unknown ledger version instead of reusing it', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA user_version=7');
  assert.throws(() => new CandidateLedger(db, 'W'), /unsupported candidate ledger version 7/);
  assert.throws(() => new CandidateLedger(new DatabaseSync(':memory:'), 'bad workspace'), { status: 400 });
});
