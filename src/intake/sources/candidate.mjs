// Candidate-contract record and batch builders shared by the P1-I source parsers.
//
// Output follows contracts/v1/candidate.schema.json. Parsers produce records; the caller (a collector run)
// supplies batchId and observedAt and wraps the parse result in a batch. Nothing here records, fetches or
// calls a model.
import { sha256Hex } from './untrusted.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/u;
const REQUEST_KEY = /^[A-Za-z0-9_-]{8,80}$/u;

/** True when `value` satisfies common.schema.json#/$defs/id. */
export const isContractId = value => typeof value === 'string' && value.length <= 160 && ID.test(value);

/** Stable short id derived from text, for sources whose rows carry no stable key of their own. */
export const digestId = (...parts) => sha256Hex(parts.map(String).join('\u001f')).slice(0, 24);

/**
 * One candidate record. `evidenceKey` names the raw record (e.g. its digest) so a reviewer can trace the
 * candidate back to the saved response it came from.
 */
export function candidateRecord({ slug, listingKey, title, sourceUrl, organizerUrlHint = null, evidenceKey }) {
  const listingId = `${slug}:${listingKey}`;
  const evidenceRef = `ev:${slug}:${evidenceKey}`;
  if (!isContractId(listingId) || !isContractId(evidenceRef)) throw new TypeError('invalid listing or evidence id');
  return {
    listingId,
    title,
    sourceUrl,
    organizerUrlHint: organizerUrlHint ?? null,
    attachments: [],
    evidenceRefs: [evidenceRef],
  };
}

/** Keeps the first record per listingId; later duplicates are reported, never merged. */
export function dropDuplicateListings(candidates, rejected) {
  const seen = new Set();
  const kept = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.listingId)) { rejected.push({ listingId: candidate.listingId, reason: 'duplicate_listing' }); continue; }
    seen.add(candidate.listingId);
    kept.push(candidate);
  }
  return kept;
}

/**
 * Wraps a parser result in a v1 candidate batch. The caller owns batchId (idempotency key of this run)
 * and observedAt (when the response was saved, with offset).
 */
export function buildCandidateBatch({ producer, batchId, observedAt, result }) {
  if (!isContractId(producer)) throw new TypeError('producer must be a contract id');
  if (typeof batchId !== 'string' || !REQUEST_KEY.test(batchId)) throw new TypeError('batchId must match [A-Za-z0-9_-]{8,80}');
  if (typeof observedAt !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(observedAt) || !Number.isFinite(Date.parse(observedAt))) {
    throw new TypeError('observedAt must be an ISO-8601 instant with offset');
  }
  if (!result || !['complete', 'partial', 'failed'].includes(result.health) || !Array.isArray(result.candidates)) {
    throw new TypeError('result must come from a source parser');
  }
  return {
    schemaVersion: 1,
    batchId,
    producer,
    observedAt,
    sourceHealth: result.health,
    candidates: result.health === 'failed' ? [] : result.candidates.map(c => ({ ...c, attachments: [...c.attachments], evidenceRefs: [...c.evidenceRefs] })),
  };
}
