// P0-10: /v1 skeleton, service principals, idempotency and the personal-data
// boundary. Every token here is generated per run (synthetic, never stored).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {AuthFailureLimiter, PRINCIPALS_ENV, authenticate, hashToken, parseExtensionManifests, parsePrincipals} from '../src/api-v1/principals.mjs';
import {IDEMPOTENCY_RETENTION_MS, IdempotencyStore, SqliteIdempotencyStore, bodyDigest} from '../src/api-v1/idempotency.mjs';
import {assertNoPersonalData} from '../src/api-v1/personal-data.mjs';
import {ERROR_CODES, V1Error} from '../src/api-v1/errors.mjs';
import {admitRequest, parseRemoteAccess} from '../src/api-v1/router.mjs';
import {validateContract} from '../src/contract-validate.mjs';

const fixtures = new URL('../contracts/v1/fixtures/', import.meta.url);
const fixture = (kind, name) => JSON.parse(readFileSync(new URL(kind + '/' + name, fixtures), 'utf8'));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const newToken = () => randomBytes(32).toString('base64url');

// Synthetic devlog manifest: the contract fixture plus project:read, so ext:devlog's two scopes are declared.
const DEVLOG_MANIFEST = {...fixture('valid/extension-manifest', 'devlog.json'), permissions: ['activity:read', 'project:read']};
const MANIFESTS = JSON.stringify([DEVLOG_MANIFEST]);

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

// Test-only write route for exercising generic router validation and replay.
function prepRoute(calls) {
  return {
    method: 'POST', path: /^\/v1\/test-preparation$/u, scope: 'prep:write', write: true,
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
  const api = createV1Api({env: {}, extensionManifests: MANIFESTS, ...options});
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
    const parsed = parsePrincipals(raw, {extensionManifests: MANIFESTS});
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
  const parsed = parsePrincipals(config, {extensionManifests: MANIFESTS});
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
  assertEnvelope(await call(writes.root, '/v1/test-preparation', {token: tokens.discord, method: 'POST', body, headers: {'Idempotency-Key': 'key-00000001'}}), 403, 'scope_required');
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
  const post = (payload, key, token = tokens.jebris) => call(root, '/v1/test-preparation', {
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
  const plugin = await call(shared.root, '/v1/test-preparation', {token: tokens.next + 'x', method: 'POST', body, headers: {'Idempotency-Key': 'prep-key-0001'}});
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
  const post = (payload, headers = {}) => call(root, '/v1/test-preparation', {token: tokens.jebris, method: 'POST', body: payload, headers: {'Idempotency-Key': 'body-key-0001', ...headers}});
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
  const post = payload => call(root, '/v1/test-preparation', {token: tokens.jebris, method: 'POST', body: payload, headers: {'Idempotency-Key': 'pii-key-' + String(++n).padStart(4, '0')}});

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
  const server = makeServer(store, {v1: {principalsConfig: config, extensionManifests: MANIFESTS, opportunities: opportunitySource([fixture('valid/opportunity', 'revision-1.json')])}});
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
  const asyncRoute = {method: 'POST', path: /^\/v1\/test-preparation$/u, scope: 'prep:write', write: true, handler: async () => ({status: 202, body: {}})};
  const {root, api} = await v1Server(t, {principalsConfig: config, extraRoutes: [asyncRoute]});
  const failed = await call(root, '/v1/test-preparation', {token: tokens.jebris, method: 'POST', body: fixture('valid/prep-request', 'draft-proposal.json'), headers: {'Idempotency-Key': 'async-key-01'}});
  assertEnvelope(failed, 500, 'internal_error');
  assert.equal(api.idempotency.size, 0);
});

test('fixtures used above exist (guards against silent fixture renames)', () => {
  assert.ok(readdirSync(new URL('valid/prep-request/', fixtures)).includes('draft-proposal.json'));
});

// ---------------------------------------------------------------------------------------------
// P0-12: durable idempotency, bad-token limit, remote access, extension manifests, body keys.

function enterprise(t, name = 'career-api-v1-p012-') {
  const dir = mkdtempSync(join(tmpdir(), name));
  const root = join(dir, 'enterprise');
  let store = new Store(root, {initialize: true});
  t.after(() => { try { store.close(); } catch {} rmSync(dir, {recursive: true, force: true}); });
  return {
    get db() { return store.db; },
    restart() { store.close(); store = new Store(root); return store.db; },
  };
}

function rawRequest(root, path, headers) {
  const {port} = new URL(root);
  return new Promise((ok, fail) => {
    const req = request({host: '127.0.0.1', port, path, headers}, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => ok({status: res.statusCode, headers: res.headers, json: text ? JSON.parse(text) : null, text}));
    });
    req.on('error', fail);
    req.end();
  });
}

