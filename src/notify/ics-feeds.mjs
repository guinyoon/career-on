// ICS feed tokens and /v1 calendar routes (X-2, docs/program/API.md §2.2.11).
//
//   POST   /v1/calendar/feeds            scope calendar:feed, body {schemaVersion:1, scope:'user'|'project', projectId?}
//                                        -> 201 {schemaVersion, feedId, url, scope, projectId?, createdAt}
//   DELETE /v1/calendar/feeds/{feedId}   scope calendar:feed, only the principal that created the feed -> 204
//   GET    /v1/calendar/feeds/{token}.ics  no Authorization header: the path token is the credential.
//                                        ETag/If-None-Match 304, 60 requests per hour per feed (429).
//
// Token handling:
//   - 32 random bytes (base64url, 43 characters). Only its SHA-256 digest is stored; the URL is in the 201 body
//     once. An Idempotency-Key replay of the create returns the same feedId with `url: null` (the stored replay
//     never contains the token). A lost URL is replaced by revoking the feed and creating a new one.
//   - Lookup compares the presented digest with every stored digest using timingSafeEqual and no early exit.
//   - Nothing here logs; errors never echo the path or the token.
// Storage: a small JSON file under the data root (`calendar-feeds/feeds.json`, mode 0600, atomic rename), not
// the Enterprise database, so the V15 schema is unchanged. A file that cannot be read puts the routes in a
// fail-closed 503 state instead of starting with an empty set that a later write would overwrite.
// Feed contents come from an opportunity source `{list(): Iterable<opportunity snapshot>, withdrawn?({now})}`.
// opportunityCalendarSource reads the P1-G revision ledger (latest revision per opportunity, plus deadlines whose
// date an earlier revision had and the latest one dropped). The server connects it when
// CAREERON_V1_OPPORTUNITY_WORKSPACE names the ledger workspace; otherwise the source is empty (a valid calendar
// with no events).
import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {V1Error, V1_SCHEMA_VERSION} from '../api-v1/errors.mjs';
import {validateContract} from '../contract-validate.mjs';
import {CANCELLED_RETENTION_MS, renderCalendar, withdrawnDeadlines} from './ics.mjs';
import {OpportunityRevisionStore} from '../opportunity-revision.mjs';

export const CALENDAR_FEED_SCOPE = 'calendar:feed';
export const FEEDS_FILE = join('calendar-feeds', 'feeds.json');
export const FEED_RATE_LIMIT = 60;
export const FEED_RATE_WINDOW_MS = 60 * 60 * 1000;
export const MAX_FEEDS_PER_OWNER = 20;
export const MAX_FEEDS = 500;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const feedIdPattern = /^CF-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const projectIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u;
const digestOf = token => createHash('sha256').update(token, 'utf8').digest();

export const OPPORTUNITY_WORKSPACE_ENV = 'CAREERON_V1_OPPORTUNITY_WORKSPACE';

export const emptyCalendarSource = Object.freeze({list: () => []});

/** Calendar source over an OpportunityRevisionStore (P1-G). Reads page by page; nothing is cached. */
export function opportunityCalendarSource(ledger) {
  if (!(ledger instanceof OpportunityRevisionStore)) throw new TypeError('opportunityCalendarSource needs an OpportunityRevisionStore');
  return Object.freeze({
    list: () => ledger.eachLatest(),
    *withdrawn({now}) {
      for (const latest of ledger.eachLatest()) {
        // No revision after the latest one, so a latest revision older than the retention window cannot have
        // dropped a date recently enough to matter; skip its history.
        if (latest.revision < 2 || now - Date.parse(latest.updatedAt) > CANCELLED_RETENTION_MS) continue;
        yield* withdrawnDeadlines(ledger.eachRevision(latest.opportunityId), {now});
      }
    },
  });
}

/** Source from the environment: the ledger workspace in CAREERON_V1_OPPORTUNITY_WORKSPACE, else empty. */
export function opportunityCalendarSourceFromEnv(db, env = process.env) {
  const workspace = env[OPPORTUNITY_WORKSPACE_ENV]?.trim();
  return workspace ? opportunityCalendarSource(new OpportunityRevisionStore(db, workspace)) : emptyCalendarSource;
}

