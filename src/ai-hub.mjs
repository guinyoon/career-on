// School AI Hub (OpenAI Chat Completions compatible) adapter — P4-A.
// Policy: ADR-014 (rule first; AI only where rules cannot decide), REQ-AI-004..011, REQ-AI-022, D13, D21.
// - The key comes only from AIHUB_API_KEY and lives in this module's closure. It is never returned,
//   logged, put in an error, a prompt, a cache key or a usage record.
// - Every failure is returned as {ok:false, reason}; callers fall back (see model-routing.mjs
//   routeAiDecision) instead of inventing values. Only programming errors throw.
// - No retries on 4xx. Bounded retries with backoff and jitter on 5xx/timeout/network only.
// - Retry policy (HANDOVER D23): at most 2 retries per call (3 attempts); 5 consecutive failed attempts
//   (counted across calls) open the circuit breaker for 10 minutes; while open, no request leaves the process.
// - Budget (P4-C, src/ai-usage.mjs aiUsageGate): every request that would leave the process first asks
//   `usageGate.canSpend(estimate)`. The estimate is the worst case of one attempt: input token cap + requested
//   max output tokens, priced with the default credit formula [가정: 1 credit/token]. Without a configured
//   gate the adapter refuses (fail closed, reason `budget_unconfigured`). Billable outcomes are reported via
//   `usageGate.onUsage` with numbers and enums only (never prompt or response text):
//     2xx (valid or unusable)  -> reported tokens/credits; absent token counts use prompt estimate + maxTokens.
//     timeout                  -> prompt estimate + maxTokens [가정: the provider may have generated before abort].
//     4xx / 429 / 5xx / network -> not recorded [가정: rejected or failed before generation, not billable].
//   Cache hits skip `canSpend` and are recorded as `cached: true` with 0 tokens, which the ledger prices at
//   0 credits: visible in `cachedCalls`, never consuming budget, and still served in budget wait mode.
// Real AI Hub calls need founder approval per run (HANDOVER D21, REQ-OPS-016); tests inject fetch.
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {scanOutgoingText} from './ai-hub-guard.mjs';
import {estimateCredits} from './ai-usage.mjs';

export const AIHUB_DEFAULT_BASE_URL = 'https://jeb.https.gsmsv.site/v1';
export const AIHUB_DEFAULT_MODEL = 'flash-next';
// D13 initial values (REQUIREMENTS REQ-AI-004/010): input 2,000 tokens, 5 consecutive failures, 10 minutes.
export const AIHUB_LIMITS = Object.freeze({
  inputTokenCap: 2000,
  maxOutputTokens: 600,
  timeoutMs: 30000,
  maxRetries: 2,
  backoffBaseMs: 500,
  backoffMaxMs: 8000,
  circuitFailureThreshold: 5,
  circuitOpenMs: 10 * 60 * 1000,
  cacheTtlMs: 24 * 60 * 60 * 1000,
  cacheMaxEntries: 256,
  maxResponseBytes: 262144,
});

const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Reads base URL configuration. Returns no key material: only whether a key is present.
 * `allowLoopbackHttp` exists for local fake-server tests and is not reachable from env.
 */
export function resolveAiHubConfig(env = process.env, {allowLoopbackHttp = false} = {}) {
  const raw = env.AIHUB_BASE_URL === undefined || env.AIHUB_BASE_URL === '' ? AIHUB_DEFAULT_BASE_URL : String(env.AIHUB_BASE_URL);
  let url;
  try { url = new URL(raw); } catch { return {configured: false, reason: 'invalid_base_url', baseUrl: null}; }
  const loopbackHttp = allowLoopbackHttp && url.protocol === 'http:' && loopbackHosts.has(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) return {configured: false, reason: 'base_url_not_https', baseUrl: null};
  if (url.username || url.password || url.search || url.hash) return {configured: false, reason: 'invalid_base_url', baseUrl: null};
  const baseUrl = url.origin + url.pathname.replace(/\/+$/u, '');
  const key = typeof env.AIHUB_API_KEY === 'string' ? env.AIHUB_API_KEY.trim() : '';
  if (!key) return {configured: false, reason: 'unconfigured', baseUrl};
  if (!/^[\x21-\x7e]{8,512}$/u.test(key) || key.startsWith('YOUR_')) return {configured: false, reason: 'invalid_key_format', baseUrl};
  return {configured: true, reason: null, baseUrl};
}

/**
 * Conservative token estimate (over-counts on purpose so the cap is not exceeded):
 * Hangul/CJK and other non-ASCII characters count 1 each, ASCII 1 per 3 characters, +4 per message.
 */
