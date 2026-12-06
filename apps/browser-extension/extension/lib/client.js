// X-7: the one write this extension can make: POST /v1/candidates/batches (scope candidate:ingest).
// Same guards as apps/cli and apps/mcp http-client.mjs: one fixed path, no redirects, capped
// response, timeout, no cookies or referrer. The token goes only into the Authorization header and
// never into a message, storage key or log.
import {PENDING_STATE} from './candidate.js';

export const INGEST_PATH = '/v1/candidates/batches';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 65_536;
export const MAX_REQUEST_BYTES = 65_536; // one candidate; well below the route's 1 MiB limit

const codeShape = /^[a-z][a-z0-9_]{0,63}$/u;
const digestShape = /^sha256:[0-9a-f]{64}$/u;

// Fixed Korean messages per v1 error code; server text is never shown.
const messages = {
  unauthorized: '토큰이 없거나 맞지 않습니다. 옵션에서 토큰을 확인하세요.',
  scope_required: '이 토큰에는 candidate:ingest 권한이 없습니다.',
  forbidden: '백엔드가 이 요청을 거부했습니다 (브라우저 출처 거부 정책일 수 있습니다).',
  personal_data_forbidden: '제목이나 주소에 이메일·전화번호 같은 개인정보가 있어 접수할 수 없습니다.',
  idempotency_conflict: '같은 접수 번호로 다른 내용이 이미 접수됐습니다. 새로 접수하세요.',
  invalid_field: '후보 계약에 맞지 않는 값입니다.',
  unknown_field: '후보 계약에 없는 값이 있습니다.',
  body_limit: '요청이 너무 큽니다.',
  rate_limited: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.',
  unavailable: '후보 원장을 지금 쓸 수 없습니다. 잠시 후 다시 시도하세요.',
  timeout: '백엔드가 제때 응답하지 않았습니다. 같은 내용으로 다시 시도할 수 있습니다.',
  network_error: '백엔드에 연결하지 못했습니다. 같은 내용으로 다시 시도할 수 있습니다.',
  redirect_refused: '백엔드가 리다이렉트로 응답했습니다. 따라가지 않습니다.',
  response_too_large: '응답이 너무 큽니다.',
  invalid_response: '백엔드 응답 형식이 예상과 다릅니다.',
  request_too_large: '보낼 내용이 너무 큽니다.',
};

export class SubmitError extends Error {
  constructor(code, {status = null, retryable = false} = {}) {
    super(messages[code] ?? '접수에 실패했습니다 (HTTP ' + (status ?? '?') + ').');
    this.name = 'SubmitError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

async function readCapped(response, controller) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    controller.abort();
    throw new SubmitError('response_too_large', {status: response.status});
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      controller.abort();
      throw new SubmitError('response_too_large', {status: response.status});
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(all);
}

function ingestUrl(base) {
  const url = new URL(base.origin + base.pathPrefix + INGEST_PATH);
  if (url.origin !== base.origin) throw new SubmitError('invalid_response');
  return url;
}

/**
 * Submit one confirmed batch. Resolves to {state: 'pending_official_verification', batchId,
 * payloadDigest, accepted, replayed}. Throws SubmitError; `retryable` errors may be retried with the
 * very same batch object.
 */
export async function submitCandidateBatch({base, token, batch, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS}) {
  const body = JSON.stringify(batch);
  if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) throw new SubmitError('request_too_large');
  const url = ingestUrl(base);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'Idempotency-Key': batch.batchId,
        'X-Correlation-Id': globalThis.crypto.randomUUID(),
      },
      body,
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw new SubmitError(controller.signal.aborted ? 'timeout' : 'network_error', {retryable: true});
  }
  try {
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      controller.abort();
      throw new SubmitError('redirect_refused', {status: response.status || null});
    }
    let text;
    try {
      text = await readCapped(response, controller);
    } catch (error) {
      if (error instanceof SubmitError) throw error;
      throw new SubmitError(controller.signal.aborted ? 'timeout' : 'network_error', {retryable: true});
    }
    let parsed = null;
    if (/^application\/json\b/iu.test(response.headers.get('content-type') ?? '')) {
      try { parsed = JSON.parse(text); } catch { parsed = null; }
    }
    if (response.status < 200 || response.status >= 300) {
      const error = parsed && typeof parsed === 'object' && parsed.error && typeof parsed.error === 'object' ? parsed.error : null;
      const code = error && typeof error.code === 'string' && codeShape.test(error.code) ? error.code : 'http_' + response.status;
      throw new SubmitError(code, {status: response.status, retryable: error?.retryable === true || response.status >= 500});
    }
    if (!parsed || typeof parsed !== 'object' || parsed.batchId !== batch.batchId
      || typeof parsed.payloadDigest !== 'string' || !digestShape.test(parsed.payloadDigest)
      || !Number.isInteger(parsed.accepted)) {
      throw new SubmitError('invalid_response', {status: response.status});
    }
    return Object.freeze({
      state: PENDING_STATE,
      batchId: parsed.batchId,
      payloadDigest: parsed.payloadDigest,
      accepted: parsed.accepted,
      replayed: response.headers.get('idempotent-replayed') === 'true',
    });
  } finally {
    clearTimeout(timer);
  }
}
