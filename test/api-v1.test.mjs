// P0-10: /v1 skeleton, service principals, idempotency and the personal-data
// boundary. Every token here is generated per run (synthetic, never stored).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {PRINCIPALS_ENV, authenticate, hashToken, parsePrincipals} from '../src/api-v1/principals.mjs';
import {IdempotencyStore, bodyDigest} from '../src/api-v1/idempotency.mjs';
import {assertNoPersonalData} from '../src/api-v1/personal-data.mjs';
import {V1Error} from '../src/api-v1/errors.mjs';
import {validateContract} from '../src/contract-validate.mjs';

const fixtures = new URL('../contracts/v1/fixtures/', import.meta.url);
const fixture = (kind, name) => JSON.parse(readFileSync(new URL(kind + '/' + name, fixtures), 'utf8'));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const newToken = () => randomBytes(32).toString('base64url');

function principals() {
  const tokens = {jebris: newToken(), discord: newToken(), devlog: newToken(), next: newToken()};
  const config = JSON.stringify([
    {id: 'jebris', scopes: ['opportunity:read', 'prep:write'], tokenSha256: hashToken(tokens.jebris)},
    {id: 'discord', scopes: ['team:read', 'event:read'], tokenSha256: [hashToken(tokens.discord), hashToken(tokens.next)]},
    {id: 'ext:devlog', scopes: ['activity:read', 'project:read'], tokenSha256: hashToken(tokens.devlog)},
  ]);
  return {tokens, config};
}

function opportunitySource(items) {
  return {get: (id, {revision}) => items.filter(item => item.opportunityId === id && (revision === null || item.revision === revision))
    .sort((a, b) => b.revision - a.revision)[0] ?? null};
}

// Test-only write route standing in for POST /v1/prep-requests until the ledger exists.
function prepRoute(calls) {
  return {
    method: 'POST', path: /^\/v1\/prep-requests$/u, scope: 'prep:write', write: true,
    handler: ({body, principal}) => {
      calls.push({principal: principal.id, body});
      if (!validateContract('prep-request', body)) throw new V1Error('invalid_field', 'prep request does not match the v1 contract');
      return {status: 202, body: {schemaVersion: 1, requestId: body.requestId, state: 'queued', sequence: calls.length}};
    },
  };
}

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  return 'http://127.0.0.1:' + server.address().port;
}

async function v1Server(t, options = {}) {
  const api = createV1Api({env: {}, ...options});
  return {root: await listen(t, (req, res) => api.handle(req, res)), api};
}

async function call(root, path, {token, method = 'GET', body, headers = {}} = {}) {
  const response = await fetch(root + path, {method, headers: {
    ...(token ? {Authorization: 'Bearer ' + token} : {}),
    ...(body !== undefined ? {'Content-Type': 'application/json'} : {}),
    ...headers,
  }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)});
  const text = await response.text();
  return {status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null};
}

function assertEnvelope(result, status, code) {
  assert.equal(result.status, status, result.text);
  assert.equal(result.json.schemaVersion, 1);
  assert.equal(result.json.error.code, code);
  assert.equal(typeof result.json.error.message, 'string');
  assert.equal(typeof result.json.error.retryable, 'boolean');
  assert.match(result.json.correlationId, uuid);
  assert.equal(result.headers.get('x-correlation-id'), result.json.correlationId);
}