export function estimateTokens(messages) {
  let total = 0;
  for (const message of messages) {
    total += 4;
    let ascii = 0;
    for (const ch of message.content) { if (ch.codePointAt(0) < 128) ascii++; else total++; }
    total += Math.ceil(ascii / 3);
  }
  return total;
}

export function normalizePrompt(text) {
  return text.normalize('NFC').replace(/\r\n?/gu, '\n').replace(/[ \t]+/gu, ' ').replace(/ ?\n ?/gu, '\n').trim();
}

const sha256 = value => createHash('sha256').update(value).digest('hex');
const roles = new Set(['system', 'user', 'assistant']);
const cacheField = /^[A-Za-z][A-Za-z0-9_]{0,40}$/u;

function validateRequest({messages, maxTokens, cacheKey}, limits) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 16) throw new TypeError('messages required');
  for (const m of messages) {
    if (!m || typeof m !== 'object' || !roles.has(m.role) || typeof m.content !== 'string' || !m.content.trim()) throw new TypeError('invalid message');
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > limits.maxOutputTokens) throw new TypeError('bounded maxTokens required');
  if (cacheKey !== undefined && cacheKey !== null) {
    if (typeof cacheKey !== 'object' || Array.isArray(cacheKey)) throw new TypeError('cacheKey must be an object');
    for (const [k, v] of Object.entries(cacheKey)) {
      if (!cacheField.test(k) || !((typeof v === 'string' && v.length <= 200) || Number.isSafeInteger(v))) throw new TypeError('invalid cacheKey field');
    }
  }
}

