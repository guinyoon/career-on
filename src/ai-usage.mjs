// AI Hub usage accounting and daily budget (P4-C; REQUIREMENTS REQ-CO-009, REQ-NFR-012).
//
// What is recorded per AI call: time, caller (backend | jebris), kind (chat | tts), model, prompt and
// completion tokens, credits (reported by AI Hub, else estimated), TTS seconds, cached flag. Never prompt
// text, answers, user identifiers or any other free text: every field is a number, a fixed enum or a model
// id matched by a strict pattern.
//
// Storage choice (no DB schema change in P4-C): in-memory ledger mirrored to an append-only JSONL file under
// the data root (`<dataRoot>/ai-usage/ledger.jsonl`). Each record is one `appendFileSync` line. The file is
// bounded: when it holds more than `maxRecords` lines or records older than `retentionDays`, it is rewritten
// to a temporary file and renamed over the old one (atomic replace). A torn or malformed line (crash while
// appending) is skipped on load and counted in `skippedLines`; budget decisions after such a load are still
// made from the readable records only — see "not verified" in the P4-C report.
//
// Days are Asia/Seoul calendar days (UTC+9, no DST). Thresholds (default 70/90/100 %) of the daily credit
// limit (default 10,000, AI Hub flash-next free tier) and of the daily TTS seconds limit (default 600,
// supertonic) each produce exactly one alert record per day. At 100 % the metric enters "wait" mode:
// `canSpend()` answers false until the next Seoul day. Calls are still recorded after the limit (the ledger
// is the truth; the sum of daily totals always equals the sum of recorded calls).
//
// Credit formula [가정]: AI Hub does not publish a per-token price. When the provider reports `credits`, that
// value is used (`creditsSource: 'reported'`). Otherwise
//   credits = perCall + ceil(promptTokens * promptPer1k / 1000 + completionTokens * completionPer1k / 1000)
// with default perCall 0, promptPer1k 1000, completionPer1k 1000 (1 credit per token). The default is
// deliberately conservative (over-estimating keeps the free tier safe); replace it via
// CAREERON_AI_CREDIT_FORMULA once AI Hub's real accounting is observed. A cached response (served without a
// provider call) costs 0 credits but is still recorded.
import {appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

export const AI_USAGE_SCHEMA_VERSION = 1;
export const DAILY_CREDIT_LIMIT_ENV = 'CAREERON_AI_CREDIT_DAILY_LIMIT';
export const CREDIT_FORMULA_ENV = 'CAREERON_AI_CREDIT_FORMULA';
export const DAILY_TTS_SECONDS_ENV = 'CAREERON_AI_TTS_DAILY_SECONDS';
export const DEFAULT_DAILY_CREDIT_LIMIT = 10000;
export const DEFAULT_DAILY_TTS_SECONDS = 600;
export const DEFAULT_THRESHOLDS = Object.freeze([0.7, 0.9, 1]);
/** [가정] 1 credit per token until AI Hub's real accounting is observed. */
export const DEFAULT_CREDIT_FORMULA = Object.freeze({perCall: 0, promptPer1k: 1000, completionPer1k: 1000});
export const CALLERS = Object.freeze(['backend', 'jebris']);
export const KINDS = Object.freeze(['chat', 'tts']);
export const LEDGER_FILE = join('ai-usage', 'ledger.jsonl');

const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_TOKENS = 10_000_000;
const MAX_CREDITS = 10_000_000;
const MAX_AUDIO_SECONDS = 86_400;
const modelId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u;
const dayText = /^\d{4}-\d{2}-\d{2}$/u;

export class AiUsageError extends Error {
  constructor(code, message, field) { super(message); this.code = code; this.field = field; }
}
const invalid = (field, message = field + ' is invalid') => new AiUsageError('invalid_usage', message, field);

/** Seoul calendar day (YYYY-MM-DD) of an epoch-ms instant. */
export const seoulDay = ms => new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
/** Epoch ms when the Seoul day after `ms` begins (00:00 KST). */
export const nextSeoulDayStart = ms => (Math.floor((ms + KST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - KST_OFFSET_MS;
const kstIso = ms => new Date(ms + KST_OFFSET_MS).toISOString().replace('Z', '+09:00');

const count = (value, field, max) => {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw invalid(field, field + ' must be an integer 0-' + max);
  return value;
};
const rate = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000) throw invalid(field, field + ' must be a number 0-1000000');
  return value;
};

/** Validate a credit formula object (exact keys). */
export function creditFormula(input = DEFAULT_CREDIT_FORMULA) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw invalid('creditFormula', 'credit formula must be an object');
  const keys = Object.keys(input).sort().join(',');
  if (keys !== 'completionPer1k,perCall,promptPer1k') throw invalid('creditFormula', 'credit formula needs exactly perCall, promptPer1k, completionPer1k');
  return Object.freeze({perCall: rate(input.perCall, 'perCall'), promptPer1k: rate(input.promptPer1k, 'promptPer1k'), completionPer1k: rate(input.completionPer1k, 'completionPer1k')});
}

/** Estimated credits for one call ([가정] formula, see module header). */
export function estimateCredits({promptTokens = 0, completionTokens = 0, cached = false} = {}, formula = DEFAULT_CREDIT_FORMULA) {
  count(promptTokens, 'promptTokens', MAX_TOKENS);
  count(completionTokens, 'completionTokens', MAX_TOKENS);
  if (cached) return 0;
  const f = creditFormula(formula);
  return f.perCall + Math.ceil((promptTokens * f.promptPer1k + completionTokens * f.completionPer1k) / 1000);
}

function positiveLimit(raw, field, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const text = String(raw).trim();
  if (!/^[1-9][0-9]{0,8}$/u.test(text)) throw invalid(field, field + ' must be a positive integer');
  return Number(text);
}

/**
 * Read budget configuration from the environment. Any defect throws (fail closed: the caller must not start
 * spending under a configuration nobody can explain). Unset values use the documented defaults.
 */
export function parseAiUsageConfig(env = process.env) {
  let formula = DEFAULT_CREDIT_FORMULA;
  const rawFormula = env[CREDIT_FORMULA_ENV];
  if (rawFormula !== undefined && String(rawFormula).trim() !== '') {
    let parsed;
    try { parsed = JSON.parse(String(rawFormula)); } catch { throw invalid('creditFormula', CREDIT_FORMULA_ENV + ' is not JSON'); }
    formula = creditFormula(parsed);
  }
  return {
    dailyCreditLimit: positiveLimit(env[DAILY_CREDIT_LIMIT_ENV], 'dailyCreditLimit', DEFAULT_DAILY_CREDIT_LIMIT),
    dailyTtsSeconds: positiveLimit(env[DAILY_TTS_SECONDS_ENV], 'dailyTtsSeconds', DEFAULT_DAILY_TTS_SECONDS),
    creditFormula: formula,
  };
}

function thresholdsOf(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw invalid('thresholds', 'thresholds must be 1-10 ratios');
  const sorted = [...new Set(list)].sort((a, b) => a - b);
  if (sorted.length !== list.length || sorted.some(t => typeof t !== 'number' || !(t > 0) || t > 1)) throw invalid('thresholds', 'thresholds must be distinct ratios in (0, 1]');
  if (sorted[sorted.length - 1] !== 1) throw invalid('thresholds', 'thresholds must include 1 (the wait switch)');
  return Object.freeze(sorted);
}

/** Validate a stored line; returns the record or null (malformed lines are skipped, never trusted). */
function storedRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    if (value.type === 'usage') {
      if (!Number.isSafeInteger(value.at) || !dayText.test(value.day) || seoulDay(value.at) !== value.day) return null;
      if (!CALLERS.includes(value.caller) || !KINDS.includes(value.kind) || typeof value.model !== 'string' || !modelId.test(value.model)) return null;
      count(value.promptTokens, 'promptTokens', MAX_TOKENS); count(value.completionTokens, 'completionTokens', MAX_TOKENS);
      count(value.credits, 'credits', MAX_CREDITS); count(value.audioSeconds, 'audioSeconds', MAX_AUDIO_SECONDS);
      if (typeof value.cached !== 'boolean' || !['reported', 'estimated', 'none'].includes(value.creditsSource)) return null;
      return value;
    }
    if (value.type === 'alert') {
      if (!Number.isSafeInteger(value.at) || !dayText.test(value.day) || !['credits', 'ttsSeconds'].includes(value.metric)) return null;
      if (typeof value.threshold !== 'number' || !Number.isSafeInteger(value.used) || !Number.isSafeInteger(value.limit)) return null;
      return value;
    }
  } catch { return null; }
  return null;
}