test('health is public, carries no internals and reports fail-closed auth', async t => {
  const {root} = await v1Server(t);
  const health = await call(root, '/v1/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.json, {schemaVersion: 1, status: 'degraded', components: {auth: 'disabled'}});
  assert.match(health.headers.get('x-correlation-id'), uuid);
  const {config} = principals();
  const configured = await v1Server(t, {principalsConfig: config});
  assert.deepEqual((await call(configured.root, '/v1/health')).json, {schemaVersion: 1, status: 'ok', components: {auth: 'ok'}});
});

test('with no principals configured every authenticated route rejects (fail closed)', async t => {
  const {root} = await v1Server(t);
  for (const path of ['/v1/principal', '/v1/opportunities/OPP-1', '/v1/unknown']) {
    assertEnvelope(await call(root, path, {token: newToken()}), 401, 'unauthorized');
    assertEnvelope(await call(root, path), 401, 'unauthorized');
  }
});

test('principals come from CAREERON_V1_PRINCIPALS and defective configuration disables auth', async t => {
  const {tokens, config} = principals();
  const fromEnv = await v1Server(t, {env: {[PRINCIPALS_ENV]: config}});
  assert.equal((await call(fromEnv.root, '/v1/principal', {token: tokens.jebris})).json.principal.id, 'jebris');

  const digest = hashToken(newToken());
  const defects = [
    'not json',
    '[]',
    JSON.stringify([{id: 'jebris', scopes: ['opportunity:read'], token: newToken()}]),
    JSON.stringify([{id: 'jebris', scopes: ['opportunity:read'], tokenSha256: digest.toUpperCase()}]),
    JSON.stringify([{id: 'jebris', scopes: ['everything'], tokenSha256: digest}]),
    JSON.stringify([{id: 'ext:devlog', scopes: ['candidate:ingest'], tokenSha256: digest}]),
    JSON.stringify([{id: 'root', scopes: ['opportunity:read'], tokenSha256: digest}]),
    JSON.stringify([{id: 'jebris', scopes: ['opportunity:read'], tokenSha256: digest}, {id: 'discord', scopes: ['team:read'], tokenSha256: digest}]),
    JSON.stringify([{id: 'jebris', scopes: ['opportunity:read'], tokenSha256: digest}, {id: 'jebris', scopes: ['team:read'], tokenSha256: hashToken(newToken())}]),
  ];
  for (const raw of defects) {
    const parsed = parsePrincipals(raw);
    assert.equal(parsed.state, 'misconfigured', raw);
    assert.equal(parsed.reason.includes(digest), false);
  }
  const broken = await v1Server(t, {principalsConfig: defects[4]});
  const refused = await call(broken.root, '/v1/principal', {token: newToken()});
  assertEnvelope(refused, 503, 'unavailable');
  assert.equal(refused.headers.get('retry-after'), '60');
  assert.deepEqual((await call(broken.root, '/v1/health')).json.components, {auth: 'misconfigured'});
});

test('bearer tokens are checked against digests; missing or invalid tokens get 401', async t => {
  const {tokens, config} = principals();
  const {root} = await v1Server(t, {principalsConfig: config});
  const missing = await call(root, '/v1/principal');
  assertEnvelope(missing, 401, 'unauthorized');
  assert.match(missing.headers.get('www-authenticate'), /^Bearer /u);
  assertEnvelope(await call(root, '/v1/principal', {token: newToken()}), 401, 'unauthorized');
  assertEnvelope(await call(root, '/v1/principal', {token: 'short'}), 401, 'unauthorized');
  assertEnvelope(await call(root, '/v1/principal', {headers: {Authorization: 'Basic ' + tokens.jebris}}), 401, 'unauthorized');
  // The stored digest is not itself a credential.
  assertEnvelope(await call(root, '/v1/principal', {token: hashToken(tokens.jebris)}), 401, 'unauthorized');

  const me = await call(root, '/v1/principal', {token: tokens.jebris});
  assert.deepEqual(me.json, {schemaVersion: 1, principal: {id: 'jebris', kind: 'jebris', scopes: ['opportunity:read', 'prep:write']}});
  assert.equal(me.text.includes(tokens.jebris), false);
  assert.equal([...me.headers.values()].some(value => value.includes(tokens.jebris)), false);
  // Rotation: both configured digests of one principal authenticate.
  assert.equal((await call(root, '/v1/principal', {token: tokens.discord})).json.principal.id, 'discord');
  assert.equal((await call(root, '/v1/principal', {token: tokens.next})).json.principal.id, 'discord');
  const ext = await call(root, '/v1/principal', {token: tokens.devlog});
  assert.deepEqual(ext.json.principal, {id: 'ext:devlog', kind: 'ext', scopes: ['activity:read', 'project:read']});
});

test('authenticate compares every digest without stopping at the first match', () => {
  const {tokens, config} = principals();
  const parsed = parsePrincipals(config);
  let compared = 0;
  const counting = {...parsed, digests: parsed.digests.map(entry => ({...entry, get digest() { compared++; return entry.digest; }}))};
  assert.equal(authenticate(counting, 'Bearer ' + tokens.jebris).id, 'jebris');
  assert.equal(compared, parsed.digests.length);
});

test('scopes are enforced per principal with 403 scope_required', async t => {
  const {tokens, config} = principals();
  const {root} = await v1Server(t, {principalsConfig: config, opportunities: opportunitySource([fixture('valid/opportunity', 'revision-1.json')])});
  for (const token of [tokens.discord, tokens.devlog]) {
    const denied = await call(root, '/v1/opportunities/OPP-1', {token});
    assertEnvelope(denied, 403, 'scope_required');
    assert.deepEqual(denied.json.error.details, {requiredScope: 'opportunity:read'});
    assert.match(denied.headers.get('www-authenticate'), /insufficient_scope/u);
  }
  const calls = [];
  const writes = await v1Server(t, {principalsConfig: config, extraRoutes: [prepRoute(calls)]});
  const body = fixture('valid/prep-request', 'draft-proposal.json');
  assertEnvelope(await call(writes.root, '/v1/prep-requests', {token: tokens.discord, method: 'POST', body, headers: {'Idempotency-Key': 'key-00000001'}}), 403, 'scope_required');
  assert.equal(calls.length, 0);
});

test('GET /v1/opportunities/{id} serves contract-valid records only', async t => {
  const {tokens, config} = principals();
  const first = fixture('valid/opportunity', 'revision-1.json');
  const second = fixture('valid/opportunity', 'revision-2-deadline-changed.json');
  const {root} = await v1Server(t, {principalsConfig: config, opportunities: opportunitySource([first, second])});
  const latest = await call(root, '/v1/opportunities/' + first.opportunityId, {token: tokens.jebris});
  assert.equal(latest.status, 200);
  assert.ok(validateContract('opportunity', latest.json));
  assert.equal(latest.json.revision, Math.max(first.revision, second.revision));
  const etag = latest.headers.get('etag');
  assert.equal(etag, JSON.stringify(first.opportunityId + ':' + latest.json.revision));
  const cached = await call(root, '/v1/opportunities/' + first.opportunityId, {token: tokens.jebris, headers: {'If-None-Match': etag}});
  assert.equal(cached.status, 304);
  assert.equal(cached.text, '');
  const pinned = await call(root, '/v1/opportunities/' + first.opportunityId + '?revision=' + first.revision, {token: tokens.jebris});
  assert.deepEqual(pinned.json, first);
  assertEnvelope(await call(root, '/v1/opportunities/' + first.opportunityId + '?revision=0', {token: tokens.jebris}), 400, 'invalid_field');
  assertEnvelope(await call(root, '/v1/opportunities/' + first.opportunityId + '?expand=all', {token: tokens.jebris}), 400, 'unknown_field');
  assertEnvelope(await call(root, '/v1/opportunities/OPP-missing', {token: tokens.jebris}), 404, 'not_found');

  const invalid = fixture('invalid/opportunity', 'deadline-with-d-day.json');
  const leaky = await v1Server(t, {principalsConfig: config, opportunities: opportunitySource([invalid])});
  const refused = await call(leaky.root, '/v1/opportunities/' + invalid.opportunityId, {token: tokens.jebris});
  assertEnvelope(refused, 500, 'contract_violation');
  assert.equal(refused.text.includes('dDay'), false);
  // Default source publishes nothing until the opportunity ledger is connected.
  const empty = await v1Server(t, {principalsConfig: config});
  assertEnvelope(await call(empty.root, '/v1/opportunities/OPP-1', {token: tokens.jebris}), 404, 'not_found');
});

test('X-Correlation-Id is echoed when valid and replaced when not', async t => {
  const {root} = await v1Server(t);
  const id = '3f2b7c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f';
  const echoed = await call(root, '/v1/principal', {headers: {'X-Correlation-Id': id}});
  assert.equal(echoed.headers.get('x-correlation-id'), id);
  assert.equal(echoed.json.correlationId, id);
  const replaced = await call(root, '/v1/principal', {headers: {'X-Correlation-Id': '<script>alert(1)</script>'}});
  assert.match(replaced.json.correlationId, uuid);
  assert.equal(replaced.text.includes('script'), false);
  const a = await call(root, '/v1/health'), b = await call(root, '/v1/health');
  assert.notEqual(a.headers.get('x-correlation-id'), b.headers.get('x-correlation-id'));
});

test('routes are hidden before auth; unknown paths 404 and wrong methods 405 after', async t => {
  const {tokens, config} = principals();
  const {root} = await v1Server(t, {principalsConfig: config});
  assertEnvelope(await call(root, '/v1/secret-admin'), 401, 'unauthorized');
  assertEnvelope(await call(root, '/v1/secret-admin', {token: tokens.jebris}), 404, 'not_found');
  const wrong = await call(root, '/v1/principal', {token: tokens.jebris, method: 'DELETE'});
  assertEnvelope(wrong, 405, 'method_not_allowed');
  assert.equal(wrong.headers.get('allow'), 'GET');
});

test('browser origins and non-loopback hosts are refused', async t => {
  const {tokens, config} = principals();
  const {root} = await v1Server(t, {principalsConfig: config});
  assertEnvelope(await call(root, '/v1/principal', {token: tokens.jebris, headers: {Origin: root}}), 403, 'forbidden');
  const port = new URL(root).port;
  const remote = await new Promise((ok, fail) => {
    const req = request({host: '127.0.0.1', port, path: '/v1/health', headers: {Host: 'evil.example'}}, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => ok({status: res.statusCode, text}));
    });
    req.on('error', fail);
    req.end();
  });
  assert.equal(remote.status, 403);
  assert.equal(JSON.parse(remote.text).error.code, 'forbidden');
});

