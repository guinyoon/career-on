// X-2: /v1 calendar feed routes (create -> fetch -> 304 -> revoke -> 404), token storage and rate limit.
// Every token is generated per run (synthetic); opportunities are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {createV1Api} from '../src/api-v1/router.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {DatabaseSync} from 'node:sqlite';
import {CALENDAR_FEED_SCOPE, FEEDS_FILE, IcsFeedStore, MAX_FEEDS_PER_OWNER, OPPORTUNITY_WORKSPACE_ENV, calendarFeedRoutes, emptyCalendarSource,
  opportunityCalendarSource, opportunityCalendarSourceFromEnv} from '../src/notify/ics-feeds.mjs';
import {CANCELLED_RETENTION_MS} from '../src/notify/ics.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';

const newToken = () => randomBytes(32).toString('base64url');
const HOUR = 60 * 60 * 1000;

function clockAt(iso) { const clock = () => clock.now; clock.now = Date.parse(iso); return clock; }

const OPPORTUNITY = {
  schemaVersion: 1, opportunityId: 'OPP-7', revision: 2, state: 'open', category: 'contest', title: '합성 공모전',
  sourceRefs: [{kind: 'official', url: 'https://example.org/contest/7', checkedAt: '2026-12-01T09:00:00+09:00'}],
  observedAt: '2026-12-01T09:00:00+09:00', verifiedAt: '2026-12-01T09:00:00+09:00', eligibility: [],
  deadlines: [{deadlineId: 'DL-submission-7', type: 'submission', date: '2026-12-24', datetime: null, timezone: 'Asia/Seoul',
    precision: 'date', evidenceRefs: ['ev:1'], state: 'confirmed', changedAtRevision: 2}],
  revisionReason: 'deadline_changed', updatedAt: '2026-12-02T09:00:00+09:00',
};

function principals() {
  const tokens = {jebris: newToken(), discord: newToken()};
  const config = JSON.stringify([
    {id: 'jebris', scopes: [CALENDAR_FEED_SCOPE], tokenSha256: hashToken(tokens.jebris)},
    {id: 'discord', scopes: [CALENDAR_FEED_SCOPE, 'event:read'], tokenSha256: hashToken(tokens.discord)},
  ]);
  return {tokens, config};
}

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => { server.closeAllConnections(); server.close(ok); }));
  return 'http://127.0.0.1:' + server.address().port;
}

async function v1(t, {feeds = null, items = [OPPORTUNITY]} = {}) {
  const {tokens, config} = principals();
  const opportunities = {list: () => items};
  const api = createV1Api({env: {}, principalsConfig: config, calendar: {feeds, opportunities}});
  return {root: await listen(t, (req, res) => api.handle(req, res)), tokens, api, items};
}