test('Idempotency-Key replay is durable: a restart still replays, a changed body is 409, 30 days later it is purged', async t => {
  const {tokens, config} = principals();
  const e = enterprise(t);
  let now = Date.parse('2026-12-02T00:00:00Z');
  const clock = () => now;
  const calls = [];
  const body = fixture('valid/prep-request', 'draft-proposal.json');
  const first = await v1Server(t, {principalsConfig: config, clock, db: e.db, extraRoutes: [prepRoute(calls)]});
  assert.ok(first.api.idempotency instanceof SqliteIdempotencyStore);
  const post = (root, payload) => call(root, '/v1/test-preparation', {token: tokens.jebris, method: 'POST', body: payload, headers: {'Idempotency-Key': 'durable-key-01'}});
  const created = await post(first.root, body);
  assert.equal(created.status, 202);
  assert.equal(calls.length, 1);

  // A new process: new Store connection, new API, empty memory.
  const db = e.restart();
  const second = await v1Server(t, {principalsConfig: config, clock, db, extraRoutes: [prepRoute(calls)]});
  const replayed = await post(second.root, Object.fromEntries(Object.entries(body).reverse()));
  assert.equal(replayed.status, 202);
  assert.equal(replayed.headers.get('idempotent-replayed'), 'true');
  assert.equal(replayed.text, created.text);
  assert.equal(calls.length, 1);
  assertEnvelope(await post(second.root, {...body, revision: body.revision + 1}), 409, 'idempotency_conflict');
  assert.equal(calls.length, 1);

  // Stored rows hold the response and digest only; never a token or the request body.
  const rows = db.prepare('SELECT * FROM v1_idempotency').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].principal_id, 'jebris');
  assert.equal(rows[0].expires_ms - rows[0].created_ms, IDEMPOTENCY_RETENTION_MS);
  const dumped = JSON.stringify(rows);
  for (const token of Object.values(tokens)) assert.equal(dumped.includes(token), false);
  assert.equal(dumped.includes(hashToken(tokens.jebris)), false);
  assert.equal(dumped.includes('minimalConditions'), false);

  // After the 30-day retention the key is forgotten and purged; the request executes again.
  now += IDEMPOTENCY_RETENTION_MS;
  const again = await post(second.root, {...body, revision: body.revision + 1});
  assert.equal(again.status, 202);
  assert.equal(again.headers.get('idempotent-replayed'), null);
  assert.equal(calls.length, 2);
  assert.equal(second.api.idempotency.size, 1);
  now += IDEMPOTENCY_RETENTION_MS + 1;
  assert.equal(second.api.idempotency.purge(), 1);
  assert.equal(second.api.idempotency.size, 0);
});

test('durable idempotency refuses a database without the V15 table', () => {
  const db = new DatabaseSync(':memory:');
  try { assert.throws(() => new SqliteIdempotencyStore(db), /Enterprise schema V15 required/); } finally { db.close(); }
});

