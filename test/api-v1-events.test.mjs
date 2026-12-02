// P0-11: event log producer API, GET /v1/events (cursor, ordering, retention, epoch) and the receiver-side
// dedupe convention. Temp directories, synthetic events and per-run tokens only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {decodeCursor, encodeCursor} from '../src/api-v1/events.mjs';
import {EVENT_RETENTION_MS, EVENT_TYPES, EventLog, EventLogError} from '../src/events/log.mjs';
import {EventDeduper} from '../src/events/dedupe.mjs';
import {createSnapshot, restoreIsolated} from '../src/recovery.mjs';
import {validateContract} from '../src/contract-validate.mjs';

const newToken = () => randomBytes(32).toString('base64url');
const contract = JSON.parse(readFileSync(new URL('../contracts/v1/event.schema.json', import.meta.url), 'utf8'));
const dedupeFixture = JSON.parse(readFileSync(new URL('./fixtures/v1-events/receiver-dedupe.json', import.meta.url), 'utf8'));
const T0 = Date.parse('2026-12-02T00:00:00Z');

function enterprise(t) {
  const dir = mkdtempSync(join(tmpdir(), 'career-v1-events-'));
  const root = join(dir, 'enterprise');
  let store = new Store(root, {initialize: true});
  t.after(() => { try { store.close(); } catch {} rmSync(dir, {recursive: true, force: true}); });
  return {dir, root, get store() { return store; }, restart() { store.close(); store = new Store(root); return store; }};
}

function principals() {
  const tokens = {discord: newToken(), jebris: newToken()};
  return {tokens, config: JSON.stringify([
    {id: 'discord', scopes: ['event:read', 'team:read'], tokenSha256: hashToken(tokens.discord)},
    {id: 'jebris', scopes: ['opportunity:read'], tokenSha256: hashToken(tokens.jebris)},
  ])};
}

async function serve(t, options) {
  const api = createV1Api({env: {}, ...options});
  const server = createServer((req, res) => api.handle(req, res));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  return {root: 'http://127.0.0.1:' + server.address().port, api};
}

async function get(root, path, token) {
  const response = await fetch(root + path, {headers: token ? {Authorization: 'Bearer ' + token} : {}});
  const text = await response.text();
  return {status: response.status, headers: response.headers, json: text ? JSON.parse(text) : null, text};
}

const opportunity = (id, revision, extra = {}) => ({
  type: revision === 1 ? 'opportunity.created' : 'opportunity.revised',
  subjectRef: {kind: 'opportunity', id, revision},
  payload: revision === 1 ? {schemaVersion: 1} : {schemaVersion: 1, revisionReason: 'deadline_changed', previousRevision: revision - 1},
  ...extra,
});

test('EVENT_TYPES matches the v1 event contract enum', () => {
  assert.deepEqual([...EVENT_TYPES], contract.properties.type.enum);
});

test('append validates against the contract and the personal-data guard before storing', t => {
  const e = enterprise(t);
  const log = new EventLog(e.store.db, {clock: () => T0});
  const {event, replayed} = log.append(opportunity('OPP-1', 1));
  assert.equal(replayed, false);
  assert.equal(event.sequence, 1);
  assert.match(event.eventId, /^EVT-[0-9a-f-]{36}$/u);
  assert.equal(event.occurredAt, '2026-12-02T09:00:00.000+09:00');
  assert.ok(validateContract('event', event));
  const refusals = [
    {type: 'candidate.batch_recorded', subjectRef: {kind: 'candidate_batch', id: 'B-1'}}, // not in the v1 contract (yet)
    {type: 'opportunity.created', subjectRef: {kind: 'opportunity', id: 'OPP-2'}}, // revision required
    {type: 'decision.recorded', subjectRef: {kind: 'decision', id: 'DEC-1'}, payload: {schemaVersion: 1, note: 'extra'}},
    {type: 'decision.recorded', subjectRef: {kind: 'decision', id: 'DEC-1'}, occurredAt: '2026-12-02T09:00:00'},
    {type: 'decision.recorded', subjectRef: {kind: 'decision', id: 'student@example.org'}},
  ];
  for (const input of refusals) assert.throws(() => log.append(input), error => error instanceof EventLogError && error.code === 'invalid_event', JSON.stringify(input));
  assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM v1_event').get().n, 1);
});

test('a deterministic eventId makes producers idempotent; changed content under the same id is refused', t => {
  const e = enterprise(t);
  const log = new EventLog(e.store.db, {clock: () => T0});
  const input = {...opportunity('OPP-1', 2), eventId: 'EVT-OPP-1-r2', occurredAt: '2026-12-02T09:05:00+09:00'};
  const first = log.append(input);
  const reordered = {...input, subjectRef: {revision: 2, id: 'OPP-1', kind: 'opportunity'}};
  const again = log.append(reordered);
  assert.equal(again.replayed, true);
  assert.deepEqual(again.event, first.event);
  assert.throws(() => log.append({...input, payload: {...input.payload, revisionReason: 'title_changed'}}), {code: 'event_conflict'});
  assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM v1_event').get().n, 1);
});