function storedFeed(entry) {
  if (entry === null || typeof entry !== 'object') return null;
  const {feedId, owner, scope, projectId = null, tokenSha256, createdAt} = entry;
  if (typeof feedId !== 'string' || !feedIdPattern.test(feedId) || typeof owner !== 'string' || owner === '') return null;
  if (!(scope === 'user' && projectId === null) && !(scope === 'project' && typeof projectId === 'string' && projectIdPattern.test(projectId))) return null;
  if (typeof tokenSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(tokenSha256) || typeof createdAt !== 'string') return null;
  return {feedId, owner, scope, projectId, tokenSha256, createdAt};
}

export class IcsFeedStore {
  /** `file` null keeps feeds in memory (tests). */
  constructor({file = null, clock = () => Date.now(), rateLimit = FEED_RATE_LIMIT, rateWindowMs = FEED_RATE_WINDOW_MS} = {}) {
    this.file = file;
    this.clock = clock;
    this.rateLimit = rateLimit;
    this.rateWindowMs = rateWindowMs;
    this.feeds = [];
    this.hits = new Map(); // feedId -> request times inside the window (memory only)
    this.state = 'ok';
    if (file && existsSync(file)) {
      try {
        const list = JSON.parse(readFileSync(file, 'utf8'));
        if (!Array.isArray(list)) throw new Error('not a list');
        const feeds = list.map(storedFeed);
        if (feeds.includes(null)) throw new Error('bad entry');
        this.feeds = feeds;
      } catch {
        this.state = 'unreadable';
      }
    }
  }

  static atDataRoot(dataRoot, options = {}) {
    if (typeof dataRoot !== 'string' || dataRoot === '') throw new TypeError('dataRoot is required');
    return new IcsFeedStore({file: join(dataRoot, FEEDS_FILE), ...options});
  }

  #save(feeds) {
    if (!this.file) { this.feeds = feeds; return; }
    mkdirSync(dirname(this.file), {recursive: true});
    const temp = this.file + '.' + process.pid + '.tmp';
    try {
      writeFileSync(temp, JSON.stringify(feeds, null, 1) + '\n', {encoding: 'utf8', mode: 0o600});
      renameSync(temp, this.file);
    } catch (error) {
      rmSync(temp, {force: true});
      throw error;
    }
    this.feeds = feeds;
  }

  /** Create a feed; the returned token is never stored. */
  create({owner, scope, projectId = null}) {
    if (this.feeds.filter(feed => feed.owner === owner).length >= MAX_FEEDS_PER_OWNER || this.feeds.length >= MAX_FEEDS) return null;
    const token = randomBytes(32).toString('base64url');
    const feed = {feedId: 'CF-' + randomUUID(), owner, scope, projectId, tokenSha256: digestOf(token).toString('hex'),
      createdAt: new Date(this.clock()).toISOString()};
    this.#save([...this.feeds, feed]);
    return {feed, token};
  }

  /** Remove a feed owned by `owner`. Returns false when there is no such feed for this owner. */
  revoke(owner, feedId) {
    const kept = this.feeds.filter(feed => !(feed.feedId === feedId && feed.owner === owner));
    if (kept.length === this.feeds.length) return false;
    this.#save(kept);
    this.hits.delete(feedId);
    return true;
  }

  /** Find the feed for a presented token. Every stored digest is compared in constant time. */
  resolve(token) {
    const presented = digestOf(typeof token === 'string' ? token : '');
    let found = null;
    for (const feed of this.feeds) {
      if (timingSafeEqual(presented, Buffer.from(feed.tokenSha256, 'hex')) && found === null) found = feed;
    }
    return tokenPattern.test(token) ? found : null;
  }

  /** Count one request; returns seconds to wait when the feed is over its hourly limit, else 0. */
  hit(feedId) {
    const now = this.clock();
    const recent = (this.hits.get(feedId) ?? []).filter(at => at > now - this.rateWindowMs);
    if (recent.length >= this.rateLimit) {
      this.hits.set(feedId, recent);
      return Math.max(1, Math.ceil((recent[0] + this.rateWindowMs - now) / 1000));
    }
    recent.push(now);
    this.hits.set(feedId, recent);
    return 0;
  }
}

const unavailable = () => new V1Error('unavailable', 'calendar feeds are not available', {retryable: true, headers: {'Retry-After': '60'}});
const field = (name, message) => new V1Error('invalid_field', message, {details: {field: name}});