test('bad tokens: 5 failures per client address in 60 s answer 429 with Retry-After; memory is bounded', async t => {
  const {tokens, config} = principals();
  let now = 1_000_000;
  const {root, api} = await v1Server(t, {principalsConfig: config, clock: () => now});
  const wrong = newToken();
  for (let i = 1; i <= 4; i++) assertEnvelope(await call(root, '/v1/principal', {token: wrong}), 401, 'unauthorized');
  // Requests without credentials are plain 401s and do not count.
  for (let i = 0; i < 6; i++) assertEnvelope(await call(root, '/v1/principal'), 401, 'unauthorized');
  const limited = await call(root, '/v1/principal', {token: wrong});
  assertEnvelope(limited, 429, 'rate_limited');
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal(limited.json.error.retryable, true);
  // While blocked even a valid token waits; public health is unaffected.
  now += 30_000;
  const blocked = await call(root, '/v1/principal', {token: tokens.jebris});
  assertEnvelope(blocked, 429, 'rate_limited');
  assert.equal(blocked.headers.get('retry-after'), '30');
  assert.equal((await call(root, '/v1/health')).status, 200);
  // No token value is kept by the limiter: its keys are client addresses only.
  assert.deepEqual([...api.authFailures.clients.keys()], ['127.0.0.1']);
  assert.equal(JSON.stringify([...api.authFailures.clients]).includes(wrong), false);
  now += 30_000;
  assert.equal((await call(root, '/v1/principal', {token: tokens.jebris})).status, 200);
  assert.equal(api.authFailures.size, 0, 'a successful authentication clears the address');
  // Failures spread over more than the window never accumulate to a block.
  for (let i = 0; i < 8; i++) {
    assertEnvelope(await call(root, '/v1/principal', {token: wrong}), 401, 'unauthorized');
    if (i % 4 === 3) now += 60_000;
  }

  const limiter = new AuthFailureLimiter({clock: () => now, maxClients: 2});
  for (const client of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) limiter.failure(client);
  assert.equal(limiter.size, 2);
  assert.deepEqual([...limiter.clients.keys()], ['192.0.2.2', '192.0.2.3']);
  assert.throws(() => new AuthFailureLimiter({maxFailures: 1}), /maxFailures/);
});

test('remote access configuration is strict and fails closed', () => {
  assert.equal(parseRemoteAccess(undefined, undefined).state, 'loopback_only');
  assert.equal(parseRemoteAccess('', '').state, 'loopback_only');
  const ok = parseRemoteAccess(' CareerOn.School.Example ,api.school.example', '10.0.0.5');
  assert.equal(ok.state, 'ok');
  assert.deepEqual([...ok.hosts], ['careeron.school.example', 'api.school.example']);
  for (const [hosts, proxies] of [
    ['*.school.example', ''], ['192.0.2.10', ''], ['localhost', ''], ['careeron.school.example:443', ''],
    ['careeron.school.example,careeron.school.example', ''], ['careeron.school.example', 'not-an-ip'],
    ['', '10.0.0.5'], ['a.example,b.example,c.example,d.example,e.example,f.example,g.example,h.example,i.example', ''],
  ]) assert.equal(parseRemoteAccess(hosts, proxies).state, 'misconfigured', hosts + ' / ' + proxies);

  const remote = parseRemoteAccess('careeron.school.example', '10.0.0.5');
  const req = (host, address, headers = {}) => ({headers: {host, ...headers}, socket: {remoteAddress: address}});
  const proxied = {'x-forwarded-proto': 'https', 'x-forwarded-for': '198.51.100.7, 203.0.113.9'};
  assert.deepEqual(admitRequest(req('127.0.0.1:5186', '127.0.0.1'), remote), {client: '127.0.0.1', remote: false});
  assert.deepEqual(admitRequest(req('localhost', '::ffff:127.0.0.1'), remote), {client: '127.0.0.1', remote: false});
  assert.deepEqual(admitRequest(req('careeron.school.example', '127.0.0.1', proxied), remote), {client: '203.0.113.9', remote: true});
  assert.deepEqual(admitRequest(req('CAREERON.school.example:443', '10.0.0.5', proxied), remote), {client: '203.0.113.9', remote: true});
  const refused = [
    req('127.0.0.1', '203.0.113.9'), // loopback Host from a remote socket (Host spoofing)
    req('evil.example', '127.0.0.1', proxied),
    req('careeron.school.example', '203.0.113.9', proxied), // not through the trusted proxy
    req('careeron.school.example', '127.0.0.1', {'x-forwarded-for': '203.0.113.9'}), // plain HTTP at the proxy
    req('careeron.school.example', '127.0.0.1', {'x-forwarded-proto': 'http', 'x-forwarded-for': '203.0.113.9'}),
    req('careeron.school.example', '127.0.0.1', {'x-forwarded-proto': 'https'}), // no client address
    req('careeron.school.example', '127.0.0.1', {'x-forwarded-proto': 'https', 'x-forwarded-for': 'unknown'}),
  ];
  for (const r of refused) assert.throws(() => admitRequest(r, remote), {code: 'forbidden'}, JSON.stringify(r));
  assert.throws(() => admitRequest(req('careeron.school.example', '127.0.0.1', proxied), parseRemoteAccess(undefined, undefined)), {code: 'forbidden'});
  assert.throws(() => admitRequest(req('careeron.school.example', '127.0.0.1', proxied), parseRemoteAccess('careeron.school.example', 'bad')), {code: 'forbidden'});
});

