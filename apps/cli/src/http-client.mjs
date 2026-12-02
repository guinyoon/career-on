// GET-only HTTP client for the career-on /v1 API (X-8).
// Mirrors apps/mcp/src/http-client.mjs (X-3); the workspaces stay independent, so changes go to both.
// Read-only is enforced here, not only by the command list: any other method is
// refused before a connection is opened. Redirects are never followed, the
// response body is capped, and every request has a timeout.
import {randomUUID} from 'node:crypto';

export const ALLOWED_METHODS = Object.freeze(['GET']);

/** A failure surfaced to the CLI user. `message` is always a fixed, server- or client-chosen string. */
export class ApiError extends Error {
  constructor(code, message, {status = null, retryable = false, correlationId = null, details} = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.correlationId = correlationId;
    this.details = details;
  }
}

const maxErrorText = 300;
// v1 error envelope codes are snake_case; anything else is reported as a generic code.
const codeShape = /^[a-z][a-z0-9_]{0,63}$/u;
const correlationShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Replace every occurrence of the secret in a string. Defence in depth; the token should never reach output. */
export function redact(text, secret) {
  if (typeof text !== 'string') return text;
  if (!secret) return text;
  return text.split(secret).join('[redacted]');
}

function clip(text, secret) {
  const clean = redact(String(text), secret).replace(/[\u0000-\u001f\u007f]/gu, ' ');
  return clean.length > maxErrorText ? clean.slice(0, maxErrorText) + '…' : clean;
}

async function readCapped(response, maxBytes, controller) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    controller.abort();
    throw new ApiError('response_too_large', 'response exceeds the configured size limit', {status: response.status});
  }
  if (!response.body) return '';
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      controller.abort();
      throw new ApiError('response_too_large', 'response exceeds the configured size limit', {status: response.status});
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString('utf8');
}

function envelopeError(status, parsed, secret) {
  const error = parsed && typeof parsed === 'object' && parsed.error && typeof parsed.error === 'object' ? parsed.error : null;
  const code = error && typeof error.code === 'string' && codeShape.test(error.code) ? error.code : 'http_' + status;
  const message = error && typeof error.message === 'string' ? clip(error.message, secret) : 'request failed with HTTP ' + status;
  const correlationId = parsed && typeof parsed.correlationId === 'string' && correlationShape.test(parsed.correlationId) ? parsed.correlationId : null;
  return new ApiError(code, message, {status, retryable: error?.retryable === true, correlationId});
}

/**
 * Create the client. `base` is the parsed base URL ({origin, pathPrefix}); `fetchImpl` is injectable for tests.
 * Methods: get(path, query?, {auth?}) and request(method, ...) which refuses everything but GET.
 */
export function createApiClient({base, token, timeoutMs, maxResponseBytes, fetchImpl = globalThis.fetch}) {
  if (!base || typeof base.origin !== 'string') throw new TypeError('base is required');

  function buildUrl(path, query) {
    if (typeof path !== 'string' || !path.startsWith('/v1/') || path.includes('..') || path.includes('//') || /[?#\\]/u.test(path)) {
      throw new ApiError('invalid_path', 'path is not a /v1 resource path');
    }
    const url = new URL(base.origin + base.pathPrefix + path);
    if (url.origin !== base.origin) throw new ApiError('invalid_path', 'path left the configured origin');
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url;
  }

  async function request(method, path, query, {auth = true} = {}) {
    if (!ALLOWED_METHODS.includes(method)) {
      // Checked before anything else: no URL is built and no connection is opened.
      throw new ApiError('method_refused', 'the CLI is read-only; only GET is allowed');
    }
    const url = buildUrl(path, query);
    const headers = {Accept: 'application/json', 'X-Correlation-Id': randomUUID()};
    if (auth) {
      if (!token) throw new ApiError('missing_token', 'this command needs an API token');
      headers.Authorization = 'Bearer ' + token;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(url, {method: 'GET', headers, redirect: 'manual', signal: controller.signal});
    } catch {
      clearTimeout(timer);
      // The underlying error text is not forwarded: it may carry addresses or internals.
      if (controller.signal.aborted) throw new ApiError('timeout', 'the career-on API did not answer in time', {retryable: true});
      throw new ApiError('network_error', 'could not reach the career-on API', {retryable: true});
    }
    try {
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        controller.abort();
        throw new ApiError('redirect_refused', 'the career-on API answered with a redirect, which is not followed', {status: response.status || null});
      }
      let text;
      try {
        text = await readCapped(response, maxResponseBytes, controller);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (controller.signal.aborted) throw new ApiError('timeout', 'the career-on API did not answer in time', {retryable: true});
        throw new ApiError('network_error', 'the response could not be read', {retryable: true});
      }
      const contentType = response.headers.get('content-type') ?? '';
      let parsed = null;
      if (/^application\/json\b/iu.test(contentType)) {
        try { parsed = JSON.parse(text); } catch { parsed = null; }
      }
      if (response.status < 200 || response.status >= 300) throw envelopeError(response.status, parsed, token);
      if (parsed === null || typeof parsed !== 'object') {
        throw new ApiError('invalid_response', 'the career-on API returned a response that is not a JSON object', {status: response.status});
      }
      return {status: response.status, body: parsed};
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    request,
    get: (path, query, options) => request('GET', path, query, options),
  });
}
