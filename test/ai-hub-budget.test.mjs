// P4-A x P4-C: the AI Hub adapter spends only through the usage gate, and D23 retry/circuit values.
// Fake fetch only; no network, no real key.
import assert from 'node:assert/strict';
import test from 'node:test';
import {AIHUB_LIMITS, createAiHubAdapter} from '../src/ai-hub.mjs';
import {AiUsageLedger, aiUsageGate} from '../src/ai-usage.mjs';
import {NEEDS_REVIEW_LABEL, routeAiDecision} from '../src/model-routing.mjs';

const KEY = 'synthetic-budget-key-123';
const env = {AIHUB_API_KEY: KEY, AIHUB_BASE_URL: 'https://stub.invalid/v1'};
const PROMPT = 'Synthetic posting paragraph';
const request = {messages: [{role: 'user', content: PROMPT}], maxTokens: 100};
const ESTIMATE = AIHUB_LIMITS.inputTokenCap + 100; // default formula [가정]: 1 credit per token
const ok = (content, usage = {prompt_tokens: 30, completion_tokens: 10}) => Response.json({choices: [{message: {content}}], usage});
const clock = () => Date.parse('2026-12-02T03:00:00Z');
const ledgerGate = (options = {}) => {
  const ledger = new AiUsageLedger({clock, ...options});
  return {ledger, gate: aiUsageGate(ledger)};
};
// A gate double that records every canSpend estimate and usage payload.
function spyGate({allow = () => true} = {}) {
  const spy = {estimates: [], usage: []};
  spy.gate = {configured: true, canSpend: e => { spy.estimates.push(e); return allow(spy.estimates.length); }, onUsage: u => { spy.usage.push(u); }};
  return spy;
}
const extraction = {kind: 'opportunity_extraction', input: 'p', buildRequest: () => request,
  validate: content => (content === 'valid' ? {fact: 'valid'} : null), evaluationApproved: true};

test('no gate or an unconfigured gate refuses before transport (fail closed) and routes to 판단 보류', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return ok('valid'); };
  for (const usageGate of [undefined, null, aiUsageGate(null), {configured: true, canSpend: () => true}, {canSpend: () => true, onUsage: () => {}}]) {
    const adapter = createAiHubAdapter({env, fetch, usageGate});
    const r = await adapter.complete(request);
    assert.deepEqual([r.ok, r.reason, r.attempts], [false, 'budget_unconfigured', 0]);
    assert.equal(adapter.available(), false);
    assert.equal(adapter.status().budgetGate, false);
  }
  const held = await routeAiDecision({...extraction, aiHub: createAiHubAdapter({env, fetch})});
  assert.deepEqual([held.status, held.label, held.value, held.modelCalls], ['needs_review', NEEDS_REVIEW_LABEL, null, 0]);
  assert.deepEqual(held.reasons, ['ai_hub_budget_unconfigured', 'local_model_unconfigured']);
  assert.equal(calls, 0);
});

test('canSpend is asked with the input-cap estimate before the call; usage is recorded after it', async () => {
  const spy = spyGate();
  const adapter = createAiHubAdapter({env, usageGate: spy.gate, fetch: async () => ok('valid', {prompt_tokens: 30, completion_tokens: 10, credits: 7.2})});
  const r = await adapter.complete(request);
  assert.equal(r.ok, true);
  assert.deepEqual(spy.estimates, [ESTIMATE]);
  // Numbers and enums only: the prompt and the answer never reach the accounting hook.
  assert.deepEqual(spy.usage, [{model: 'flash-next', kind: 'chat', promptTokens: 30, completionTokens: 10, cached: false, credits: 8}]);
  assert.equal(JSON.stringify(spy.usage).includes(PROMPT), false);
  assert.equal(JSON.stringify(spy.usage).includes('valid'), false);
});

