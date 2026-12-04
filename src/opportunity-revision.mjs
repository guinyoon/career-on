import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { choice, day, DomainError, hash } from './store.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS opportunity_revision_entry (
    workspace TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    sequence INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    event TEXT NOT NULL,
    PRIMARY KEY (workspace, opportunity_id, revision),
    UNIQUE (workspace, sequence)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS opportunity_revision_observation (
    workspace TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    observed_ms INTEGER NOT NULL,
    seen_digests TEXT NOT NULL,
    PRIMARY KEY (workspace, opportunity_id)
  ) STRICT;
`;

const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
});
const uriChars = "A-Za-z0-9._~!$&'()*+,;=:@%";
const uriTail = new RegExp('^(?:/[' + uriChars + '/-]*)?(?:\\?[' + uriChars + '/?-]*)?(?:#[' + uriChars + '/?-]*)?$', 'u');
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 100;
const invalid = field => { throw new DomainError(400, `invalid ${field}`); };

function matching(value, pattern, field) {
  if (typeof value !== 'string' || !pattern.test(value)) invalid(field);
  return value;
}

function id(value, field) {
  return matching(value, /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/, field);
}

function timestamp(value, field) {
  const time = matching(value, /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/, field);
  day(time.slice(0, 10));
  if (!Number.isFinite(Date.parse(time))) invalid(field);
  return time;
}

function array(value, field) {
  if (!Array.isArray(value)) invalid(field);
  return value;
}

function sourceRef(source) {
  if (!source) invalid('source ref');
  const url = matching(source.url, /^https?:\/\/[^\s]+$/, 'source URL');
  const parts = /^https?:\/\/([^/?#]+)(.*)$/u.exec(url);
  const authority = /^(?:[A-Za-z0-9._~!$&'()*+,;=%-]+|\[[A-Fa-f0-9:.]+\])(?::[0-9]*)?$/u;
  if (!parts || !authority.test(parts[1]) || !uriTail.test(parts[2]) || /%(?![0-9A-Fa-f]{2})/.test(url) ||
      !URL.canParse(url)) invalid('source URL');
  return { kind: id(source.kind, 'source kind'), url, checkedAt: timestamp(source.checkedAt, 'checkedAt') };
}

function eligibilityFact(input) {
  if (!input) invalid('eligibility');
  const condition = matching(input.condition, /^[a-z][a-z0-9_]*$/, 'eligibility condition');
  const verification = choice(input.verification, ['verified', 'unknown', 'conflicted'], 'eligibility verification');
  const evidenceRefs = array(input.evidenceRefs, 'eligibility evidence').map(ref => id(ref, 'eligibility evidence'));
  const { value } = input;
  if (verification === 'verified') {
    const validValue = (typeof value === 'string' && value.length > 0) || typeof value === 'boolean' || Number.isFinite(value);
    if (!validValue) invalid('verified eligibility value');
    if (!evidenceRefs.length) invalid('verified eligibility evidence');
  } else if (value !== null) invalid('unverified eligibility value');
  return { condition, value, verification, evidenceRefs };
}

function deadlineFact(input) {
  if (!input) invalid('deadline');
  const deadlineId = id(input.deadlineId, 'deadline id');
  const type = matching(input.type, /^[a-z][a-z0-9_]*$/, 'deadline type');
  const timezone = choice(input.timezone, ['Asia/Seoul'], 'deadline timezone');
  const state = choice(input.state, ['confirmed', 'unknown', 'conflict'], 'deadline state');
  const evidenceRefs = array(input.evidenceRefs, 'deadline evidence').map(ref => id(ref, 'deadline evidence'));
  const { precision, date, datetime } = input;
  if (state === 'confirmed') {
    choice(precision, ['date', 'minute'], 'deadline precision');
    if (!evidenceRefs.length) invalid('confirmed deadline evidence');
    day(date);
    if (precision === 'minute') {
      timestamp(datetime, 'deadline datetime');
      if (seoulDate.format(new Date(datetime)) !== date) invalid('deadline Seoul date');
    } else if (datetime !== null) invalid('date-only deadline datetime');
  } else {
    if (precision !== 'unknown' || date !== null || datetime !== null) invalid('unconfirmed deadline dates');
    if (state === 'conflict' && (evidenceRefs.length < 2 || new Set(evidenceRefs).size !== evidenceRefs.length)) {
      invalid('conflicting deadline evidence');
    }
  }
  return { deadlineId, type, date, datetime, timezone, precision, evidenceRefs, state };
}

// Accept the canonical projection supplied by a trusted backend verifier. Select only v1
// fields so source-derived presentation values and caller-supplied revision metadata cannot leak.
function normalize(input) {
  if (!input || input.schemaVersion !== 1) invalid('opportunity schema version');
  const opportunityId = id(input.opportunityId, 'opportunity id');
  const state = choice(input.state, ['open', 'needs_review', 'closed', 'cancelled', 'merged'], 'opportunity state');
  const category = id(input.category, 'opportunity category');
  const title = matching(input.title, /\S/, 'opportunity title');
  const sourceRefs = array(input.sourceRefs, 'source refs').map(sourceRef);
  const observedAt = timestamp(input.observedAt, 'observedAt');
  const verifiedAt = input.verifiedAt === null ? null : timestamp(input.verifiedAt, 'verifiedAt');
  const eligibility = array(input.eligibility, 'eligibility').map(eligibilityFact);
  const deadlines = array(input.deadlines, 'deadlines').map(deadlineFact);
  if (new Set(deadlines.map(deadline => deadline.deadlineId)).size !== deadlines.length) invalid('duplicate deadline id');

  const snapshot = { schemaVersion: 1, opportunityId, state, category, title, sourceRefs, observedAt, verifiedAt, eligibility, deadlines };
  if(input.submissionRules!==undefined){
    const rules=array(input.submissionRules,'submission rules');if(rules.length>20)invalid('submission rules');
    snapshot.submissionRules=rules.map(rule=>{
      if(!rule||Object.keys(rule).sort().join(',')!=='disposition,evidenceRefs,quote,rule,sourceUrl,verification')invalid('submission rule');
      const code=choice(rule.rule,['open_source','existing_code','attribution'],'submission rule');
      const disposition=choice(rule.disposition,['allowed','prohibited','required','unknown'],'submission disposition');
      const verification=choice(rule.verification,['verified','unverified'],'submission verification');
      const quote=matching(rule.quote,/\S/,'submission quote');if(quote.length>400)invalid('submission quote');
      const evidenceRefs=array(rule.evidenceRefs,'submission evidence').map(ref=>id(ref,'submission evidence'));
      if(evidenceRefs.length>10||(verification==='verified'&&!evidenceRefs.length))invalid('submission evidence');
      const sourceUrl=sourceRef({kind:'official',url:rule.sourceUrl,checkedAt:observedAt}).url;
      return {rule:code,disposition,verification,sourceUrl,quote,evidenceRefs};
    });
  }
  if (state === 'merged') snapshot.mergedInto = id(input.mergedInto, 'merged opportunity id');
  return snapshot;
}

function deadlineTerms({ deadlineId, type, date, datetime, timezone, precision, state, evidenceRefs }) {
  const terms = [deadlineId, type, date, datetime === null ? null : Date.parse(datetime), timezone, precision, state];
  // In a conflict the competing dates are represented by the evidence references.
  if (state === 'conflict') terms.push(evidenceRefs.slice().sort());
  return terms;
}

const ordered = values => values.map(value => JSON.stringify(value)).sort();

function comparableFacts(snapshot) {
  // Rechecking a source can produce new evidence IDs and check times for the same facts.
  return {
    ...(snapshot.submissionRules?.length?{submissionRules:ordered(snapshot.submissionRules.map(rule=>[rule.rule,rule.disposition,rule.verification,rule.sourceUrl,rule.quote]))}:{}),
    state: snapshot.state,
    category: snapshot.category,
    title: snapshot.title,
    mergedInto: snapshot.mergedInto,
    verified: snapshot.verifiedAt !== null,
    sourceRefs: ordered(snapshot.sourceRefs.map(({ kind, url }) => [kind, url])),
    eligibility: ordered(snapshot.eligibility.map(({ condition, value, verification }) => [condition, value, verification])),
    deadlines: ordered(snapshot.deadlines.map(deadlineTerms))
  };
}

// The caller supplies a database connection owned by the Enterprise runtime and a
// server-resolved workspace. This internal API is called after verification and authorization.
export class OpportunityRevisionStore {
  #db;
  #workspace;
  #clock;

  constructor(db, workspace, { clock = Date.now } = {}) {
    this.#workspace = id(workspace, 'workspace');
    this.#db = db;
    this.#clock = clock;
    db.exec(schema);
  }

  get(opportunityId, revision) {
    const query = 'SELECT snapshot FROM opportunity_revision_entry WHERE workspace=? AND opportunity_id=?';
    const row = revision === undefined
      ? this.#db.prepare(query + ' ORDER BY revision DESC LIMIT 1').get(this.#workspace, opportunityId)
      : this.#db.prepare(query + ' AND revision=?').get(this.#workspace, opportunityId, revision);
    return row ? JSON.parse(row.snapshot) : null;
  }

  // Latest revision of every opportunity in the workspace, ordered by opportunityId (binary collation).
  // `after` is the opaque cursor returned as `nextCursor` (the last opportunityId of the previous page).
  // Served by the primary key (workspace, opportunity_id, revision): a range scan on opportunity_id and
  // one index seek per row for the latest revision, so no extra index is needed.
  list({ after = null, limit = DEFAULT_LIST_LIMIT } = {}) {
    if (after !== null) id(after, 'list cursor');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) invalid('list limit');
    const rows = this.#db.prepare(`
      SELECT e.opportunity_id, e.snapshot FROM opportunity_revision_entry e
      WHERE e.workspace=? AND e.opportunity_id>? AND e.revision=(
        SELECT max(revision) FROM opportunity_revision_entry WHERE workspace=e.workspace AND opportunity_id=e.opportunity_id
      ) ORDER BY e.opportunity_id LIMIT ?
    `).all(this.#workspace, after ?? '', limit + 1);
    const items = rows.slice(0, limit).map(row => JSON.parse(row.snapshot));
    return { items, nextCursor: rows.length > limit ? rows[limit - 1].opportunity_id : null };
  }

  // Every latest snapshot, read page by page (each page bounded by MAX_LIST_LIMIT).
  *eachLatest({ pageSize = MAX_LIST_LIMIT } = {}) {
    let after = null;
    do {
      const page = this.list({ after, limit: pageSize });
      yield* page.items;
      after = page.nextCursor;
    } while (after !== null);
  }

  // Revision history of one opportunity, newest first. `before` pages to older revisions.
  revisions(opportunityId, { before = null, limit = DEFAULT_LIST_LIMIT } = {}) {
    if (before !== null && (!Number.isSafeInteger(before) || before < 1)) invalid('revision cursor');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) invalid('revision limit');
    return this.#db.prepare(`
      SELECT snapshot FROM opportunity_revision_entry WHERE workspace=? AND opportunity_id=? AND revision<?
      ORDER BY revision DESC LIMIT ?
    `).all(this.#workspace, opportunityId, before ?? Number.MAX_SAFE_INTEGER, limit).map(row => JSON.parse(row.snapshot));
  }

  // Every revision of one opportunity, newest first, read lazily page by page: a consumer that stops early
  // (for example at a retention cut-off) reads no further pages.
  *eachRevision(opportunityId, { pageSize = MAX_LIST_LIMIT } = {}) {
    let before = null;
    for (;;) {
      const page = this.revisions(opportunityId, { before, limit: pageSize });
      yield* page;
      if (page.length < pageSize) return;
      before = page.at(-1).revision;
    }
  }

  eventsAfter(sequence, limit = 100) {
    if (!Number.isSafeInteger(sequence) || sequence < 0) invalid('event sequence');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) invalid('event limit');
    return this.#db.prepare(`
      SELECT event FROM opportunity_revision_entry WHERE workspace=? AND sequence>? ORDER BY sequence LIMIT ?
    `).all(this.#workspace, sequence, limit).map(row => JSON.parse(row.event));
  }

  ingest(input) {
    const draft = normalize(input);
    const facts = comparableFacts(draft);
    const digest = hash(JSON.stringify(facts));
    const observedMs = Date.parse(draft.observedAt);
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.#record(draft, facts, digest, observedMs);
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #record(draft, facts, digest, observedMs) {
    const { opportunityId } = draft;
    const previous = this.get(opportunityId);
    const observation = this.#db.prepare(`
      SELECT observed_ms, seen_digests FROM opportunity_revision_observation WHERE workspace=? AND opportunity_id=?
    `).get(this.#workspace, opportunityId);
    if (observation && observedMs < observation.observed_ms) return { snapshot: previous, event: null };
    // Distinct corrections may share an observation time. A replay of an already seen
    // projection at that time is ignored, while a later observation may restore old terms.
    const seen = observation?.observed_ms === observedMs ? JSON.parse(observation.seen_digests) : [];
    if (seen.includes(digest)) return { snapshot: previous, event: null };
    this.#db.prepare(`
      INSERT INTO opportunity_revision_observation VALUES (?, ?, ?, ?)
      ON CONFLICT(workspace, opportunity_id) DO UPDATE SET observed_ms=excluded.observed_ms, seen_digests=excluded.seen_digests
    `).run(this.#workspace, opportunityId, observedMs, JSON.stringify([...seen, digest]));

    const priorFacts = previous && comparableFacts(previous);
    if (isDeepStrictEqual(priorFacts, facts)) return { snapshot: previous, event: null };

    const revision = (previous?.revision ?? 0) + 1;
    const previousDeadlines = new Map(previous?.deadlines.map(deadline => [deadline.deadlineId, deadline]));
    const deadlines = draft.deadlines.map(deadline => {
      const prior = previousDeadlines.get(deadline.deadlineId);
      const sameTerms = prior && isDeepStrictEqual(deadlineTerms(prior), deadlineTerms(deadline));
      return { ...deadline, changedAtRevision: sameTerms ? prior.changedAtRevision : revision };
    });
    let revisionReason = 'initial';
    if (previous) {
      revisionReason = isDeepStrictEqual(priorFacts.deadlines, facts.deadlines) ? 'content_changed' : 'deadline_changed';
    }
    const updatedAt = new Date(this.#clock()).toISOString();
    const snapshot = { ...draft, revision, deadlines, revisionReason, updatedAt };
    const { sequence } = this.#db.prepare(`
      SELECT coalesce(max(sequence), 0) + 1 AS sequence FROM opportunity_revision_entry WHERE workspace=?
    `).get(this.#workspace);
    const event = {
      schemaVersion: 1,
      eventId: `EVT-${randomUUID()}`,
      sequence,
      occurredAt: updatedAt,
      type: previous ? 'opportunity.revised' : 'opportunity.created',
      subjectRef: { kind: 'opportunity', id: opportunityId, revision },
      payload: previous ? { schemaVersion: 1, revisionReason, previousRevision: previous.revision } : { schemaVersion: 1 }
    };
    this.#db.prepare('INSERT INTO opportunity_revision_entry VALUES (?, ?, ?, ?, ?, ?)').run(
      this.#workspace, opportunityId, revision, sequence, JSON.stringify(snapshot), JSON.stringify(event)
    );
    return { snapshot, event };
  }
}