test('append joins the caller transaction: a rolled-back state change leaves no event', t => {
  const e = enterprise(t);
  const db = e.store.db, log = new EventLog(db, {clock: () => T0});
  db.exec('BEGIN IMMEDIATE');
  log.append(opportunity('OPP-1', 1));
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT count(*) AS n FROM v1_event').get().n, 0);
  db.exec('BEGIN IMMEDIATE');
  log.append(opportunity('OPP-1', 1));
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT count(*) AS n FROM v1_event').get().n, 1);
});

test('GET /v1/events pages in sequence order with an opaque cursor that survives a restart', async t => {
  const e = enterprise(t);
  const {tokens, config} = principals();
  let now = T0;
  const log = new EventLog(e.store.db, {clock: () => now});
  for (let i = 1; i <= 5; i++) { log.append(opportunity('OPP-' + i, 1)); now += 1000; }
  const first = await serve(t, {principalsConfig: config, db: e.store.db, clock: () => now});

  const page1 = await get(first.root, '/v1/events?limit=2', tokens.discord);
  assert.equal(page1.status, 200, page1.text);
  assert.deepEqual(Object.keys(page1.json), ['schemaVersion', 'items', 'nextCursor', 'hasMore']);
  assert.deepEqual(page1.json.items.map(item => item.sequence), [1, 2]);
  assert.equal(page1.json.hasMore, true);
  for (const item of page1.json.items) assert.ok(validateContract('event', item));
  assert.match(page1.json.nextCursor, /^[A-Za-z0-9_-]+$/u);
  assert.equal(page1.text.includes('"v1.'), false, 'cursor is opaque');

  // Restart: new connection and API; the cursor still continues exactly after sequence 2.
  const store = e.restart();
  const second = await serve(t, {principalsConfig: config, db: store.db, clock: () => now});
  const page2 = await get(second.root, '/v1/events?limit=2&cursor=' + page1.json.nextCursor, tokens.discord);
  assert.deepEqual(page2.json.items.map(item => item.sequence), [3, 4]);
  const page3 = await get(second.root, '/v1/events?cursor=' + page2.json.nextCursor, tokens.discord);
  assert.deepEqual(page3.json.items.map(item => item.sequence), [5]);
  assert.equal(page3.json.hasMore, false);
  // At the end the cursor is still a position to resume from; new events appear after it.
  const idle = await get(second.root, '/v1/events?after=' + page3.json.nextCursor, tokens.discord);
  assert.deepEqual(idle.json.items, []);
  assert.equal(idle.json.nextCursor, page3.json.nextCursor);
  new EventLog(store.db, {clock: () => now}).append({type: 'decision.recorded', subjectRef: {kind: 'decision', id: 'DEC-1'}});
  const fresh = await get(second.root, '/v1/events?cursor=' + idle.json.nextCursor, tokens.discord);
  assert.deepEqual(fresh.json.items.map(item => [item.sequence, item.type]), [[6, 'decision.recorded']]);

  // Type filter keeps order and advances past non-matching events.
  const decisions = await get(second.root, '/v1/events?types=decision.recorded,activity.recorded', tokens.discord);
  assert.deepEqual(decisions.json.items.map(item => item.sequence), [6]);
  assert.deepEqual(decodeCursor(decisions.json.nextCursor).sequence, 6);
});

test('GET /v1/events validates scope, query and cursor', async t => {
  const e = enterprise(t);
  const {tokens, config} = principals();
  new EventLog(e.store.db, {clock: () => T0}).append(opportunity('OPP-1', 1));
  const {root, api} = await serve(t, {principalsConfig: config, db: e.store.db, clock: () => T0});
  const code = async (path, token = tokens.discord) => { const r = await get(root, path, token); return [r.status, r.json.error?.code ?? null]; };
  assert.deepEqual(await code('/v1/events'), [200, null]);
  assert.deepEqual(await code('/v1/events', null), [401, 'unauthorized']);
  assert.deepEqual(await code('/v1/events', tokens.jebris), [403, 'scope_required']);
  for (const query of ['limit=0', 'limit=101', 'limit=abc', 'limit=01', 'types=opportunity.deleted', 'types=', 'types=decision.recorded,decision.recorded',
    'cursor=***', 'cursor=' + Buffer.from('seq:1').toString('base64url'), 'cursor=' + Buffer.from('v1.zz.1').toString('base64url')]) {
    assert.deepEqual(await code('/v1/events?' + query), [400, 'invalid_field'], query);
  }
  const epoch = new EventLog(e.store.db).state().epoch;
  assert.deepEqual(await code('/v1/events?cursor=' + encodeCursor(epoch, 99)), [400, 'invalid_field'], 'cursor ahead of the feed');
  assert.deepEqual(await code('/v1/events?cursor=' + encodeCursor(epoch, 0) + '&after=' + encodeCursor(epoch, 0)), [400, 'invalid_field']);
  assert.deepEqual(await code('/v1/events?since=1'), [400, 'unknown_field']);
  assert.deepEqual(await code('/v1/events?cursor=' + encodeCursor('0123456789abcdef', 0)), [409, 'cursor_expired']);
  assert.equal(api.authState(), 'ok');

  // Without a database the route exists but answers 503 (no misleading empty feed).
  const bare = await serve(t, {principalsConfig: config});
  const unavailable = await get(bare.root, '/v1/events', tokens.discord);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('retry-after'), '60');
});

