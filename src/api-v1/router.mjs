// /v1 request pipeline (docs/program/API.md §2.1). Order:
// correlation id -> loopback/Origin -> public route | authenticate -> route ->
// scope -> query -> body (JSON, personal data, schemaVersion) -> idempotency -> handler.
// /v1 is isolated from /api: it never calls store.authenticate and keeps its
// own principals, scopes, error envelope and idempotency store.
import {randomUUID} from 'node:crypto';
import {V1Error, V1_SCHEMA_VERSION, errorEnvelope} from './errors.mjs';
import {PRINCIPALS_ENV, authenticate, parsePrincipals, requireScope} from './principals.mjs';
import {IdempotencyStore, bodyDigest, readIdempotencyKey} from './idempotency.mjs';
import {assertNoPersonalData} from './personal-data.mjs';
import {defaultRoutes} from './routes.mjs';

const correlationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
// Same loopback rule as /api in server.mjs; repeated here so /v1 can answer with its own envelope.
const loopbackHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/u;
const bodyLimit = 65536;

export const isV1Path = rawUrl => typeof rawUrl === 'string' && /^\/v1(?:[/?#]|$)/u.test(rawUrl);

/** Accept a client UUID; anything else is replaced, never echoed. */
export function correlationIdFor(header) {
  return typeof header === 'string' && correlationPattern.test(header) ? header.toLowerCase() : randomUUID();
}

async function readJson(req) {
  if (!/^application\/json(?:\s*;|$)/iu.test(req.headers['content-type'] ?? '')) {
    throw new V1Error('json_required', 'Content-Type application/json required');
  }
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > bodyLimit) throw new V1Error('body_limit', 'request body too large', {details: {limitBytes: bodyLimit}});
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new V1Error('invalid_json', 'request body is not valid JSON'); }
}

// ADR-015: every request body names its major version; unknown majors are 422.
function assertSchemaVersion(body) {
  if (!Object.hasOwn(body, 'schemaVersion')) {
    throw new V1Error('invalid_field', 'schemaVersion is required', {details: {field: 'schemaVersion'}});
  }
  if (!Number.isInteger(body.schemaVersion)) {
    throw new V1Error('invalid_field', 'schemaVersion must be an integer', {details: {field: 'schemaVersion'}});
  }
  if (body.schemaVersion !== V1_SCHEMA_VERSION) {
    throw new V1Error('unsupported_schema_version', 'unsupported schemaVersion', {details: {supported: [V1_SCHEMA_VERSION]}});
  }
}

// Handlers are synchronous so the idempotency check and the stored result
// cannot interleave with another request carrying the same key.
function run(handler, context) {
  const result = handler(context);
  if (typeof result?.then === 'function') throw new Error('v1 handlers must be synchronous');
  return result;
}

function send(res, status, body, correlationId, headers = {}) {
  if (res.headersSent) return;
  const out = {...headers, 'X-Correlation-Id': correlationId};
  if (body === null) { res.writeHead(status, out); res.end(); return; }
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {...out, 'Content-Type': 'application/json; charset=utf-8'});
  res.end(text);
}

/**
 * Build the /v1 handler. `principalsConfig` defaults to process.env[CAREERON_V1_PRINCIPALS];
 * with no configuration every authenticated route answers 401 (fail closed).
 */
export function createV1Api({
  env = process.env,
  principalsConfig = env[PRINCIPALS_ENV],
  clock = () => Date.now(),
  opportunities,
  candidates,
  idempotency = {},
  extraRoutes = [],
} = {}) {
  const auth = parsePrincipals(principalsConfig);
  const replay = idempotency instanceof IdempotencyStore ? idempotency : new IdempotencyStore({clock, ...idempotency});
  const routes = [...defaultRoutes({authState: () => auth.state, opportunities, candidates}), ...extraRoutes];

  async function handle(req, res) {
    const correlationId = correlationIdFor(req.headers['x-correlation-id']);
    try {
      if (!loopbackHost.test(req.headers.host ?? '')) throw new V1Error('forbidden', 'local host required');
      // Service-to-service only: a browser Origin means a page is calling /v1.
      if (req.headers.origin !== undefined) throw new V1Error('forbidden', 'browser origins are not accepted');
      const url = new URL(req.url, 'http://localhost');
      const pathMatches = routes.map(route => [route, route.path.exec(url.pathname)]).filter(([, match]) => match);
      const exact = pathMatches.find(([route]) => route.method === req.method);

      let principal = null;
      if (!(exact && exact[0].auth === false)) {
        // Authenticate before revealing which paths exist.
        principal = authenticate(auth, req.headers.authorization);
        if (!pathMatches.length) throw new V1Error('not_found', 'not found');
        if (!exact) {
          throw new V1Error('method_not_allowed', 'method not allowed', {headers: {Allow: [...new Set(pathMatches.map(([route]) => route.method))].join(', ')}});
        }
        requireScope(principal, exact[0].scope ?? null);
      }
      const [route, match] = exact ?? pathMatches[0] ?? [];
      if (!route) throw new V1Error('not_found', 'not found');

      const query = url.searchParams;
      assertNoPersonalData(Object.fromEntries(query), {location: 'query'});
      const allowedQuery = new Set(route.query ?? []);
      for (const key of new Set(query.keys())) {
        if (!allowedQuery.has(key)) throw new V1Error('unknown_field', 'unknown query parameter', {details: {field: key}});
        if (query.getAll(key).length > 1) throw new V1Error('invalid_field', 'repeated query parameter', {details: {field: key}});
      }

      const context = {principal, params: match.slice(1), query, headers: req.headers, correlationId, body: undefined};
      if (!route.write) return reply(run(route.handler, context));

      const body = await readJson(req);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new V1Error('invalid_field', 'request body must be a JSON object', {details: {field: '$'}});
      }
      assertNoPersonalData(body, {exemptPaths: route.exemptPaths ?? [], location: 'body'});
      assertSchemaVersion(body);
      const key = readIdempotencyKey(req.headers['idempotency-key']);
      const scopeKey = IdempotencyStore.scope(principal.id, req.method, url.pathname, key);
      const digest = bodyDigest(body);
      const stored = replay.lookup(scopeKey, digest);
      if (stored) return send(res, stored.status, stored.text, correlationId, {...stored.headers, 'Idempotent-Replayed': 'true'});

      let result;
      try {
        result = run(route.handler, {...context, body});
      } catch (error) {
        // Deterministic client errors are replayed too; server errors are not, so a retry can succeed.
        if (!(error instanceof V1Error) || error.status >= 500) throw error;
        result = {status: error.status, body: errorEnvelope(error, correlationId), headers: error.headers};
      }
      const text = JSON.stringify(result.body);
      replay.remember(scopeKey, digest, {status: result.status, text, headers: result.headers ?? {}});
      return send(res, result.status, text, correlationId, result.headers);
    } catch (error) {
      const failure = error instanceof V1Error ? error : new V1Error('internal_error', 'internal error');
      return send(res, failure.status, errorEnvelope(failure, correlationId), correlationId, failure.headers);
    }

    function reply(result) {
      return send(res, result.status, result.body, correlationId, result.headers);
    }
  }

  return {handle, authState: () => auth.state, idempotency: replay};
}
