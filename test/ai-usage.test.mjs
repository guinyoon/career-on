// P4-C: AI Hub usage ledger, Seoul-day budget, alerts, wait mode and the /v1 report route.
// No network beyond a loopback test server, no keys, no AI calls: usage is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  AiUsageError, AiUsageLedger, CREDIT_FORMULA_ENV, DAILY_CREDIT_LIMIT_ENV, DEFAULT_CREDIT_FORMULA, LEDGER_FILE,
  aiUsageGate, backendUsageHook, estimateCredits, nextSeoulDayStart, parseAiUsageConfig, seoulDay,
} from '../src/ai-usage.mjs';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {AI_USAGE_SCOPE, aiUsageRoutes} from '../src/ai-usage-routes.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {SCOPES, hashToken, parsePrincipals} from '../src/api-v1/principals.mjs';

const kst = text => Date.parse(text + '+09:00');
const clockAt = text => { const c = () => c.now; c.now = kst(text); return c; };
const chat = (promptTokens, completionTokens, extra = {}) => ({caller: 'backend', model: 'flash-next', promptTokens, completionTokens, ...extra});

function tempRoot(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ai-usage-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}

test('Seoul day boundaries: 23:59 KST and 00:00 KST are different days', () => {
  assert.equal(seoulDay(kst('2026-12-02T23:59:59')), '2026-12-02');
  assert.equal(seoulDay(kst('2026-12-03T00:00:00')), '2026-12-03');
  assert.equal(seoulDay(Date.parse('2026-12-02T15:00:00Z')), '2026-12-03');
  assert.equal(nextSeoulDayStart(kst('2026-12-02T13:00')), kst('2026-12-03T00:00'));
  assert.equal(nextSeoulDayStart(kst('2026-12-03T00:00')), kst('2026-12-04T00:00'));
});

test('credit formula: reported credits win, default estimate is 1 credit per token [가정], cached is free', () => {
  assert.deepEqual(DEFAULT_CREDIT_FORMULA, {perCall: 0, promptPer1k: 1000, completionPer1k: 1000});
  assert.equal(estimateCredits({promptTokens: 1200, completionTokens: 300}), 1500);
  assert.equal(estimateCredits({promptTokens: 1200, completionTokens: 300, cached: true}), 0);
  assert.equal(estimateCredits({promptTokens: 1000, completionTokens: 1000}, {perCall: 2, promptPer1k: 0.5, completionPer1k: 1.5}), 4);
  assert.equal(estimateCredits({promptTokens: 1, completionTokens: 0}, {perCall: 0, promptPer1k: 1, completionPer1k: 1}), 1, 'rounded up');
  const ledger = new AiUsageLedger({clock: clockAt('2026-12-02T09:00')});
  assert.equal(ledger.record(chat(1000, 500)).record.credits, 1500);
  assert.equal(ledger.record(chat(1000, 500)).record.creditsSource, 'estimated');
  const reported = ledger.record(chat(1000, 500, {credits: 7})).record;
  assert.equal(reported.credits, 7);
  assert.equal(reported.creditsSource, 'reported');
  const cached = ledger.record(chat(1000, 500, {cached: true})).record;
  assert.equal(cached.credits, 0);
  assert.equal(cached.cached, true);
});

test('configuration: documented defaults, overrides, and fail-closed on defects', () => {
  assert.deepEqual(parseAiUsageConfig({}), {dailyCreditLimit: 10000, dailyTtsSeconds: 600, creditFormula: DEFAULT_CREDIT_FORMULA});
  const custom = parseAiUsageConfig({[DAILY_CREDIT_LIMIT_ENV]: '5000', [CREDIT_FORMULA_ENV]: '{"perCall":1,"promptPer1k":2,"completionPer1k":8}'});
  assert.equal(custom.dailyCreditLimit, 5000);
  assert.deepEqual(custom.creditFormula, {perCall: 1, promptPer1k: 2, completionPer1k: 8});
  for (const env of [{[DAILY_CREDIT_LIMIT_ENV]: '0'}, {[DAILY_CREDIT_LIMIT_ENV]: '-1'}, {[DAILY_CREDIT_LIMIT_ENV]: 'lots'},
    {[CREDIT_FORMULA_ENV]: 'nope'}, {[CREDIT_FORMULA_ENV]: '{"perCall":1}'}, {[CREDIT_FORMULA_ENV]: '{"perCall":-1,"promptPer1k":1,"completionPer1k":1}'},
    {[CREDIT_FORMULA_ENV]: '{"perCall":0,"promptPer1k":1,"completionPer1k":1,"extra":1}'}]) {
    assert.throws(() => parseAiUsageConfig(env), AiUsageError, JSON.stringify(env));
  }
  assert.throws(() => new AiUsageLedger({thresholds: [0.7, 0.9]}), /include 1/u);
});