/** Cache key = model config + normalized prompt digest + caller cache fields (ADR-014: source revision, intent, rules version). */
export function aiHubCacheKey({model, messages, maxTokens, cacheKey = {}}) {
  const promptDigest = sha256(JSON.stringify(messages.map(m => [m.role, normalizePrompt(m.content)])));
  const fields = Object.entries(cacheKey ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256(JSON.stringify({model, maxTokens, temperature: 0, thinking: false, promptDigest, fields}));
}

/**
 * @param {object} options
 * @param {Record<string,string|undefined>} [options.env] defaults to process.env (AIHUB_API_KEY, AIHUB_BASE_URL)
 * @param {typeof fetch} [options.fetch] injected in tests; defaults to the global fetch
 * @param {{configured:boolean, canSpend:(credits:number)=>boolean,
 *          onUsage:(u:{model:string,kind:'chat',promptTokens:number,completionTokens:number,credits?:number,cached:boolean})=>unknown}} [options.usageGate]
 *        P4-C budget gate (src/ai-usage.mjs aiUsageGate, server.aiUsage). Missing or unconfigured: every
 *        uncached call is refused (`budget_unconfigured`). A throwing canSpend refuses the call; a throwing
 *        onUsage is swallowed so accounting cannot break the call path.
 */
export function createAiHubAdapter({
  env = process.env, fetch: fetchImpl = globalThis.fetch, clock = () => Date.now(), sleep = ms => delay(ms),
  random = Math.random, usageGate = null, model = AIHUB_DEFAULT_MODEL, limits: overrides = {}, allowLoopbackHttp = false,
} = {}) {
  const limits = Object.freeze({...AIHUB_LIMITS, ...overrides});
  const config = resolveAiHubConfig(env, {allowLoopbackHttp});
  // Captured once; never exposed. Rotating the key requires a new adapter (process restart).
  const key = config.configured ? String(env.AIHUB_API_KEY).trim() : null;
  const cache = new Map();
  const circuit = {consecutiveFailures: 0, openUntil: 0, halfOpen: false, generation: 0};
  let requests = 0;

  const fail = (reason, extra = {}) => ({ok: false, reason, model, ...extra});
  const gateConfigured = Boolean(usageGate && usageGate.configured === true
    && typeof usageGate.canSpend === 'function' && typeof usageGate.onUsage === 'function');
  const canSpend = credits => {
    if (!gateConfigured) return false;
    try { return usageGate.canSpend(credits) === true; } catch { return false; }
  };
  const emitUsage = ({promptTokens, completionTokens, credits, cached}) => {
    if (!gateConfigured) return;
    const usage = {model, kind: 'chat', promptTokens, completionTokens, cached};
    if (credits !== undefined) usage.credits = credits;
    try { usageGate.onUsage(usage); } catch { /* accounting must not break the call path */ }
  };
  const circuitState = () => {
    const now = clock();
    if (circuit.openUntil > now) return 'open';
    return circuit.openUntil > 0 ? 'half_open' : 'closed';
  };
  const recordFailure = () => {
    circuit.consecutiveFailures++;
    if (circuit.halfOpen || circuit.consecutiveFailures >= limits.circuitFailureThreshold) {
      openFor(limits.circuitOpenMs);
    }
  };
  const recordSuccess = () => { circuit.consecutiveFailures = 0; circuit.openUntil = 0; circuit.halfOpen = false; };
  const openFor = ms => {
    circuit.generation++;
    circuit.openUntil = clock() + ms;
    circuit.halfOpen = false;
  };

  function cacheGet(id) {
    const hit = cache.get(id);
    if (!hit) return null;
    if (hit.expiresAt <= clock()) { cache.delete(id); return null; }
    cache.delete(id); cache.set(id, hit); // LRU refresh
    return hit;
  }
  function cacheSet(id, value) {
    cache.delete(id);
    cache.set(id, {...value, expiresAt: clock() + limits.cacheTtlMs});
    while (cache.size > limits.cacheMaxEntries) cache.delete(cache.keys().next().value);
  }

  async function attempt(body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
    try {
      requests++;
      const response = await fetchImpl(config.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {authorization: 'Bearer ' + key, 'content-type': 'application/json', accept: 'application/json'},
        body: JSON.stringify(body),
        redirect: 'error', // a redirect must not carry the bearer key to another origin
        signal: controller.signal,
      });
      const text = await response.text();
      return {status: response.status, retryAfter: response.headers?.get?.('retry-after') ?? null, text};
    } catch (error) {
      return {status: 0, error: controller.signal.aborted ? 'timeout' : 'network_error'};
    } finally {
      clearTimeout(timer);
    }
  }

  function readJson(text) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > limits.maxResponseBytes) return null;
    try { return JSON.parse(text); } catch { return null; }
  }

  /** Usage numbers of a response body; `reported` is false when AI Hub gave neither tokens nor credits. */
  function usageOf(json) {
    const u = json?.usage && typeof json.usage === 'object' ? json.usage : {};
    const valid = v => Number.isSafeInteger(v) && v >= 0;
    const usage = {promptTokens: valid(u.prompt_tokens) ? u.prompt_tokens : 0, completionTokens: valid(u.completion_tokens) ? u.completion_tokens : 0};
    // Credits are not part of the OpenAI shape; recorded only if AI Hub reports them [unverified].
    if (typeof u.credits === 'number' && Number.isFinite(u.credits) && u.credits >= 0 && u.credits <= 10_000_000) usage.credits = Math.ceil(u.credits);
    return {usage, reported: valid(u.prompt_tokens) || valid(u.completion_tokens) || usage.credits !== undefined};
  }

  function parse(json) {
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return null;
    if (key && content.includes(key)) return null; // never hand a key echo back to callers
    return {content: content.trim(), usage: usageOf(json).usage, finishReason: typeof json.choices[0].finish_reason === 'string' ? json.choices[0].finish_reason : null};
  }

  /**
   * One chat completion. `accept(content)` (optional) must return true for the result to be cached,
   * so only validated output is reused (REQ-AI-008).
   */
  async function complete({messages, maxTokens = 300, cacheKey = null, accept = null} = {}) {
    validateRequest({messages, maxTokens, cacheKey}, limits);
    if (!config.configured) return fail(config.reason);
    const findings = scanOutgoingText(messages.map(m => m.content).join('\n'), {secrets: [key]});
    if (findings.length) return fail(findings.includes('secret') ? 'secret_in_prompt' : 'personal_data', {findings});
    const promptTokensEstimate = estimateTokens(messages);
    if (promptTokensEstimate > limits.inputTokenCap) return fail('input_token_cap', {promptTokensEstimate, inputTokenCap: limits.inputTokenCap});

    const id = aiHubCacheKey({model, messages, maxTokens, cacheKey});
    const hit = cacheGet(id);
    if (hit) {
      emitUsage({promptTokens: 0, completionTokens: 0, cached: true}); // 0 credits, no canSpend
      return {ok: true, content: hit.content, model, cached: true, attempts: 0, usage: {promptTokens: 0, completionTokens: 0}, finishReason: hit.finishReason};
    }

    // Budget before anything leaves the process (and before a half-open probe slot is taken).
    const creditEstimate = estimateCredits({promptTokens: limits.inputTokenCap, completionTokens: maxTokens});
    if (!gateConfigured) return fail('budget_unconfigured', {attempts: 0});
    if (!canSpend(creditEstimate)) return fail('budget_exhausted', {attempts: 0, creditEstimate});

    const state = circuitState();
    if (state === 'open') return fail('circuit_open', {retryAt: circuit.openUntil});
    if (state === 'half_open') {
      if (circuit.halfOpen) return fail('circuit_probe_in_progress');
      circuit.halfOpen = true;
    }

    const body = {
      model,
      messages: messages.map(m => ({role: m.role, content: m.content})),
      max_tokens: maxTokens,
      temperature: 0,
      stream: false,
      chat_template_kwargs: {enable_thinking: false}, // same switch as Jebris JebService.chat
    };
    const generation = circuit.generation;
    let last = 'network_error';
    for (let attemptNo = 1; attemptNo <= limits.maxRetries + 1; attemptNo++) {
      // Opening the circuit invalidates earlier requests' permission to retry or change its state.
      if (generation !== circuit.generation) {
        return fail('circuit_open', {attempts: attemptNo - 1, retryAt: circuit.openUntil});
      }
      // Each retry is another billable request: ask the budget again (other calls may have spent meanwhile).
      if (attemptNo > 1 && !canSpend(creditEstimate)) {
        return fail('budget_exhausted', {attempts: attemptNo - 1, creditEstimate});
      }
      const result = await attempt(body);
      const current = generation === circuit.generation;
      if (result.status >= 200 && result.status < 300) {
        const json = readJson(result.text);
        const parsed = json === null ? null : parse(json);
        const seen = usageOf(json);
        const billed = seen.reported ? seen.usage : {promptTokens: promptTokensEstimate, completionTokens: maxTokens};
        // The provider answered, so the request is billable even when the answer is unusable.
        emitUsage({...billed, cached: false});
        if (!parsed) { if (current) recordFailure(); return fail('invalid_response', {attempts: attemptNo}); }
        if (current) recordSuccess();
        if (typeof accept !== 'function' || accept(parsed.content) === true) cacheSet(id, parsed);
        return {ok: true, content: parsed.content, model, cached: false, attempts: attemptNo, usage: parsed.usage, finishReason: parsed.finishReason};
      }
      if (result.status === 429) {
        // Quota exhausted (REQ-AI-011): stop calling; wait at least the circuit window.
        const retryAfterMs = Number.parseInt(result.retryAfter ?? '', 10) * 1000;
        if (current) {
          openFor(Math.min(Math.max(limits.circuitOpenMs, Number.isFinite(retryAfterMs) ? retryAfterMs : 0), 24 * 3600 * 1000));
          circuit.consecutiveFailures++;
        }
        return fail('quota_exhausted', {attempts: attemptNo, retryAt: circuit.openUntil});
      }
      if (result.status === 401 || result.status === 403) {
        if (current) {
          openFor(limits.circuitOpenMs); // a rejected key will not start working by retrying
          circuit.consecutiveFailures++;
        }
        return fail('auth_rejected', {attempts: attemptNo, httpStatus: result.status, retryAt: circuit.openUntil});
      }
      if (result.status >= 400 && result.status < 500) {
        if (current && state === 'half_open') recordFailure();
        return fail('request_rejected', {attempts: attemptNo, httpStatus: result.status});
      }
      last = result.status === 0 ? result.error : 'server_error';
      if (last === 'timeout') emitUsage({promptTokens: promptTokensEstimate, completionTokens: maxTokens, cached: false});
      if (current) recordFailure();
      if (!current || circuitState() === 'open') return fail(last, {attempts: attemptNo, httpStatus: result.status || null, circuit: 'open', retryAt: circuit.openUntil});
      if (attemptNo <= limits.maxRetries) {
        const backoff = Math.min(limits.backoffMaxMs, limits.backoffBaseMs * 2 ** (attemptNo - 1));
        await sleep(Math.round(backoff / 2 + random() * (backoff / 2))); // "equal jitter"
      }
    }
    return fail(last, {attempts: limits.maxRetries + 1});
  }

  return Object.freeze({
    provider: 'ai_hub',
    model,
    /** Safe status for logs and UIs: no key, no prompt. */
    status() {
      return {provider: 'ai_hub', model, configured: config.configured, reason: config.reason, baseUrl: config.baseUrl,
        budgetGate: gateConfigured, circuit: circuitState(), consecutiveFailures: circuit.consecutiveFailures, retryAt: circuit.openUntil || null,
        cacheEntries: cache.size, requests, limits};
    },
    available() { return config.configured && gateConfigured && circuitState() !== 'open'; },
    complete,
    toJSON() { return this.status(); },
  });
}
