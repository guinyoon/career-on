import {COLLECTION_EVENT_SCHEMA} from '../src/collection-event-schema.mjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {CANDIDATE_LEDGER_SCHEMA} from '../src/candidate-ledger-schema.mjs';
import {CandidateLedger} from '../src/intake/candidate-ledger.mjs';
import {readCollectionStatus} from '../src/intake/collection-status.mjs';
import {makePortal} from '../src/manual-company-portal.mjs';
import {dispatchDiscordOnce} from '../src/notify/webhook-discord.mjs';
import {WebhookOutbox} from '../src/outbox-discord.mjs';

const fixture = JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/candidate/batch.json', import.meta.url), 'utf8'));
const batch = (batchId, sourceHealth, observedAt) => ({...fixture, batchId, sourceHealth, observedAt, candidates: []});
const successAt = '2026-12-02T09:00:00+09:00';
const failedAt = '2026-12-03T09:00:00+09:00';
const clock = () => Date.parse(failedAt);

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(CANDIDATE_LEDGER_SCHEMA); db.exec(COLLECTION_EVENT_SCHEMA);
  const ledger = workspace => new CandidateLedger(db, workspace, {clock});
  return {db, ledger};
}

test('synthetic collection failure stages once and can only be sent by an opt-in transport', async t => {
  const event = {type: 'collection.failed', sequence: 1, eventId: 'EVT-fixture-001'};
  const events = [event];
  const feed = {
    state: () => ({epoch: 'synthetic', purgedThrough: 0}),
    page: ({after}) => ({items: events.filter(item => item.sequence > after), position: events.length}),
  };

  let sent = 0;
  const fakeSend = async payload => {
    sent++;
    assert.deepEqual(payload.allowed_mentions, {parse: []});
    assert.equal(payload.embeds[0].footer.text, event.eventId);
    return {status: 204};
  };
  const outboxDb = new DatabaseSync(':memory:');
  t.after(() => outboxDb.close());
  const ordinary = new WebhookOutbox(outboxDb, {clock});
  assert.equal(ordinary.stage(feed), 1);
  assert.equal(await dispatchDiscordOnce(ordinary, fakeSend), null);
  const enabled = new WebhookOutbox(outboxDb, {clock, includeCollectionFailures: true});
  events.push({...event, sequence: 2});
  assert.equal(enabled.stage(feed), 0);
  assert.equal(outboxDb.prepare('SELECT COUNT(*) AS count FROM discord_outbox').get().count, 1);
  assert.equal(await dispatchDiscordOnce(enabled, fakeSend), 'sent');
  assert.equal(await dispatchDiscordOnce(enabled, fakeSend), null);
  assert.equal(sent, 1);
});

test('administrator sees failed, missing and prior success; staff, other workspaces and unavailable storage fail closed', async t => {
  const {db, ledger} = setup(t);
  ledger('dashboard').record(batch('B-complete-01', 'complete', successAt));
  ledger('dashboard').record(batch('B-failed-01', 'failed', failedAt));
  ledger('dashboard').record({...batch('B-partial-01', 'partial', failedAt), producer: 'synthetic.partial'});
  ledger('dashboard').record({...batch('B-dormant-01', 'not_run', failedAt), producer: 'synthetic.dormant'});
  ledger('other').record({...batch('B-hidden-001', 'complete', failedAt), producer: 'another.collector'});
  const secret = randomBytes(32).toString('hex');
  const server = makePortal({adminSecret: secret, operation: {heartbeat() {}, stop() {}}, readStatus: () => ({}), readStaff: () => ({}),
    readCollectionStatus: () => readCollectionStatus(db, 'dashboard', {clock})});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/portal/collection-status`;
  assert.equal((await fetch(url, {headers: {Authorization: 'Bearer synthetic-staff'}})).status, 403);
  const response = await fetch(url, {headers: {Authorization: `Bearer ${secret}`}});
  assert.equal(response.status, 200);
  const report = await response.json();
  const source = report.sources.find(item => item.producer === fixture.producer);
  assert.equal(source.status, 'failed');
  assert.equal(source.lastSuccessAt, successAt);
  assert.equal(source.pagesFetched, null);
  assert.equal(source.candidateCount, 0);
  assert.equal(report.sources.find(item => item.producer === 'synthetic.partial').status, 'partial');
  assert.equal(report.sources.find(item => item.producer === 'synthetic.dormant').candidateCount, null);
  assert.ok(report.sources.some(item => item.status === 'missing'));
  assert.doesNotMatch(JSON.stringify(report), /another\.collector|B-failed/u);
  db.exec('DROP TABLE candidate_batch_receipt');
  assert.equal((await fetch(url, {headers: {Authorization: `Bearer ${secret}`}})).status, 503);
});

test('collection status reads receipt summaries without loading candidate bodies', t => {
  const {db, ledger} = setup(t);
  ledger('dashboard').record(fixture);
  const expected = readCollectionStatus(db, 'dashboard', {clock});
  assert.ok(fixture.candidates.length > 0);
  assert.equal(expected.sources.find(source => source.producer === fixture.producer).candidateCount, fixture.candidates.length);
  assert.ok(ledger('dashboard').exportView().candidates.length > 0);
  db.prepare("UPDATE candidate_observation SET candidate = ? WHERE workspace = ?").run('invalid-json', 'dashboard');
  assert.deepEqual(readCollectionStatus(db, 'dashboard', {clock}), expected);
  assert.throws(() => ledger('dashboard').exportView(), SyntaxError);
});
