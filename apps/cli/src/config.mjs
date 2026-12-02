// Environment configuration for the read-only CLI (X-8).
// The bearer token comes from the environment only, never from argv: command
// lines are visible to other local users (process lists) and land in shell
// history. It is validated by shape only and never echoed (docs/program/API.md §2.1.3).

export const BASE_URL_ENV = 'CAREERON_API';
export const TOKEN_ENV = 'CAREERON_API_TOKEN';
export const TIMEOUT_ENV = 'CAREERON_API_TIMEOUT_MS';
export const MAX_BYTES_ENV = 'CAREERON_API_MAX_RESPONSE_BYTES';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576; // 1 MiB per response; the largest /v1 page is far below this
const timeoutRange = [100, 60_000];
const maxBytesRange = [1024, 8_388_608];

// Same alphabet and length as the /v1 bearer rule (src/api-v1/principals.mjs).
const tokenShape = /^[A-Za-z0-9_-]{32,256}$/u;
// The backend's own loopback rule admits only these Host values (src/api-v1/router.mjs).
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Validate the API base URL. https is required, except plain http to a loopback
 * host for local development. Credentials, query and fragment are refused so the
 * base can only ever name an origin (plus an optional path prefix in front of /v1).
 * Messages never include the value.
 */
export function parseBaseUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new ConfigError(BASE_URL_ENV + ' is required');
  let url;
  try { url = new URL(raw.trim()); } catch { throw new ConfigError(BASE_URL_ENV + ' is not a valid URL'); }
  if (url.username || url.password) throw new ConfigError(BASE_URL_ENV + ' must not contain credentials');
  if (url.search || url.hash || raw.includes('?') || raw.includes('#')) throw new ConfigError(BASE_URL_ENV + ' must not contain a query or fragment');
  if (url.protocol === 'http:') {
    if (!loopbackHosts.has(url.hostname)) throw new ConfigError(BASE_URL_ENV + ' must use https (plain http is allowed only for a loopback host)');
  } else if (url.protocol !== 'https:') {
    throw new ConfigError(BASE_URL_ENV + ' must use https');
  }
  const prefix = url.pathname.replace(/\/+$/u, '');
  // A base that already ends in /v1 is accepted; the client adds /v1 itself.
  const pathPrefix = prefix.endsWith('/v1') ? prefix.slice(0, -3) : prefix;
  return Object.freeze({origin: url.origin, pathPrefix});
}

export function parseToken(raw) {
  if (typeof raw !== 'string' || raw === '') throw new ConfigError(TOKEN_ENV + ' is required');
  if (!tokenShape.test(raw)) throw new ConfigError(TOKEN_ENV + ' does not have the expected token format');
  return raw;
}

function boundedInteger(raw, name, fallback, [min, max]) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const text = String(raw).trim();
  if (!/^[0-9]{1,9}$/u.test(text) || Number(text) < min || Number(text) > max) {
    throw new ConfigError(name + ' must be an integer from ' + min + ' to ' + max);
  }
  return Number(text);
}

/**
 * Read the configuration from an environment object (process.env by default).
 * `requireToken: false` is used only for the public health check, which sends no token.
 */
export function loadConfig(env = process.env, {requireToken = true} = {}) {
  return Object.freeze({
    base: parseBaseUrl(env[BASE_URL_ENV]),
    token: requireToken ? parseToken(env[TOKEN_ENV]) : null,
    timeoutMs: boundedInteger(env[TIMEOUT_ENV], TIMEOUT_ENV, DEFAULT_TIMEOUT_MS, timeoutRange),
    maxResponseBytes: boundedInteger(env[MAX_BYTES_ENV], MAX_BYTES_ENV, DEFAULT_MAX_RESPONSE_BYTES, maxBytesRange),
  });
}