test('a Jebris server reaches /v1 through an allowed host and a TLS proxy only; limits apply per forwarded client', async t => {
  const {tokens, config} = principals();
  const env = {CAREERON_V1_ALLOWED_HOSTS: 'careeron.school.example'};
  const {root, api} = await v1Server(t, {principalsConfig: config, env});
  assert.equal(api.remoteAccess(), 'ok');
  const through = (client, token = tokens.jebris, extra = {}) => rawRequest(root, '/v1/principal', {
    Host: 'careeron.school.example', Authorization: 'Bearer ' + token, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': client, ...extra,
  });
  const ok = await through('203.0.113.9');
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.principal.id, 'jebris');
  const plain = await rawRequest(root, '/v1/principal', {Host: 'careeron.school.example', Authorization: 'Bearer ' + tokens.jebris});
  assert.equal(plain.status, 403);
  assert.equal(plain.json.error.code, 'forbidden');
  assert.equal(plain.text.includes('careeron.school.example'), false);
  // One remote client guessing tokens does not lock out another client behind the same proxy.
  for (let i = 0; i < 5; i++) await through('198.51.100.66', newToken());
  assert.equal((await through('198.51.100.66')).status, 429);
  assert.equal((await through('203.0.113.9')).status, 200);
  // Default configuration: the same request is refused.
  const closed = await v1Server(t, {principalsConfig: config});
  assert.equal(closed.api.remoteAccess(), 'loopback_only');
  const refused = await rawRequest(closed.root, '/v1/principal', {Host: 'careeron.school.example', Authorization: 'Bearer ' + tokens.jebris, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '203.0.113.9'});
  assert.equal(refused.status, 403);
});

test('ext: principals may hold only scopes their registered manifest declares', () => {
  const digest = hashToken(newToken());
  const ext = scopes => JSON.stringify([{id: 'ext:devlog', scopes, tokenSha256: digest}]);
  const devlogOnly = JSON.stringify([fixture('valid/extension-manifest', 'devlog.json')]); // permissions: activity:read
  assert.equal(parsePrincipals(ext(['activity:read']), {extensionManifests: devlogOnly}).state, 'ok');
  assert.equal(parsePrincipals(ext(['activity:read', 'project:read']), {extensionManifests: devlogOnly}).state, 'misconfigured');
  assert.match(parsePrincipals(ext(['project:read']), {extensionManifests: devlogOnly}).reason, /manifest does not declare/);
  assert.match(parsePrincipals(ext(['activity:read'])).reason, /without a registered manifest/);
  const otherExtension = JSON.stringify([{...fixture('valid/extension-manifest', 'devlog.json'), id: 'calendar'}]);
  assert.equal(parsePrincipals(ext(['activity:read']), {extensionManifests: otherExtension}).state, 'misconfigured');
  // A manifest that declares a write permission still cannot give an extension write scope.
  const writer = JSON.stringify([{...fixture('valid/extension-manifest', 'devlog.json'), permissions: ['activity:read', 'prep:write']}]);
  assert.match(parsePrincipals(ext(['prep:write']), {extensionManifests: writer}).reason, /read scopes only/);
  // Defective manifest configuration disables /v1 authentication as a whole (fail closed).
  const jebrisOnly = JSON.stringify([{id: 'jebris', scopes: ['opportunity:read'], tokenSha256: digest}]);
  for (const raw of ['not json', '[]', JSON.stringify([fixture('invalid/extension-manifest', 'missing-display-name.json')]), JSON.stringify([DEVLOG_MANIFEST, DEVLOG_MANIFEST])]) {
    assert.equal(parseExtensionManifests(raw).state, 'misconfigured', raw);
    assert.equal(parsePrincipals(jebrisOnly, {extensionManifests: raw}).state, 'misconfigured');
  }
  // Non-extension principals never need a manifest.
  assert.equal(parsePrincipals(jebrisOnly).state, 'ok');
});

