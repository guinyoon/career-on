// /v1 candidate ledger endpoints (docs/program/API.md §2.2.1, P1-D2).
//
//   POST /v1/candidates/batches              scope candidate:ingest, Idempotency-Key = batchId
//   GET  /v1/candidates/batches/{batchId}    scope candidate:ingest (stored outcome of one batch)
//   GET  /v1/candidates/ledger               scope opportunity:read + principal kind discord|jebris
//                                            (read model for the Discord feed; ?limit=&cursor= pages it)
//
// The read endpoint uses opportunity:read because API.md §2.1.3 lists no candidate read scope and gives the
// Discord bot opportunity:read; without query parameters it serves the same view as `node src/intake/cli.mjs export`.
// The ledger holds unverified collector output, while opportunity:read is also grantable to read-only `ext:`
// extension principals that should see verified opportunities only. principals.mjs accepts a fixed scope list, so a
// dedicated candidate read scope cannot be added here (P1-D3); the route instead admits only the first-party
// principal kinds (`discord`, `jebris`). Every other kind holding opportunity:read gets 403 `forbidden`.
// Handlers are synchronous (node:sqlite), as the router requires. Durable idempotency is the ledger's own
// (workspace, batchId) receipt, so a resend after a server restart is still a replay, never a second write.
import {DomainError} from '../store.mjs';
import {CandidateLedger, MAX_PAGE_LIMIT} from '../intake/candidate-ledger.mjs';
import {V1Error, V1_SCHEMA_VERSION} from './errors.mjs';

export const CANDIDATE_WORKSPACE_ENV = 'CAREERON_V1_CANDIDATE_WORKSPACE';
const batchIdPattern = '([A-Za-z0-9_-]{8,80})'; // common#/$defs/requestKey
const workspacePattern = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,79}$/u;

/** Principal kinds allowed to read unverified candidates (see header). */
export const CANDIDATE_READER_KINDS = Object.freeze(['discord', 'jebris']);
/**
 * API.md §2.2.1: a candidate batch body may be up to 1 MiB (200 candidates). The /v1 router currently reads every body
 * with its global 64 KiB limit and has no per-route override; this value takes effect once router.mjs honours
 * `route.bodyLimit` (owned by P0-12). Until then larger batches are refused with 413 `body_limit`.
 */
export const CANDIDATE_BATCH_BODY_LIMIT = 1024 * 1024;
const DEFAULT_PAGE_LIMIT = 50;
const CURSOR_VERSION = 1;
const maxCursorLength = 1024;

/** No ledger configured: every candidate route answers 503 instead of guessing a workspace. */
export const unavailableCandidateSource = null;

/**
 * Ledger source bound to one Enterprise database and one server-configured workspace. /v1 principals carry
 * no workspace, so the workspace is deployment configuration (CAREERON_V1_CANDIDATE_WORKSPACE), never input.
 */
export function candidateLedgerSource(db, workspace, {clock = Date.now} = {}) {
  if (typeof workspace !== 'string' || !workspacePattern.test(workspace)) throw new Error('invalid candidate ledger workspace');
  return {ledger: () => new CandidateLedger(db, workspace, {clock})};
}

/** Source from the environment; unset means unavailable (fail closed). */
export function candidateSourceFromEnv(db, env = process.env, {clock} = {}) {
  const workspace = env[CANDIDATE_WORKSPACE_ENV]?.trim();
  return workspace ? candidateLedgerSource(db, workspace, {clock}) : unavailableCandidateSource;
}

function ledgerOf(source) {
  if (!source) {
    throw new V1Error('unavailable', 'candidate ledger is not configured', {retryable: true, headers: {'Retry-After': '60'}});
  }
  try {
    return source.ledger();
  } catch {
    // e.g. an Enterprise database still at schema V13: an operator must migrate, the client may retry later.
    throw new V1Error('unavailable', 'candidate ledger is unavailable', {retryable: true, headers: {'Retry-After': '60'}});
  }
}

const outcome = receipt => ({
  schemaVersion: V1_SCHEMA_VERSION,
  batchId: receipt.batchId,
  payloadDigest: receipt.payloadDigest,
  accepted: receipt.accepted,
  // Every listing of an accepted batch is kept as its own observation; nothing is merged or partially rejected.
  duplicates: 0,
  rejected: [],
});

