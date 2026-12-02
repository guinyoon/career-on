// Result announcement tracking (F-11, REQ-FEAT-012). Rules only: deterministic, no network, no model calls.
//
// Input
//   - Opportunity snapshots (contracts/v1 opportunity, as stored by OpportunityRevisionStore, P1-G). The result
//     announcement is the deadline whose `type` is in RESULT_DEADLINE_TYPES ('announcement', the label '결과 발표'
//     already used by the ICS feed and the recurrence estimate). A snapshot that fails the v1 contract is not read.
//   - An "applied" record per (workspace, opportunity), entered by a person. No participation or application
//     store exists yet (the contest workflow is keyed by internal projects, and a v1 prep-request asks for a
//     proposal draft, which is not evidence of having applied), so the applied record is explicit input here. It
//     may reference the prep-request or project it came from.
//   - An outcome per (workspace, opportunity), entered by a person: selected / not_selected / unknown. An outcome
//     is never inferred from dates, titles or source text.
//
// Status (one per tracked opportunity), evaluated in Seoul calendar days:
//   recorded              an outcome was entered (wins over every date rule, also before the announcement date)
//   opportunity_unavailable  no valid snapshot, a tombstone, or the opportunity was cancelled / merged
//   date_unknown          no confirmed, dated announcement deadline in the latest snapshot
//   awaiting_result       the announcement is more than dueSoonDays Seoul days away
//   due_soon              0..dueSoonDays Seoul days before; a date-only announcement stays due_soon through its
//                         whole Seoul day (it may be published at any time that day), a timed one until its minute
//   announced             the announcement has passed and no outcome is recorded yet
//   overdue               no outcome recorded overdueAfterDays or more Seoul days after the announcement date
// When several announcement deadlines are dated (for example a first-round and a final announcement), the latest
// dated one is tracked as the final result and the others are counted in `otherAnnouncements`.
//
// Follow-ups are pure data candidates for a person to confirm, never writes:
//   selected      a finance inflow candidate (prize or grant income to confirm; amount null, never invented) and a
//                 portfolio entry candidate. Finance.record needs a project, an amount >= 1 and evidence, and no
//                 portfolio store exists yet, so both stay candidates; wiring is a follow-up.
//   not_selected  a retrospective note candidate.
//   unknown / no outcome   no follow-ups.
//
// Storage: ResultTrackingStore keeps applied and outcome records in a small JSON file under the data root
// (`result-tracking/records.json`, mode 0600, atomic rename), not the Enterprise database (no schema change).
// A file that cannot be read puts the store in a fail-closed `unreadable` state: reads and writes throw instead
// of starting empty and overwriting the file. Records hold ids and short labels only; no personal data.
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {validateContract} from './contract-validate.mjs';

export const RESULT_TRACKING_SCHEMA_VERSION = 1;
export const RESULT_DEADLINE_TYPES = Object.freeze(['announcement']);
export const OUTCOMES = Object.freeze(['selected', 'not_selected', 'unknown']);
export const STATUSES = Object.freeze(['recorded', 'opportunity_unavailable', 'date_unknown', 'awaiting_result', 'due_soon',
  'announced', 'overdue']);
export const DEFAULT_DUE_SOON_DAYS = 3;
export const DEFAULT_OVERDUE_AFTER_DAYS = 3;
export const RECORDS_FILE = join('result-tracking', 'records.json');
export const MAX_RECORDS_PER_WORKSPACE = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

export class ResultTrackingError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const invalid = field => { throw new ResultTrackingError('invalid_field', 'invalid ' + field); };

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;
const id = (value, field) => (typeof value === 'string' && idPattern.test(value) ? value : invalid(field));
const optionalId = (value, field) => (value === undefined || value === null ? null : id(value, field));
const timestamp = (value, field) => (typeof value === 'string' && timestampPattern.test(value) && Number.isFinite(Date.parse(value))
  ? value : invalid(field));
function label(value, field, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') invalid(field);
  const text = value.replace(/[\u0000-\u001F\u007F]/gu, ' ').trim();
  if (text === '' || text.length > max) invalid(field);
  return text;
}
function exactKeys(input, required, optional, what) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) invalid(what);
  for (const key of Object.keys(input)) if (!required.includes(key) && !optional.includes(key)) invalid(what + ' field ' + key);
  for (const key of required) if (input[key] === undefined) invalid(what + ' field ' + key);
}

// ---- Seoul calendar helpers ----

const pad = (n, width = 2) => String(n).padStart(width, '0');
/** Seoul calendar date (YYYY-MM-DD) of an instant in ms. */
export function seoulDate(ms) {
  const d = new Date(ms + SEOUL_OFFSET_MS);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const dayNumber = date => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY_MS; };

// ---- announcement deadlines ----

