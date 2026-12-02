// /v1 AI usage routes (P4-C). Mounted by defaultRoutes (src/api-v1/routes.mjs) from createV1Api({aiUsage}).
//
//   POST /v1/ai-usage   Jebris reports buffered AI Hub calls. Body:
//     {schemaVersion: 1, records: [{occurredAt, kind: 'chat'|'tts', model, promptTokens, completionTokens,
//                                   credits?, audioSeconds?, cached}]}   (1-100 records, Idempotency-Key required)
//     -> 202 {schemaVersion, accepted, day, mode, credits, ttsSeconds, alerts}
//   GET  /v1/ai-usage   today's budget summary (Jebris can align its local wait mode with the backend).
//
// Both routes require scope `ai-usage:report` (principals.mjs SCOPES; grant it to the `jebris` principal in
// CAREERON_V1_PRINCIPALS). Without a ledger (createV1Api without `aiUsage`) they answer 503 (fail closed).
// The caller recorded is derived from the authenticated principal, never from the body: only the `jebris`
// principal may report.
import {V1Error, V1_SCHEMA_VERSION} from './api-v1/errors.mjs';
import {AiUsageError} from './ai-usage.mjs';

export const AI_USAGE_SCOPE = 'ai-usage:report';
export const MAX_REPORT_RECORDS = 100;
const recordKeys = new Set(['occurredAt', 'kind', 'model', 'promptTokens', 'completionTokens', 'credits', 'audioSeconds', 'cached']);
const isoWithZone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;

const field = (name, message) => new V1Error('invalid_field', message, {details: {field: name}});

function callerOf(principal) {
  if (principal?.kind === 'jebris') return 'jebris';
  throw new V1Error('forbidden', 'only the jebris principal reports AI usage');
}

function summaryBody(ledger, extra = {}) {
  const s = ledger.financeSummary();
  return {schemaVersion: V1_SCHEMA_VERSION, ...extra, day: s.day, mode: s.mode, resumesAt: s.resumesAt, credits: s.credits, ttsSeconds: s.ttsSeconds,
    alerts: s.alerts};
}

const unavailable = () => new V1Error('unavailable', 'AI usage ledger is not configured', {retryable: true, headers: {'Retry-After': '60'}});

/** `ledger` null mounts the routes in fail-closed mode (503 after authentication and scope checks). */
export function aiUsageRoutes({ledger = null} = {}) {
  if (ledger !== null && typeof ledger?.normalize !== 'function') throw new Error('aiUsageRoutes needs an AiUsageLedger or null');
  const scope = AI_USAGE_SCOPE;
  return [
    {
      method: 'POST', path: /^\/v1\/ai-usage$/u, scope, write: true, bodyLimit: 65536,
      handler: ({principal, body}) => {
        const caller = callerOf(principal);
        if (!ledger) throw unavailable();
        for (const key of Object.keys(body)) {
          if (key !== 'schemaVersion' && key !== 'records') throw new V1Error('unknown_field', 'unknown field', {details: {field: key}});
        }
        const list = body.records;
        if (!Array.isArray(list) || list.length < 1 || list.length > MAX_REPORT_RECORDS) throw field('records', 'records must be 1-' + MAX_REPORT_RECORDS + ' items');
        // Validate the whole batch before storing anything, so a rejected batch leaves the ledger unchanged.
        const normalized = list.map((item, index) => {
          const where = 'records[' + index + ']';
          if (item === null || typeof item !== 'object' || Array.isArray(item)) throw field(where, 'record must be an object');
          for (const key of Object.keys(item)) if (!recordKeys.has(key)) throw new V1Error('unknown_field', 'unknown field', {details: {field: where + '.' + key}});
          if (typeof item.occurredAt !== 'string' || !isoWithZone.test(item.occurredAt) || Number.isNaN(Date.parse(item.occurredAt))) throw field(where + '.occurredAt', 'occurredAt must be an ISO time with offset');
          try {
            return ledger.normalize({
              caller, kind: item.kind, model: item.model, promptTokens: item.promptTokens ?? 0, completionTokens: item.completionTokens ?? 0,
              ...(item.credits === undefined ? {} : {credits: item.credits}), audioSeconds: item.audioSeconds ?? 0, cached: item.cached, at: Date.parse(item.occurredAt),
            });
          } catch (error) {
            if (error instanceof AiUsageError) throw field(where + '.' + (error.field ?? 'record'), 'usage record is invalid');
            throw error;
          }
        });
        const alerts = [];
        for (const record of normalized) alerts.push(...ledger.commit(record).alerts);
        return {status: 202, body: {...summaryBody(ledger, {accepted: normalized.length}), newAlerts: alerts.length}};
      },
    },
    {
      method: 'GET', path: /^\/v1\/ai-usage$/u, scope,
      handler: ({principal}) => {
        callerOf(principal);
        if (!ledger) throw unavailable();
        return {status: 200, body: summaryBody(ledger)};
      },
    },
  ];
}