/**
 * The usage ledger. `file` null keeps everything in memory (tests, or a caller without a data root).
 * Methods are synchronous so a /v1 handler can record inside its idempotency window.
 */
export class AiUsageLedger {
  constructor({
    file = null, clock = () => Date.now(), dailyCreditLimit = DEFAULT_DAILY_CREDIT_LIMIT,
    dailyTtsSeconds = DEFAULT_DAILY_TTS_SECONDS, thresholds = DEFAULT_THRESHOLDS,
    creditFormula: formula = DEFAULT_CREDIT_FORMULA, maxRecords = 20000, retentionDays = 35,
  } = {}) {
    if (!Number.isSafeInteger(dailyCreditLimit) || dailyCreditLimit < 1) throw invalid('dailyCreditLimit');
    if (!Number.isSafeInteger(dailyTtsSeconds) || dailyTtsSeconds < 1) throw invalid('dailyTtsSeconds');
    if (!Number.isSafeInteger(maxRecords) || maxRecords < 10 || maxRecords > 1_000_000) throw invalid('maxRecords');
    if (!Number.isSafeInteger(retentionDays) || retentionDays < 2 || retentionDays > 400) throw invalid('retentionDays');
    this.file = file;
    this.clock = clock;
    this.limits = Object.freeze({credits: dailyCreditLimit, ttsSeconds: dailyTtsSeconds});
    this.thresholds = thresholdsOf(thresholds);
    this.formula = creditFormula(formula);
    this.maxRecords = maxRecords;
    this.retentionMs = retentionDays * DAY_MS;
    this.records = [];
    this.skippedLines = 0;
    if (file) this.#load();
  }

