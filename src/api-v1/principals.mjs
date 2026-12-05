// Service-to-service principals for /v1 (docs/program/API.md §2.1.3).
// Configuration carries only SHA-256 digests of the bearer tokens, so the
// plaintext token exists only at the client and in the request header.
import {createHash, timingSafeEqual} from 'node:crypto';
import {validateContract} from '../contract-validate.mjs';
import {V1Error} from './errors.mjs';

export const PRINCIPALS_ENV = 'CAREERON_V1_PRINCIPALS';
// JSON array of Jebris extension manifests (contracts/v1/extension-manifest). An `ext:<id>` principal
// may hold only scopes its manifest declares in `permissions` (API.md §2.1.3, §2.2.10).
export const EXTENSION_MANIFESTS_ENV = 'CAREERON_V1_EXTENSION_MANIFESTS';
const maxManifests = 32;

export const SCOPES = Object.freeze([
  'opportunity:read', 'event:read', 'prep:write', 'proposal:read', 'decision:write',
  'team:read', 'team:write', 'activity:ingest', 'activity:read', 'candidate:ingest',
  'calendar:feed', 'webhook:manage', 'project:read', 'portfolio:read',
  // P4-C: report and read AI Hub usage (POST/GET /v1/ai-usage). Not a read scope, so `ext:` principals
  // can never hold it; the route additionally admits only the `jebris` principal.
  'ai-usage:report',
]);
const knownScopes = new Set(SCOPES);
const principalId = /^(?:jebris|discord|studio|(?:ext|plugin):[a-z][a-z0-9-]{0,39})$/u;
const tokenDigest = /^[0-9a-f]{64}$/u;
// Long enough to rule out guessable secrets; same alphabet as the /api principal tokens.
const bearer = /^Bearer ([A-Za-z0-9_-]{32,256})$/u;
const maxPrincipals = 32;
const maxTokensPerPrincipal = 2; // current + next, for rotation without downtime

export const hashToken = token => createHash('sha256').update(token, 'utf8').digest('hex');

const kindOf = id => id.includes(':') ? id.slice(0, id.indexOf(':')) : id;

function misconfigured(reason) {
  return {state: 'misconfigured', reason, principals: [], digests: []};
}

/**
 * Parse the extension manifest configuration (JSON array of contract-valid manifests, unique ids).
 * Unset means no extension is registered, so no `ext:` principal can be configured.
 */
export function parseExtensionManifests(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return {state: 'unconfigured', reason: null, manifests: new Map()};
  const bad = reason => ({state: 'misconfigured', reason, manifests: new Map()});
  let list;
  try { list = JSON.parse(String(raw)); } catch { return bad('extension manifest configuration is not JSON'); }
  if (!Array.isArray(list) || list.length < 1 || list.length > maxManifests) return bad('extension manifests must be a non-empty array of at most ' + maxManifests);
  const manifests = new Map();
  for (const [index, manifest] of list.entries()) {
    if (!validateContract('extension-manifest', manifest)) return bad('extension manifest #' + index + ' does not satisfy the v1 contract');
    if (manifests.has(manifest.id)) return bad('extension manifest #' + index + ' repeats an id');
    manifests.set(manifest.id, Object.freeze({id: manifest.id, permissions: Object.freeze([...manifest.permissions])}));
  }
  return {state: 'ok', reason: null, manifests};
}

/**
 * Parse the principal configuration (JSON array). Any defect disables /v1
 * authentication as a whole instead of admitting a partially valid set.
 * Reasons never include configuration values. `extensionManifests` is the
 * parsed manifest configuration (parseExtensionManifests) or its raw JSON.
 */
export function parsePrincipals(raw, {extensionManifests} = {}) {
  const extensions = typeof extensionManifests === 'object' && extensionManifests !== null && extensionManifests.manifests instanceof Map
    ? extensionManifests : parseExtensionManifests(extensionManifests);
  if (extensions.state === 'misconfigured') return misconfigured(extensions.reason);
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return {state: 'unconfigured', reason: 'no principals configured', principals: [], digests: []};
  }
  let list;
  try { list = JSON.parse(String(raw)); } catch { return misconfigured('principal configuration is not JSON'); }
  if (!Array.isArray(list) || list.length < 1 || list.length > maxPrincipals) {
    return misconfigured('principal configuration must be a non-empty array of at most ' + maxPrincipals);
  }
  const principals = [], digests = [], ids = new Set(), seenDigests = new Set();
  for (const [index, entry] of list.entries()) {
    const where = 'principal #' + index;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return misconfigured(where + ' must be an object');
    const keys = Object.keys(entry);
    if (keys.some(key => !['id', 'scopes', 'tokenSha256'].includes(key))) return misconfigured(where + ' has an unknown field');
    if (typeof entry.id !== 'string' || !principalId.test(entry.id)) return misconfigured(where + ' has an invalid id');
    if (ids.has(entry.id)) return misconfigured(where + ' repeats an id');
    ids.add(entry.id);
    const kind = kindOf(entry.id);
    if (!Array.isArray(entry.scopes) || entry.scopes.length < 1 || new Set(entry.scopes).size !== entry.scopes.length) {
      return misconfigured(where + ' needs a non-empty list of distinct scopes');
    }
    const manifest = kind === 'ext' ? extensions.manifests.get(entry.id.slice(4)) : null;
    if (kind === 'ext' && !manifest) return misconfigured(where + ' is an extension without a registered manifest');
    for (const scope of entry.scopes) {
      if (kind === 'studio' && !['portfolio:read','opportunity:read','event:read'].includes(scope)) return misconfigured(where + ' Studio scopes are read-only and bounded');
      if (scope === 'portfolio:read' && kind !== 'studio') return misconfigured(where + ' portfolio scope requires Studio');
      if (!knownScopes.has(scope)) return misconfigured(where + ' has an unknown scope');
      // Extension tokens are reachable from Jebris' router; they stay read-only
      // until write access for extensions is separately approved.
      if (kind === 'ext' && !scope.endsWith(':read')) return misconfigured(where + ' extension principals may hold read scopes only');
      if (kind === 'ext' && !manifest.permissions.includes(scope)) return misconfigured(where + ' holds a scope its extension manifest does not declare');
    }
    const hashes = typeof entry.tokenSha256 === 'string' ? [entry.tokenSha256] : entry.tokenSha256;
    if (!Array.isArray(hashes) || hashes.length < 1 || hashes.length > maxTokensPerPrincipal
      || !hashes.every(hash => typeof hash === 'string' && tokenDigest.test(hash))) {
      return misconfigured(where + ' needs one or two lowercase SHA-256 token digests');
    }
    const principal = Object.freeze({id: entry.id, kind, scopes: Object.freeze([...entry.scopes])});
    for (const hash of hashes) {
      if (seenDigests.has(hash)) return misconfigured(where + ' reuses a token digest');
      seenDigests.add(hash);
      digests.push({digest: Buffer.from(hash, 'hex'), principal});
    }
    principals.push(principal);
  }
  return {state: 'ok', reason: null, principals: Object.freeze(principals), digests};
}

