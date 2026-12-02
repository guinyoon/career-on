// Outgoing-text guard for AI Hub prompts (P4-A, REQ-AI-022, REQ-SEC-003).
// Personal data stays with Jebris (docs/program/ARCHITECTURE.md §2) and secrets never
// enter a model prompt (ARCHITECTURE.md §8). The value patterns follow
// src/api-v1/personal-data.mjs (email, Korean mobile numbers) and add the
// resident registration number and common credential shapes. This module is a
// pure scanner: it returns finding kinds only and never echoes the matched text.

const email = /[^\s@<>()[\]"']+@[^\s@<>()[\]"']+\.[A-Za-z]{2,}/gu;
const phoneInText = /(?<![0-9])01[016789][-. ]\d{3,4}[-. ]\d{4}(?![0-9])|\+82[-. ]?1[016789][-. ]?\d{3,4}[-. ]?\d{4}(?![0-9])|(?<![0-9A-Za-z])01[016789]\d{7,8}(?![0-9A-Za-z])/gu;
const rrn = /(?<![0-9A-Za-z])\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[- ]?[1-8]\d{6}(?![0-9A-Za-z])/gu;
const secretShapes = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu,
  /\bsk-[A-Za-z0-9_-]{16,}/gu,
  /\b(?:api[_-]?key|access[_-]?token|secret|password|passwd)\s*[:=]\s*\S{6,}/giu,
  /\bAIHUB_API_KEY\b/gu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/gu,
];

const PERSONAL = Object.freeze([['email', email], ['phone', phoneInText], ['resident_registration_number', rrn]]);

/**
 * Returns the finding kinds in `text` (never the matched values).
 * `secrets` lists exact secret values (e.g. the configured key) that must never be sent.
 */
export function scanOutgoingText(text, {secrets = []} = {}) {
  if (typeof text !== 'string') return ['not_text'];
  const findings = new Set();
  for (const [kind, pattern] of PERSONAL) { pattern.lastIndex = 0; if (pattern.test(text)) findings.add(kind); }
  for (const pattern of secretShapes) { pattern.lastIndex = 0; if (pattern.test(text)) findings.add('secret'); }
  for (const secret of secrets) if (typeof secret === 'string' && secret.length >= 4 && text.includes(secret)) findings.add('secret');
  return [...findings].sort();
}

/**
 * Replaces personal values with fixed placeholders so a public posting (which often carries an
 * organiser contact) can be sent. Callers must quote-match against the redacted text they sent.
 */
export function redactPersonalData(text) {
  if (typeof text !== 'string') throw new TypeError('text required');
  return text.replace(email, '[이메일]').replace(phoneInText, '[전화번호]').replace(rrn, '[주민번호]');
}