  /** Ledger under a data root: `<dataRoot>/ai-usage/ledger.jsonl`, configured from the environment. */
  static atDataRoot(dataRoot, {env = process.env, ...options} = {}) {
    if (typeof dataRoot !== 'string' || dataRoot === '') throw invalid('dataRoot');
    return new AiUsageLedger({file: join(dataRoot, LEDGER_FILE), ...parseAiUsageConfig(env), ...options});
  }

  #load() {
    if (!existsSync(this.file)) return;
    const lines = readFileSync(this.file, 'utf8').split('\n');
    let lineCount = 0;
    for (const line of lines) {
      if (line.trim() === '') continue;
      lineCount++;
      let parsed = null;
      try { parsed = storedRecord(JSON.parse(line)); } catch { parsed = null; }
      if (parsed) this.records.push(parsed); else this.skippedLines++;
    }
    if (this.skippedLines > 0 || lineCount > this.maxRecords || this.#expired(this.clock())) this.compact();
  }

  #expired(now) { return this.records.length > 0 && this.records[0].at < now - this.retentionMs; }

  #append(record) {
    this.records.push(record);
    if (this.file) {
      mkdirSync(dirname(this.file), {recursive: true});
      appendFileSync(this.file, JSON.stringify(record) + '\n', {encoding: 'utf8', mode: 0o600});
    }
    if (this.records.length > this.maxRecords || this.#expired(this.clock())) this.compact();
  }

  /** Drop records past retention and beyond `maxRecords` (oldest first); rewrite the file atomically. */
  compact() {
    const cutoff = this.clock() - this.retentionMs;
    let kept = this.records.filter(r => r.at >= cutoff);
    if (kept.length > this.maxRecords) kept = kept.slice(kept.length - this.maxRecords);
    this.records = kept;
    if (!this.file) return;
    mkdirSync(dirname(this.file), {recursive: true});
    const temp = this.file + '.' + process.pid + '.tmp';
    try {
      writeFileSync(temp, kept.map(r => JSON.stringify(r) + '\n').join(''), {encoding: 'utf8', mode: 0o600});
      renameSync(temp, this.file);
    } catch (error) {
      rmSync(temp, {force: true});
      throw error;
    }
  }

  /** Totals for one Seoul day (default today). */
  dayTotals(day = seoulDay(this.clock())) {
    let calls = 0, credits = 0, ttsSeconds = 0, promptTokens = 0, completionTokens = 0, cachedCalls = 0;
    const byCaller = Object.fromEntries(CALLERS.map(c => [c, {calls: 0, credits: 0, ttsSeconds: 0}]));
    for (const r of this.records) {
      if (r.type !== 'usage' || r.day !== day) continue;
      calls++; credits += r.credits; ttsSeconds += r.audioSeconds; promptTokens += r.promptTokens; completionTokens += r.completionTokens;
      if (r.cached) cachedCalls++;
      byCaller[r.caller].calls++; byCaller[r.caller].credits += r.credits; byCaller[r.caller].ttsSeconds += r.audioSeconds;
    }
    return {day, calls, cachedCalls, credits, ttsSeconds, promptTokens, completionTokens, byCaller};
  }

  alerts(day = seoulDay(this.clock())) {
    return this.records.filter(r => r.type === 'alert' && r.day === day).map(r => ({...r}));
  }

  /** 'wait' when either metric reached 100 % of its daily limit today, else 'ok'. */
  mode(now = this.clock()) {
    const t = this.dayTotals(seoulDay(now));
    return t.credits >= this.limits.credits || t.ttsSeconds >= this.limits.ttsSeconds ? 'wait' : 'ok';
  }

