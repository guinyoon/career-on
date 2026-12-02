// P4-A acceptance 1, 2, 5: circuit breaker values, 4xx handling, key hygiene, fallback and the outgoing guard.
import assert from 'node:assert/strict';
import test from 'node:test';
import {AIHUB_DEFAULT_BASE_URL, AIHUB_LIMITS, createAiHubAdapter, resolveAiHubConfig} from '../src/ai-hub.mjs';
import {redactPersonalData, scanOutgoingText} from '../src/ai-hub-guard.mjs';
import {NEEDS_REVIEW_LABEL, routeAiDecision} from '../src/model-routing.mjs';
import {PROVIDERS} from '../src/providers.mjs';

const KEY = 'synthetic-secret-key-123';
const env = {AIHUB_API_KEY: KEY, AIHUB_BASE_URL: 'https://stub.invalid/v1'};
const request = {messages: [{role: 'user', content: 'Synthetic paragraph'}], maxTokens: 20};
const ok = content => Response.json({choices: [{message: {content}}], usage: {prompt_tokens: 3, completion_tokens: 1}});
// An always-open budget gate (P4-C shape) that logs usage; budget behaviour itself is tested in ai-hub-budget.test.mjs.
const gate = (log = []) => ({configured: true, canSpend: () => true, onUsage: u => { log.push(u); }});

test('D13 defaults and configuration: https only, default base URL, key never exposed', () => {
  assert.equal(AIHUB_LIMITS.inputTokenCap, 2000);
  assert.equal(AIHUB_LIMITS.circuitFailureThreshold, 5);
  assert.equal(AIHUB_LIMITS.circuitOpenMs, 600000);
  assert.equal(resolveAiHubConfig({AIHUB_API_KEY: KEY}).baseUrl, AIHUB_DEFAULT_BASE_URL);
  assert.equal(AIHUB_DEFAULT_BASE_URL, 'https://jeb.https.gsmsv.site/v1');
  assert.equal(resolveAiHubConfig({AIHUB_API_KEY: KEY, AIHUB_BASE_URL: 'http://jeb.https.gsmsv.site/v1'}).reason, 'base_url_not_https');
  assert.equal(resolveAiHubConfig({AIHUB_API_KEY: KEY, AIHUB_BASE_URL: 'http://127.0.0.1:9/v1'}).reason, 'base_url_not_https');
  assert.equal(resolveAiHubConfig({AIHUB_API_KEY: KEY, AIHUB_BASE_URL: 'https://u:p@host.invalid/v1'}).reason, 'invalid_base_url');
  assert.equal(resolveAiHubConfig({}).reason, 'unconfigured');
  const config = resolveAiHubConfig(env);
  assert.equal(JSON.stringify(config).includes(KEY), false);
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () => ok('x')});
  assert.equal(JSON.stringify(adapter.status()).includes(KEY), false);
  assert.equal(Object.values(adapter).some(v => typeof v === 'string' && v.includes(KEY)), false);
});

test('request shape: bearer header only on the configured endpoint, thinking off, bounded output, no redirects', async () => {
  const seen = [];
  const usage = [];
  const adapter = createAiHubAdapter({env, usageGate: gate(usage), fetch: async (url, init) => { seen.push({url, init}); return ok('fine'); }});
  const r = await adapter.complete(request);
  assert.equal(r.ok, true);
  assert.equal(seen[0].url, 'https://stub.invalid/v1/chat/completions');
  assert.equal(seen[0].init.headers.authorization, 'Bearer ' + KEY);
  assert.equal(seen[0].init.redirect, 'error');
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body.model, 'flash-next');
  assert.equal(body.max_tokens, 20);
  assert.deepEqual(body.chat_template_kwargs, {enable_thinking: false});
  assert.equal(seen[0].init.body.includes(KEY), false);
  assert.deepEqual(usage, [{model: 'flash-next', kind: 'chat', promptTokens: 3, completionTokens: 1, cached: false}]);
  assert.equal(JSON.stringify(r).includes(KEY), false);
});

test('a response echoing the key is discarded; failures never carry the key', async () => {
  const echo = createAiHubAdapter({env, usageGate: gate(), fetch: async () => ok('your key is ' + KEY)});
  const r = await echo.complete(request);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'invalid_response');
  const broken = createAiHubAdapter({env, usageGate: gate(), fetch: async () => { throw new Error('boom ' + KEY); }, sleep: async () => {}, limits: {maxRetries: 1}});
  const failure = await broken.complete(request);
  assert.equal(failure.reason, 'network_error');
  assert.equal(JSON.stringify(failure).includes(KEY), false);
});

test('4xx is not retried; 5 consecutive failures open the circuit for 10 minutes', async () => {
  let calls = 0;
  const bad = createAiHubAdapter({env, usageGate: gate(), fetch: async () => { calls++; return new Response('{}', {status: 400}); }, sleep: async () => {}});
  assert.equal((await bad.complete(request)).reason, 'request_rejected');
  assert.equal(calls, 1);

  let now = 0;
  calls = 0;
  let healthy = false;
  const adapter = createAiHubAdapter({env, usageGate: gate(), clock: () => now, sleep: async () => {}, limits: {maxRetries: 0},
    fetch: async () => { calls++; return healthy ? ok('back') : new Response('', {status: 502}); }});
  for (let i = 0; i < 5; i++) assert.equal((await adapter.complete({...request, cacheKey: {n: i}})).reason, 'server_error');
  assert.equal(adapter.status().circuit, 'open');
  assert.equal((await adapter.complete(request)).reason, 'circuit_open');
  assert.equal(calls, 5);
  now += 10 * 60 * 1000 - 1;
  assert.equal((await adapter.complete(request)).reason, 'circuit_open');
  assert.equal(calls, 5);
  now += 1;
  healthy = true;
  assert.equal((await adapter.complete(request)).ok, true);
  assert.equal(adapter.status().circuit, 'closed');
});

