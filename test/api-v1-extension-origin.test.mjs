// X-7 (proposal): the only Origin-carrying /v1 request admitted is an allowlisted chrome-extension origin,
// as principal plugin:browser-extension, on POST /v1/candidates/batches. Synthetic per-run tokens, in-memory DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createV1Api, parseExtensionOrigins, EXTENSION_ORIGINS_ENV} from '../src/api-v1/router.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {candidateLedgerSource} from '../src/api-v1/candidates.mjs';
import {CANDIDATE_LEDGER_SCHEMA} from '../src/candidate-ledger-schema.mjs';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const OTHER_ID = 'ponmlkjihgfedcbaponmlkjihgfedcba';
const ORIGIN = 'chrome-extension://' + ID;
const fixtureBatch = () => JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/candidate/batch.json', import.meta.url), 'utf8'));
let counter = 0;
const batch = () => ({...fixtureBatch(), batchId: 'B-x7-origin-' + String(++counter).padStart(4, '0')});

async function server(t, options = {}) {
  const {env = {}} = options;
  const extensionOrigins = Object.hasOwn(options, 'extensionOrigins') ? options.extensionOrigins : ID;
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(CANDIDATE_LEDGER_SCHEMA);
  const tokens = {extension: randomBytes(32).toString('base64url'), collector: randomBytes(32).toString('base64url'), reader: randomBytes(32).toString('base64url')};
  const principalsConfig = JSON.stringify([
    {id: 'plugin:browser-extension', scopes: ['candidate:ingest'], tokenSha256: hashToken(tokens.extension)},
    {id: 'plugin:collector', scopes: ['candidate:ingest'], tokenSha256: hashToken(tokens.collector)},
    {id: 'discord', scopes: ['opportunity:read'], tokenSha256: hashToken(tokens.reader)},
  ]);
  const api = createV1Api({env, principalsConfig, extensionOrigins, candidates: candidateLedgerSource(db, 'ws-x7-origin')});
  const http = createServer((req, res) => api.handle(req, res));
  await new Promise(ok => http.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => http.close(ok)));
  return {root: 'http://127.0.0.1:' + http.address().port, tokens, api};
}

function send(root, path, {method = 'GET', token, origin, body} = {}) {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const headers = {
    ...(token ? {Authorization: 'Bearer ' + token} : {}),
    ...(origin !== undefined ? {Origin: origin} : {}),
    ...(text !== undefined ? {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), 'Idempotency-Key': body.batchId} : {}),
  };
  return new Promise((resolve, reject) => {
    const req = httpRequest(root + path, {method, headers}, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, json: data ? JSON.parse(data) : null}));
    });
    req.on('error', reject);
    req.end(text);
  });
}
const ingest = (root, token, origin, body = batch()) => send(root, '/v1/candidates/batches', {method: 'POST', token, origin, body});
const assertForbidden = (result, label) => {
  assert.equal(result.status, 403, label);
  assert.equal(result.json.error.code, 'forbidden', label);
};

test('allowlisted extension origin + plugin:browser-extension + POST candidate batches is admitted without CORS headers', async t => {
  const {root, tokens, api} = await server(t);
  assert.equal(api.extensionOrigins(), 'ok');
  const body = batch();
  const first = await ingest(root, tokens.extension, ORIGIN, body);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(first.json.batchId, body.batchId);
  assert.deepEqual(Object.keys(first.headers).filter(h => h.startsWith('access-control-')), []);
  const replay = await ingest(root, tokens.extension, ORIGIN, body);
  // The router's idempotency store replays the first response (status included).
  assert.equal(replay.status, 201);
  assert.equal(replay.headers['idempotent-replayed'], 'true');
  // Requests without Origin are unchanged.
  assert.equal((await ingest(root, tokens.collector, undefined)).status, 201);
});

test('each single failing condition keeps the 403', async t => {
  const {root, tokens} = await server(t);
  // (1) Origin not exactly an allowlisted chrome-extension origin
  for (const origin of ['chrome-extension://' + OTHER_ID, ORIGIN + '/', ORIGIN.toUpperCase(), 'moz-extension://' + ID, 'https://' + ID + '.example.org', 'null', '']) {
    assertForbidden(await ingest(root, tokens.extension, origin), 'origin ' + origin);
  }
  // (2) another principal, even with candidate:ingest
  assertForbidden(await ingest(root, tokens.collector, ORIGIN), 'principal');
  // ... and no or wrong token is still an auth failure first, never a write
  assert.equal((await ingest(root, undefined, ORIGIN)).status, 401);
  // (3) any other route or method, including public and unknown paths and preflight
  for (const [method, path] of [['GET', '/v1/health'], ['GET', '/v1/principal'], ['GET', '/v1/candidates/batches/B-x7-origin-0001'],
    ['GET', '/v1/candidates/ledger'], ['OPTIONS', '/v1/candidates/batches'], ['GET', '/v1/candidates/batches'],
    ['POST', '/v1/prep-requests'], ['POST', '/v1/candidates/batches/'], ['GET', '/v1/nope']]) {
    assertForbidden(await send(root, path, {method, token: tokens.extension, origin: ORIGIN}), method + ' ' + path);
  }
  assertForbidden(await send(root, '/v1/candidates/ledger', {token: tokens.reader, origin: ORIGIN}), 'reader on ledger');
});

test('an empty, unset or malformed allowlist admits no Origin at all', async t => {
  for (const extensionOrigins of [undefined, '', '  ', ID + ',not-an-id', ID + ',' + ID, 'chrome-extension://' + ID, ID.toUpperCase()]) {
    const {root, tokens, api} = await server(t, {extensionOrigins});
    assert.notEqual(api.extensionOrigins(), 'ok');
    assertForbidden(await ingest(root, tokens.extension, ORIGIN), String(extensionOrigins));
  }
  // The environment variable is read when no explicit value is passed.
  const viaEnv = await server(t, {extensionOrigins: undefined, env: {[EXTENSION_ORIGINS_ENV]: OTHER_ID + ', ' + ID}});
  assert.equal((await ingest(viaEnv.root, viaEnv.tokens.extension, ORIGIN)).status, 201);
});

test('parseExtensionOrigins is strict and never echoes values', () => {
  assert.deepEqual([...parseExtensionOrigins(ID + ',' + OTHER_ID).origins], [ORIGIN, 'chrome-extension://' + OTHER_ID]);
  assert.equal(parseExtensionOrigins(Array.from({length: 9}, (_, i) => 'abcdefghijklmnopabcdefghijklmn' + 'ab'.slice(0, 1) + 'abcdefghi'[i]).join(',')).state, 'misconfigured');
  assert.equal(parseExtensionOrigins('q'.repeat(32)).state, 'misconfigured');
  assert.equal(parseExtensionOrigins(undefined).state, 'unconfigured');
  assert.deepEqual(Object.keys(parseExtensionOrigins('bad')), ['state', 'origins']);
});
