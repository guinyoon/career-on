// GET /v1/events (P0-11; docs/program/API.md §2.2.3) — scope event:read.
//
//   ?cursor=<opaque>   continue after this position (alias ?after=, as written in API.md §2.2.3; not both)
//   ?limit=1..100      default 50
//   ?types=a,b         only these contract event types
// Response {schemaVersion:1, items:[event…], nextCursor, hasMore}. nextCursor is always a string: store it
// and send it back to continue, even when no items were returned. Items are in sequence order.
//
// Cursor: base64url("v1.<feed epoch>.<sequence>"). It is opaque to clients. A cursor from another feed epoch
// (e.g. an isolated restore) or older than retention answers 409 cursor_expired: resynchronise from
// snapshots and restart without a cursor. Malformed or future cursors answer 400 invalid_field.
import {validateContract} from '../contract-validate.mjs';
import {EVENT_TYPES, EventLog, EventLogError, MAX_PAGE} from '../events/log.mjs';
import {V1Error, V1_SCHEMA_VERSION} from './errors.mjs';

const cursorText = /^v1\.([0-9a-f]{16})\.(0|[1-9][0-9]{0,15})$/u;
const base64url = /^[A-Za-z0-9_-]{1,200}$/u;
// Detailed project plans are reserved for a separately authorized workspace queue.
const knownTypes = new Set(EVENT_TYPES.filter(type => type !== 'project.provision_requested'));

export const encodeCursor = (epoch, sequence) => Buffer.from('v1.' + epoch + '.' + sequence, 'utf8').toString('base64url');

export function decodeCursor(raw) {
  const invalid = () => new V1Error('invalid_field', 'cursor is not valid', {details: {field: 'cursor'}});
  if (!base64url.test(raw)) throw invalid();
  const match = cursorText.exec(Buffer.from(raw, 'base64url').toString('utf8'));
  if (!match || encodeCursor(match[1], match[2]) !== raw) throw invalid();
  const sequence = Number(match[2]);
  if (!Number.isSafeInteger(sequence)) throw invalid();
  return {epoch: match[1], sequence};
}

/** No feed configured: GET /v1/events answers 503 instead of an empty (misleading) feed. */
export const unavailableEventSource = null;

/** Feed source over an Enterprise database at schema V15. */
export function eventLogSource(db, {clock} = {}) {
  let log = null;
  return {log: () => (log ??= new EventLog(db, {clock}))};
}

function logOf(source) {
  if (!source) throw new V1Error('unavailable', 'event feed is not configured', {retryable: true, headers: {'Retry-After': '60'}});
  try { return source.log(); } catch {
    throw new V1Error('unavailable', 'event feed is unavailable', {retryable: true, headers: {'Retry-After': '60'}});
  }
}

function readLimit(query) {
  if (!query.has('limit')) return 50;
  const raw = query.get('limit');
  if (!/^[1-9][0-9]{0,2}$/u.test(raw) || Number(raw) > MAX_PAGE) {
    throw new V1Error('invalid_field', 'limit must be an integer from 1 to ' + MAX_PAGE, {details: {field: 'limit'}});
  }
  return Number(raw);
}

function readTypes(query) {
  if (!query.has('types')) return null;
  const types = query.get('types').split(',');
  if (!types.length || types.length > EVENT_TYPES.length || new Set(types).size !== types.length || types.some(type => !knownTypes.has(type))) {
    throw new V1Error('invalid_field', 'types must be distinct v1 event types', {details: {field: 'types'}});
  }
  return types;
}

export function eventRoutes({events = unavailableEventSource, collectionEvents = null} = {}) {
  return [{
    method: 'GET', path: /^\/v1\/events$/u, scope: 'event:read', query: ['cursor', 'after', 'limit', 'types'],
    handler: ({query, principal}) => {
      if (query.has('cursor') && query.has('after')) {
        throw new V1Error('invalid_field', 'use cursor or after, not both', {details: {field: 'after'}});
      }
      const raw = query.has('cursor') ? query.get('cursor') : query.has('after') ? query.get('after') : null;
      const limit = readLimit(query), types = readTypes(query);
      const collection = types?.includes('collection.failed');
      if (collection && types.length !== 1) throw new V1Error('invalid_field', 'collection.failed uses its workspace feed only');
      const scoped = collection ? collectionEvents?.forPrincipal(principal) : null;
      const log = logOf(collection ? scoped : events);
      const {epoch} = log.state();
      let after = null;
      if (raw !== null) {
        const cursor = decodeCursor(raw);
        if (cursor.epoch !== epoch) throw new V1Error('cursor_expired', 'cursor belongs to another event feed; resynchronise');
        after = cursor.sequence;
      }
      let page;
      try {
        page = log.page({after, limit, types});
      } catch (error) {
        if (!(error instanceof EventLogError)) throw error;
        if (error.code === 'cursor_expired') throw new V1Error('cursor_expired', 'cursor is older than the event retention window; resynchronise');
        throw new V1Error('invalid_field', 'cursor is not valid', {details: {field: 'cursor'}});
      }
      // Producer-side contract check: a stored item that fails the contract is never sent.
      if (!page.items.every(item => validateContract('event', item))) {
        throw new V1Error('contract_violation', 'stored event does not satisfy the v1 contract');
      }
      return {status: 200, body: {
        schemaVersion: V1_SCHEMA_VERSION,
        items: page.items,
        nextCursor: encodeCursor(epoch, page.position),
        hasMore: page.hasMore,
      }};
    },
  }];
}
