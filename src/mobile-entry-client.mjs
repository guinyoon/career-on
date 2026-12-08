import {randomUUID} from 'node:crypto';

const requestIdShape = /^[A-Za-z0-9._:-]{1,160}$/u;
const keyShape = /^[A-Za-z0-9._:-]{8,160}$/u;
const commandShape = /^[a-z][a-z0-9_.-]{0,99}$/u;
const idShape = /^[A-Za-z0-9._:-]{1,160}$/u;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function parseMobileEntryBase(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new TypeError('mobile entry URL is required');
  let url;
  try { url = new URL(raw.trim()); } catch { throw new TypeError('mobile entry URL is invalid'); }
  if (url.username || url.password || url.search || url.hash || raw.includes('?') || raw.includes('#')) throw new TypeError('mobile entry URL is invalid');
  if (url.protocol === 'http:' ? !loopbackHosts.has(url.hostname) : url.protocol !== 'https:') throw new TypeError('mobile entry URL must use HTTPS or loopback HTTP');
  const prefix = url.pathname.replace(/\/+$/u, '');
  return Object.freeze({origin: url.origin, pathPrefix: prefix.endsWith('/v1') ? prefix.slice(0, -3) : prefix});
}

export class MobileEntryError extends Error {
  constructor(code, status = null, retryable = false) {
    super(code);
    this.name = 'MobileEntryError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

/** Separate, narrow POST client. Existing CLI/MCP /v1 clients remain GET-only. */
export function createMobileEntryClient({base, token, timeoutMs = 10_000, maxResponseBytes = 65_536, fetchImpl = fetch, now = Date.now, makeRequestId = randomUUID}) {
  if (!base || typeof base.origin !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/u.test(token ?? '')) throw new TypeError('mobile entry client configuration is invalid');
  const urlFor = path => {
    const url = new URL(base.origin + (base.pathPrefix ?? '') + path);
    if (url.origin !== base.origin) throw new MobileEntryError('invalid_path');
    return url;
  };

  async function request(method, path, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetchImpl(urlFor(path), {
          method, redirect: 'manual', signal: controller.signal,
          headers: {Accept: 'application/json', Authorization: 'Bearer ' + token, ...(body ? {'Content-Type': 'application/json'} : {})},
          ...(body ? {body: JSON.stringify(body)} : {}),
        });
      } catch {
        throw new MobileEntryError(controller.signal.aborted ? 'timeout' : 'network_error', null, true);
      }
      if (response.type === 'opaqueredirect' || response.status >= 300 && response.status < 400) throw new MobileEntryError('redirect_refused', response.status);
      if (!/^application\/json\b/iu.test(response.headers.get('content-type') ?? '')) throw new MobileEntryError('invalid_response', response.status);
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxResponseBytes) throw new MobileEntryError('response_too_large', response.status);
      const chunks = []; let size = 0;
      if (response.body) for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > maxResponseBytes) { controller.abort(); throw new MobileEntryError('response_too_large', response.status); }
        chunks.push(Buffer.from(chunk));
      }
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.includes(token)) throw new MobileEntryError('credential_echo', response.status);
      let parsed;
      try { parsed = JSON.parse(text); } catch { throw new MobileEntryError('invalid_response', response.status); }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new MobileEntryError('invalid_response', response.status);
      if (!response.ok) {
        const code = typeof parsed.error?.code === 'string' && /^[a-z][a-z0-9_:-]{0,79}$/u.test(parsed.error.code) ? parsed.error.code : 'request_failed';
        throw new MobileEntryError(code, response.status, parsed.error?.retryable === true);
      }
      return parsed;
    } finally { clearTimeout(timer); }
  }

  return Object.freeze({
    submit: ({command, payload, idempotencyKey, ttlMs} = {}) => {
      if (!commandShape.test(command ?? '') || !keyShape.test(idempotencyKey ?? '')) throw new MobileEntryError('invalid_request');
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new MobileEntryError('invalid_payload');
      if (ttlMs !== undefined && (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 900_000)) throw new MobileEntryError('invalid_ttl');
      const requestId = makeRequestId(), issuedAt = now();
      if (!requestIdShape.test(requestId ?? '') || !Number.isSafeInteger(issuedAt) || issuedAt < 0) throw new MobileEntryError('invalid_request_id');
      const body = {schemaVersion: 1, requestId, idempotencyKey, command, payload, issuedAt, ...(ttlMs === undefined ? {} : {ttlMs})};
      if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 16_384) throw new MobileEntryError('request_too_large');
      return request('POST', '/v1/mobile/entry', body);
    },
    status: commandId => {
      if (!idShape.test(commandId ?? '')) throw new MobileEntryError('invalid_command_id');
      return request('GET', '/v1/mobile/commands/' + encodeURIComponent(commandId));
    },
  });
}