test('cache is bounded and expires', async () => {
  let now = 0;
  let calls = 0;
  const adapter = createAiHubAdapter({env, usageGate: gate(), clock: () => now, fetch: async () => { calls++; return ok('v'); }, limits: {cacheMaxEntries: 2, cacheTtlMs: 1000}});
  for (const n of [1, 2, 3]) await adapter.complete({...request, cacheKey: {n}});
  assert.equal(adapter.status().cacheEntries, 2);
  assert.equal((await adapter.complete({...request, cacheKey: {n: 1}})).cached, false); // evicted
  assert.equal((await adapter.complete({...request, cacheKey: {n: 3}})).cached, true);
  now += 1000;
  assert.equal((await adapter.complete({...request, cacheKey: {n: 3}})).cached, false); // expired
  assert.equal(calls, 5);
});

const extraction = {kind: 'opportunity_extraction', input: 'p', buildRequest: () => request,
  validate: content => (content === 'valid' ? {fact: 'valid'} : null), evaluationApproved: true};

test('unconfigured or open AI Hub falls back to an injected local model, else 판단 보류 with no value', async () => {
  const unconfigured = createAiHubAdapter({env: {}, fetch: async () => assert.fail('no transport without key')});
  const local = await routeAiDecision({...extraction, aiHub: unconfigured, local: {complete: async () => ({ok: true, content: 'valid'})}});
  assert.deepEqual([local.status, local.by, local.value], ['decided', 'local_model', {fact: 'valid'}]);
  assert.ok(local.reasons.includes('ai_hub_unconfigured'));

  const held = await routeAiDecision({...extraction, aiHub: unconfigured});
  assert.deepEqual([held.status, held.label, held.value, held.by], ['needs_review', NEEDS_REVIEW_LABEL, null, null]);
  assert.deepEqual(held.reasons, ['ai_hub_unconfigured', 'local_model_unconfigured']);

  const down = createAiHubAdapter({env, usageGate: gate(), sleep: async () => {}, limits: {maxRetries: 0, circuitFailureThreshold: 1}, fetch: async () => new Response('', {status: 503})});
  const first = await routeAiDecision({...extraction, aiHub: down});
  assert.deepEqual(first.reasons, ['ai_hub_server_error', 'local_model_unconfigured']);
  const second = await routeAiDecision({...extraction, aiHub: down, local: {complete: async () => ({ok: true, content: 'invented'})}});
  assert.equal(second.status, 'needs_review');
  assert.deepEqual(second.reasons, ['ai_hub_circuit_open', 'local_model_output_rejected']);
  assert.equal(second.value, null);
});

test('AI Hub output that fails validation is held for review, not passed through', async () => {
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () => ok('made up')});
  const r = await routeAiDecision({...extraction, aiHub: adapter, local: {complete: async () => assert.fail('no second model on rejected output')}});
  assert.deepEqual([r.status, r.value, r.reasons], ['needs_review', null, ['ai_hub_output_rejected']]);
});

test('outgoing guard: personal data and secrets are refused before transport; redaction is available', async () => {
  assert.deepEqual(scanOutgoingText('문의 010-1234-5678'), ['phone']);
  assert.deepEqual(scanOutgoingText('주민번호 990101-1234567'), ['resident_registration_number']);
  assert.deepEqual(scanOutgoingText('contact a@b.example'), ['email']);
  assert.deepEqual(scanOutgoingText('api_key=abcdef123456'), ['secret']);
  assert.deepEqual(scanOutgoingText('digest 0a1b2c3d 2026-12-20 마감'), []);
  assert.equal(redactPersonalData('문의: a@b.example, 010-1234-5678'), '문의: [이메일], [전화번호]');
  const adapter = createAiHubAdapter({env, usageGate: gate(), fetch: async () => assert.fail('guarded prompt reached transport')});
  for (const content of ['연락처 010 1234 5678', 'Bearer abcdefghijkl', 'x ' + KEY]) {
    const r = await adapter.complete({...request, messages: [{role: 'user', content}]});
    assert.equal(r.ok, false);
    assert.ok(['personal_data', 'secret_in_prompt'].includes(r.reason));
    assert.equal(JSON.stringify(r).includes(KEY), false);
  }
});

test('provider catalog lists AI Hub as external, zero paid budget and blocked until approval', () => {
  const hub = PROVIDERS.find(p => p.id === 'ai_hub');
  assert.equal(hub.status, 'blocked_pending_key_and_approval');
  assert.equal(hub.external, true);
  assert.equal(hub.paidBudgetKrw, 0);
  assert.equal(hub.keyEnv, 'AIHUB_API_KEY');
});