  /**
   * Budget gate for callers before an AI call. `estimate` is credits for chat, or {credits, ttsSeconds}.
   * False in wait mode, or when the call would push today's total past the limit.
   */
  canSpend(estimate = 0, now = this.clock()) {
    if (typeof estimate !== 'number' && (estimate === null || typeof estimate !== 'object' || Array.isArray(estimate))) return false;
    const want = typeof estimate === 'number' ? {credits: estimate, ttsSeconds: 0} : {credits: estimate.credits ?? 0, ttsSeconds: estimate.ttsSeconds ?? 0};
    if (!Number.isSafeInteger(want.credits) || want.credits < 0 || !Number.isSafeInteger(want.ttsSeconds) || want.ttsSeconds < 0) return false;
    const t = this.dayTotals(seoulDay(now));
    if (t.credits >= this.limits.credits || t.ttsSeconds >= this.limits.ttsSeconds) return false;
    return t.credits + want.credits <= this.limits.credits && t.ttsSeconds + want.ttsSeconds <= this.limits.ttsSeconds;
  }

  /**
   * Record one call. Input: {caller, kind = 'chat', model, promptTokens = 0, completionTokens = 0, credits?,
   * audioSeconds = 0, cached = false, at?}. Unknown fields are refused so free text cannot slip in.
   * Returns {record, alerts (new this call), mode}.
   */
  record(input) {
    return this.commit(this.normalize(input));
  }

  /** Validate and price one call without storing it (lets a batch be checked before any write). */
  normalize(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) throw invalid('usage', 'usage must be an object');
    const allowed = new Set(['caller', 'kind', 'model', 'promptTokens', 'completionTokens', 'credits', 'audioSeconds', 'cached', 'at']);
    for (const key of Object.keys(input)) if (!allowed.has(key)) throw invalid(key, 'unknown usage field');
    const {caller, kind = 'chat', model, promptTokens = 0, completionTokens = 0, audioSeconds = 0, cached = false} = input;
    if (!CALLERS.includes(caller)) throw invalid('caller', 'caller must be backend or jebris');
    if (!KINDS.includes(kind)) throw invalid('kind', 'kind must be chat or tts');
    if (typeof model !== 'string' || !modelId.test(model)) throw invalid('model', 'model must be a model id');
    if (typeof cached !== 'boolean') throw invalid('cached', 'cached must be a boolean');
    count(promptTokens, 'promptTokens', MAX_TOKENS); count(completionTokens, 'completionTokens', MAX_TOKENS);
    count(audioSeconds, 'audioSeconds', MAX_AUDIO_SECONDS);
    const now = this.clock();
    const at = input.at ?? now;
    if (!Number.isSafeInteger(at) || at > now + 5 * 60 * 1000 || at < now - this.retentionMs) throw invalid('at', 'at must be within retention and not in the future');
    let credits, creditsSource;
    if (input.credits !== undefined && input.credits !== null) { credits = count(input.credits, 'credits', MAX_CREDITS); creditsSource = 'reported'; }
    else if (kind === 'tts') { credits = 0; creditsSource = 'none'; } // TTS is budgeted in seconds, not credits [가정]
    else { credits = estimateCredits({promptTokens, completionTokens, cached}, this.formula); creditsSource = 'estimated'; }
    return Object.freeze({type: 'usage', at, day: seoulDay(at), caller, kind, model, promptTokens, completionTokens, credits, creditsSource, audioSeconds: kind === 'tts' ? audioSeconds : 0, cached});
  }

  /** Store a record produced by `normalize` and emit threshold alerts. */
  commit(normalized) {
    const record = storedRecord({...normalized});
    if (!record || record.type !== 'usage') throw invalid('usage', 'record must come from normalize()');
    const now = this.clock(), day = record.day;
    const before = this.dayTotals(day);
    this.#append(record);
    const after = {credits: before.credits + record.credits, ttsSeconds: before.ttsSeconds + record.audioSeconds};
    const fired = [];
    const already = new Set(this.records.filter(r => r.type === 'alert' && r.day === day).map(r => r.metric + '@' + r.threshold));
    for (const metric of ['credits', 'ttsSeconds']) {
      const limit = this.limits[metric];
      for (const threshold of this.thresholds) {
        if (after[metric] < threshold * limit || already.has(metric + '@' + threshold)) continue;
        const alert = {type: 'alert', at: now, day, metric, threshold, used: after[metric], limit, level: threshold >= 1 ? 'wait' : 'warn'};
        this.#append(alert);
        already.add(metric + '@' + threshold);
        fired.push({...alert});
      }
    }
    return {record: {...record}, alerts: fired, mode: this.mode(now)};
  }

  /**
   * Compact budget status for the finance report (GET /api/finance/report `aiUsage`). Numbers and enums
   * only: no prompts, models, callers or alert history. `alertThreshold` is the highest threshold ratio
   * reached today on either metric (null below the first); `blocked` means AI calls wait until `resumesAt`.
   */
  budgetSummary(now = this.clock()) {
    const day = seoulDay(now), t = this.dayTotals(day), blocked = this.mode(now) === 'wait';
    let alertThreshold = null;
    for (const threshold of this.thresholds) {
      if (t.credits >= threshold * this.limits.credits || t.ttsSeconds >= threshold * this.limits.ttsSeconds) alertThreshold = threshold;
    }
    return {
      schemaVersion: AI_USAGE_SCHEMA_VERSION, day,
      creditsUsed: t.credits, creditLimit: this.limits.credits,
      ttsSecondsUsed: t.ttsSeconds, ttsSecondsLimit: this.limits.ttsSeconds,
      alertThreshold, alertLevel: alertThreshold === null ? 'none' : alertThreshold >= 1 ? 'wait' : 'warn',
      blocked, resumesAt: blocked ? kstIso(nextSeoulDayStart(now)) : null,
      creditsEstimated: true,
    };
  }

  /**
   * Detailed budget read model (ARCHITECTURE §재무: AI Hub 크레딧 예산), served by GET /v1/ai-usage. The
   * finance report (src/finance.mjs) carries the compact `budgetSummary()` instead; no DB schema change.
   */
  financeSummary(now = this.clock()) {
    const day = seoulDay(now), t = this.dayTotals(day);
    return {
      schemaVersion: AI_USAGE_SCHEMA_VERSION,
      day,
      mode: this.mode(now),
      resumesAt: this.mode(now) === 'wait' ? kstIso(nextSeoulDayStart(now)) : null,
      credits: {used: t.credits, limit: this.limits.credits, remaining: Math.max(0, this.limits.credits - t.credits), ratio: t.credits / this.limits.credits},
      ttsSeconds: {used: t.ttsSeconds, limit: this.limits.ttsSeconds, remaining: Math.max(0, this.limits.ttsSeconds - t.ttsSeconds), ratio: t.ttsSeconds / this.limits.ttsSeconds},
      calls: t.calls, cachedCalls: t.cachedCalls, byCaller: t.byCaller,
      alerts: this.alerts(day).map(({metric, threshold, used, limit, level, at}) => ({metric, threshold, used, limit, level, at: kstIso(at)})),
      creditFormula: {...this.formula, assumption: true},
      ledgerSkippedLines: this.skippedLines,
      additionalSpendAuthorizedKrw: 0,
      paymentAuthorized: false,
    };
  }
}