test('records hold no prompt text or personal data: unknown fields and free-text models are refused', () => {
  const ledger = new AiUsageLedger({clock: clockAt('2026-12-02T09:00')});
  assert.throws(() => ledger.record({...chat(1, 1), prompt: '안녕하세요'}), /unknown usage field/u);
  assert.throws(() => ledger.record({...chat(1, 1), userId: 7}), /unknown usage field/u);
  assert.throws(() => ledger.record({...chat(1, 1), model: '내 이름은 홍길동'}), AiUsageError);
  assert.throws(() => ledger.record({...chat(1, 1), caller: 'someone'}), AiUsageError);
  assert.throws(() => ledger.record({...chat(-1, 1)}), AiUsageError);
  assert.throws(() => ledger.record({...chat(1.5, 1)}), AiUsageError);
  assert.throws(() => ledger.record({...chat(1, 1), at: kst('2026-12-02T10:00')}), /future/u);
  const {record} = ledger.record(chat(10, 5));
  assert.deepEqual(Object.keys(record).sort(), ['at', 'audioSeconds', 'cached', 'caller', 'completionTokens', 'credits', 'creditsSource', 'day', 'kind', 'model', 'promptTokens', 'type']);
  assert.equal(ledger.records.length, 1, 'refused records are not stored');
});

test('70/90/100 % alerts fire once per day each; 100 % switches to wait until the next Seoul day', () => {
  const clock = clockAt('2026-12-02T09:00');
  const ledger = new AiUsageLedger({clock, creditFormula: {perCall: 0, promptPer1k: 1000, completionPer1k: 0}});
  assert.equal(ledger.canSpend(1500), true);
  assert.deepEqual(ledger.record(chat(6999, 0)).alerts, []);
  const seventy = ledger.record(chat(1, 0));
  assert.deepEqual(seventy.alerts.map(a => [a.metric, a.threshold, a.used, a.limit, a.level]), [['credits', 0.7, 7000, 10000, 'warn']]);
  assert.equal(seventy.mode, 'ok');
  assert.deepEqual(ledger.record(chat(1000, 0)).alerts, [], 'no second 70 % alert');
  const ninety = ledger.record(chat(1000, 0));
  assert.deepEqual(ninety.alerts.map(a => a.threshold), [0.9], 'REQ-CO-009: one alert at 90 %');
  assert.equal(ledger.canSpend(500), true);
  assert.equal(ledger.canSpend(1001), false, 'would exceed the limit');
  const full = ledger.record(chat(1000, 0));
  assert.deepEqual(full.alerts.map(a => [a.threshold, a.level]), [[1, 'wait']]);
  assert.equal(full.mode, 'wait');
  assert.equal(ledger.canSpend(0), false, 'wait mode refuses even a zero estimate');
  assert.equal(ledger.canSpend(1), false);
  // A call made anyway (e.g. reported late) is still recorded; no repeated alert.
  assert.deepEqual(ledger.record(chat(50, 0)).alerts, []);
  assert.equal(ledger.alerts().length, 3);
  const summary = ledger.financeSummary();
  assert.equal(summary.mode, 'wait');
  assert.equal(summary.resumesAt, '2026-12-03T00:00:00.000+09:00');
  assert.equal(summary.credits.used, 10050);
  assert.equal(summary.credits.remaining, 0);
  assert.equal(summary.paymentAuthorized, false);

  clock.now = kst('2026-12-02T23:59:59');
  assert.equal(ledger.canSpend(1), false, 'still waiting one second before midnight KST');
  clock.now = kst('2026-12-03T00:00:00');
  assert.equal(ledger.mode(), 'ok');
  assert.equal(ledger.canSpend(1500), true, 'next Seoul day resumes');
  assert.equal(ledger.dayTotals().credits, 0);
  assert.equal(ledger.alerts().length, 0);
});

