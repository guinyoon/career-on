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
import {CANDIDATE_WORKSPACE_ENV, candidateLedgerSource} from '../src/api-v1/candidates.mjs';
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

async function v1Server(t, options) {
  const api = createV1Api({env: {}, clock, ...options});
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
  assert.equal(code(await call(root, '/v1/candidates/ledger?limit=1', {token: tokens.discord})), 'unknown_field');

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
