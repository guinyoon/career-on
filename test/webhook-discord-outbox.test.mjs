import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';

import {EventLog} from '../src/events/log.mjs';
import {V1_API_SCHEMA} from '../src/v1-api-schema.mjs';
import {WebhookOutbox} from '../src/outbox-discord.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {makeServer} from '../src/server.mjs';
import {Store} from '../src/store.mjs';
import {attachDiscordWebhookWorker, dispatchDiscordOnce} from '../src/notify/webhook-discord.mjs';

function fixture(t, options) {
  let now = Date.UTC(2026, 11, 2);
  const clock = () => now;
  const feedDb = new DatabaseSync(':memory:');
  const db = new DatabaseSync(':memory:');
  t.after(() => { db.close(); feedDb.close(); });
  feedDb.exec(V1_API_SCHEMA);
  const log = new EventLog(feedDb, {clock, ...options});
  const queue = new WebhookOutbox(db, {clock});
  const append = (suffix, type = 'opportunity.created', kind = 'opportunity') => log.append({
    eventId: 'EVT-' + suffix, type, subjectRef: {kind, id: 'OPP-' + suffix, revision: 1},
  }).event;
  return {db, clock, log, queue, append, advance: ms => { now += ms; }};
}

test('stages public opportunity events once and sends a mention-safe message', async t => {
  const {db, clock, log, queue, append} = fixture(t);
  const event = append('public');
  append('private', 'team.task_changed', 'task');
  assert.equal(queue.stage(log), 1);
  const restarted = new WebhookOutbox(db, {clock});
  assert.equal(restarted.stage(log), 0);
  const sent = [];
  const send = async body => { sent.push(body); return {status: 204}; };
  assert.equal(await dispatchDiscordOnce(restarted, send), 'sent');
  assert.equal(await dispatchDiscordOnce(queue, send), null);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].embeds[0].footer.text, event.eventId);
  assert.deepEqual(sent[0].allowed_mentions, {parse: []});
});

test('retries a definitive 429 after the requested delay and stops at the attempt cap', async t => {
  const {queue, append, log, advance} = fixture(t);
  append('rate');
  queue.stage(log);
  let calls = 0;
  const send = async () => { calls++; return {status: 429, retryAfterMs: 120_000}; };
  for (const wait of [120_000, 300_000, 1_800_000, 7_200_000]) {
    assert.equal(await dispatchDiscordOnce(queue, send), 'retry');
    advance(wait - 1);
    assert.equal(await dispatchDiscordOnce(queue, send), null);
    advance(1);
  }
  assert.equal(await dispatchDiscordOnce(queue, send), 'dead');
  advance(86_400_000);
  assert.equal(await dispatchDiscordOnce(queue, send), null);
  assert.equal(calls, 5);
});

test('concurrent delivery claims, expired claims and ambiguous failures never auto-resend', async t => {
  const {db, clock, log, queue, append, advance} = fixture(t);
  append('timeout');
  append('server-error');
  append('worker-stopped');
  queue.stage(log);
  assert.equal(await dispatchDiscordOnce(queue, async () => { throw new Error('no receipt'); }), 'unknown');
  assert.equal(await dispatchDiscordOnce(queue, async () => ({status: 503})), 'unknown');
  const pending = queue.claim();
  assert.equal(queue.claim(), null);
  advance(30_000);
  const restarted = new WebhookOutbox(db, {clock});
  assert.equal(restarted.claim(), null);
  assert.equal(queue.settle(pending, 'sent'), 'unknown');
});

test('does not advance the saved cursor past a purge gap or a restored feed epoch', t => {
  const {log, queue, append, advance} = fixture(t, {retentionMs: 1000});
  append('before');
  assert.equal(queue.stage(log), 1);
  advance(500);
  append('lost');
  advance(1100);
  append('new');
  assert.throws(() => queue.stage(log), {code: 'cursor_expired'});
  assert.throws(() => queue.stage({state: () => ({epoch: 'restored'}), page: () => assert.fail()}), /epoch/);
});

test('a rejected delivery is dead, and a missing transport leaves the queue untouched', async t => {
  const {queue, append, log} = fixture(t);
  append('rejected');
  queue.stage(log);
  await assert.rejects(() => dispatchDiscordOnce(queue), /explicit Discord transport/);
  assert.equal(await dispatchDiscordOnce(queue, async () => ({status: 403})), 'dead');
  assert.equal(await dispatchDiscordOnce(queue, async () => assert.fail('dead delivery was reclaimed')), null);
});


