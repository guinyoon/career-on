// Receiver-side dedupe convention for v1 events (P0-11; API.md §2.2.3, §2.2.4).
//
// The same event can arrive more than once: a feed page re-read after a crash before the cursor was saved,
// a webhook redelivery after a timeout, or the same event through both the feed and a webhook. Receivers
// therefore apply an event at most once, keyed by `eventId` only:
//   1. Validate the item against contracts/v1/event (skip, never apply, an invalid item).
//   2. If its eventId was already applied, drop it (no side effect, no error).
//   3. Otherwise apply it, then remember the eventId; persist the feed cursor only after applying.
//   4. Remember eventIds for at least the feed retention (30 days); a bounded receiver may forget the
//      oldest ids first, because ids older than retention are never served again.
// `sequence` is a feed position, not an identity: never dedupe on it (webhook bodies carry the same
// sequence as the feed, but a restored backend may re-issue numbers under a new epoch).
// Shared fixture: test/fixtures/v1-events/receiver-dedupe.json (other receivers can reuse it).
import {validateContract} from '../contract-validate.mjs';

export class EventDeduper {
  constructor({maxIds = 100000} = {}) {
    if (!Number.isSafeInteger(maxIds) || maxIds < 1) throw new Error('maxIds must be a positive integer');
    this.maxIds = maxIds;
    this.seen = new Set();
  }

  get size() { return this.seen.size; }

  /** 'apply' for a new valid event, 'duplicate' for a seen eventId, 'invalid' for a non-contract item. */
  classify(event) {
    if (!validateContract('event', event)) return 'invalid';
    return this.seen.has(event.eventId) ? 'duplicate' : 'apply';
  }

  /** Record an applied eventId (call after the side effect succeeded). */
  remember(eventId) {
    this.seen.delete(eventId);
    this.seen.add(eventId);
    while (this.seen.size > this.maxIds) this.seen.delete(this.seen.values().next().value);
  }

  /** Convenience: classify and, for 'apply', run `apply(event)` then remember. Returns the classification. */
  accept(event, apply = () => {}) {
    const verdict = this.classify(event);
    if (verdict === 'apply') { apply(event); this.remember(event.eventId); }
    return verdict;
  }
}