/**
 * Adapter for the P4-A AI Hub client's `onUsage({model, promptTokens, completionTokens, credits?, cached})`
 * hook. Records as caller 'backend'. Never throws into the provider call path: a rejected record returns
 * null and is counted in `rejected` so a bad provider payload cannot crash a request.
 */
export function backendUsageHook(ledger, {kind = 'chat'} = {}) {
  const hook = usage => {
    try {
      const {model, promptTokens = 0, completionTokens = 0, credits, cached = false} = usage ?? {};
      return ledger.record({caller: 'backend', kind, model, promptTokens, completionTokens, cached, ...(credits === undefined || credits === null ? {} : {credits})});
    } catch {
      hook.rejected++;
      return null;
    }
  };
  hook.rejected = 0;
  return hook;
}

/**
 * The single seam a backend AI adapter (P4-A) uses: ask `canSpend(estimate)` before a call, pass `onUsage`
 * as the client's usage hook after it. `ledger` null (no ledger configured) is fail closed: `canSpend`
 * always answers false and `onUsage` records nothing. Never throws into the provider call path.
 */
export function aiUsageGate(ledger = null) {
  if (ledger !== null && !(ledger instanceof AiUsageLedger)) throw invalid('ledger', 'aiUsageGate needs an AiUsageLedger or null');
  if (!ledger) {
    const onUsage = () => { onUsage.rejected++; return null; };
    onUsage.rejected = 0;
    return Object.freeze({configured: false, canSpend: () => false, onUsage, summary: () => null});
  }
  return Object.freeze({
    configured: true,
    canSpend: estimate => { try { return ledger.canSpend(estimate); } catch { return false; } },
    onUsage: backendUsageHook(ledger),
    summary: () => ledger.budgetSummary(),
  });
}
