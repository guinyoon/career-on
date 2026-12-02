// P1-D2: /v1 candidate ledger endpoints. Synthetic tokens per run, temp/in-memory databases only.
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
import {
  CANDIDATE_BATCH_BODY_LIMIT, CANDIDATE_READER_KINDS, CANDIDATE_WORKSPACE_ENV, candidateLedgerSource, candidateRoutes, encodeCursor,
} from '../src/api-v1/candidates.mjs';
import {CANDIDATE_LEDGER_SCHEMA} from '../src/candidate-ledger-schema.mjs';
import {CandidateLedger, candidateBatchDigest} from '../src/intake/candidate-ledger.mjs';

const fixture = (kind, name) => JSON.parse(readFileSync(new URL(`../contracts/v1/fixtures/${kind}/candidate/${name}.json`, import.meta.url), 'utf8'));
const newToken = () => randomBytes(32).toString('base64url');
const clock = () => Date.parse('2026-12-02T03:00:00Z');

function principals() {
  const tokens = {collector: newToken(), discord: newToken(), jebris: newToken()};
  const config = JSON.stringify([
    {id: 'plugin:collector', scopes: ['candidate:ingest'], tokenSha256: hashToken(tokens.collector)},
    {id: 'discord', scopes: ['opportunity:read', 'team:read'], tokenSha256: hashToken(tokens.discord)},
    {id: 'jebris', scopes: ['prep:write'], tokenSha256: hashToken(tokens.jebris)},
  ]);
  return {tokens, config};
}

function memoryDb(t, {v14 = true} = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  if (v14) db.exec(CANDIDATE_LEDGER_SCHEMA);
  return db;
}

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  return 'http://127.0.0.1:' + server.address().port;
}