test('a contract body key must equal the Idempotency-Key header', async t => {
  const {tokens, config} = principals();
  const seen = [];
  const decisionRoute = {method: 'POST', path: /^\/v1\/test-decisions$/u, scope: 'prep:write', write: true,
    handler: ({body}) => { seen.push(body.idempotencyKey); return {status: 201, body: {schemaVersion: 1}}; }};
  const requestRoute = {method: 'POST', path: /^\/v1\/test-preparation$/u, scope: 'prep:write', write: true, idempotencyKeyField: 'requestId',
    handler: ({body}) => { seen.push(body.requestId); return {status: 202, body: {schemaVersion: 1}}; }};
  const {root} = await v1Server(t, {principalsConfig: config, extraRoutes: [decisionRoute, requestRoute]});
  const decision = fixture('valid/decision', 'approve.json');
  const post = (path, body, key) => call(root, path, {token: tokens.jebris, method: 'POST', body, headers: {'Idempotency-Key': key}});
  const mismatch = await post('/v1/test-decisions', decision, 'another-key-01');
  assertEnvelope(mismatch, 400, 'invalid_field');
  assert.deepEqual(mismatch.json.error.details, {field: 'Idempotency-Key'});
  assert.equal((await post('/v1/test-decisions', decision, decision.idempotencyKey)).status, 201);
  const prep = fixture('valid/prep-request', 'draft-proposal.json');
  assertEnvelope(await post('/v1/test-preparation', prep, 'prep-key-0001'), 400, 'invalid_field');
  const {requestId, ...withoutKey} = prep;
  assertEnvelope(await post('/v1/test-preparation', withoutKey, requestId), 400, 'invalid_field');
  assert.equal((await post('/v1/test-preparation', prep, prep.requestId)).status, 202);
  assert.deepEqual(seen, [decision.idempotencyKey, prep.requestId]);
});

test('routes may declare their own body limit; 413 reports the effective limit', async t => {
  const {tokens, config} = principals();
  const route = (path, bodyLimit) => ({method: 'POST', path, scope: 'prep:write', write: true, ...(bodyLimit ? {bodyLimit} : {}),
    handler: () => ({status: 201, body: {schemaVersion: 1}})});
  const {root} = await v1Server(t, {principalsConfig: config, extraRoutes: [route(/^\/v1\/big$/u, 1024 * 1024), route(/^\/v1\/small$/u, 1000), route(/^\/v1\/default$/u)]});
  const post = (path, size, key) => call(root, path, {token: tokens.jebris, method: 'POST', body: {schemaVersion: 1, padding: 'x'.repeat(size)}, headers: {'Idempotency-Key': key}});
  assert.equal((await post('/v1/big', 200_000, 'limit-key-01')).status, 201);
  const big = await post('/v1/big', 1024 * 1024 + 10, 'limit-key-02');
  assertEnvelope(big, 413, 'body_limit');
  assert.deepEqual(big.json.error.details, {limitBytes: 1024 * 1024});
  const small = await post('/v1/small', 2000, 'limit-key-03');
  assertEnvelope(small, 413, 'body_limit');
  assert.deepEqual(small.json.error.details, {limitBytes: 1000});
  const fallback = await post('/v1/default', 70_000, 'limit-key-04');
  assertEnvelope(fallback, 413, 'body_limit');
  assert.deepEqual(fallback.json.error.details, {limitBytes: 65536});
});

test('error codes added by P0-12/P0-11 have their API.md statuses', () => {
  assert.deepEqual({rule: ERROR_CODES.rule_violation, rate: ERROR_CODES.rate_limited, cursor: ERROR_CODES.cursor_expired}, {rule: 422, rate: 429, cursor: 409});
  assert.equal(new V1Error('rule_violation', 'synthetic rule').status, 422);
  assert.throws(() => new V1Error('no_such_code', 'x'), /Unknown v1 error code/);
});