/**
 * Resolve the bearer token to a principal. Every configured digest is
 * compared with timingSafeEqual and the loop never exits early, so timing
 * does not reveal which (or whether a) principal matched.
 */
export function authenticate(config, authorization) {
  if (config.state === 'misconfigured') {
    throw new V1Error('unavailable', 'v1 authentication is misconfigured', {retryable: true, headers: {'Retry-After': '60'}});
  }
  const challenge = {'WWW-Authenticate': 'Bearer realm="careeron-v1"'};
  const token = typeof authorization === 'string' ? bearer.exec(authorization)?.[1] : undefined;
  if (!token) throw new V1Error('unauthorized', 'bearer token required', {headers: challenge});
  const presented = createHash('sha256').update(token, 'utf8').digest();
  let found = null;
  for (const entry of config.digests) {
    if (timingSafeEqual(presented, entry.digest) && found === null) found = entry.principal;
  }
  if (!found) throw new V1Error('unauthorized', 'invalid bearer token', {headers: challenge});
  return found;
}

export function requireScope(principal, scope) {
  if (scope === null || principal.scopes.includes(scope)) return;
  throw new V1Error('scope_required', 'token lacks the required scope', {
    details: {requiredScope: scope},
    headers: {'WWW-Authenticate': 'Bearer realm="careeron-v1", error="insufficient_scope", scope="' + scope + '"'},
  });
}

/**
 * Bad-token limiter (API.md §2.1.8: 5 failures per client address in 60 s, then 429 with Retry-After).
 * Keys are client addresses only: token values are never stored, compared or logged here. Memory is
 * bounded by `maxClients`; expired entries go first, then the oldest. A successful authentication
 * clears the address. While an address is blocked every authenticated request from it answers 429,
 * including ones with a valid token, so guessing cannot continue behind a valid request.
 */
export class AuthFailureLimiter {
  constructor({clock = () => Date.now(), maxFailures = 5, windowMs = 60000, maxClients = 1024} = {}) {
    if (!Number.isSafeInteger(maxFailures) || maxFailures < 2 || maxFailures > 100) throw new Error('maxFailures must be 2-100');
    if (!Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 3600000) throw new Error('windowMs must be 1000-3600000');
    if (!Number.isSafeInteger(maxClients) || maxClients < 1) throw new Error('maxClients must be a positive integer');
    Object.assign(this, {clock, maxFailures, windowMs, maxClients});
    this.clients = new Map();
  }

  get size() { return this.clients.size; }

  #limited(until, now) {
    return new V1Error('rate_limited', 'too many failed authentication attempts', {
      retryable: true, headers: {'Retry-After': String(Math.max(1, Math.ceil((until - now) / 1000)))},
    });
  }

  /** Throws 429 while the address is blocked. */
  check(client) {
    const now = this.clock(), entry = this.clients.get(client);
    if (!entry) return;
    if (entry.blockedUntil > now) throw this.#limited(entry.blockedUntil, now);
    if (entry.blockedUntil || now - entry.since >= this.windowMs) this.clients.delete(client);
  }

  /** Count one failure; returns the 429 error when this failure reaches the limit, else null. */
  failure(client) {
    const now = this.clock();
    let entry = this.clients.get(client);
    if (!entry || entry.blockedUntil || now - entry.since >= this.windowMs) entry = {since: now, failures: 0, blockedUntil: 0};
    entry.failures += 1;
    if (entry.failures >= this.maxFailures) entry.blockedUntil = now + this.windowMs;
    this.clients.delete(client);
    this.clients.set(client, entry);
    if (this.clients.size > this.maxClients) {
      for (const [key, value] of this.clients) {
        if (this.clients.size <= this.maxClients) break;
        if (value.blockedUntil ? value.blockedUntil <= now : now - value.since >= this.windowMs) this.clients.delete(key);
      }
      while (this.clients.size > this.maxClients) this.clients.delete(this.clients.keys().next().value);
    }
    return entry.blockedUntil ? this.#limited(entry.blockedUntil, now) : null;
  }

  success(client) { this.clients.delete(client); }
}
