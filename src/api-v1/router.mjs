// /v1 request pipeline (docs/program/API.md §2.1). Order:
// correlation id -> host/remote-access policy + Origin -> public route | bad-token limiter -> authenticate ->
// route -> scope -> query -> body (JSON, personal data, schemaVersion) -> idempotency (+ body key) -> handler.
// /v1 is isolated from /api: it never calls store.authenticate and keeps its
// own principals, scopes, error envelope and idempotency store.
//
// Remote access (P0-12). Default: loopback only (Host 127.0.0.1/localhost AND a loopback socket).
// A non-loopback client (the Jebris school server) is admitted only when ALL hold:
//   - the Host is listed in CAREERON_V1_ALLOWED_HOSTS (comma-separated DNS names, no IPs/wildcards/ports);
//   - the connection comes from a trusted TLS-terminating reverse proxy: a loopback socket, or an address
//     listed in CAREERON_V1_TRUSTED_PROXIES (comma-separated IP literals);
//   - the proxy states X-Forwarded-Proto: https and appends the client address to X-Forwarded-For
//     (the rightmost entry is used as the client address, e.g. for the bad-token limiter).
// The server itself never terminates TLS and keeps listening on 127.0.0.1. Any defect in either variable
// disables remote access entirely (loopback keeps working). Bearer tokens are still required.
//
// Browser Origin (X-7, proposal pending founder decision). Any request carrying an Origin header is refused
// with 403, except when ALL hold: the Origin is exactly `chrome-extension://<id>` for an id listed in
// CAREERON_V1_EXTENSION_ORIGINS (comma-separated, ids [a-p]{32}; unset/empty or any malformed entry allows
// nothing), the request is POST /v1/candidates/batches, and the authenticated principal is
// `plugin:browser-extension`. No CORS headers are sent and OPTIONS is not handled: an extension page with a
// granted host permission is not subject to CORS, and ordinary web pages must keep failing.
import {randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {V1Error, V1_SCHEMA_VERSION, errorEnvelope} from './errors.mjs';
import {AuthFailureLimiter, EXTENSION_MANIFESTS_ENV, PRINCIPALS_ENV, authenticate, parsePrincipals, requireScope} from './principals.mjs';
import {IdempotencyStore, SqliteIdempotencyStore, bodyDigest, readIdempotencyKey} from './idempotency.mjs';
import {assertNoPersonalData} from './personal-data.mjs';
import {defaultRoutes} from './routes.mjs';
import {projectTaskRoutes} from './project-tasks.mjs';
import {preparationRoutes} from './preparation.mjs';
import {eventLogSource} from './events.mjs';
import {collectionFailureEventSource} from '../events/collection-failures.mjs';

export const ALLOWED_HOSTS_ENV = 'CAREERON_V1_ALLOWED_HOSTS';
export const TRUSTED_PROXIES_ENV = 'CAREERON_V1_TRUSTED_PROXIES';
export const EXTENSION_ORIGINS_ENV = 'CAREERON_V1_EXTENSION_ORIGINS';
export const BROWSER_EXTENSION_PRINCIPAL = 'plugin:browser-extension';
export const BROWSER_EXTENSION_ROUTE = Object.freeze({method: 'POST', path: '/v1/candidates/batches'});
const extensionId = /^[a-p]{32}$/u;
const maxExtensionOrigins = 8;

/**
 * Parse the browser-extension Origin allowlist. Fail closed: unset or empty allows nothing, and any
 * malformed entry also allows nothing (state 'misconfigured'). Reasons never include the values.
 */
export function parseExtensionOrigins(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return {state: 'unconfigured', origins: new Set()};
  const ids = String(raw).split(',').map(entry => entry.trim());
  if (ids.length > maxExtensionOrigins || ids.some(id => !extensionId.test(id)) || new Set(ids).size !== ids.length) {
    return {state: 'misconfigured', origins: new Set()};
  }
  return {state: 'ok', origins: new Set(ids.map(id => 'chrome-extension://' + id))};
}
const dnsName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/u;
const maxAllowedHosts = 8, maxTrustedProxies = 8;

const plainAddress = address => typeof address === 'string' && address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address;
const isLoopbackAddress = address => typeof address === 'string' && (address === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(address));

/** Parse the remote-access configuration. Unset hosts: loopback only. Any defect: misconfigured (remote refused). */
export function parseRemoteAccess(hostsRaw, proxiesRaw) {
  const none = state => ({state, hosts: new Set(), proxies: new Set()});
  const blank = raw => raw === undefined || raw === null || String(raw).trim() === '';
  if (blank(hostsRaw)) return none(blank(proxiesRaw) ? 'loopback_only' : 'misconfigured');
  const hosts = String(hostsRaw).split(',').map(host => host.trim().toLowerCase());
  if (hosts.length > maxAllowedHosts || hosts.some(host => !dnsName.test(host) || host === 'localhost') || new Set(hosts).size !== hosts.length) return none('misconfigured');
  const proxies = blank(proxiesRaw) ? [] : String(proxiesRaw).split(',').map(proxy => plainAddress(proxy.trim()));
  if (proxies.length > maxTrustedProxies || proxies.some(proxy => !isIP(proxy)) || new Set(proxies).size !== proxies.length) return none('misconfigured');
  return {state: 'ok', hosts: new Set(hosts), proxies: new Set(proxies)};
}

/**
 * Decide whether the request may use /v1 and which client address it has. Throws 403 forbidden.
 * Messages are fixed; the Host value is never echoed.
 */
export function admitRequest(req, remote) {
  const host = req.headers.host ?? '';
  const socketAddress = plainAddress(req.socket?.remoteAddress);
  if (loopbackHost.test(host)) {
    if (!isLoopbackAddress(socketAddress)) throw new V1Error('forbidden', 'local host required');
    return {client: socketAddress, remote: false};
  }
  const name = /^([a-z0-9.-]+)(?::\d{1,5})?$/iu.exec(host)?.[1]?.toLowerCase();
  if (remote.state !== 'ok' || !name || !remote.hosts.has(name)) throw new V1Error('forbidden', 'local host required');
  if (!isLoopbackAddress(socketAddress) && !remote.proxies.has(socketAddress)) {
    throw new V1Error('forbidden', 'remote clients must connect through the TLS-terminating proxy');
  }
  if (req.headers['x-forwarded-proto'] !== 'https') throw new V1Error('forbidden', 'TLS required');
  const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',').map(part => plainAddress(part.trim())) : [];
  const client = forwarded[forwarded.length - 1];
  if (!client || !isIP(client)) throw new V1Error('forbidden', 'forwarded client address required');
  return {client, remote: true};
}

const correlationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
// Same loopback rule as /api in server.mjs; repeated here so /v1 can answer with its own envelope.
const loopbackHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/u;
// The body field that carries a contract's own idempotency key even when a route does not declare one.
const bodyKeyField = 'idempotencyKey';
const bodyLimit = 65536; // default; a route may declare its own `bodyLimit` (bytes)

export const isV1Path = rawUrl => typeof rawUrl === 'string' && /^\/v1(?:[/?#]|$)/u.test(rawUrl);

/** Accept a client UUID; anything else is replaced, never echoed. */
export function correlationIdFor(header) {
  return typeof header === 'string' && correlationPattern.test(header) ? header.toLowerCase() : randomUUID();
}

async function readJson(req, limit = bodyLimit) {
  if (!/^application\/json(?:\s*;|$)/iu.test(req.headers['content-type'] ?? '')) {
    throw new V1Error('json_required', 'Content-Type application/json required');
  }
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new V1Error('body_limit', 'request body too large', {details: {limitBytes: limit}});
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

// Write handlers are synchronous so idempotency check/result cannot interleave.
// Only opt-in read-only body handlers may await, after their own SQLite reads finish.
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
  // JSON unless the route names its own type (the X-2 ICS feed sends text/calendar).
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', ...out});
  res.end(text);
}

/**
 * Build the /v1 handler. `principalsConfig` defaults to process.env[CAREERON_V1_PRINCIPALS];
 * with no configuration every authenticated route answers 401 (fail closed).
 * `db` (an Enterprise database at schema V15) makes Idempotency-Key replay durable and serves the
 * event feed; makeServer always passes it. `aiUsage` (an AiUsageLedger) backs /v1/ai-usage; without it
 * those routes answer 503. Without `db` and without an explicit `idempotency` store
 * instance, replay falls back to the bounded in-memory IdempotencyStore (tests only).
 */
export function createV1Api({
  env = process.env,
  principalsConfig = env[PRINCIPALS_ENV],
  extensionManifests = env[EXTENSION_MANIFESTS_ENV],
  allowedHosts = env[ALLOWED_HOSTS_ENV],
  trustedProxies = env[TRUSTED_PROXIES_ENV],
  extensionOrigins = env[EXTENSION_ORIGINS_ENV],
  clock = () => Date.now(),
  db = null,
  opportunities,
  preparation,
  candidates,
  events = db ? eventLogSource(db, {clock}) : undefined,
  idempotency = {},
  authFailures = {},
  aiUsage = null,
  calendar = {},
  projectTaskGrants = env.CAREERON_V1_PROJECT_TASK_GRANTS,
  collectionEventBindings = env.CAREERON_V1_COLLECTION_EVENT_BINDINGS,
  extraRoutes = [],
} = {}) {
  const auth = parsePrincipals(principalsConfig, {extensionManifests});
  const remote = parseRemoteAccess(allowedHosts, trustedProxies);
  const browserOrigins = parseExtensionOrigins(extensionOrigins);
  const replay = idempotency instanceof IdempotencyStore || idempotency instanceof SqliteIdempotencyStore ? idempotency
    : db ? new SqliteIdempotencyStore(db, {clock, ...idempotency}) : new IdempotencyStore({clock, ...idempotency});
  const limiter = authFailures instanceof AuthFailureLimiter ? authFailures : new AuthFailureLimiter({clock, ...authFailures});
  const collectionEvents = db ? collectionFailureEventSource(db, collectionEventBindings, {clock}) : null;
  const routes = [...defaultRoutes({authState: () => auth.state, opportunities, candidates, events, collectionEvents, aiUsage, calendar}),
    ...preparationRoutes(preparation), ...projectTaskRoutes({db, projectTaskGrants, principals: auth.principals}), ...extraRoutes];

  async function handle(req, res) {
    const correlationId = correlationIdFor(req.headers['x-correlation-id']);
    try {
      const {client} = admitRequest(req, remote);
      const url = new URL(req.url, 'http://localhost');
      // Service-to-service only: a browser Origin means a page is calling /v1. The single exception is the
      // allowlisted browser extension submitting a candidate batch (header comment); its principal is checked
      // right after authentication, before any route lookup.
      const fromExtension = req.headers.origin !== undefined;
      if (fromExtension && !(typeof req.headers.origin === 'string' && browserOrigins.origins.has(req.headers.origin)
        && req.method === BROWSER_EXTENSION_ROUTE.method && url.pathname === BROWSER_EXTENSION_ROUTE.path)) {
        throw new V1Error('forbidden', 'browser origins are not accepted');
      }
      const pathMatches = routes.map(route => [route, route.path.exec(url.pathname)]).filter(([, match]) => match);
      const exact = pathMatches.find(([route]) => route.method === req.method);

      let principal = null;
      if (!(exact && exact[0].auth === false)) {
        // Authenticate before revealing which paths exist. Only presented-but-wrong credentials count
        // towards the per-address limit; a request without Authorization is a plain 401.
        limiter.check(client);
        try {
          principal = authenticate(auth, req.headers.authorization);
        } catch (error) {
          if (error instanceof V1Error && error.code === 'unauthorized' && req.headers.authorization !== undefined) {
            throw limiter.failure(client) ?? error;
          }
          throw error;
        }
        limiter.success(client);
        if (fromExtension && principal.id !== BROWSER_EXTENSION_PRINCIPAL) throw new V1Error('forbidden', 'browser origins are not accepted');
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
      if (!route.write && !route.readBody) return reply(run(route.handler, context));

      // Per-route limit (route.bodyLimit, e.g. 1 MiB candidate batches); 64 KiB otherwise.
      const body = await readJson(req, route.bodyLimit ?? bodyLimit);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new V1Error('invalid_field', 'request body must be a JSON object', {details: {field: '$'}});
      }
      assertNoPersonalData(body, {exemptPaths: route.exemptPaths ?? [], location: 'body'});
      assertSchemaVersion(body);
      // Read-only POST extensions parse the bounded JSON body without durable write/replay receipts.
      if (!route.write && route.readBody) return reply(route.asyncRead
        ? await route.handler({...context,body}) : run(route.handler, {...context, body}));
      const key = readIdempotencyKey(req.headers['idempotency-key']);
      // API.md §2.1.6: a contract's own key (route.idempotencyKeyField, or any body `idempotencyKey`)
      // takes precedence and the header must carry the same value.
      const keyField = route.idempotencyKeyField ?? (Object.hasOwn(body, bodyKeyField) ? bodyKeyField : null);
      if (keyField !== null && body[keyField] !== key) {
        throw new V1Error('invalid_field', 'Idempotency-Key must equal ' + keyField, {details: {field: 'Idempotency-Key'}});
      }
      // Some write handlers commit their workspace-bound replay record with the domain write.
      if (route.idempotencyInHandler) {
        // Optional read-only network preparation finishes BEFORE the synchronous atomic write.
        const prepared=route.prepare ? await route.prepare({...context,body}) : undefined;
        return reply(run(route.handler, {...context, body, prepared}));
      }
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
      // A route may store a different replay body, e.g. without a one-time secret (X-2 calendar feed URL).
      const replayText = Object.hasOwn(result, 'replayBody') ? JSON.stringify(result.replayBody) : text;
      replay.remember(scopeKey, digest, {status: result.status, text: replayText, headers: result.headers ?? {}});
      return send(res, result.status, text, correlationId, result.headers);
    } catch (error) {
      const failure = error instanceof V1Error ? error : new V1Error('internal_error', 'internal error');
      return send(res, failure.status, errorEnvelope(failure, correlationId), correlationId, failure.headers);
    }

    function reply(result) {
      return send(res, result.status, result.body, correlationId, result.headers);
    }
  }

  return {handle, authState: () => auth.state, remoteAccess: () => remote.state, extensionOrigins: () => browserOrigins.state, idempotency: replay, authFailures: limiter};
}