const isResultDeadline = deadline => RESULT_DEADLINE_TYPES.includes(deadline?.type);
const dated = deadline => deadline.state === 'confirmed' && (deadline.precision === 'date' || deadline.precision === 'minute');
// The instant from which the announcement counts as passed: its minute, or the start of the next Seoul day.
const momentOf = deadline => (deadline.precision === 'minute' ? Date.parse(deadline.datetime)
  : Date.parse(deadline.date + 'T00:00:00+09:00') + DAY_MS);

/** Result announcement deadlines of a snapshot (any state), in snapshot order. */
export function resultDeadlines(opportunity) {
  return Array.isArray(opportunity?.deadlines) ? opportunity.deadlines.filter(isResultDeadline) : [];
}

/**
 * The announcement to track: the latest confirmed, dated result deadline (the final result), else the first
 * undated one (unknown / conflict), else null.
 */
export function trackedAnnouncement(opportunity) {
  const all = resultDeadlines(opportunity);
  const withDate = all.filter(dated);
  if (withDate.length) {
    const chosen = withDate.reduce((a, b) => (momentOf(b) > momentOf(a) ? b : a));
    return {deadline: chosen, others: all.length - 1};
  }
  return all.length ? {deadline: all[0], others: all.length - 1} : null;
}

// ---- validation of person-entered records ----

/** Normalise an applied record (person-entered). */
export function normalizeApplication(input) {
  exactKeys(input, ['opportunityId', 'appliedBy', 'appliedAt'], ['revision', 'basisRef'], 'application');
  const revision = input.revision === undefined || input.revision === null ? null
    : (Number.isSafeInteger(input.revision) && input.revision >= 1 ? input.revision : invalid('application revision'));
  return {
    opportunityId: id(input.opportunityId, 'opportunity id'),
    appliedBy: id(input.appliedBy, 'appliedBy'),
    appliedAt: timestamp(input.appliedAt, 'appliedAt'),
    revision,
    // Optional pointer to what the person applied from (a prep-request id, a project id, a receipt reference).
    basisRef: optionalId(input.basisRef, 'basisRef'),
  };
}

/** Normalise an outcome entered by a person. `source` must be 'manual': inferred outcomes are refused. */
export function normalizeOutcome(input) {
  exactKeys(input, ['opportunityId', 'outcome', 'recordedBy', 'source'], ['evidenceRef', 'awardLabel', 'note'], 'outcome');
  if (input.source !== 'manual') invalid('outcome source (only manual entry is accepted)');
  if (!OUTCOMES.includes(input.outcome)) invalid('outcome');
  const awardLabel = label(input.awardLabel, 'awardLabel', 80);
  if (awardLabel !== null && input.outcome !== 'selected') invalid('awardLabel (only for selected)');
  return {
    opportunityId: id(input.opportunityId, 'opportunity id'),
    outcome: input.outcome,
    recordedBy: id(input.recordedBy, 'recordedBy'),
    source: 'manual',
    evidenceRef: optionalId(input.evidenceRef, 'evidenceRef'),
    awardLabel,
    note: label(input.note, 'note', 500),
  };
}

// ---- state ----

function options({dueSoonDays = DEFAULT_DUE_SOON_DAYS, overdueAfterDays = DEFAULT_OVERDUE_AFTER_DAYS} = {}) {
  if (!Number.isSafeInteger(dueSoonDays) || dueSoonDays < 0 || dueSoonDays > 60) invalid('dueSoonDays');
  if (!Number.isSafeInteger(overdueAfterDays) || overdueAfterDays < 1 || overdueAfterDays > 90) invalid('overdueAfterDays');
  return {dueSoonDays, overdueAfterDays};
}

/**
 * Tracking state for one applied opportunity. `opportunity` is the latest snapshot (or null), `application` a
 * normalised applied record, `outcome` the latest normalised outcome record with `recordedAt` (or null).
 */