test('writes need Idempotency-Key; same key and body replays, different body is 409', async t => {
  const {tokens, config} = principals();
  const calls = [];
  const {root, api} = await v1Server(t, {principalsConfig: config, extraRoutes: [prepRoute(calls)]});
  const body = fixture('valid/prep-request', 'draft-proposal.json');
  const post = (payload, key, token = tokens.jebris) => call(root, '/v1/prep-requests', {
    token, method: 'POST', body: payload, headers: key === undefined ? {} : {'Idempotency-Key': key},
  });

  assertEnvelope(await post(body), 400, 'idempotency_key_required');
  assertEnvelope(await post(body, 'short'), 400, 'invalid_field');
  assertEnvelope(await post(body, 'has spaces in it'), 400, 'invalid_field');
  assert.equal(calls.length, 0);

  const first = await post(body, 'prep-key-0001');
  assert.equal(first.status, 202);
  assert.equal(first.headers.get('idempotent-replayed'), null);
  const reordered = Object.fromEntries(Object.entries(body).reverse());
  const again = await post(reordered, 'prep-key-0001');
  assert.equal(again.status, 202);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.equal(again.text, first.text);
  assert.equal(calls.length, 1);

  const conflict = await post({...body, revision: body.revision + 1}, 'prep-key-0001');
  assertEnvelope(conflict, 409, 'idempotency_conflict');
  assert.equal(calls.length, 1);

  // Keys are scoped per principal: another client's identical key is independent.
  const otherPrincipal = JSON.stringify([...JSON.parse(config), {id: 'plugin:collector', scopes: ['prep:write'], tokenSha256: hashToken(tokens.next + 'x')}]);
  const shared = await v1Server(t, {principalsConfig: otherPrincipal, extraRoutes: [prepRoute(calls)], idempotency: api.idempotency});
  const plugin = await call(shared.root, '/v1/prep-requests', {token: tokens.next + 'x', method: 'POST', body, headers: {'Idempotency-Key': 'prep-key-0001'}});
  assert.equal(plugin.status, 202);
  assert.equal(plugin.headers.get('idempotent-replayed'), null);
  assert.equal(calls.length, 2);

  // A deterministic handler rejection is stored and replayed, not re-executed.
  const bad = {...body, requestedAction: 'not_an_action'};
  assertEnvelope(await post(bad, 'prep-key-0002'), 400, 'invalid_field');
  const replayedError = await post(bad, 'prep-key-0002');
  assert.equal(replayedError.status, 400);
  assert.equal(replayedError.headers.get('idempotent-replayed'), 'true');
  assert.equal(calls.length, 3);
});