// P0-12: an ext: principal needs a manifest whose permissions cover its scopes.
const EXT_MANIFESTS = JSON.stringify([{...JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/extension-manifest/devlog.json', import.meta.url), 'utf8')), permissions: ['opportunity:read']}]);

async function v1Server(t, options) {
  const api = createV1Api({env: {}, clock, extensionManifests: EXT_MANIFESTS, ...options});
  return listen(t, (req, res) => api.handle(req, res));
}

async function call(root, path, {token, method = 'GET', body, key, headers = {}} = {}) {
  const response = await fetch(root + path, {method, headers: {
    ...(token ? {Authorization: 'Bearer ' + token} : {}),
    ...(body !== undefined ? {'Content-Type': 'application/json'} : {}),
    ...(key ? {'Idempotency-Key': key} : {}),
    ...headers,
  }, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await response.text();
  return {status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null};
}
const code = result => result.json?.error?.code;
const post = (root, token, body, key = body.batchId) => call(root, '/v1/candidates/batches', {method: 'POST', token, body, key});

test('candidate routes exist but answer 503 until a ledger is configured; scopes are enforced first', async t => {
  const {tokens, config} = principals();
  const root = await v1Server(t, {principalsConfig: config});
  const batch = fixture('valid', 'batch');
  const unconfigured = await post(root, tokens.collector, batch);
  assert.equal(unconfigured.status, 503, unconfigured.text);
  assert.equal(code(unconfigured), 'unavailable');
  assert.equal(unconfigured.headers.get('retry-after'), '60');
  assert.equal((await call(root, '/v1/candidates/ledger', {token: tokens.discord})).status, 503);
  // Wrong scope is 403 before anything else; no token is 401.
  assert.equal(code(await post(root, tokens.discord, batch)), 'scope_required');
  assert.equal(code(await call(root, '/v1/candidates/ledger', {token: tokens.collector})), 'scope_required');
  assert.equal(code(await call(root, '/v1/candidates/batches/' + batch.batchId, {token: tokens.jebris})), 'scope_required');
  assert.equal((await call(root, '/v1/candidates/ledger')).status, 401);
});

test('POST records a contract batch once: 201, in-memory replay, durable replay after restart, 409 on changed payload', async t => {
  const {tokens, config} = principals();
  const db = memoryDb(t);
  const candidates = candidateLedgerSource(db, 'W', {clock});
  const root = await v1Server(t, {principalsConfig: config, candidates});
  const batch = fixture('valid', 'batch');
  const expected = {schemaVersion: 1, batchId: batch.batchId, payloadDigest: candidateBatchDigest(batch), accepted: 1, duplicates: 0, rejected: []};

  const created = await post(root, tokens.collector, batch);
  assert.equal(created.status, 201, created.text);
  assert.deepEqual(created.json, expected);
  const again = await post(root, tokens.collector, batch);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(again.json, expected);

  // A restarted server forgets Idempotency-Keys; the ledger's own batchId receipt still makes it a replay.
  const restarted = await v1Server(t, {principalsConfig: config, candidates});
  const durable = await post(restarted, tokens.collector, batch);
  assert.equal(durable.status, 200, durable.text);
  assert.equal(durable.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(durable.json, expected);

  // Third process lifetime: the changed payload reaches the ledger, which refuses it (not the key cache).
  const collision = fixture('valid', 'batch-collision-same-id-different-payload');
  const fresh = await v1Server(t, {principalsConfig: config, candidates});
  const conflict = await post(fresh, tokens.collector, collision);
  assert.equal(conflict.status, 409, conflict.text);
  assert.equal(code(conflict), 'idempotency_conflict');
  assert.deepEqual(conflict.json.error.details, {batchId: batch.batchId, storedDigest: expected.payloadDigest});
  const view = new CandidateLedger(db, 'W', {clock}).exportView();
  assert.equal(view.candidates.length, 1);
  assert.equal(view.candidates[0].title, batch.candidates[0].title);
  assert.equal(db.prepare('SELECT count(*) AS n FROM candidate_batch_receipt').get().n, 1);
});

test('POST validates header, contract and personal data before writing', async t => {
  const {tokens, config} = principals();
  const db = memoryDb(t);
  const root = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(db, 'W', {clock})});
  const batch = fixture('valid', 'batch');

  assert.equal(code(await call(root, '/v1/candidates/batches', {method: 'POST', token: tokens.collector, body: batch})), 'idempotency_key_required');
  const mismatch = await post(root, tokens.collector, batch, 'another-key-123');
  assert.equal(mismatch.status, 400);
  assert.deepEqual([code(mismatch), mismatch.json.error.details], ['invalid_field', {field: 'Idempotency-Key'}]);

  const failedWithRows = {...fixture('invalid', 'source-health-failed-with-candidates'), batchId: 'B-invalid-0001'};
  const invalid = await post(root, tokens.collector, failedWithRows);
  assert.equal(invalid.status, 400, invalid.text);
  assert.equal(code(invalid), 'invalid_field');
  assert.equal(code(await post(root, tokens.collector, {...batch, batchId: 'B-extra-0001', extra: true})), 'invalid_field');
  assert.equal(code(await post(root, tokens.collector, {...batch, batchId: 'B-version-0001', schemaVersion: 2})), 'unsupported_schema_version');

  const withEmail = structuredClone(batch);
  withEmail.batchId = 'B-personal-0001';
  withEmail.candidates[0].title = '문의 contact@example.org';
  const personal = await post(root, tokens.collector, withEmail);
  assert.equal(personal.status, 422);
  assert.equal(code(personal), 'personal_data_forbidden');
  assert.equal(db.prepare('SELECT count(*) AS n FROM candidate_batch_receipt').get().n, 0);

  // Attachment file names are a contract field and pass the personal-data guard.
  const withAttachment = structuredClone(batch);
  withAttachment.batchId = 'B-attachment-0001';
  withAttachment.candidates[0].attachments = [{name: '요강.pdf', url: 'https://portal.example/a.pdf', sha256: null}];
  assert.equal((await post(root, tokens.collector, withAttachment)).status, 201);
});

test('GET batch outcome and ledger view; a V13 database answers 503 instead of creating tables', async t => {
  const {tokens, config} = principals();
  const db = memoryDb(t);
  const root = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(db, 'W', {clock})});
  const batch = fixture('valid', 'batch');
  assert.equal((await post(root, tokens.collector, batch)).status, 201);

  const outcome = await call(root, '/v1/candidates/batches/' + batch.batchId, {token: tokens.collector});
  assert.equal(outcome.status, 200, outcome.text);
  assert.deepEqual(outcome.json, {
    schemaVersion: 1, batchId: batch.batchId, payloadDigest: candidateBatchDigest(batch), accepted: 1, duplicates: 0, rejected: [],
    producer: batch.producer, observedAt: batch.observedAt, sourceHealth: batch.sourceHealth, receivedAt: '2026-12-02T03:00:00.000Z',
  });
  assert.equal(code(await call(root, '/v1/candidates/batches/B-unknown-0001', {token: tokens.collector})), 'not_found');

  const view = await call(root, '/v1/candidates/ledger', {token: tokens.discord});
  assert.equal(view.status, 200, view.text);
  assert.equal(view.json.schemaVersion, 1);
  assert.equal(view.json.kind, 'candidate-ledger-export');
  assert.deepEqual(view.json, new CandidateLedger(db, 'W', {clock}).exportView());
  assert.equal(code(await call(root, '/v1/candidates/ledger?page=1', {token: tokens.discord})), 'unknown_field');

  const v13 = memoryDb(t, {v14: false});
  const old = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(v13, 'W', {clock})});
  const refused = await post(old, tokens.collector, batch);
  assert.equal(refused.status, 503, refused.text);
  assert.equal(code(refused), 'unavailable');
  assert.equal(v13.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'candidate_%'").get().n, 0);
});

test('makeServer binds the ledger to the Enterprise store and the configured workspace only', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'v1-candidates-'));
  const store = new Store(join(dir, 'enterprise'), {initialize: true});
  // Close before removing: Windows refuses to delete an open database file.
  t.after(() => { store.close(); rmSync(dir, {recursive: true, force: true}); });
  const {tokens, config} = principals();
  const batch = fixture('valid', 'batch');

  const unconfigured = await listen(t, makeServer(store, {clock, v1: {env: {}, principalsConfig: config}}).listeners('request')[0]);
  assert.equal((await post(unconfigured, tokens.collector, batch)).status, 503);

  const configured = await listen(t, makeServer(store, {clock, v1: {env: {[CANDIDATE_WORKSPACE_ENV]: 'W'}, principalsConfig: config}}).listeners('request')[0]);
  assert.equal((await post(configured, tokens.collector, batch)).status, 201);
  assert.equal(new CandidateLedger(store.db, 'W').exportView().candidates.length, 1);
  assert.equal(new CandidateLedger(store.db, 'other').exportView().candidates.length, 0);
});