test('retention purges events after 30 days; an older cursor answers 409 cursor_expired, sequences are never reused', async t => {
  const e = enterprise(t);
  const {tokens, config} = principals();
  let now = T0;
  const log = new EventLog(e.store.db, {clock: () => now});
  log.append(opportunity('OPP-1', 1));
  log.append(opportunity('OPP-2', 1));
  const {root} = await serve(t, {principalsConfig: config, db: e.store.db, clock: () => now});
  const start = await get(root, '/v1/events?limit=1', tokens.discord);
  assert.deepEqual(start.json.items.map(item => item.sequence), [1]);

  now += EVENT_RETENTION_MS + 1;
  assert.equal(log.purge(), 2);
  assert.deepEqual({...log.state(), epoch: null}, {epoch: null, purgedThrough: 2, lastIssued: 2});
  const expired = await get(root, '/v1/events?cursor=' + start.json.nextCursor, tokens.discord);
  assert.equal(expired.status, 409);
  assert.equal(expired.json.error.code, 'cursor_expired');
  // Even though every row is gone, the next event gets a new number (AUTOINCREMENT), never 1 again.
  assert.equal(log.append(opportunity('OPP-3', 1)).event.sequence, 3);
  const restart = await get(root, '/v1/events', tokens.discord);
  assert.deepEqual(restart.json.items.map(item => item.sequence), [3]);
});

test('an isolated restore rotates the feed epoch so cursors from the original database are refused', async t => {
  const e = enterprise(t);
  const log = new EventLog(e.store.db, {clock: () => T0});
  log.append(opportunity('OPP-1', 1));
  const before = log.state().epoch;
  e.store.close();
  const snapshot = join(e.dir, 'snapshot'), restored = join(e.dir, 'restored');
  await createSnapshot(e.root, snapshot);
  const report = await restoreIsolated(snapshot, restored);
  assert.equal(report.eventFeed.epochRotated, true);
  assert.equal(report.eventFeed.lastIssued, 1);
  const db = new DatabaseSync(join(restored, 'enterprise.sqlite'));
  try {
    const after = new EventLog(db).state();
    assert.notEqual(after.epoch, before);
    assert.equal(after.lastIssued, 1);
  } finally { db.close(); }
});

test('makeServer serves the feed from the Enterprise store', async t => {
  const e = enterprise(t);
  const {tokens, config} = principals();
  new EventLog(e.store.db).append(opportunity('OPP-1', 1));
  const server = makeServer(e.store, {v1: {principalsConfig: config}});
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const feed = await get('http://127.0.0.1:' + server.address().port, '/v1/events', tokens.discord);
  assert.equal(feed.status, 200, feed.text);
  assert.deepEqual(feed.json.items.map(item => item.subjectRef.id), ['OPP-1']);
});

test('receiver dedupe convention: each eventId applies once; repeats and invalid items do not (shared fixture)', () => {
  const deduper = new EventDeduper();
  const applied = [];
  const verdicts = dedupeFixture.deliveries.map(({event}) => deduper.accept(event, item => applied.push(item.eventId)));
  assert.deepEqual(verdicts, dedupeFixture.expected);
  assert.deepEqual(applied, dedupeFixture.applied);
  // Every fixture item except the one marked invalid satisfies the v1 event contract.
  for (const {via, event} of dedupeFixture.deliveries) assert.equal(validateContract('event', event), !via.endsWith('invalid'), via);
  // A failed side effect is not remembered, so the redelivery is applied.
  const strict = new EventDeduper();
  const event = dedupeFixture.deliveries[0].event;
  assert.throws(() => strict.accept(event, () => { throw new Error('synthetic apply failure'); }));
  assert.equal(strict.accept(event), 'apply');
  // Bounded memory: the oldest ids are forgotten first.
  const small = new EventDeduper({maxIds: 2});
  for (const id of ['EVT-a', 'EVT-b', 'EVT-c']) small.remember(id);
  assert.equal(small.size, 2);
  assert.equal(small.classify({...event, eventId: 'EVT-a'}), 'apply');
  assert.equal(small.classify({...event, eventId: 'EVT-c'}), 'duplicate');
});

test('the event log refuses a database without the V15 tables', () => {
  const db = new DatabaseSync(':memory:');
  try { assert.throws(() => new EventLog(db), /Enterprise schema V15 required/); } finally { db.close(); }
});