export function resultTrackingState({workspace, opportunity, application, outcome = null, now, ...rest}) {
  if (!Number.isFinite(now)) throw new TypeError('now is required');
  const {dueSoonDays, overdueAfterDays} = options(rest);
  const notes = [];
  if (application.basisRef === null) notes.push('applied record entered manually; no participation store exists yet');
  const valid = opportunity !== null && opportunity !== undefined && validateContract('opportunity', opportunity);
  if (opportunity && !valid) notes.push('opportunity snapshot failed the v1 contract and was not read');
  const usable = valid && opportunity.state !== 'tombstone';
  const tracked = usable ? trackedAnnouncement(opportunity) : null;
  const deadline = tracked?.deadline ?? null;
  const announcement = deadline && {
    deadlineId: deadline.deadlineId, state: deadline.state, precision: deadline.precision, date: deadline.date,
    datetime: deadline.datetime, changedAtRevision: deadline.changedAtRevision ?? null,
  };
  if (tracked?.others) notes.push(`${tracked.others} other announcement deadline(s); tracking the latest dated one`);
  const changedSinceApplied = Boolean(announcement && application.revision !== null && announcement.changedAtRevision !== null &&
    announcement.changedAtRevision > application.revision);
  if (changedSinceApplied) notes.push('announcement deadline changed after the revision you applied to');

  let daysUntil = null;
  if (deadline && dated(deadline)) daysUntil = dayNumber(deadline.date) - dayNumber(seoulDate(now));

  let status;
  if (outcome) status = 'recorded';
  else if (!usable || opportunity.state === 'cancelled' || opportunity.state === 'merged') status = 'opportunity_unavailable';
  else if (daysUntil === null) status = 'date_unknown';
  else if (now < momentOf(deadline)) status = daysUntil <= dueSoonDays ? 'due_soon' : 'awaiting_result';
  else status = -daysUntil >= overdueAfterDays ? 'overdue' : 'announced';

  const result = {
    schemaVersion: RESULT_TRACKING_SCHEMA_VERSION,
    workspace,
    opportunityId: application.opportunityId,
    title: usable && typeof opportunity.title === 'string' ? opportunity.title : null,
    opportunityState: valid ? opportunity.state : null,
    revision: valid ? opportunity.revision : null,
    status,
    announcement,
    otherAnnouncements: tracked?.others ?? 0,
    daysUntil,
    changedSinceApplied,
    needsOutcome: status === 'announced' || status === 'overdue',
    application,
    outcome,
    notes,
  };
  if (valid && opportunity.state === 'merged') result.mergedInto = opportunity.mergedInto;
  result.followUps = outcomeFollowUps(result);
  return result;
}

/**
 * Follow-up candidates for a recorded outcome. Pure data for a person to confirm; nothing is written. Without an
 * outcome, or with outcome `unknown`, the list is empty.
 */
export function outcomeFollowUps(tracking) {
  const outcome = tracking?.outcome;
  if (!outcome || outcome.outcome === 'unknown') return [];
  const base = {
    opportunityId: tracking.opportunityId,
    title: tracking.title,
    announcedOn: tracking.announcement?.date ?? null,
    outcomeRecordedAt: outcome.recordedAt,
    evidenceRef: outcome.evidenceRef,
    status: 'needs_person_confirmation',
    written: false,
  };
  if (outcome.outcome === 'selected') {
    return [
      {
        ...base,
        candidateId: `result:${tracking.opportunityId}:finance`,
        kind: 'finance_inflow_candidate',
        // Finance.record({projectId, kind: 'inflow', amountKrw, evidenceRef}) needs all three; none is invented.
        financeKind: 'inflow',
        amountKrw: null,
        projectId: null,
        reason: 'selected: confirm whether prize, scholarship or grant income follows, its amount and evidence',
        awardLabel: outcome.awardLabel,
      },
      {
        ...base,
        candidateId: `result:${tracking.opportunityId}:portfolio`,
        kind: 'portfolio_entry_candidate',
        outcome: 'selected',
        awardLabel: outcome.awardLabel,
        appliedAt: tracking.application.appliedAt,
      },
    ];
  }
  return [{
    ...base,
    candidateId: `result:${tracking.opportunityId}:retrospective`,
    kind: 'retrospective_note_candidate',
    outcome: 'not_selected',
    prompts: ['what the official criteria emphasised', 'what to prepare earlier next time', 'whether to apply again next cycle'],
  }];
}

// ---- storage ----

function storedRecord(entry) {
  try {
    if (entry === null || typeof entry !== 'object') return null;
    const workspace = id(entry.workspace, 'workspace');
    if (entry.kind === 'application') {
      const {kind, workspace: _w, ...rest} = entry;
      return {kind, workspace, ...normalizeApplication(rest)};
    }
    if (entry.kind === 'outcome') {
      const {kind, workspace: _w, recordedAt, ...rest} = entry;
      return {kind, workspace, ...normalizeOutcome(rest), recordedAt: timestamp(recordedAt, 'recordedAt')};
    }
  } catch { /* fall through */ }
  return null;
}