test('write bodies must be JSON objects with a supported schemaVersion', async t => {
  const {tokens, config} = principals();
  const calls = [];
  const {root} = await v1Server(t, {principalsConfig: config, extraRoutes: [prepRoute(calls)]});
  const body = fixture('valid/prep-request', 'draft-proposal.json');
  const post = (payload, headers = {}) => call(root, '/v1/prep-requests', {token: tokens.jebris, method: 'POST', body: payload, headers: {'Idempotency-Key': 'body-key-0001', ...headers}});
  const {schemaVersion, ...unversioned} = body;
  assert.equal(schemaVersion, 1);
  assertEnvelope(await post(unversioned), 400, 'invalid_field');
  assertEnvelope(await post({...body, schemaVersion: '1'}), 400, 'invalid_field');
  const future = await post({...body, schemaVersion: 2});
  assertEnvelope(future, 422, 'unsupported_schema_version');
  assert.deepEqual(future.json.error.details, {supported: [1]});
  assertEnvelope(await post('{"schemaVersion":1,', {}), 400, 'invalid_json');
  assertEnvelope(await post([body]), 400, 'invalid_field');
  assertEnvelope(await post(body, {'Content-Type': 'text/plain'}), 415, 'json_required');
  assertEnvelope(await post({...body, padding: 'x'.repeat(70000)}), 413, 'body_limit');
  assert.equal(calls.length, 0);
});

