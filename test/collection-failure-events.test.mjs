import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {CandidateLedger} from '../src/intake/candidate-ledger.mjs';
import {CollectionFailureLog} from '../src/events/collection-failures.mjs';
import {EVENT_RETENTION_MS, EventLog} from '../src/events/log.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {makeServer} from '../src/server.mjs';
import {DatabaseSync} from 'node:sqlite';
import {WebhookOutbox} from '../src/outbox-discord.mjs';
import {dispatchDiscordOnce} from '../src/notify/webhook-discord.mjs';

test('failed collection receipts atomically publish once per workspace run, across replay, retention and restart', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'collection-failures-'));
  const root = join(directory, 'data');
  let store = new Store(root, {initialize: true});
  t.after(() => { store.close(); rmSync(directory, {recursive: true, force: true}); });
  let now = Date.parse('2026-12-03T00:00:00Z');
  const clock = () => now;
  const batch = {schemaVersion: 1, batchId: 'COLLECTION-0001', producer: 'synthetic.collector',
    observedAt: '2026-12-03T09:00:00+09:00', sourceHealth: 'failed', candidates: []};
  const ledger = new CandidateLedger(store.db, 'A', {clock});
  ledger.record(batch);
  ledger.record(batch);
  ledger.record({...batch, batchId: 'COLLECTION-0002', observedAt: '2026-12-03T00:00:00Z'});
  ledger.record({...batch, batchId: 'COLLECTION-0003', sourceHealth: 'complete'});
  new CandidateLedger(store.db, 'B', {clock}).record(batch);
  const log = new CollectionFailureLog(store.db, 'A', {clock});
  const [event] = log.page().items;
  assert.equal(log.page().items.length, 1);
  assert.equal(event.sequence, 1);
  assert.equal(event.occurredAt, '2026-12-03T00:00:00.000Z');
  assert.deepEqual(event.payload, {schemaVersion: 1});
  assert.equal(event.subjectRef.kind, 'collection_run');
  assert.equal(JSON.stringify(event).includes(batch.producer), false);
  assert.equal(new EventLog(store.db).page().items.length, 0);
  assert.equal(new CollectionFailureLog(store.db, 'B', {clock}).page().items[0].sequence, 1);
  const queueDb = new DatabaseSync(':memory:');
  t.after(() => queueDb.close());
  const queue = new WebhookOutbox(queueDb, {clock});
  assert.equal(queue.stage(log), 1);
  assert.equal(queue.stage(log), 0);
  let sent = 0;
  await dispatchDiscordOnce(queue, async () => { sent++; return {status: 204}; });
  assert.equal(sent, 0);
  store.db.exec("CREATE TEMP TRIGGER fail_collection BEFORE INSERT ON collection_event BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.throws(() => ledger.record({...batch, batchId: 'COLLECTION-0004', observedAt: '2026-12-03T01:00:00Z'}));
  assert.equal(ledger.receipt('COLLECTION-0004'), null);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM collection_failure_receipt WHERE workspace=?').get('A').n, 1);
  store.db.exec('DROP TRIGGER fail_collection');
  now += EVENT_RETENTION_MS + 1;
  log.purge();
  assert.equal(log.page().items.length, 0);
  ledger.record({...batch, batchId: 'COLLECTION-0005'});
  assert.equal(log.page().items.length, 0);
  store.close();
  store = new Store(root);
  new CandidateLedger(store.db, 'A', {clock}).record({...batch, batchId: 'COLLECTION-0006'});
  assert.equal(new CollectionFailureLog(store.db, 'A', {clock}).page().items.length, 0);
});

test('authenticated workspace collection feeds expose neither other workspaces nor their cursor positions', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'collection-http-'));
  const store = new Store(join(directory, 'data'), {initialize: true});
  const tokens = Array.from({length: 3}, () => randomBytes(32).toString('base64url'));
  const principalsConfig = JSON.stringify(tokens.map((token, index) => ({
    id: 'plugin:feed-' + index, scopes: ['event:read', 'candidate:ingest'], tokenSha256: hashToken(token),
  })));
  const collectionEventBindings = JSON.stringify([
    {principalId: 'plugin:feed-0', workspace: 'A'}, {principalId: 'plugin:feed-1', workspace: 'B'},
  ]);
  const batch = {schemaVersion: 1, batchId: 'FAILURE-HTTP-0001', producer: 'synthetic',
    observedAt: '2026-12-03T00:00:00Z', sourceHealth: 'failed', candidates: []};
  const server = makeServer(store, {v1: {env: {CAREERON_V1_CANDIDATE_WORKSPACE: 'A'}, principalsConfig, collectionEventBindings}});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close(); rmSync(directory, {recursive: true, force: true});
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/events?types=collection.failed';
  const posted = await fetch(url.replace('/events?types=collection.failed', '/candidates/batches'), {
    method: 'POST', headers: {Authorization: 'Bearer ' + tokens[0], 'Content-Type': 'application/json',
      'Idempotency-Key': batch.batchId}, body: JSON.stringify(batch),
  });
  assert.equal(posted.status, 201);
  const read = (index, suffix = '') => fetch(url + suffix, {headers: {Authorization: 'Bearer ' + tokens[index]}});
  const a = await (await read(0)).json();
  const b = await (await read(1)).json();
  assert.equal(a.items.length, 1);
  assert.equal(b.items.length, 0);
  assert.equal((await read(1, '&cursor=' + a.nextCursor)).status, 409);
  assert.equal((await read(2)).status, 503);
  assert.equal((await (await fetch(url.replace('?types=collection.failed', ''), {
    headers: {Authorization: 'Bearer ' + tokens[2]},
  })).json()).items.length, 0);
});