test('TTS is budgeted in seconds (600 s/day) separately from chat credits', () => {
  const clock = clockAt('2026-12-02T09:00');
  const ledger = new AiUsageLedger({clock});
  const first = ledger.record({caller: 'jebris', kind: 'tts', model: 'supertonic', audioSeconds: 420});
  assert.equal(first.record.credits, 0);
  assert.equal(first.record.creditsSource, 'none');
  assert.deepEqual(first.alerts.map(a => [a.metric, a.threshold]), [['ttsSeconds', 0.7]]);
  assert.equal(ledger.canSpend({ttsSeconds: 200}), false);
  assert.equal(ledger.canSpend({ttsSeconds: 100}), true);
  const full = ledger.record({caller: 'jebris', kind: 'tts', model: 'supertonic', audioSeconds: 180});
  assert.deepEqual(full.alerts.map(a => [a.metric, a.threshold]), [['ttsSeconds', 0.9], ['ttsSeconds', 1]]);
  assert.equal(ledger.mode(), 'wait');
  assert.equal(ledger.financeSummary().ttsSeconds.used, 600);
});

test('REQ-CO-009: daily totals equal the sum of recorded calls, per caller', () => {
  const clock = clockAt('2026-12-02T08:00');
  const ledger = new AiUsageLedger({clock});
  const calls = [chat(100, 20), {...chat(300, 40), caller: 'jebris'}, chat(5, 5, {credits: 3}), {...chat(80, 10), caller: 'jebris', cached: true}];
  let expected = 0;
  for (const c of calls) expected += ledger.record(c).record.credits;
  clock.now = kst('2026-12-02T20:00');
  const totals = ledger.dayTotals();
  assert.equal(totals.calls, 4);
  assert.equal(totals.credits, expected);
  assert.equal(totals.byCaller.backend.credits + totals.byCaller.jebris.credits, expected);
  assert.equal(totals.cachedCalls, 1);
  assert.equal(totals.promptTokens, 485);
});

test('file ledger: append-only JSONL, survives restart, skips a torn line, compacts atomically and stays bounded', t => {
  const root = tempRoot(t);
  const clock = clockAt('2026-12-02T09:00');
  const first = AiUsageLedger.atDataRoot(root, {env: {}, clock});
  first.record(chat(100, 0));
  first.record(chat(200, 0));
  const file = join(root, LEDGER_FILE);
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  for (const line of lines) assert.doesNotMatch(line, /prompt"|messages|content/u);

  const reopened = AiUsageLedger.atDataRoot(root, {env: {}, clock});
  assert.equal(reopened.dayTotals().credits, 300);
  assert.equal(reopened.skippedLines, 0);

  appendFileSync(file, '{"type":"usage","at":12'); // torn write
  const recovered = AiUsageLedger.atDataRoot(root, {env: {}, clock});
  assert.equal(recovered.skippedLines, 1);
  assert.equal(recovered.dayTotals().credits, 300);
  assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 2, 'compaction rewrote only valid lines');

  const bounded = new AiUsageLedger({file: join(root, 'bounded.jsonl'), clock, maxRecords: 10});
  for (let i = 0; i < 25; i++) bounded.record(chat(1, 0));
  assert.ok(bounded.records.length <= 10);
  assert.ok(readFileSync(join(root, 'bounded.jsonl'), 'utf8').trim().split('\n').length <= 10);

  writeFileSync(join(root, 'old.jsonl'), JSON.stringify({type: 'usage', at: kst('2026-10-01T09:00'), day: '2026-10-01', caller: 'backend', kind: 'chat', model: 'flash-next', promptTokens: 1, completionTokens: 0, credits: 1, creditsSource: 'estimated', audioSeconds: 0, cached: false}) + '\n');
  const retained = new AiUsageLedger({file: join(root, 'old.jsonl'), clock});
  assert.equal(retained.records.length, 0, 'records past retention are dropped on load');
});