function etagMatches(header, etag) {
  if (typeof header !== 'string') return false;
  return header.split(',').some(part => { const value = part.trim(); return value === '*' || value === etag || value === 'W/' + etag; });
}

/** `feeds` null mounts the routes in fail-closed mode (503). */
export function calendarFeedRoutes({feeds = null, opportunities = emptyCalendarSource} = {}) {
  if (feeds !== null && !(feeds instanceof IcsFeedStore)) throw new TypeError('calendarFeedRoutes needs an IcsFeedStore or null');
  if (typeof opportunities?.list !== 'function') throw new TypeError('calendar opportunity source needs list()');
  const ready = () => { if (!feeds || feeds.state !== 'ok') throw unavailable(); return feeds; };
  const scope = CALENDAR_FEED_SCOPE;
  return [
    {
      method: 'POST', path: /^\/v1\/calendar\/feeds$/u, scope, write: true, bodyLimit: 4096,
      handler: ({principal, body}) => {
        const store = ready();
        for (const key of Object.keys(body)) {
          if (!['schemaVersion', 'scope', 'projectId'].includes(key)) throw new V1Error('unknown_field', 'unknown field', {details: {field: key}});
        }
        if (body.scope !== 'user' && body.scope !== 'project') throw field('scope', 'scope must be user or project');
        if (body.scope === 'user' && body.projectId !== undefined) throw field('projectId', 'projectId is only for project feeds');
        if (body.scope === 'project' && (typeof body.projectId !== 'string' || !projectIdPattern.test(body.projectId))) throw field('projectId', 'projectId is required for project feeds');
        const created = store.create({owner: principal.id, scope: body.scope, projectId: body.scope === 'project' ? body.projectId : null});
        if (!created) throw new V1Error('rule_violation', 'too many calendar feeds; revoke one first');
        const {feed, token} = created;
        const response = {schemaVersion: V1_SCHEMA_VERSION, feedId: feed.feedId, scope: feed.scope,
          ...(feed.projectId === null ? {} : {projectId: feed.projectId}), createdAt: feed.createdAt};
        // `url` is relative to the /v1 base the caller already uses. The replay copy omits it (see header).
        return {status: 201, body: {...response, url: '/v1/calendar/feeds/' + token + '.ics'}, replayBody: {...response, url: null},
          headers: {'Cache-Control': 'no-store'}};
      },
    },
    {
      method: 'DELETE', path: /^\/v1\/calendar\/feeds\/(CF-[0-9a-f-]{36})$/u, scope,
      handler: ({principal, params}) => {
        const store = ready();
        if (!feedIdPattern.test(params[0]) || !store.revoke(principal.id, params[0])) throw new V1Error('not_found', 'calendar feed not found');
        return {status: 204, body: null};
      },
    },
    {
      method: 'GET', path: /^\/v1\/calendar\/feeds\/([^/]{1,256})\.ics$/u, auth: false,
      handler: ({params, headers}) => {
        const store = ready();
        const feed = store.resolve(params[0]);
        if (!feed) throw new V1Error('not_found', 'calendar feed not found');
        const wait = store.hit(feed.feedId);
        if (wait > 0) throw new V1Error('rate_limited', 'too many calendar requests', {retryable: true, headers: {'Retry-After': String(wait)}});
        // Producer-side contract check: a snapshot that fails the v1 contract is left out, never half-rendered.
        const now = store.clock();
        const items = [...opportunities.list()].filter(item => validateContract('opportunity', item));
        const withdrawn = typeof opportunities.withdrawn === 'function'
          ? [...opportunities.withdrawn({now})].filter(item => validateContract('opportunity', item.opportunity)) : [];
        const ics = renderCalendar(items, {now, withdrawn});
        const etag = '"' + createHash('sha256').update(ics, 'utf8').digest('hex').slice(0, 32) + '"';
        const cache = {ETag: etag, 'Cache-Control': 'private, no-cache', 'Referrer-Policy': 'no-referrer'};
        if (etagMatches(headers['if-none-match'], etag)) return {status: 304, body: null, headers: cache};
        return {status: 200, body: ics, headers: {...cache, 'Content-Type': 'text/calendar; charset=utf-8'}};
      },
    },
  ];
}