const listing = id => ({listingId: 'iseol:' + id, title: '합성 공고 ' + id, sourceUrl: 'https://portal.example/' + id, organizerUrlHint: null, attachments: [], evidenceRefs: []});

test('P1-D3: GET ledger pages with limit/cursor in stable order; no parameters keeps the full export', async t => {
  const {tokens, config} = principals();
  const db = memoryDb(t);
  const ledger = new CandidateLedger(db, 'W', {clock});
  ledger.record({schemaVersion: 1, batchId: 'B-page-wevity', producer: 'iseol.collector.wevity', observedAt: '2026-12-01T00:00:00.000Z',
    sourceHealth: 'complete', candidates: ['w4', 'w2', 'w3', 'w1'].map(listing)});
  ledger.record({schemaVersion: 1, batchId: 'B-page-linkareer', producer: 'iseol.collector.linkareer', observedAt: '2026-12-01T00:00:00.000Z',
    sourceHealth: 'partial', candidates: ['l1'].map(listing)});
  const root = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(db, 'W', {clock})});
  const full = ledger.exportView();

  const whole = await call(root, '/v1/candidates/ledger', {token: tokens.discord});
  assert.deepEqual(whole.json, full, 'the Discord feed keeps reading the unpaged export');

  const items = [];
  let path = '/v1/candidates/ledger?limit=2';
  let pages = 0;
  while (path) {
    const page = await call(root, path, {token: tokens.discord});
    assert.equal(page.status, 200, page.text);
    assert.equal(page.json.kind, 'candidate-ledger-page');
    assert.equal(page.json.candidates, undefined, 'a page never looks like the full candidate list');
    assert.deepEqual(page.json.sources, full.sources);
    assert.deepEqual(page.json.incompleteSources, ['iseol.collector.linkareer']);
    assert.equal(page.json.allSourcesComplete, false);
    assert.match(String(page.json.nextCursor ?? ''), /^[A-Za-z0-9_-]*$/u);
    items.push(...page.json.items);
    path = page.json.nextCursor ? '/v1/candidates/ledger?limit=2&cursor=' + page.json.nextCursor : null;
    pages++;
  }
  assert.equal(pages, 3);
  assert.deepEqual(items, full.candidates);

  // cursor alone uses the default limit (50); a cursor past the end is an empty last page.
  const rest = await call(root, '/v1/candidates/ledger?cursor=' + encodeCursor({producer: 'iseol.collector.linkareer', listingId: 'iseol:l1'}), {token: tokens.discord});
  assert.deepEqual(rest.json.items.map(c => c.listingId), ['iseol:w1', 'iseol:w2', 'iseol:w3', 'iseol:w4']);
  assert.equal(rest.json.nextCursor, null);

  for (const bad of ['limit=0', 'limit=101', 'limit=abc', 'limit=1.5', 'limit=', 'limit=01']) {
    const refused = await call(root, '/v1/candidates/ledger?' + bad, {token: tokens.discord});
    assert.deepEqual([refused.status, code(refused), refused.json.error.details], [400, 'invalid_field', {field: 'limit'}], bad);
  }
  const forged = [
    'not*base64', Buffer.from('{}').toString('base64url'), Buffer.from('[2,"p","l"]').toString('base64url'),
    Buffer.from('[1,"p"]').toString('base64url'), Buffer.from('[1,"",""]').toString('base64url'), 'A'.repeat(1025), '',
  ];
  for (const cursor of forged) {
    const refused = await call(root, '/v1/candidates/ledger?cursor=' + encodeURIComponent(cursor), {token: tokens.discord});
    assert.deepEqual([refused.status, code(refused), refused.json.error.details], [400, 'invalid_field', {field: 'cursor'}], cursor);
  }
  assert.equal(code(await call(root, '/v1/candidates/ledger?limit=1&limit=2', {token: tokens.discord})), 'invalid_field');
});