test('Jebris users are identified only by opaque userRef; personal fields are rejected', async t => {
  const {tokens, config} = principals();
  const calls = [];
  const {root} = await v1Server(t, {principalsConfig: config, extraRoutes: [prepRoute(calls)]});
  const body = fixture('valid/prep-request', 'draft-proposal.json');
  let n = 0;
  const post = payload => call(root, '/v1/prep-requests', {token: tokens.jebris, method: 'POST', body: payload, headers: {'Idempotency-Key': 'pii-key-' + String(++n).padStart(4, '0')}});

  assert.equal((await post(body)).status, 202);
  const personal = [
    [{...body, name: '홍길동'}, 'name', 'personal_field'],
    [{...body, email: 'student@example.org'}, 'email', 'personal_field'],
    [{...body, phone_number: '010-1234-5678'}, 'phone_number', 'personal_field'],
    [{...body, memberId: 'M-1'}, 'memberId', 'personal_field'],
    [{...body, rawUtterance: '내일 공모전 일정 알려줘'}, 'rawUtterance', 'personal_field'],
    [{...body, schedules: [{date: '2026-12-10'}]}, 'schedules', 'personal_field'],
    [{...body, minimalConditions: {...body.minimalConditions, schoolName: '가상학교'}}, 'minimalConditions.schoolName', 'personal_field'],
    [{...body, userRef: 'student@example.org'}, 'userRef', 'user_ref_not_opaque'],
    [{...body, userRef: 42}, 'userRef', 'user_ref_not_opaque'],
    [{...body, requestedAction: '01012345678'}, 'requestedAction', 'personal_value'],
    [{...body, note: '연락은 student@example.org 으로'}, 'note', 'personal_value'],
    [fixture('invalid/prep-request', 'personal-conditions.json'), 'minimalConditions.schoolName', 'personal_field'],
    [fixture('invalid/decision', 'personal-fields.json'), 'name', 'personal_field'],
  ];
  for (const [payload, path, reason] of personal) {
    const refused = await post(payload);
    assertEnvelope(refused, 422, 'personal_data_forbidden');
    assert.deepEqual(refused.json.error.details, {location: 'body', path, reason});
    // The rejected value is never echoed back.
    assert.equal(refused.text.includes('student@example.org'), false);
    assert.equal(refused.text.includes('홍길동'), false);
  }
  assert.equal(calls.length, 1);

  const query = await call(root, '/v1/opportunities/OPP-1?userRef=student%40example.org', {token: tokens.jebris});
  assertEnvelope(query, 422, 'personal_data_forbidden');
  assert.equal(query.json.error.details.location, 'query');
  assertEnvelope(await call(root, '/v1/opportunities/OPP-1?email=a%40b.kr', {token: tokens.jebris}), 422, 'personal_data_forbidden');
});

test('personal-data guard: exemptions are path-exact and ids or digests do not trip it', () => {
  const attachments = {candidates: [{attachments: [{name: 'poster.pdf'}]}]};
  assert.throws(() => assertNoPersonalData(attachments), {code: 'personal_data_forbidden'});
  assert.doesNotThrow(() => assertNoPersonalData(attachments, {exemptPaths: ['candidates[].attachments[].name']}));
  assert.throws(() => assertNoPersonalData({name: 'x', candidates: []}, {exemptPaths: ['candidates[].attachments[].name']}), {code: 'personal_data_forbidden'});
  assert.doesNotThrow(() => assertNoPersonalData({
    userRef: 'usr_example01',
    digest: 'sha256:0101234567800000000000000000000000000000000000000000000000000000',
    actorRef: 'gh:octocat',
    url: 'https://github.com/org/repo/pull/12',
    occurredAt: '2026-12-01T21:10:00+09:00',
    teamSize: 3,
  }));
  for (const key of ['Email', 'PHONE-NUMBER', 'full_name', 'dateOfBirth', 'student_id', 'transcript']) {
    assert.throws(() => assertNoPersonalData({[key]: 'x'}), {code: 'personal_data_forbidden'}, key);
  }
  assert.throws(() => assertNoPersonalData({slots: {contact: '+82 10-1234-5678'}}), {code: 'personal_data_forbidden'});
});

