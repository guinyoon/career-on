import test from 'node:test';
import assert from 'node:assert/strict';
import {ApiError, ALLOWED_METHODS, createApiClient} from '../src/http-client.mjs';
import {parseBaseUrl} from '../src/config.mjs';
import {SYNTHETIC_TOKEN, envelope, json, startStub} from './stub-server.mjs';

const clientFor = (stub, options = {}) => createApiClient({
  base: parseBaseUrl(stub.baseUrl), token: SYNTHETIC_TOKEN, timeoutMs: 2000, maxResponseBytes: 4096, ...options,
});

async function rejectsWith(promise, code) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof ApiError, 'expected ApiError, got ' + error);
    assert.equal(error.code, code);
    assert.ok(!error.message.includes(SYNTHETIC_TOKEN));
    return true;
  });
}

test('only GET is allowed; every other method is refused before any connection', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const client = clientFor(stub);
  assert.deepEqual([...ALLOWED_METHODS], ['GET']);
  assert.ok(Object.isFrozen(ALLOWED_METHODS));
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'get', 'CONNECT', 'TRACE']) {
    await rejectsWith(client.request(method, '/v1/principal'), 'method_refused');
  }
  assert.equal(stub.requests.length, 0, 'no request reached the server');
  const ok = await client.get('/v1/principal');
  assert.equal(ok.status, 200);
  assert.deepEqual(stub.requests.map(r => r.method), ['GET']);
});

test('the bearer token is sent only as a header, and not to the public health route', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const client = clientFor(stub);
  await client.get('/v1/principal');
  await client.get('/v1/health', null, {auth: false});
  assert.equal(stub.requests[0].authorization, 'Bearer ' + SYNTHETIC_TOKEN);
  assert.equal(stub.requests[1].authorization, null);
  assert.ok(stub.requests.every(r => !JSON.stringify(r.query).includes(SYNTHETIC_TOKEN)));
});

test('paths must stay /v1 resources on the configured origin', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const client = clientFor(stub);
  for (const path of ['/api/chat', '/v1/../api/chat', '//evil.example/v1/x', '/v1/x?y=1', 'https://evil.example/v1/x', '/v1/a\\b']) {
    await rejectsWith(client.get(path), 'invalid_path');
  }
  assert.equal(stub.requests.length, 0);
});

test('redirects are refused and never followed', async t => {
  let followed = 0;
  const stub = await startStub({
    'GET /v1/principal': (req, res) => { res.writeHead(302, {Location: '/v1/elsewhere'}); res.end(); },
    'GET /v1/elsewhere': (req, res) => { followed++; json(res, 200, {}); },
  });
  t.after(stub.close);
  await rejectsWith(clientFor(stub).get('/v1/principal'), 'redirect_refused');
  assert.equal(followed, 0);
});

test('responses above the size cap are refused (declared length and streamed body)', async t => {
  const big = JSON.stringify({schemaVersion: 1, items: ['x'.repeat(10_000)]});
  const stub = await startStub({
    'GET /v1/declared': (req, res) => json(res, 200, JSON.parse(big)),
    'GET /v1/chunked': (req, res) => {
      res.writeHead(200, {'Content-Type': 'application/json'});
      for (let i = 0; i < 20; i++) res.write(' '.repeat(1000));
      res.end('{}');
    },
  });
  t.after(stub.close);
  const client = clientFor(stub);
  await rejectsWith(client.get('/v1/declared'), 'response_too_large');
  await rejectsWith(client.get('/v1/chunked'), 'response_too_large');
});

test('a server that does not answer times out', async t => {
  const stub = await startStub({'GET /v1/slow': () => { /* never answers */ }});
  t.after(stub.close);
  const started = Date.now();
  await rejectsWith(clientFor(stub, {timeoutMs: 200}).get('/v1/slow'), 'timeout');
  assert.ok(Date.now() - started < 5000);
});

test('/v1 error envelopes map to code, status, retryable and correlationId', async t => {
  const stub = await startStub({
    'GET /v1/scope': (req, res) => json(res, 403, envelope('scope_required', 'scope required')),
    'GET /v1/down': (req, res) => json(res, 503, envelope('unavailable', 'event feed is not configured', {retryable: true}), {'Retry-After': '60'}),
    'GET /v1/html': (req, res) => { res.writeHead(500, {'Content-Type': 'text/html'}); res.end('<h1>boom</h1>'); },
    'GET /v1/weird': (req, res) => json(res, 400, {error: {code: 'Not A Code!', message: 7}}),
    'GET /v1/notjson': (req, res) => { res.writeHead(200, {'Content-Type': 'text/plain'}); res.end('ok'); },
  });
  t.after(stub.close);
  const client = clientFor(stub);
  await assert.rejects(client.get('/v1/scope'), {code: 'scope_required', status: 403, retryable: false, correlationId: '0b0e5c1e-1111-4222-8333-944455556666'});
  await assert.rejects(client.get('/v1/down'), {code: 'unavailable', status: 503, retryable: true});
  await assert.rejects(client.get('/v1/html'), {code: 'http_500', status: 500});
  await assert.rejects(client.get('/v1/weird'), {code: 'http_400', message: 'request failed with HTTP 400'});
  await assert.rejects(client.get('/v1/notjson'), {code: 'invalid_response'});
});

test('a server that echoes the token in an error message gets it redacted', async t => {
  const stub = await startStub({
    'GET /v1/echo': (req, res) => json(res, 401, envelope('unauthorized', 'bad token ' + req.headers.authorization)),
  });
  t.after(stub.close);
  await assert.rejects(clientFor(stub).get('/v1/echo'), error => {
    assert.equal(error.code, 'unauthorized');
    assert.ok(!error.message.includes(SYNTHETIC_TOKEN));
    assert.match(error.message, /\[redacted\]/u);
    return true;
  });
});

test('connection failures map to a fixed network_error message', async t => {
  const stub = await startStub();
  const client = clientFor(stub);
  await stub.close();
  await assert.rejects(client.get('/v1/principal'), error => {
    assert.equal(error.code, 'network_error');
    assert.equal(error.message, 'could not reach the career-on API');
    return true;
  });
  t.diagnostic('closed stub refused the connection');
});

test('an authenticated request without a configured token is refused before any connection', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const client = clientFor(stub, {token: null});
  await rejectsWith(client.get('/v1/principal'), 'missing_token');
  assert.equal(stub.requests.length, 0);
  assert.equal((await client.get('/v1/health', null, {auth: false})).status, 200);
});

test('the read-only guard is the client\'s own: removing ALLOWED_METHODS checks would fail this test', async t => {
  // Even a fetch implementation that would happily send any method never sees a non-GET call.
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push(init.method); return new Response('{}', {status: 200, headers: {'content-type': 'application/json'}}); };
  const client = createApiClient({base: parseBaseUrl('http://127.0.0.1:1'), token: SYNTHETIC_TOKEN, timeoutMs: 1000, maxResponseBytes: 4096, fetchImpl});
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    await rejectsWith(client.request(method, '/v1/principal'), 'method_refused');
  }
  assert.deepEqual(seen, []);
  await client.get('/v1/principal');
  assert.deepEqual(seen, ['GET']);
});
