// Service-to-service principals for /v1 (docs/program/API.md §2.1.3).
// Configuration carries only SHA-256 digests of the bearer tokens, so the
// plaintext token exists only at the client and in the request header.
import {createHash, timingSafeEqual} from 'node:crypto';
import {V1Error} from './errors.mjs';

export const PRINCIPALS_ENV = 'CAREERON_V1_PRINCIPALS';

export const SCOPES = Object.freeze([
  'opportunity:read', 'event:read', 'prep:write', 'proposal:read', 'decision:write',
  'team:read', 'team:write', 'activity:ingest', 'activity:read', 'candidate:ingest',
  'calendar:feed', 'webhook:manage', 'project:read',
]);
const knownScopes = new Set(SCOPES);
const principalId = /^(?:jebris|discord|(?:ext|plugin):[a-z][a-z0-9-]{0,39})$/u;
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
 * Parse the principal configuration (JSON array). Any defect disables /v1
 * authentication as a whole instead of admitting a partially valid set.
 * Reasons never include configuration values.
 */
export function parsePrincipals(raw) {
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
    for (const scope of entry.scopes) {
      if (!knownScopes.has(scope)) return misconfigured(where + ' has an unknown scope');
      // Extension tokens are reachable from Jebris' router; they stay read-only
      // until write access for extensions is separately approved.
      if (kind === 'ext' && !scope.endsWith(':read')) return misconfigured(where + ' extension principals may hold read scopes only');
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