test('real ledger: spend is recorded, and a call that would cross the daily limit is not sent', async () => {
  const {ledger, gate} = ledgerGate({dailyCreditLimit: ESTIMATE + 30});
  let calls = 0;
  const adapter = createAiHubAdapter({env, usageGate: gate, fetch: async () => { calls++; return ok('valid'); }});
  assert.equal((await adapter.complete({...request, cacheKey: {n: 1}})).ok, true);
  assert.equal(ledger.dayTotals().credits, 40);
  assert.equal(ledger.dayTotals().byCaller.backend.calls, 1);
  const refused = await adapter.complete({...request, cacheKey: {n: 2}});
  assert.deepEqual([refused.ok, refused.reason, refused.attempts, refused.creditEstimate], [false, 'budget_exhausted', 0, ESTIMATE]);
  assert.equal(calls, 1);
  assert.equal(adapter.status().circuit, 'closed', 'a budget refusal is not a provider failure');

  // Routing: budget refusal falls through to the injected on-device model, else 판단 보류.
  const local = await routeAiDecision({...extraction, aiHub: adapter, buildRequest: () => ({...request, cacheKey: {n: 3}}),
    local: {complete: async () => ({ok: true, content: 'valid'})}});
  assert.deepEqual([local.by, local.reasons], ['local_model', ['ai_hub_budget_exhausted']]);
  const held = await routeAiDecision({...extraction, aiHub: adapter, buildRequest: () => ({...request, cacheKey: {n: 4}})});
  assert.deepEqual([held.status, held.reasons, held.modelCalls], ['needs_review', ['ai_hub_budget_exhausted', 'local_model_unconfigured'], 0]);
  assert.equal(calls, 1);
});

test('cache hits skip canSpend, are recorded as cached with 0 credits, and work in budget wait mode', async () => {
  const {ledger, gate} = ledgerGate({dailyCreditLimit: ESTIMATE});
  let calls = 0;
  const canSpendCalls = [];
  const usageGate = {...gate, canSpend: e => { canSpendCalls.push(e); return gate.canSpend(e); }};
  const adapter = createAiHubAdapter({env, usageGate, fetch: async () => { calls++; return ok('valid', {prompt_tokens: ESTIMATE, completion_tokens: 0}); }});
  assert.equal((await adapter.complete(request)).cached, false);
  assert.equal(ledger.mode(), 'wait');
  const hit = await adapter.complete(request);
  assert.deepEqual([hit.ok, hit.cached, hit.attempts], [true, true, 0]);
  assert.equal(calls, 1);
  assert.equal(canSpendCalls.length, 1, 'only the uncached call asked the budget');
  const totals = ledger.dayTotals();
  assert.deepEqual([totals.calls, totals.cachedCalls, totals.credits], [2, 1, ESTIMATE]);
  assert.equal((await adapter.complete({...request, cacheKey: {n: 'new'}})).reason, 'budget_exhausted');
});

test('every retry asks the budget again; a refusal stops the retry without another request', async () => {
  let calls = 0;
  const spy = spyGate({allow: n => n === 1});
  const adapter = createAiHubAdapter({env, usageGate: spy.gate, sleep: async () => {}, fetch: async () => { calls++; return new Response('', {status: 503}); }});
  const r = await adapter.complete(request);
  assert.deepEqual([r.ok, r.reason, r.attempts], [false, 'budget_exhausted', 1]);
  assert.equal(calls, 1);
  assert.deepEqual(spy.estimates, [ESTIMATE, ESTIMATE]);
  assert.deepEqual(spy.usage, [], '5xx is not recorded as billable');
});