test('server feeds a fake Discord endpoint once for an enrolled decision event', {timeout: 5000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'discord-worker-'));
  const store = new Store(join(dir, 'enterprise'), {initialize: true});
  const db = new DatabaseSync(':memory:');
  const messages = [];
  const {promise: firstDelivery, resolve: delivered} = Promise.withResolvers();
  const sink = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    messages.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(204).end();
    delivered();
  });
  await new Promise(resolve => sink.listen(0, '127.0.0.1', resolve));

  const token = randomBytes(32).toString('base64url');
  const server = makeServer(store, {
    v1: {env: {}, principalsConfig: JSON.stringify([{id: 'discord', tokenSha256: hashToken(token), scopes: ['event:read']}])},
    discordWebhook: {
      db, includeDecisions: true, intervalMs: 20,
      send: async body => {
        const response = await fetch('http://127.0.0.1:' + sink.address().port, {
          method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
        });
        return {status: response.status};
      },
    },
  });
  t.after(async () => {
    await server.discordWebhook.stop();
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => sink.close(resolve));
    db.close();
    store.close();
    rmSync(dir, {recursive: true, force: true, maxRetries: 5});
  });
  const log = new EventLog(store.db);
  const event = log.append({type: 'decision.recorded', subjectRef: {kind: 'decision', id: 'DEC-fixture'}}).event;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/v1/events', {
    headers: {Authorization: 'Bearer ' + token},
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).items[0].eventId, event.eventId);

  await firstDelivery;
  await Promise.all([server.discordWebhook.runOnce(), server.discordWebhook.runOnce()]);
  await server.discordWebhook.runOnce();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].embeds[0].footer.text, event.eventId);
  assert.equal(JSON.stringify(messages[0]).includes('DEC-fixture'), false);
});

test('stop waits for the active send before the caller closes the database', async t => {
  const {db, log, append} = fixture(t);
  append('paused');
  const {promise: entered, resolve: enter} = Promise.withResolvers();
  const {promise: reply, resolve: complete} = Promise.withResolvers();
  const http = createServer();
  const worker = attachDiscordWebhookWorker(http, {
    db, log: () => log, send: () => { enter(); return reply; },
  });
  const active = worker.runOnce();
  await entered;
  let stopped = false;
  const drained = worker.stop().then(() => { stopped = true; });
  await Promise.resolve();
  assert.equal(stopped, false);
  assert.equal(await worker.runOnce(), null);
  complete({status: 204});
  await drained;
  assert.equal(await active, 'sent');
});

test('a provider cooldown blocks the next event for the same destination', async t => {
  const {queue, append, log, advance} = fixture(t);
  append('first'); append('second');
  queue.stage(log);
  assert.equal(await dispatchDiscordOnce(queue, async () => ({status: 429, retryAfterMs: 20_000})), 'retry');
  assert.equal(queue.claim(), null);
  advance(20_000);
  assert.equal(queue.claim().eventId, 'EVT-second');
});

test('a retention gap appearing during paging leaves the previous cursor intact', t => {
  const {queue, log, append, db} = fixture(t);
  append('first');
  queue.stage(log);
  const readState = log.state();
  append('second');
  let reading = false;
  const racingLog = {
    state: () => reading ? {...readState, purgedThrough: 2} : readState,
    page: options => { reading = true; return log.page(options); },
  };
  assert.throws(() => queue.stage(racingLog), /retention gap/);
  assert.equal(db.prepare('SELECT position FROM discord_outbox_feed').get().position, 1);
});

test('an explicitly disabled API feed is not replaced by the store feed', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'discord-worker-disabled-'));
  const store = new Store(join(dir, 'enterprise'), {initialize: true});
  const db = new DatabaseSync(':memory:');
  t.after(() => { db.close(); store.close(); rmSync(dir, {recursive: true, force: true, maxRetries: 5}); });
  new EventLog(store.db).append({type: 'opportunity.created', subjectRef: {kind: 'opportunity', id: 'OPP-fixture', revision: 1}});
  const server = makeServer(store, {
    v1: {env: {}, events: null},
    discordWebhook: {db, send: async () => assert.fail('no configured feed')},
  });
  assert.equal(await server.discordWebhook.runOnce(), null);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'discord_outbox'").get(), undefined);
});

test('a missing feed row cannot advance the cursor before its purge watermark is published', t => {
  const {queue, log, append, db} = fixture(t);
  append('kept-first');
  queue.stage(log);
  const missing = append('purged-second');
  append('remaining-third');
  log.db.prepare('DELETE FROM v1_event WHERE sequence = ?').run(missing.sequence);
  assert.throws(() => queue.stage(log), /retention gap/);
  assert.equal(db.prepare('SELECT position FROM discord_outbox_feed').get().position, 1);
});