test('backend onUsage hook (P4-A adapter) records as backend and never throws into the call path', () => {
  const ledger = new AiUsageLedger({clock: clockAt('2026-12-02T09:00')});
  const onUsage = backendUsageHook(ledger);
  const result = onUsage({model: 'flash-next', promptTokens: 400, completionTokens: 100, cached: false});
  assert.equal(result.record.caller, 'backend');
  assert.equal(result.record.credits, 500);
  assert.equal(onUsage({model: 'flash-next', promptTokens: 1, completionTokens: 1, credits: 9, cached: false}).record.credits, 9);
  assert.equal(onUsage({model: 'bad model with spaces', promptTokens: 1}), null);
  assert.equal(onUsage(undefined), null);
  assert.equal(onUsage.rejected, 2);
  assert.equal(ledger.dayTotals().calls, 2);
});

// --- /v1 route factory -------------------------------------------------------------------------------

const newToken = () => randomBytes(32).toString('base64url');

// The real /v1 assembly: createV1Api mounts /v1/ai-usage itself (defaultRoutes) when given `aiUsage`.
async function v1(t, {principals, ledger = null}) {
  const api = createV1Api({env: {}, principalsConfig: JSON.stringify(principals), aiUsage: ledger});
  const server = createServer((req, res) => api.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

async function post(root, token, body, key) {
  const response = await fetch(root + '/v1/ai-usage', {method: 'POST', headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(key ? {'Idempotency-Key': key} : {}),
  }, body: JSON.stringify(body)});
  return {status: response.status, json: await response.json(), replayed: response.headers.get('idempotent-replayed')};
}

test('ai-usage:report is a known /v1 scope; unknown scopes and extension holders are still refused', async t => {
  assert.equal(AI_USAGE_SCOPE, 'ai-usage:report');
  assert.ok(SCOPES.includes(AI_USAGE_SCOPE));
  const digest = hashToken(newToken());
  assert.equal(parsePrincipals(JSON.stringify([{id: 'jebris', scopes: [AI_USAGE_SCOPE], tokenSha256: digest}])).state, 'ok');
  assert.equal(parsePrincipals(JSON.stringify([{id: 'jebris', scopes: ['ai-usage:write'], tokenSha256: digest}])).state, 'misconfigured');
  assert.equal(parsePrincipals(JSON.stringify([{id: 'jebris', scopes: ['ai-usage:*'], tokenSha256: digest}])).state, 'misconfigured');

  // A principal without the scope is refused before the handler; nothing is recorded.
  const token = newToken();
  const ledger = new AiUsageLedger({clock: clockAt('2026-12-02T09:00')});
  const root = await v1(t, {ledger, principals: [{id: 'jebris', scopes: ['opportunity:read'], tokenSha256: hashToken(token)}]});
  const result = await post(root, token, {schemaVersion: 1, records: [{occurredAt: '2026-12-02T08:59:00+09:00', kind: 'chat', model: 'flash-next', promptTokens: 1, completionTokens: 1, cached: false}]}, 'usage-key-0001');
  assert.equal(result.status, 403);
  assert.equal(result.json.error.code, 'scope_required');
  assert.equal(ledger.records.length, 0);
  assert.throws(() => aiUsageRoutes({ledger: {}}), /AiUsageLedger/u);
});

test('without a ledger the real assembly answers 503 for /v1/ai-usage (fail closed)', async t => {
  const token = newToken();
  const root = await v1(t, {principals: [{id: 'jebris', scopes: [AI_USAGE_SCOPE], tokenSha256: hashToken(token)}]});
  const result = await post(root, token, {schemaVersion: 1, records: [{occurredAt: '2026-12-02T08:59:00+09:00', kind: 'chat', model: 'flash-next', promptTokens: 1, completionTokens: 1, cached: false}]}, 'usage-key-0001');
  assert.equal(result.status, 503);
  assert.equal(result.json.error.code, 'unavailable');
  const summary = await fetch(root + '/v1/ai-usage', {headers: {Authorization: 'Bearer ' + token}});
  assert.equal(summary.status, 503);
});

test('POST /v1/ai-usage records Jebris batches once, validates the whole batch, refuses other principals', async t => {
  const scope = AI_USAGE_SCOPE;
  const jebris = newToken(), discord = newToken();
  const clock = clockAt('2026-12-02T09:00');
  const ledger = new AiUsageLedger({clock});
  const root = await v1(t, {ledger, principals: [
    {id: 'jebris', scopes: [scope], tokenSha256: hashToken(jebris)},
    {id: 'discord', scopes: [scope], tokenSha256: hashToken(discord)},
  ]});
  const batch = {schemaVersion: 1, records: [
    {occurredAt: '2026-12-02T08:30:00+09:00', kind: 'chat', model: 'flash-next', promptTokens: 6000, completionTokens: 1000, cached: false},
    {occurredAt: '2026-12-01T23:50:00+09:00', kind: 'chat', model: 'flash-next', promptTokens: 10, completionTokens: 0, credits: 4, cached: false},
    {occurredAt: '2026-12-02T08:40:00+09:00', kind: 'tts', model: 'supertonic', audioSeconds: 30, cached: false},
  ]};
  const first = await post(root, jebris, batch, 'usage-key-0001');
  assert.equal(first.status, 202, JSON.stringify(first.json));
  assert.equal(first.json.accepted, 3);
  assert.equal(first.json.day, '2026-12-02');
  assert.equal(first.json.credits.used, 7000, 'yesterday\'s buffered call lands on its own Seoul day');
  assert.equal(first.json.ttsSeconds.used, 30);
  assert.deepEqual(first.json.alerts.map(a => a.threshold), [0.7]);
  assert.equal(ledger.dayTotals('2026-12-01').credits, 4);
  assert.ok(ledger.records.filter(r => r.type === 'usage').every(r => r.caller === 'jebris'));

  const again = await post(root, jebris, batch, 'usage-key-0001');
  assert.equal(again.status, 202);
  assert.equal(again.replayed, 'true');
  assert.equal(ledger.records.filter(r => r.type === 'usage').length, 3, 'replay does not double count');

  const before = ledger.records.length;
  const badBatch = {schemaVersion: 1, records: [batch.records[0], {...batch.records[0], promptTokens: -5}]};
  const bad = await post(root, jebris, badBatch, 'usage-key-0002');
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.details.field, 'records[1].promptTokens');
  assert.equal(ledger.records.length, before, 'a rejected batch stores nothing');

  const prompt = await post(root, jebris, {schemaVersion: 1, records: [{...batch.records[0], prompt: 'hello'}]}, 'usage-key-0003');
  assert.equal(prompt.status, 400);
  assert.equal(prompt.json.error.code, 'unknown_field');
  const personal = await post(root, jebris, {schemaVersion: 1, records: [{...batch.records[0], email: 'x@example.com'}]}, 'usage-key-0004');
  assert.equal(personal.status, 422);
  assert.equal(personal.json.error.code, 'personal_data_forbidden');
  const future = await post(root, jebris, {schemaVersion: 1, records: [{...batch.records[0], occurredAt: '2026-12-02T12:00:00+09:00'}]}, 'usage-key-0005');
  assert.equal(future.status, 400);
  const empty = await post(root, jebris, {schemaVersion: 1, records: []}, 'usage-key-0006');
  assert.equal(empty.status, 400);

  const other = await post(root, discord, batch, 'usage-key-0007');
  assert.equal(other.status, 403);
  assert.equal(other.json.error.code, 'forbidden');

  const summary = await fetch(root + '/v1/ai-usage', {headers: {Authorization: 'Bearer ' + jebris}});
  assert.equal(summary.status, 200);
  const body = await summary.json();
  assert.equal(body.mode, 'ok');
  assert.equal(body.credits.limit, 10000);
});