test('billable failures are recorded (unusable 2xx, timeout); rejected and failed requests are not', async () => {
  const cases = [
    {name: 'unusable 2xx with usage', fetch: async () => Response.json({choices: [], usage: {prompt_tokens: 12, completion_tokens: 3}}),
      reason: 'invalid_response', usage: [{promptTokens: 12, completionTokens: 3}]},
    {name: 'unusable 2xx without usage', fetch: async () => new Response('not json', {status: 200}),
      reason: 'invalid_response', usage: 'estimate'},
    {name: 'timeout', limits: {timeoutMs: 5},
      fetch: (_, {signal}) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true})),
      reason: 'timeout', usage: 'estimate'},
    {name: '400', fetch: async () => new Response('{}', {status: 400}), reason: 'request_rejected', usage: []},
    {name: '401', fetch: async () => new Response('{}', {status: 401}), reason: 'auth_rejected', usage: []},
    {name: '429', fetch: async () => new Response('{}', {status: 429}), reason: 'quota_exhausted', usage: []},
    {name: 'network', fetch: async () => { throw new Error('offline'); }, reason: 'network_error', usage: []},
  ];
  for (const c of cases) {
    const spy = spyGate();
    const adapter = createAiHubAdapter({env, usageGate: spy.gate, fetch: c.fetch, sleep: async () => {}, limits: {maxRetries: 0, ...c.limits}});
    const r = await adapter.complete(request);
    assert.equal(r.reason, c.reason, c.name);
    const tokens = spy.usage.map(u => ({promptTokens: u.promptTokens, completionTokens: u.completionTokens}));
    if (c.usage === 'estimate') {
      assert.equal(tokens.length, 1, c.name);
      assert.ok(tokens[0].promptTokens > 0 && tokens[0].completionTokens === 100, c.name);
    } else assert.deepEqual(tokens, c.usage, c.name);
    assert.ok(spy.usage.every(u => u.cached === false && u.kind === 'chat'), c.name);
  }
});

test('gate errors: a throwing canSpend refuses, a throwing onUsage never breaks the call', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return ok('valid'); };
  const throwsSpend = createAiHubAdapter({env, fetch, usageGate: {configured: true, canSpend: () => { throw new Error('x'); }, onUsage: () => {}}});
  assert.equal((await throwsSpend.complete(request)).reason, 'budget_exhausted');
  assert.equal(calls, 0);
  const throwsUsage = createAiHubAdapter({env, fetch, usageGate: {configured: true, canSpend: () => true, onUsage: () => { throw new Error('x'); }}});
  assert.equal((await throwsUsage.complete(request)).ok, true);
  assert.equal(calls, 1);
  // A truthy non-boolean is not permission.
  const truthy = createAiHubAdapter({env, fetch, usageGate: {configured: true, canSpend: () => 1, onUsage: () => {}}});
  assert.equal((await truthy.complete(request)).reason, 'budget_exhausted');
  assert.equal(calls, 1);
});

test('D23: at most 2 retries per call; 5 consecutive failed attempts open the circuit for 10 minutes', async () => {
  assert.equal(AIHUB_LIMITS.maxRetries, 2);
  assert.equal(AIHUB_LIMITS.circuitFailureThreshold, 5);
  assert.equal(AIHUB_LIMITS.circuitOpenMs, 10 * 60 * 1000);
  let now = 0;
  let calls = 0;
  let healthy = false;
  const spy = spyGate();
  const adapter = createAiHubAdapter({env, usageGate: spy.gate, clock: () => now, sleep: async () => {},
    fetch: async () => { calls++; return healthy ? ok('back') : new Response('', {status: 503}); }});
  const first = await adapter.complete({...request, cacheKey: {n: 1}});
  assert.deepEqual([first.reason, first.attempts], ['server_error', 3]); // 1 attempt + 2 retries
  assert.equal(adapter.status().circuit, 'closed');
  const second = await adapter.complete({...request, cacheKey: {n: 2}});
  assert.deepEqual([second.reason, second.attempts, second.circuit], ['server_error', 2, 'open']); // failures 4 and 5
  assert.equal(calls, 5);
  assert.equal((await adapter.complete({...request, cacheKey: {n: 3}})).reason, 'circuit_open');
  now += 10 * 60 * 1000 - 1;
  assert.equal((await adapter.complete({...request, cacheKey: {n: 3}})).reason, 'circuit_open');
  assert.equal(calls, 5);
  now += 1;
  healthy = true;
  assert.equal((await adapter.complete({...request, cacheKey: {n: 3}})).ok, true);
  assert.equal(adapter.status().circuit, 'closed');
  assert.equal(calls, 6);
});