function record(source, {body, headers}) {
  // API.md §2.1.6: when the contract carries its own key (batchId), the header must carry the same value.
  if (headers['idempotency-key'] !== body.batchId) {
    throw new V1Error('invalid_field', 'Idempotency-Key must equal batchId', {details: {field: 'Idempotency-Key'}});
  }
  const ledger = ledgerOf(source);
  let result;
  try {
    result = ledger.record(body);
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    if (error.status === 409) {
      throw new V1Error('idempotency_conflict', 'batchId was already recorded with a different payload', {
        details: {batchId: error.batchId, storedDigest: error.existingDigest},
      });
    }
    if (error.status === 422) throw new V1Error('unsupported_schema_version', 'unsupported schemaVersion', {details: {supported: [V1_SCHEMA_VERSION]}});
    // Fixed message: the contract validator's detail is not echoed back.
    throw new V1Error('invalid_field', 'candidate batch does not satisfy the v1 contract', {details: {field: '$'}});
  }
  const receipt = ledger.receipt(body.batchId);
  if (!receipt) throw new Error('candidate receipt missing after record');
  if (result.status === 'replayed') return {status: 200, body: outcome(receipt), headers: {'Idempotent-Replayed': 'true'}};
  return {status: 201, body: outcome(receipt)};
}

// Opaque keyset cursor: base64url(JSON [version, producer, listingId]). Keyset positions do not expire; new
// listings that sort before the cursor appear on the next full read, never as a duplicate on a later page.
export const encodeCursor = ({producer, listingId}) => Buffer.from(JSON.stringify([CURSOR_VERSION, producer, listingId]), 'utf8').toString('base64url');

function decodeCursor(raw) {
  const bad = () => new V1Error('invalid_field', 'cursor is invalid', {details: {field: 'cursor'}});
  if (raw.length < 1 || raw.length > maxCursorLength || !/^[A-Za-z0-9_-]+$/u.test(raw)) throw bad();
  let value;
  try { value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')); } catch { throw bad(); }
  if (!Array.isArray(value) || value.length !== 3 || value[0] !== CURSOR_VERSION
    || typeof value[1] !== 'string' || typeof value[2] !== 'string' || !value[1] || !value[2]) throw bad();
  return {producer: value[1], listingId: value[2]};
}

function pageLimit(raw) {
  if (raw === null) return DEFAULT_PAGE_LIMIT;
  if (!/^[1-9][0-9]{0,2}$/u.test(raw) || Number(raw) > MAX_PAGE_LIMIT) {
    throw new V1Error('invalid_field', 'limit must be an integer from 1 to ' + MAX_PAGE_LIMIT, {details: {field: 'limit'}});
  }
  return Number(raw);
}

function readLedger(source, {principal, query}) {
  if (!CANDIDATE_READER_KINDS.includes(principal.kind)) {
    throw new V1Error('forbidden', 'principal kind may not read unverified candidates');
  }
  // No paging parameters: the full export the Discord feed reads (kind candidate-ledger-export).
  if (!query.has('limit') && !query.has('cursor')) return {status: 200, body: ledgerOf(source).exportView()};
  const limit = pageLimit(query.get('limit'));
  const after = query.has('cursor') ? decodeCursor(query.get('cursor')) : null;
  const {next, ...page} = ledgerOf(source).exportPage({limit, after});
  return {status: 200, body: {...page, nextCursor: next ? encodeCursor(next) : null}};
}

export function candidateRoutes({candidates = unavailableCandidateSource} = {}) {
  return [
    {
      method: 'POST', path: /^\/v1\/candidates\/batches$/u, scope: 'candidate:ingest', write: true,
      bodyLimit: CANDIDATE_BATCH_BODY_LIMIT,
      // Attachment file names are part of the contract; every other personal key is still refused.
      exemptPaths: ['candidates[].attachments[].name'],
      handler: context => record(candidates, context),
    },
    {
      method: 'GET', path: new RegExp('^/v1/candidates/batches/' + batchIdPattern + '$', 'u'), scope: 'candidate:ingest',
      handler: ({params}) => {
        const receipt = ledgerOf(candidates).receipt(params[0]);
        if (!receipt) throw new V1Error('not_found', 'candidate batch not found');
        return {status: 200, body: {...outcome(receipt), producer: receipt.producer, observedAt: receipt.observedAt, sourceHealth: receipt.sourceHealth, receivedAt: receipt.receivedAt}};
      },
    },
    {
      method: 'GET', path: /^\/v1\/candidates\/ledger$/u, scope: 'opportunity:read', query: ['limit', 'cursor'],
      handler: context => readLedger(candidates, context),
    },
  ];
}
