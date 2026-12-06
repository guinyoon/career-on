// X-7: page content is untrusted. Everything taken from the active tab (URL, title, selected text)
// goes through these functions before it is shown or sent. No DOM, no network: runs in the
// extension pages and in node:test alike.

export const MAX_TITLE_CHARS = 300;
export const MAX_SELECTION_CHARS = 2000;
export const MAX_URL_CHARS = 2048;

// C0/C1 controls (tab/newline included: titles are single-line), bidi embeddings/overrides/isolates,
// marks, zero-width characters, line/paragraph separators and the BOM.
const unsafeChars = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/gu;
const hasUnsafeChar = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/u;

// Query parameters that carry credentials or one-time secrets in common sites. They are removed from a
// page URL before it is shown or sent; the listing itself never needs them.
const secretParams = new Set([
  'access_token', 'id_token', 'refresh_token', 'token', 'auth', 'authorization', 'code', 'state',
  'session', 'sessionid', 'session_id', 'sid', 'jsessionid', 'phpsessid', 'password', 'passwd', 'pwd',
  'apikey', 'api_key', 'key', 'secret', 'client_secret', 'signature', 'sig', 'x-amz-signature',
  'x-amz-credential', 'x-amz-security-token', 'otp', 'ticket',
]);

/** Cut a string to at most `max` code points without splitting a surrogate pair. */
export function truncateCodePoints(text, max) {
  const points = Array.from(text);
  return points.length > max ? points.slice(0, max).join('') : text;
}

/**
 * Normalise untrusted text into one safe line: NFC, unsafe characters replaced by spaces,
 * whitespace collapsed, trimmed, capped at `max` code points. Non-strings become ''.
 */
export function sanitizeText(raw, max = MAX_TITLE_CHARS) {
  if (typeof raw !== 'string') return '';
  const clean = raw.slice(0, max * 4).normalize('NFC').replace(unsafeChars, ' ').replace(/\s+/gu, ' ').trim();
  return truncateCodePoints(clean, max).trim();
}

/**
 * Accept a page URL only when it is plain http(s) without embedded credentials. The fragment and
 * credential-like query parameters are dropped. Returns the normalised string or null.
 */
export function sanitizePageUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL_CHARS * 2) return null;
  if (hasUnsafeChar.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  url.hash = '';
  // Re-serialise the query only when something is removed, so ordinary listing URLs stay byte-identical.
  const secrets = [...url.searchParams.keys()].filter(key => secretParams.has(key.toLowerCase()));
  for (const key of secrets) url.searchParams.delete(key);
  const text = url.href;
  if (text.length > MAX_URL_CHARS || /\s/u.test(text)) return null;
  return text;
}
