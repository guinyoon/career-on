import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCandidateBatch} from '../extension/lib/candidate.js';
import {submitCandidateBatch, SubmitError, MAX_RESPONSE_BYTES} from '../extension/lib/client.js';
import {SYNTHETIC_TOKEN, envelope, startFake} from './fake-server.mjs';

const batchFor = (title = '합성 공모전') => buildCandidateBatch({sourceUrl: 'https://example.org/c/1', title, now: new Date('2026-12-05T00:00:00Z')});

test('submits one batch with Idempotency-Key = batchId and reports pending official verification', async t => {
  const fake = await startFake(t);
  const batch = await batchFor();
  const result = await submitCandidateBatch({base: fake.base, token: SYNTHETIC_TOKEN, batch});
  assert.deepEqual({...result, payloadDigest: undefined}, {state: 'pending_official_verification', batchId: batch.batchId, payloadDigest: undefined, accepted: 1, replayed: false});
  assert.equal(fake.requests.length, 1);
  const [request] = fake.requests;
  assert.equal(request.method, 'POST');
  assert.equal(request.path, '/v1/candidates/batches');
  assert.equal(request.headers['idempotency-key'], batch.batchId);
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.headers.authorization, 'Bearer ' + SYNTHETIC_TOKEN);
  assert.equal(request.headers.cookie, undefined);
  assert.deepEqual(JSON.parse(request.body), batch);
  // Resending the same batch is a replay, not a second record.
  const again = await submitCandidateBatch({base: fake.base, token: SYNTHETIC_TOKEN, batch});
  assert.equal(again.replayed, true);
  assert.equal(fake.receipts.size, 1);
});

test('a path prefix in front of /v1 is kept', async t => {
  const fake = await startFake(t, (req, res, text) => fake.json(res, 201, {schemaVersion: 1, batchId: JSON.parse(text).batchId, payloadDigest: 'sha256:' + 'a'.repeat(64), accepted: 1, duplicates: 0, rejected: []}));
  await submitCandidateBatch({base: {origin: fake.origin, pathPrefix: '/careeron'}, token: SYNTHETIC_TOKEN, batch: await batchFor()});
  assert.equal(fake.requests[0].path, '/careeron/v1/candidates/batches');
});

test('errors carry fixed messages, never the token or server text', async t => {
  const fake = await startFake(t);
  const wrong = 'wrong_' + SYNTHETIC_TOKEN;
  const error = await submitCandidateBatch({base: fake.base, token: wrong, batch: await batchFor()}).catch(e => e);
  assert.ok(error instanceof SubmitError);
  assert.equal(error.code, 'unauthorized');
  assert.equal(error.status, 401);
  assert.ok(!error.message.includes(wrong) && !error.message.includes('bad token'));
  assert.ok(!JSON.stringify(error).includes(wrong));
});

test('server error codes map to Korean messages and retryability', async t => {
  const cases = [
    [403, 'scope_required', false], [422, 'personal_data_forbidden', false], [409, 'idempotency_conflict', false],
    [503, 'unavailable', true], [429, 'rate_limited', true], [500, 'internal_error', true],
  ];
  for (const [status, code, retryable] of cases) {
    const fake = await startFake(t, (req, res) => fake.json(res, status, envelope(code, 'server says <b>hi</b>', retryable && status !== 500)));
    const error = await submitCandidateBatch({base: fake.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e);
    assert.equal(error.code, code);
    assert.equal(error.retryable, retryable, code);
    assert.ok(!error.message.includes('server says'));
  }
  const odd = await startFake(t, (req, res) => { res.writeHead(418, {'Content-Type': 'text/plain'}); res.end('teapot'); });
  const error = await submitCandidateBatch({base: odd.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e);
  assert.equal(error.code, 'http_418');
});

test('redirects are refused and never followed', async t => {
  const target = await startFake(t);
  const fake = await startFake(t, (req, res) => { res.writeHead(307, {Location: target.origin + '/v1/candidates/batches'}); res.end(); });
  const error = await submitCandidateBatch({base: fake.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e);
  assert.equal(error.code, 'redirect_refused');
  assert.equal(target.requests.length, 0);
});

test('oversized, malformed and mismatched responses are refused', async t => {
  const big = await startFake(t, (req, res) => { res.writeHead(201, {'Content-Type': 'application/json'}); res.end('"' + 'x'.repeat(MAX_RESPONSE_BYTES + 10) + '"'); });
  assert.equal((await submitCandidateBatch({base: big.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e)).code, 'response_too_large');
  const other = await startFake(t, (req, res) => other.json(res, 201, {schemaVersion: 1, batchId: 'bx-someone-else', payloadDigest: 'sha256:' + 'a'.repeat(64), accepted: 1}));
  assert.equal((await submitCandidateBatch({base: other.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e)).code, 'invalid_response');
  const html = await startFake(t, (req, res) => { res.writeHead(201, {'Content-Type': 'text/html'}); res.end('<p>ok</p>'); });
  assert.equal((await submitCandidateBatch({base: html.base, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e)).code, 'invalid_response');
});

test('a slow backend times out as a retryable error; an unreachable one is a network error', async t => {
  const slow = await startFake(t, () => {});
  const error = await submitCandidateBatch({base: slow.base, token: SYNTHETIC_TOKEN, batch: await batchFor(), timeoutMs: 150}).catch(e => e);
  assert.equal(error.code, 'timeout');
  assert.equal(error.retryable, true);
  const refused = await submitCandidateBatch({base: {origin: 'http://127.0.0.1:1', pathPrefix: ''}, token: SYNTHETIC_TOKEN, batch: await batchFor()}).catch(e => e);
  assert.equal(refused.code, 'network_error');
  assert.equal(refused.retryable, true);
});

test('requests larger than the per-candidate cap are refused before connecting', async t => {
  const fake = await startFake(t);
  const batch = await batchFor();
  batch.candidates[0].title = 'x'.repeat(70_000);
  assert.equal((await submitCandidateBatch({base: fake.base, token: SYNTHETIC_TOKEN, batch}).catch(e => e)).code, 'request_too_large');
  assert.equal(fake.requests.length, 0);
});
