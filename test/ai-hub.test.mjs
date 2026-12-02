import assert from 'node:assert/strict';
import test from 'node:test';
import {createAiHubAdapter} from '../src/ai-hub.mjs';
import {RULE_ONLY_WORK, RULE_UNDECIDED, routeAiDecision} from '../src/model-routing.mjs';

const env = {AIHUB_BASE_URL: 'https://stub.invalid/v1', AIHUB_API_KEY: 'synthetic-key'};
const request = {messages: [{role: 'user', content: 'Synthetic opportunity'}], maxTokens: 60};
const success = content => Response.json({choices: [{message: {content}}], usage: {prompt_tokens: 5, completion_tokens: 2}});
// An always-open budget gate (P4-C shape) that logs usage; budget behaviour itself is tested in ai-hub-budget.test.mjs.
const gate = (log = []) => ({configured: true, canSpend: () => true, onUsage: u => { log.push(u); }});

test('rule-only work and completed rules never prepare requests or call a model', async () => {
  const unexpected = () => assert.fail('model path reached');
  const options = {rule: () => RULE_UNDECIDED, buildRequest: unexpected, validate: unexpected,
    aiHub: {complete: unexpected}, local: {complete: unexpected}, evaluationApproved: true};
  for (const kind of RULE_ONLY_WORK) {
    const result = await routeAiDecision({...options, kind});
    assert.equal(result.status, 'needs_review', kind);
    assert.equal(result.modelCalls, 0, kind);
  }
  const resolved = await routeAiDecision({...options, kind: 'opportunity_extraction', rule: () => false});
  assert.equal(resolved.by, 'rule');
  assert.equal(resolved.value, false);
});

test('evaluation gate prevents AI Hub calls and permits only injected local fallback', async () => {
  const options = {kind: 'opportunity_extraction', buildRequest: () => request, validate: text => text,
    aiHub: {complete: () => assert.fail('unapproved AI Hub call')}};
  assert.equal((await routeAiDecision(options)).status, 'needs_review');
  const fallback = await routeAiDecision({...options, local: {complete: async () => ({ok: true, content: 'verified'})}});
  assert.equal(fallback.by, 'local_model');
  assert.equal(fallback.modelCalls, 1);
});

test('preflight blocks unconfigured clients, personal data, secrets and oversized prompts', async () => {
  const fetch = async () => assert.fail('blocked request reached transport');
  assert.equal((await createAiHubAdapter({env: {}, fetch}).complete(request)).reason, 'unconfigured');
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch, limits: {inputTokenCap: 20}});
  for (const [content, reason] of [
    ['test@example.invalid', 'personal_data'],
    [env.AIHUB_API_KEY, 'secret_in_prompt'],
    ['synthetic '.repeat(40), 'input_token_cap'],
  ]) {
    assert.equal((await adapter.complete({...request, messages: [{role: 'user', content}]})).reason, reason);
  }
  assert.equal(JSON.stringify(adapter).includes(env.AIHUB_API_KEY), false);
});

test('cache retains accepted results only and separates source revisions', async () => {
  let calls = 0;
  const usage = [];
  const adapter = createAiHubAdapter({env, usageGate: gate(usage),
    fetch: async () => success(++calls === 1 ? 'unsupported' : 'valid')});
  const args = {...request, cacheKey: {sourceRevision: 'rev1'}, accept: text => text === 'valid'};
  assert.equal((await adapter.complete(args)).content, 'unsupported');
  assert.equal((await adapter.complete(args)).cached, false);
  assert.equal((await adapter.complete(args)).cached, true);
  assert.equal((await adapter.complete({...args, cacheKey: {sourceRevision: 'rev2'}})).cached, false);
  assert.equal(calls, 3);
  assert.deepEqual(usage.map(item => item.cached), [false, false, true, false]);
  assert.equal(usage[2].promptTokens, 0);
});

test('transient failures retry up to the configured limit and timeout cancels transport', async () => {
  const delays = [];
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () => new Response('', {status: 503}),
    sleep: async delay => delays.push(delay), random: () => 0, limits: {maxRetries: 2}});
  assert.equal((await adapter.complete(request)).attempts, 3);
  assert.equal(delays.length, 2);
  assert.ok(delays[1] > delays[0]);
  const timeout = createAiHubAdapter({env, usageGate: gate(), limits: {maxRetries: 0, timeoutMs: 5},
    fetch: (_, {signal}) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true}))});
  assert.equal((await timeout.complete(request)).reason, 'timeout');
});

test('quota wait permits only one concurrent recovery probe', async () => {
  let now = 1000;
  let calls = 0;
  let release;
  const probe = new Promise(resolve => { release = resolve; });
  const adapter = createAiHubAdapter({env, usageGate: gate(), clock: () => now, fetch: async () => {
    calls++;
    if (calls === 1) return new Response('', {status: 429, headers: {'retry-after': '2'}});
    return probe;
  }, limits: {circuitOpenMs: 1000}});
  assert.equal((await adapter.complete(request)).reason, 'quota_exhausted');
  assert.equal((await adapter.complete(request)).reason, 'circuit_open');
  now += 2000;
  const first = adapter.complete(request);
  const parallel = adapter.complete({...request, cacheKey: {sourceRevision: 'other'}});
  release(success('recovered'));
  assert.equal((await first).ok, true);
  const second = await parallel;
  assert.equal(second.ok, false);
  assert.equal(calls, 2);
  assert.equal(adapter.status().circuit, 'closed');
});

test('a late success cannot clear a quota lock opened by another request', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () =>
    ++calls === 1 ? pending : new Response('', {status: 429})});
  const slow = adapter.complete(request);
  const quota = await adapter.complete(request);
  assert.equal(quota.reason, 'quota_exhausted');
  release(success('old response'));
  assert.equal((await slow).ok, true);
  assert.equal(adapter.status().circuit, 'open');
  assert.equal((await adapter.complete({...request, cacheKey: {sourceRevision: 'after'}})).reason, 'circuit_open');
  assert.equal(calls, 2);
});

test('retry backoff rechecks quota before sending the next request', async () => {
  let releaseSleep;
  let signalSleeping;
  const sleeping = new Promise(resolve => { signalSleeping = resolve; });
  const wait = new Promise(resolve => { releaseSleep = resolve; });
  let calls = 0;
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () => new Response('', {status: ++calls === 1 ? 503 : 429}),
    sleep: async () => { signalSleeping(); await wait; }});
  const retry = adapter.complete(request);
  await sleeping;
  assert.equal((await adapter.complete(request)).reason, 'quota_exhausted');
  releaseSleep();
  assert.equal((await retry).reason, 'circuit_open');
  assert.equal(calls, 2);
});