test('idempotency storage is bounded by size and age', () => {
  let now = 1_000;
  const store = new IdempotencyStore({clock: () => now, ttlMs: 100, maxEntries: 2});
  const digest = bodyDigest({a: 1});
  assert.equal(bodyDigest({b: [1, {c: 2, d: 3}], a: 1}), bodyDigest({a: 1, b: [1, {d: 3, c: 2}]}));
  assert.notEqual(bodyDigest({a: [1, 2]}), bodyDigest({a: [2, 1]}));
  for (const key of ['k1', 'k2', 'k3']) store.remember(key, digest, {status: 201, text: key, headers: {}});
  assert.equal(store.size, 2);
  assert.equal(store.lookup('k1', digest), null);
  assert.equal(store.lookup('k3', digest).text, 'k3');
  assert.throws(() => store.lookup('k3', bodyDigest({a: 2})), {code: 'idempotency_conflict'});
  now += 100;
  assert.equal(store.lookup('k3', digest), null);
  store.remember('k4', digest, {status: 201, text: 'k4', headers: {}});
  assert.equal(store.size, 1);
});

test('makeServer mounts /v1 without changing /api and keeps the two token systems apart', async t => {
  const root = mkdtempSync(join(tmpdir(), 'career-api-v1-'));
  const store = new Store(join(root, 'enterprise'), {initialize: true});
  t.after(() => { store.close(); rmSync(root, {recursive: true, force: true}); });
  const apiToken = store.provision({workspace: 'A', id: 'A-founder', scopes: ['calendar:read', 'calendar:write']});
  const {tokens, config} = principals();
  const server = makeServer(store, {v1: {principalsConfig: config, opportunities: opportunitySource([fixture('valid/opportunity', 'revision-1.json')])}});
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const base = 'http://127.0.0.1:' + server.address().port;

  const calendar = await call(base, '/api/calendar?month=2026-12', {token: apiToken});
  assert.equal(calendar.status, 200);
  assert.deepEqual(Object.keys(calendar.json), ['events']);
  assert.deepEqual((await call(base, '/api/nothing-here', {token: apiToken})).json, {error: 'not found'});
  assert.notEqual((await call(base, '/api/calendar?month=2026-12', {token: tokens.jebris})).status, 200);

  assert.equal((await call(base, '/v1/health')).json.status, 'ok');
  assertEnvelope(await call(base, '/v1/principal', {token: apiToken}), 401, 'unauthorized');
  const opportunity = await call(base, '/v1/opportunities/OPP-1', {token: tokens.jebris});
  assert.equal(opportunity.status, 200);
  assert.equal(opportunity.headers.get('cache-control'), 'no-store');
  assert.equal(opportunity.headers.get('x-content-type-options'), 'nosniff');
  // /v10 is not /v1.
  assert.notEqual((await call(base, '/v10/health')).json?.schemaVersion, 1);
});

test('the default server has /v1 auth disabled when the environment carries no principals', async t => {
  if (process.env[PRINCIPALS_ENV] !== undefined) return t.skip(PRINCIPALS_ENV + ' is set in this environment');
  const root = mkdtempSync(join(tmpdir(), 'career-api-v1-default-'));
  const store = new Store(join(root, 'enterprise'), {initialize: true});
  t.after(() => { store.close(); rmSync(root, {recursive: true, force: true}); });
  const server = makeServer(store);
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.deepEqual((await call(base, '/v1/health')).json.components, {auth: 'disabled'});
  assertEnvelope(await call(base, '/v1/opportunities/OPP-1', {token: newToken()}), 401, 'unauthorized');
});

test('asynchronous handlers are refused so idempotent writes cannot interleave', async t => {
  const {tokens, config} = principals();
  const asyncRoute = {method: 'POST', path: /^\/v1\/prep-requests$/u, scope: 'prep:write', write: true, handler: async () => ({status: 202, body: {}})};
  const {root, api} = await v1Server(t, {principalsConfig: config, extraRoutes: [asyncRoute]});
  const failed = await call(root, '/v1/prep-requests', {token: tokens.jebris, method: 'POST', body: fixture('valid/prep-request', 'draft-proposal.json'), headers: {'Idempotency-Key': 'async-key-01'}});
  assertEnvelope(failed, 500, 'internal_error');
  assert.equal(api.idempotency.size, 0);
});

test('fixtures used above exist (guards against silent fixture renames)', () => {
  assert.ok(readdirSync(new URL('valid/prep-request/', fixtures)).includes('draft-proposal.json'));
});