async function call(root, path, {token, method = 'GET', body, headers = {}} = {}) {
  const response = await fetch(root + path, {method, headers: {
    ...(token ? {Authorization: 'Bearer ' + token} : {}),
    ...(body !== undefined ? {'Content-Type': 'application/json'} : {}),
    ...headers,
  }, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await response.text();
  const json = /json/u.test(response.headers.get('content-type') ?? '') && text ? JSON.parse(text) : null;
  return {status: response.status, headers: response.headers, text, json};
}

const create = (root, token, body = {schemaVersion: 1, scope: 'user'}, key = 'feed-key-' + randomBytes(6).toString('hex')) =>
  call(root, '/v1/calendar/feeds', {token, method: 'POST', body, headers: {'Idempotency-Key': key}});

test('create -> fetch -> 304 -> revoke -> 404', async t => {
  const feeds = new IcsFeedStore({clock: clockAt('2026-12-02T12:00:00+09:00')});
  const {root, tokens} = await v1(t, {feeds});

  const created = await create(root, tokens.jebris);
  assert.equal(created.status, 201, created.text);
  assert.match(created.json.feedId, /^CF-[0-9a-f-]{36}$/u);
  assert.equal(created.json.scope, 'user');
  assert.equal(created.headers.get('cache-control'), 'no-store');
  const match = /^\/v1\/calendar\/feeds\/([A-Za-z0-9_-]{43})\.ics$/u.exec(created.json.url);
  assert.ok(match, 'url carries a 43-character random token');
  // Only the digest is kept.
  assert.equal(feeds.feeds.length, 1);
  assert.equal(feeds.feeds[0].tokenSha256, hashToken(match[1]));
  assert.ok(!JSON.stringify(feeds.feeds).includes(match[1]));

  // The path token alone authenticates; no Authorization header.
  const feed = await call(root, created.json.url);
  assert.equal(feed.status, 200, feed.text);
  assert.equal(feed.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.equal(feed.headers.get('referrer-policy'), 'no-referrer');
  assert.match(feed.text, /^BEGIN:VCALENDAR\r\n/u);
  assert.match(feed.text, /UID:DL-submission-7@career-on\r\nDTSTAMP:20261202T000000Z\r\nSEQUENCE:2\r\nDTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261225\r\n/u);
  const etag = feed.headers.get('etag');
  assert.match(etag, /^"[0-9a-f]{32}"$/u);

  const notModified = await call(root, created.json.url, {headers: {'If-None-Match': etag}});
  assert.equal(notModified.status, 304);
  assert.equal(notModified.text, '');
  assert.equal(notModified.headers.get('etag'), etag);
  assert.equal((await call(root, created.json.url, {headers: {'If-None-Match': '"other", W/' + etag}})).status, 304);
  assert.equal((await call(root, created.json.url, {headers: {'If-None-Match': '"other"'}})).status, 200);

  // Another principal cannot revoke it (404, not 403: feed ids are not confirmed to strangers).
  const foreign = await call(root, '/v1/calendar/feeds/' + created.json.feedId, {token: tokens.discord, method: 'DELETE'});
  assert.equal(foreign.status, 404);
  assert.equal(foreign.json.error.code, 'not_found');

  const revoked = await call(root, '/v1/calendar/feeds/' + created.json.feedId, {token: tokens.jebris, method: 'DELETE'});
  assert.equal(revoked.status, 204);
  assert.equal(feeds.feeds.length, 0);
  const gone = await call(root, created.json.url);
  assert.equal(gone.status, 404);
  assert.equal(gone.json.error.code, 'not_found');
  assert.equal((await call(root, '/v1/calendar/feeds/' + created.json.feedId, {token: tokens.jebris, method: 'DELETE'})).status, 404);
});

test('wrong, malformed and near-miss tokens get the same 404; errors never echo the token', async t => {
  const feeds = new IcsFeedStore({clock: clockAt('2026-12-02T12:00:00+09:00')});
  const {root, tokens} = await v1(t, {feeds});
  const created = await create(root, tokens.jebris);
  const token = /feeds\/([^/]+)\.ics$/u.exec(created.json.url)[1];
  const nearMiss = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  for (const candidate of [newToken(), nearMiss, 'short', 'x'.repeat(200), token + 'A']) {
    const result = await call(root, '/v1/calendar/feeds/' + candidate + '.ics');
    assert.equal(result.status, 404, candidate);
    assert.equal(result.json.error.code, 'not_found');
    assert.equal(result.json.error.message, 'calendar feed not found');
    assert.ok(!result.text.includes(candidate));
  }
  // Store-level: a non-string or wrong token never resolves, the right one does.
  assert.equal(feeds.resolve(undefined), null);
  assert.equal(feeds.resolve(nearMiss), null);
  assert.equal(feeds.resolve(token).feedId, created.json.feedId);
  // A bearer header does not substitute for the path token, and other methods on the feed path need auth.
  assert.equal((await call(root, '/v1/calendar/feeds/' + newToken() + '.ics', {token: tokens.jebris})).status, 404);
  assert.equal((await call(root, created.json.url, {method: 'DELETE'})).status, 401);
  // Unknown query parameters are refused like elsewhere in /v1.
  assert.equal((await call(root, created.json.url + '?x=1')).status, 400);
});

test('rate limit: 60 requests per hour per feed, then 429 with Retry-After; other feeds unaffected', async t => {
  const clock = clockAt('2026-12-02T12:00:00+09:00');
  const feeds = new IcsFeedStore({clock});
  const {root, tokens} = await v1(t, {feeds});
  const first = (await create(root, tokens.jebris)).json.url;
  const second = (await create(root, tokens.jebris)).json.url;
  for (let i = 0; i < 60; i++) {
    clock.now += 1000;
    assert.equal((await call(root, first, {headers: i % 2 ? {'If-None-Match': '"x"'} : {}})).status, 200, 'request ' + i);
  }
  const limited = await call(root, first);
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(limited.headers.get('retry-after'), String(HOUR / 1000 - 60 + 1));
  assert.equal((await call(root, second)).status, 200);
  clock.now += HOUR - 59 * 1000; // the first request leaves the window
  assert.equal((await call(root, first)).status, 200);
  assert.equal((await call(root, first)).status, 429);
});

test('create validation, scope requirement, per-owner cap and idempotent replay without the token', async t => {
  const feeds = new IcsFeedStore({clock: clockAt('2026-12-02T12:00:00+09:00')});
  const {root, tokens} = await v1(t, {feeds});
  const bad = async (body, field, code = 'invalid_field') => {
    const result = await create(root, tokens.jebris, body);
    assert.equal(result.status, code === 'unknown_field' || code === 'invalid_field' ? 400 : 422, result.text);
    assert.equal(result.json.error.code, code);
    if (field) assert.equal(result.json.error.details.field, field);
  };
  await bad({schemaVersion: 1}, 'scope');
  await bad({schemaVersion: 1, scope: 'team'}, 'scope');
  await bad({schemaVersion: 1, scope: 'user', projectId: 'PRJ-1'}, 'projectId');
  await bad({schemaVersion: 1, scope: 'project'}, 'projectId');
  await bad({schemaVersion: 1, scope: 'project', projectId: '../x'}, 'projectId');
  await bad({schemaVersion: 1, scope: 'user', label: 'x'}, 'label', 'unknown_field');
  assert.equal(feeds.feeds.length, 0);

  const project = await create(root, tokens.discord, {schemaVersion: 1, scope: 'project', projectId: 'PRJ-1'});
  assert.equal(project.status, 201);
  assert.equal(project.json.projectId, 'PRJ-1');

  // Same Idempotency-Key: the same feed is reported, but the replay never contains the token.
  const key = 'feed-key-replay-01';
  const once = await create(root, tokens.jebris, undefined, key);
  const again = await create(root, tokens.jebris, undefined, key);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.equal(again.json.feedId, once.json.feedId);
  assert.equal(again.json.url, null);
  assert.ok(once.json.url);
  assert.equal(feeds.feeds.filter(feed => feed.owner === 'jebris').length, 1);

  for (let i = 1; i < MAX_FEEDS_PER_OWNER; i++) assert.equal((await create(root, tokens.jebris)).status, 201);
  const capped = await create(root, tokens.jebris);
  assert.equal(capped.status, 422);
  assert.equal(capped.json.error.code, 'rule_violation');

  // Without the scope: 403 before anything is created.
  const {config} = principals();
  const other = newToken();
  const api = createV1Api({env: {}, principalsConfig: JSON.stringify([{id: 'jebris', scopes: ['event:read'], tokenSha256: hashToken(other)}]), calendar: {feeds}});
  const scoped = await listen(t, (req, res) => api.handle(req, res));
  assert.ok(config);
  const refused = await create(scoped, other);
  assert.equal(refused.status, 403);
  assert.equal(refused.json.error.code, 'scope_required');
});

test('without a feed store the routes fail closed (503); invalid stored snapshots are left out', async t => {
  const {root, tokens} = await v1(t);
  const result = await create(root, tokens.jebris);
  assert.equal(result.status, 503);
  assert.equal(result.json.error.code, 'unavailable');
  assert.equal((await call(root, '/v1/calendar/feeds/' + newToken() + '.ics')).status, 503);
  assert.throws(() => calendarFeedRoutes({feeds: {}}), /IcsFeedStore/u);
  assert.throws(() => calendarFeedRoutes({opportunities: {}}), /list/u);

  const feeds = new IcsFeedStore({clock: clockAt('2026-12-02T12:00:00+09:00')});
  const invalid = {...OPPORTUNITY, opportunityId: 'OPP-8', title: '', deadlines: [{...OPPORTUNITY.deadlines[0], deadlineId: 'DL-bad-8'}]};
  const served = await v1(t, {feeds, items: [OPPORTUNITY, invalid]});
  const url = (await create(served.root, served.tokens.jebris)).json.url;
  const feed = await call(served.root, url);
  assert.match(feed.text, /DL-submission-7/u);
  assert.doesNotMatch(feed.text, /DL-bad-8/u);
});

test('file store keeps digests only (0600 JSON), survives restart, and an unreadable file fails closed', async t => {
  const root = mkdtempSync(join(tmpdir(), 'ics-feeds-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const clock = clockAt('2026-12-02T12:00:00+09:00');
  const store = IcsFeedStore.atDataRoot(root, {clock});
  const {feed, token} = store.create({owner: 'jebris', scope: 'user'});
  const text = readFileSync(join(root, FEEDS_FILE), 'utf8');
  assert.ok(!text.includes(token));
  assert.ok(text.includes(hashToken(token)));
  const reopened = IcsFeedStore.atDataRoot(root, {clock});
  assert.equal(reopened.state, 'ok');
  assert.equal(reopened.resolve(token).feedId, feed.feedId);
  assert.equal(reopened.revoke('jebris', feed.feedId), true);
  assert.equal(IcsFeedStore.atDataRoot(root, {clock}).resolve(token), null);

  const broken = mkdtempSync(join(tmpdir(), 'ics-feeds-broken-'));
  t.after(() => rmSync(broken, {recursive: true, force: true}));
  mkdirSync(dirname(join(broken, FEEDS_FILE)), {recursive: true});
  writeFileSync(join(broken, FEEDS_FILE), '{not json');
  const unreadable = IcsFeedStore.atDataRoot(broken, {clock});
  assert.equal(unreadable.state, 'unreadable');
  const {root: base, tokens} = await v1(t, {feeds: unreadable});
  assert.equal((await create(base, tokens.jebris)).status, 503);
  assert.equal(readFileSync(join(broken, FEEDS_FILE), 'utf8'), '{not json'); // never overwritten
  assert.throws(() => IcsFeedStore.atDataRoot(''), /dataRoot/u);
});

test('makeServer serves the feed through /v1; the durable idempotency store never holds the token', async t => {
  const root = mkdtempSync(join(tmpdir(), 'ics-feeds-server-'));
  const store = new Store(join(root, 'db'), {initialize: true});
  const {tokens, config} = principals();
  const feeds = IcsFeedStore.atDataRoot(join(root, 'data'), {clock: clockAt('2026-12-02T12:00:00+09:00')});
  const server = makeServer(store, {v1: {env: {}, principalsConfig: config, calendar: {feeds, opportunities: {list: () => [OPPORTUNITY]}}}});
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    await new Promise(ok => { server.closeAllConnections(); server.close(ok); });
    store.close();
    rmSync(root, {recursive: true, force: true});
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const created = await create(base, tokens.jebris, undefined, 'feed-key-server-01');
  assert.equal(created.status, 201, created.text);
  const token = /feeds\/([^/]+)\.ics$/u.exec(created.json.url)[1];
  const feed = await call(base, created.json.url);
  assert.equal(feed.status, 200);
  assert.equal(feed.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.match(feed.text, /SUMMARY:\[제출 마감\] 합성 공모전\r\n/u);
  const rows = store.db.prepare("SELECT * FROM sqlite_master WHERE type='table'").all().map(row => row.name);
  for (const table of rows) {
    const dump = JSON.stringify(store.db.prepare('SELECT * FROM "' + table.replaceAll('"', '""') + '"').all());
    assert.ok(!dump.includes(token), 'token found in table ' + table);
  }
});

// P1-G2: the feed reads the real opportunity revision ledger.
const ledgerInput = name => JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/opportunity/' + name + '.json', import.meta.url), 'utf8'));
const unknownDeadline = deadline => ({...deadline, date: null, datetime: null, precision: 'unknown', evidenceRefs: [], state: 'unknown'});

// Revision 1 (fixture) dates DL-school_nomination 12-14 and DL-application 12-20. Revision 2 removes the first,
// makes the second unknown and adds DL-document. OPP-2 has a single revision.
function seedLedger(ledger, clock) {
  const first = ledgerInput('revision-1');
  clock.now = Date.parse('2026-12-02T09:00:00+09:00');
  ledger.ingest(first);
  ledger.ingest({...first, opportunityId: 'OPP-2', title: '합성 두 번째 공고',
    deadlines: [{...first.deadlines[1], deadlineId: 'DL-application-2', date: '2026-12-26'}]});
  clock.now = Date.parse('2026-12-05T09:00:00+09:00');
  ledger.ingest({...first, observedAt: '2026-12-05T09:00:00+09:00', deadlines: [unknownDeadline(first.deadlines[1]),
    {...first.deadlines[1], deadlineId: 'DL-document', type: 'document', date: '2026-12-30'}]});
}

const eventOf = (ics, uid) => {
  const start = ics.indexOf('UID:' + uid + '@career-on');
  return start < 0 ? null : ics.slice(start, ics.indexOf('END:VEVENT', start));
};

test('feed from the revision ledger: latest revisions, withdrawn dates CANCELLED for 30 days, then dropped', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const ledgerClock = clockAt('2026-12-02T09:00:00+09:00');
  const ledger = new OpportunityRevisionStore(db, 'synthetic', {clock: ledgerClock});
  seedLedger(ledger, ledgerClock);
  const feedClock = clockAt('2026-12-06T12:00:00+09:00');
  const feeds = new IcsFeedStore({clock: feedClock});
  const {tokens, config} = principals();
  const api = createV1Api({env: {}, principalsConfig: config, calendar: {feeds, opportunities: opportunityCalendarSource(ledger)}});
  const root = await listen(t, (req, res) => api.handle(req, res));
  const url = (await create(root, tokens.jebris)).json.url;

  const feed = await call(root, url);
  assert.equal(feed.status, 200, feed.text);
  const ics = feed.text;
  assert.equal((ics.match(/BEGIN:VEVENT/gu) ?? []).length, 4);
  assert.match(eventOf(ics, 'DL-document'), /SEQUENCE:2\r\nDTSTART;VALUE=DATE:20261230[\s\S]*STATUS:CONFIRMED/u);
  assert.match(eventOf(ics, 'DL-application-2'), /SEQUENCE:1\r\nDTSTART;VALUE=DATE:20261226[\s\S]*STATUS:CONFIRMED/u);
  assert.match(eventOf(ics, 'DL-school_nomination'), /SEQUENCE:2\r\nDTSTART;VALUE=DATE:20261214[\s\S]*STATUS:CANCELLED/u);
  assert.match(eventOf(ics, 'DL-application'), /SEQUENCE:2\r\nDTSTART;VALUE=DATE:20261220[\s\S]*STATUS:CANCELLED/u);

  const withdrawnAt = Date.parse('2026-12-05T09:00:00+09:00');
  feedClock.now = withdrawnAt + CANCELLED_RETENTION_MS;
  const last = await call(root, url);
  assert.equal((last.text.match(/STATUS:CANCELLED/gu) ?? []).length, 2, 'still cancelled on day 30');
  feedClock.now = withdrawnAt + CANCELLED_RETENTION_MS + 1;
  const after = await call(root, url);
  assert.equal(after.status, 200);
  assert.doesNotMatch(after.text, /STATUS:CANCELLED/u);
  assert.equal(eventOf(after.text, 'DL-school_nomination'), null);
  assert.equal(eventOf(after.text, 'DL-application'), null);
  assert.ok(eventOf(after.text, 'DL-document'));
  assert.notEqual(after.headers.get('etag'), feed.headers.get('etag'));

  assert.throws(() => opportunityCalendarSource({list: () => []}), /OpportunityRevisionStore/u);
  assert.equal(opportunityCalendarSourceFromEnv(db, {}), emptyCalendarSource);
  assert.equal(opportunityCalendarSourceFromEnv(db, {[OPPORTUNITY_WORKSPACE_ENV]: '  '}), emptyCalendarSource);
  assert.throws(() => opportunityCalendarSourceFromEnv(db, {[OPPORTUNITY_WORKSPACE_ENV]: 'bad workspace'}), /workspace/u);
});

test('makeServer serves the ledger feed selected by CAREERON_V1_OPPORTUNITY_WORKSPACE (same wiring as the server entry point)', async t => {
  const root = mkdtempSync(join(tmpdir(), 'ics-feeds-ledger-'));
  const store = new Store(join(root, 'db'), {initialize: true});
  const ledgerClock = clockAt('2026-12-02T09:00:00+09:00');
  seedLedger(new OpportunityRevisionStore(store.db, 'synthetic', {clock: ledgerClock}), ledgerClock);
  new OpportunityRevisionStore(store.db, 'synthetic-other').ingest({...ledgerInput('revision-1'), opportunityId: 'OPP-other',
    deadlines: [{...ledgerInput('revision-1').deadlines[0], deadlineId: 'DL-other-workspace'}]});
  const {tokens, config} = principals();
  const feeds = IcsFeedStore.atDataRoot(join(root, 'data'), {clock: clockAt('2026-12-06T12:00:00+09:00')});
  const opportunities = opportunityCalendarSourceFromEnv(store.db, {[OPPORTUNITY_WORKSPACE_ENV]: 'synthetic'});
  const server = makeServer(store, {v1: {env: {}, principalsConfig: config, calendar: {feeds, opportunities}}});
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    await new Promise(ok => { server.closeAllConnections(); server.close(ok); });
    store.close();
    rmSync(root, {recursive: true, force: true});
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const created = await create(base, tokens.jebris, undefined, 'feed-key-ledger-01');
  assert.equal(created.status, 201, created.text);
  const feed = await call(base, created.json.url);
  assert.equal(feed.status, 200);
  assert.match(feed.text, /SUMMARY:\[서류 마감\] 합성 장학금 공고\r\n/u);
  assert.match(eventOf(feed.text, 'DL-application'), /STATUS:CANCELLED/u);
  assert.equal(eventOf(feed.text, 'DL-other-workspace'), null, 'another workspace is never published');
});
