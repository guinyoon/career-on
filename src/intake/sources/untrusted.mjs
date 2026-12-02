// Untrusted-content helpers for saved source responses (P1-I).
//
// Everything a source parser reads is external data. These helpers never evaluate it: markup is stripped,
// control and invisible formatting characters are removed, lengths are capped, and only plain http(s)
// links without credentials survive. Deterministic, no network, no model calls.
import { createHash } from 'node:crypto';

/** Largest saved response a parser accepts (bytes of UTF-16 text, checked before parsing). */
export const MAX_RESPONSE_CHARS = 4 * 1024 * 1024;
export const MAX_TITLE_CHARS = 200;
export const MAX_URL_CHARS = 2048;
/** Contract limit on candidates per batch (contracts/v1/candidate.schema.json maxItems). */
export const MAX_CANDIDATES = 200;

const ENTITIES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#160': ' ' });

/** Decodes the small set of named entities plus numeric references; invalid code points become a space. */
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z0-9]{2,8});/giu, (whole, name) => {
    const lower = name.toLowerCase();
    if (Object.hasOwn(ENTITIES, lower)) return ENTITIES[lower];
    if (lower.startsWith('#')) {
      const code = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
    }
    return whole;
  });
}

// C0/C1 controls (tab/newline are folded into spaces later), bidi overrides/isolates, zero-width and BOM.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/gu;

/**
 * Plain single-line text from an untrusted value: script/style blocks and tags removed, entities decoded,
 * control and invisible characters dropped, whitespace collapsed, capped at `max` code points.
 * Returns '' for non-string input.
 */
export function cleanText(value, max = MAX_TITLE_CHARS) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  let text = String(value).slice(0, max * 8);
  text = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
    .replace(/<(script|style|noscript|template|iframe|object|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, ' ')
    .replace(/<!--[\s\S]*?-->/gu, ' ')
    .replace(/<[^>]*>/gu, ' ');
  // Decode once, then strip again: an encoded `&lt;script&gt;` must not come back as markup.
  text = decodeEntities(text).replace(/<[^>]*>/gu, ' ');
  text = text.replace(/\s/gu, ' ').replace(UNSAFE_CHARS, '').replace(/ {2,}/gu, ' ').trim();
  const points = [...text];
  return points.length > max ? points.slice(0, max).join('').trim() : text;
}

/**
 * A link that may be stored: absolute http(s), no credentials, no whitespace or control characters,
 * at most MAX_URL_CHARS. Returns the normalized href or null. javascript:, data:, file:, relative and
 * protocol-relative links are rejected.
 */
export function safeHttpUrl(value) {
  if (typeof value !== 'string') return null;
  const raw = decodeEntities(value.trim());
  if (!raw || raw.length > MAX_URL_CHARS || /[\s\u0000-\u001f\u007f-\u009f]/u.test(raw)) return null;
  if (!/^https?:\/\//iu.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || !url.hostname) return null;
  const href = url.href;
  return href.length <= MAX_URL_CHARS && /^https?:\/\/[^\s]+$/u.test(href) ? href : null;
}

export const sha256Hex = value => createHash('sha256').update(value).digest('hex');

/** Own-property read, so `__proto__` or inherited keys in parsed JSON are never consulted. */
export const field = (record, key) => (record !== null && typeof record === 'object' && Object.hasOwn(record, key) ? record[key] : undefined);

/** Rejects oversized or non-string input before any parsing. Returns an error code or null. */
export function responseInputError(text) {
  if (typeof text !== 'string') return 'response_not_text';
  if (text.length === 0) return 'response_empty';
  if (text.length > MAX_RESPONSE_CHARS) return 'response_too_large';
  return null;
}

/**
 * Common result shape for every source parser.
 * health: 'complete' when every record became a candidate and no further page is announced;
 * 'partial' when a record was rejected, the batch was capped, or more pages exist;
 * 'failed' when the response itself could not be read (then candidates is empty).
 */
export function parseResult({ candidates = [], rejected = [], morePages = false, failure = null, page = null }) {
  if (failure) return Object.freeze({ health: 'failed', failure, candidates: [], rejected, morePages: false, page });
  let kept = candidates;
  const extra = [...rejected];
  if (kept.length > MAX_CANDIDATES) {
    for (const c of kept.slice(MAX_CANDIDATES)) extra.push({ listingId: c.listingId, reason: 'batch_cap_exceeded' });
    kept = kept.slice(0, MAX_CANDIDATES);
  }
  const health = extra.length === 0 && !morePages ? 'complete' : 'partial';
  return Object.freeze({ health, failure: null, candidates: kept, rejected: extra, morePages, page });
}
