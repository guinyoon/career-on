// X-7: build one candidate batch (contracts/v1/candidate.schema.json) from what the user confirmed.
// The batch only says "someone saw this listing at this URL". Verification against the official
// source happens later on the backend; nothing here can mark a listing verified.
import {sanitizePageUrl, sanitizeText, MAX_TITLE_CHARS, MAX_SELECTION_CHARS} from './sanitize.js';

export const EXTENSION_VERSION = '0.1.0';
// common.schema.json#/$defs/id
export const PRODUCER = 'careeron.browser-extension@' + EXTENSION_VERSION;
// A manual one-page capture never covers a whole source, so it can never support a
// "no new postings" claim: the batch is always `partial`.
export const SOURCE_HEALTH = 'partial';
/** The only state this client reports after a successful submission. */
export const PENDING_STATE = 'pending_official_verification';

const requestKey = /^[A-Za-z0-9_-]{8,80}$/u;

export class CandidateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CandidateError';
    this.code = code;
  }
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Stable listing id per page URL, so repeated captures of one page stay one listing in the ledger. */
export async function listingIdFor(sourceUrl) {
  return 'url:sha256:' + await sha256Hex(sourceUrl);
}

/** Random batch id (= Idempotency-Key), created once per confirmed submission. */
export function newBatchId() {
  return 'bx-' + globalThis.crypto.randomUUID();
}

/** Page facts as shown in the confirm form: sanitised URL, title and optional selection. */
export function readPage({url, title, selection}) {
  const sourceUrl = sanitizePageUrl(url);
  return Object.freeze({
    sourceUrl,
    title: sanitizeText(title, MAX_TITLE_CHARS),
    selection: sanitizeText(selection, MAX_SELECTION_CHARS),
  });
}

/**
 * Build the batch from the confirmed form. `title` is whatever the user left in the form (page
 * title, selected text or their own edit); `organizerUrlHint` is optional.
 */
export async function buildCandidateBatch({sourceUrl, title, organizerUrlHint = '', batchId = newBatchId(), now = new Date()}) {
  const url = sanitizePageUrl(sourceUrl);
  if (!url) throw new CandidateError('invalid_url', '이 페이지 주소는 접수할 수 없습니다 (http/https, 사용자 정보 없는 주소만).');
  const cleanTitle = sanitizeText(title, MAX_TITLE_CHARS);
  if (!cleanTitle) throw new CandidateError('title_required', '제목을 입력하세요.');
  let hint = null;
  if (typeof organizerUrlHint === 'string' && organizerUrlHint.trim() !== '') {
    hint = sanitizePageUrl(organizerUrlHint.trim());
    if (!hint) throw new CandidateError('invalid_hint', '주최 기관 주소가 올바르지 않습니다 (http/https만).');
  }
  if (typeof batchId !== 'string' || !requestKey.test(batchId)) throw new CandidateError('invalid_batch', 'batchId 형식 오류');
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new CandidateError('invalid_time', '시각 오류');
  return {
    schemaVersion: 1,
    batchId,
    producer: PRODUCER,
    observedAt: now.toISOString(),
    sourceHealth: SOURCE_HEALTH,
    candidates: [{
      listingId: await listingIdFor(url),
      title: cleanTitle,
      sourceUrl: url,
      organizerUrlHint: hint,
      attachments: [],
      evidenceRefs: [],
    }],
  };
}

/**
 * A retry must resend exactly the same batch (same batchId and body) so the backend replays the
 * first answer instead of recording a second observation. Reuse the pending batch when the user
 * submits the same page with the same form values.
 */
export function samePendingSubmission(pending, {sourceUrl, title, organizerUrlHint = ''}) {
  const candidate = pending?.candidates?.[0];
  if (!candidate) return false;
  const hint = typeof organizerUrlHint === 'string' && organizerUrlHint.trim() !== '' ? sanitizePageUrl(organizerUrlHint.trim()) : null;
  return candidate.sourceUrl === sanitizePageUrl(sourceUrl)
    && candidate.title === sanitizeText(title, MAX_TITLE_CHARS)
    && candidate.organizerUrlHint === hint;
}