export class ResultTrackingStore {
  /** `file` null keeps records in memory (tests). */
  constructor({file = null, clock = () => Date.now()} = {}) {
    this.file = file;
    this.clock = clock;
    this.records = [];
    this.state = 'ok';
    if (file && existsSync(file)) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (data?.schemaVersion !== RESULT_TRACKING_SCHEMA_VERSION || !Array.isArray(data.records)) throw new Error('bad file');
        const records = data.records.map(storedRecord);
        if (records.includes(null)) throw new Error('bad entry');
        this.records = records;
      } catch {
        this.state = 'unreadable';
      }
    }
  }

  static atDataRoot(dataRoot, options = {}) {
    if (typeof dataRoot !== 'string' || dataRoot === '') throw new TypeError('dataRoot is required');
    return new ResultTrackingStore({file: join(dataRoot, RECORDS_FILE), ...options});
  }

  #ready() {
    if (this.state !== 'ok') throw new ResultTrackingError('unavailable', 'result tracking records are not readable');
  }

  #save(records) {
    if (this.file) {
      mkdirSync(dirname(this.file), {recursive: true});
      const temp = this.file + '.' + process.pid + '.tmp';
      try {
        writeFileSync(temp, JSON.stringify({schemaVersion: RESULT_TRACKING_SCHEMA_VERSION, records}, null, 1) + '\n',
          {encoding: 'utf8', mode: 0o600});
        renameSync(temp, this.file);
      } catch (error) {
        rmSync(temp, {force: true});
        throw error;
      }
    }
    this.records = records;
  }

  #find(kind, workspace, opportunityId) {
    return this.records.filter(r => r.kind === kind && r.workspace === workspace && r.opportunityId === opportunityId);
  }

  /** Record that a person applied. Replaying the same record is a no-op; a different one for the same opportunity is a conflict. */
  recordApplication(workspace, input) {
    this.#ready();
    workspace = id(workspace, 'workspace');
    const application = normalizeApplication(input);
    const [existing] = this.#find('application', workspace, application.opportunityId);
    if (existing) {
      const {kind: _k, workspace: _w, ...stored} = existing;
      if (JSON.stringify(stored) === JSON.stringify(application)) return {application: stored, replayed: true};
      throw new ResultTrackingError('conflict', 'a different applied record exists for this opportunity');
    }
    if (this.records.filter(r => r.workspace === workspace).length >= MAX_RECORDS_PER_WORKSPACE) {
      throw new ResultTrackingError('limit', 'too many result tracking records');
    }
    this.#save([...this.records, {kind: 'application', workspace, ...application}]);
    return {application, replayed: false};
  }

  /**
   * Record an outcome entered by a person. Needs an applied record. A later entry corrects an earlier one (the
   * history is kept); repeating the latest entry is a no-op.
   */
  recordOutcome(workspace, input) {
    this.#ready();
    workspace = id(workspace, 'workspace');
    const outcome = normalizeOutcome(input);
    if (!this.#find('application', workspace, outcome.opportunityId).length) {
      throw new ResultTrackingError('not_found', 'no applied record for this opportunity');
    }
    const latest = this.latestOutcome(workspace, outcome.opportunityId);
    if (latest) {
      const {recordedAt: _r, ...same} = latest;
      if (JSON.stringify(same) === JSON.stringify(outcome)) return {outcome: latest, replayed: true};
    }
    if (this.records.filter(r => r.workspace === workspace).length >= MAX_RECORDS_PER_WORKSPACE) {
      throw new ResultTrackingError('limit', 'too many result tracking records');
    }
    const recorded = {...outcome, recordedAt: new Date(this.clock()).toISOString()};
    this.#save([...this.records, {kind: 'outcome', workspace, ...recorded}]);
    return {outcome: recorded, replayed: false};
  }

  /** Applied records of a workspace, ordered by opportunityId. */
  applications(workspace) {
    this.#ready();
    return this.records.filter(r => r.kind === 'application' && r.workspace === workspace)
      .map(({kind: _k, workspace: _w, ...rest}) => rest)
      .sort((a, b) => (a.opportunityId < b.opportunityId ? -1 : a.opportunityId > b.opportunityId ? 1 : 0));
  }

  /** Every outcome entry for one opportunity, oldest first. */
  outcomeHistory(workspace, opportunityId) {
    this.#ready();
    return this.#find('outcome', workspace, opportunityId).map(({kind: _k, workspace: _w, ...rest}) => rest);
  }

  latestOutcome(workspace, opportunityId) {
    return this.outcomeHistory(workspace, opportunityId).at(-1) ?? null;
  }
}

/**
 * Tracking state for every applied opportunity of a workspace. `ledger` is anything with `get(opportunityId)`
 * returning the latest snapshot or null, such as an OpportunityRevisionStore opened by the caller for the same
 * server-resolved `workspace`.
 */
export function trackResults({workspace, records, ledger, now, ...rest}) {
  if (!(records instanceof ResultTrackingStore)) throw new TypeError('trackResults needs a ResultTrackingStore');
  if (typeof ledger?.get !== 'function') throw new TypeError('trackResults needs a ledger with get()');
  workspace = id(workspace, 'workspace');
  return records.applications(workspace).map(application => resultTrackingState({
    workspace, application, now, ...rest,
    opportunity: ledger.get(application.opportunityId) ?? null,
    outcome: records.latestOutcome(workspace, application.opportunityId),
  }));
}