test('P1-D3: only first-party principal kinds may read unverified candidates, even with opportunity:read', async t => {
  const tokens = {ext: newToken(), plugin: newToken(), jebris: newToken(), discord: newToken()};
  const config = JSON.stringify([
    {id: 'ext:devlog', scopes: ['opportunity:read'], tokenSha256: hashToken(tokens.ext)},
    {id: 'plugin:reader', scopes: ['opportunity:read', 'candidate:ingest'], tokenSha256: hashToken(tokens.plugin)},
    {id: 'jebris', scopes: ['opportunity:read'], tokenSha256: hashToken(tokens.jebris)},
    {id: 'discord', scopes: ['opportunity:read'], tokenSha256: hashToken(tokens.discord)},
  ]);
  assert.deepEqual(CANDIDATE_READER_KINDS, ['discord', 'jebris']);
  const db = memoryDb(t);
  const root = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(db, 'W', {clock})});
  const batch = fixture('valid', 'batch');
  assert.equal((await post(root, tokens.plugin, batch)).status, 201);
  for (const who of ['ext', 'plugin']) {
    for (const path of ['/v1/candidates/ledger', '/v1/candidates/ledger?limit=1']) {
      const refused = await call(root, path, {token: tokens[who]});
      assert.deepEqual([refused.status, code(refused)], [403, 'forbidden'], who + ' ' + path);
      assert.equal(refused.text.includes(batch.candidates[0].title), false);
    }
  }
  // The kind check runs before the ledger is touched: an unconfigured ledger still answers 403 to ext:.
  const unconfigured = await v1Server(t, {principalsConfig: config});
  assert.equal(code(await call(unconfigured, '/v1/candidates/ledger', {token: tokens.ext})), 'forbidden');
  for (const who of ['jebris', 'discord']) {
    const allowed = await call(root, '/v1/candidates/ledger', {token: tokens[who]});
    assert.equal(allowed.status, 200, who + ' ' + allowed.text);
    assert.equal(allowed.json.candidates.length, 1);
  }
});

test('P1-D3: the batch route declares the 1 MiB API.md body limit and the router honours it (P0-12)', async t => {
  const route = candidateRoutes().find(r => r.method === 'POST');
  assert.equal(route.bodyLimit, 1024 * 1024);
  assert.equal(CANDIDATE_BATCH_BODY_LIMIT, 1048576);
  // With the P0-12 per-route limit a ~100 KiB contract batch (over the 64 KiB default) is accepted.
  const {tokens, config} = principals();
  const db = memoryDb(t);
  const root = await v1Server(t, {principalsConfig: config, candidates: candidateLedgerSource(db, 'W', {clock})});
  const big = {schemaVersion: 1, batchId: 'B-large-batch-0001', producer: 'iseol.collector.wevity', observedAt: '2026-12-01T00:00:00.000Z',
    sourceHealth: 'complete', candidates: Array.from({length: 200}, (_, i) => ({...listing('big' + i), title: '합성 공고 '.repeat(40) + i}))};
  const size = Buffer.byteLength(JSON.stringify(big));
  assert.ok(size > 65536 && size < CANDIDATE_BATCH_BODY_LIMIT, String(size));
  const result = await post(root, tokens.collector, big);
  assert.equal(result.status, 201, result.text);
  assert.equal(result.json.accepted, 200);
});