// --- real server assembly (makeServer): /v1 route, finance report summary, adapter gate -----------------

// One cleanup hook, in order: close the server, then the database, then remove the files (Windows locks).
async function enterprise(t, {aiUsage, principals}) {
  const root = mkdtempSync(join(tmpdir(), 'ai-usage-server-'));
  const store = new Store(join(root, 'db'), {initialize: true});
  const reader = store.provision({id: 'finance-reader', workspace: 'A', scopes: ['finance:read']});
  const server = makeServer(store, {aiUsage, v1: {env: {}, principalsConfig: JSON.stringify(principals)}});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
    store.close();
    rmSync(root, {recursive: true, force: true});
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const finance = async () => {
    const response = await fetch(base + '/api/finance/report', {headers: {Authorization: 'Bearer ' + reader}});
    assert.equal(response.status, 200);
    return (await response.json()).aiUsage;
  };
  return {server, base, finance, store};
}

test('makeServer wires one ledger into /v1/ai-usage, the finance report and the adapter gate', async t => {
  const clock = clockAt('2026-12-02T09:00');
  const jebris = newToken();
  const dir = tempRoot(t);
  const ledger = new AiUsageLedger({file: join(dir, LEDGER_FILE), clock, dailyCreditLimit: 1000});
  const {server, base, finance} = await enterprise(t, {aiUsage: ledger, principals: [{id: 'jebris', scopes: [AI_USAGE_SCOPE], tokenSha256: hashToken(jebris)}]});

  assert.deepEqual(await finance(), {schemaVersion: 1, day: '2026-12-02', creditsUsed: 0, creditLimit: 1000, ttsSecondsUsed: 0, ttsSecondsLimit: 600,
    alertThreshold: null, alertLevel: 'none', blocked: false, resumesAt: null, creditsEstimated: true});
  assert.equal(server.aiUsage.configured, true);
  assert.equal(server.aiUsage.canSpend(500), true);

  const reported = await post(base, jebris, {schemaVersion: 1, records: [
    {occurredAt: '2026-12-02T08:00:00+09:00', kind: 'chat', model: 'flash-next', promptTokens: 0, completionTokens: 0, credits: 700, cached: false},
  ]}, 'usage-key-1001');
  assert.equal(reported.status, 202, JSON.stringify(reported.json));
  const warn = await finance();
  assert.equal(warn.creditsUsed, 700);
  assert.equal(warn.alertThreshold, 0.7);
  assert.equal(warn.alertLevel, 'warn');
  assert.equal(warn.blocked, false);
  assert.equal(server.aiUsage.canSpend(300), true);
  assert.equal(server.aiUsage.canSpend(301), false, 'a call that would cross the limit is refused before it is made');
  assert.equal(server.aiUsage.canSpend(-1), false);
  assert.equal(server.aiUsage.canSpend('lots'), false);

  // The backend adapter reports through the same ledger; caller is fixed to backend.
  const result = server.aiUsage.onUsage({model: 'flash-next', promptTokens: 200, completionTokens: 100, cached: false});
  assert.equal(result.record.caller, 'backend');
  const wait = await finance();
  assert.equal(wait.creditsUsed, 1000);
  assert.equal(wait.alertThreshold, 1);
  assert.equal(wait.alertLevel, 'wait');
  assert.equal(wait.blocked, true);
  assert.equal(wait.resumesAt, '2026-12-03T00:00:00.000+09:00');
  assert.equal(server.aiUsage.canSpend(0), false, 'blocked until Seoul midnight');
  clock.now = kst('2026-12-03T00:00');
  assert.equal(server.aiUsage.canSpend(1), true, 'a new Seoul day resumes');
  clock.now = kst('2026-12-02T23:59');
  // Extra fields from a provider payload (e.g. prompt text) are dropped by the hook, never stored.
  const extra = server.aiUsage.onUsage({model: 'flash-next', promptTokens: 1, prompt: 'secret question'});
  assert.equal(Object.hasOwn(extra.record, 'prompt'), false);

  const stored = readFileSync(join(dir, LEDGER_FILE), 'utf8');
  assert.doesNotMatch(stored, /secret question|prompt"/u);
  assert.equal(JSON.stringify(await finance()).includes('flash-next'), false, 'the finance summary carries no model ids or prompts');
});

test('makeServer without a ledger keeps AI usage fail closed', async t => {
  const jebris = newToken();
  const {server, base, finance, store} = await enterprise(t, {aiUsage: null, principals: [{id: 'jebris', scopes: [AI_USAGE_SCOPE], tokenSha256: hashToken(jebris)}]});
  assert.equal(await finance(), null);
  assert.equal(server.aiUsage.configured, false);
  assert.equal(server.aiUsage.canSpend(0), false);
  assert.equal(server.aiUsage.onUsage({model: 'flash-next', promptTokens: 1}), null);
  const response = await fetch(base + '/v1/ai-usage', {headers: {Authorization: 'Bearer ' + jebris}});
  assert.equal(response.status, 503);
  assert.throws(() => aiUsageGate({}), AiUsageError);
  assert.throws(() => makeServer(store, {aiUsage: {canSpend: () => true}}), TypeError);
});
