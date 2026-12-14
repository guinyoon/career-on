import { createHash } from "node:crypto";
import type { Contest, ContestSource } from "./contests.js";
import { classifyGuinyoonContest, type GuinyoonContestScope } from "./contest-fit.js";

type OpportunityCandidate = {
  listingId: string;
  source: ContestSource | "GPT 리서치";
  listingUrl: string;
  title: string;
  organizerUrlHint: string | null;
  reportedOrganizer: string | null;
  reportedEligibility: string | null;
  reportedPeriod: string | null;
  reportedStatus: string | null;
  topic: "software" | "needs_review";
  detailStatus: "available" | "unavailable" | "not_fetched";
  attachments: { name: string; url: string }[];
  verification: "unverified";
  field: string | null;
  submissionDetails: string | null;
  scopeDecision: GuinyoonContestScope;
};

export type OpportunityResearchLead = { title: string; sourceUrl: string; organizerUrlHint?: string };

function httpsLink(value?: string, stripFragment = false): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (stripFragment) url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export function buildOpportunityCandidateBatch(
  listings: readonly Contest[], observedAt: Date, researchLeads: readonly OpportunityResearchLead[] = [],
) {
  const candidates = new Map<string, OpportunityCandidate>();
  for (const listing of listings) {
    const [source] = listing.sources;
    const listingUrl = httpsLink(listing.url, true);
    const title = listing.title.trim();
    if (listing.sources.length !== 1 || !source || source === "이메일" || !listingUrl || !title) continue;

    const listingId = createHash("sha256").update(JSON.stringify([source, listingUrl])).digest("hex");
    if (candidates.has(listingId)) continue;
    const attachments = listing.attachments.flatMap(({ name, url }) => {
      const link = httpsLink(url);
      return link ? [{ name, url: link }] : [];
    });

    candidates.set(listingId, {
      listingId, source, listingUrl, title,
      organizerUrlHint: httpsLink(listing.homepage),
      reportedOrganizer: listing.host ?? null,
      reportedEligibility: listing.target ?? null,
      reportedPeriod: listing.period?.replace(/ \*\*(?:D-(?:DAY|\d+)|마감)\*\*$/, "") ?? null,
      reportedStatus: listing.status ?? null,
      topic: listing.opportunityTopic ?? "needs_review",
      detailStatus: listing.detailStatus ?? "available",
      attachments,
      verification: "unverified",
      field: listing.field ?? null,
      submissionDetails: listing.submissionDetails ?? null,
      scopeDecision: listing.scopeDecision ?? classifyGuinyoonContest(listing),
    });
  }
  for (const lead of researchLeads) {
    const listingUrl = httpsLink(lead.sourceUrl);
    const title = lead.title.trim();
    if (!listingUrl || !title) continue;
    const source = "GPT 리서치";
    const listingId = createHash("sha256").update(JSON.stringify([source, listingUrl])).digest("hex");
    if (candidates.has(listingId)) continue;
    candidates.set(listingId, {
      listingId, source, listingUrl, title, organizerUrlHint: httpsLink(lead.organizerUrlHint),
      reportedOrganizer: null, reportedEligibility: null, reportedPeriod: null, reportedStatus: null,
      topic: "needs_review", detailStatus: "not_fetched", attachments: [], verification: "unverified",
      field: null, submissionDetails: null,
      scopeDecision: { kind: "needs_review", reasonCode: "submission_requirements_unknown" },
    });
  }
  const rows = [...candidates.values()].sort((a, b) => a.listingId.localeCompare(b.listingId));
  const groups = new Map<string, { organizerUrlHint: string; listingIds: string[] }>();
  for (const row of rows) {
    if (!row.organizerUrlHint) continue;
    const url = new URL(row.organizerUrlHint);
    if (url.pathname === "/" && !url.search && !url.hash) continue;
    const key = JSON.stringify([row.organizerUrlHint, row.title.normalize("NFKC").toLowerCase().replace(/\s+/g, " ")]);
    const group = groups.get(key) ?? { organizerUrlHint: row.organizerUrlHint, listingIds: [] };
    group.listingIds.push(row.listingId);
    groups.set(key, group);
  }
  return {
    schemaVersion: 1,
    observedAt: observedAt.toISOString(),
    candidates: rows,
    possibleDuplicates: [...groups.values()].filter(({ listingIds }) => listingIds.length > 1),
  };
}

// ---------------------------------------------------------------------------------------------
// P1-D: collector output → v1 candidate contract batches (contracts/v1/candidate.schema.json),
// and the backend ledger export → feed listings. The bot talks to the backend only through these
// files/CLI (node src/intake/cli.mjs record|export) until the HTTP /v1 API (P0-10) exists.
// Deterministic: no network, no model calls, nothing merged by title or domain.
// ---------------------------------------------------------------------------------------------

export type CandidateSourceHealth = "complete" | "partial" | "failed" | "not_run";
type CollectorSource = ContestSource | "GPT 리서치";

/** Stable ASCII producer slugs. `satisfies` forces a slug for every collector source. */
export const COLLECTOR_SOURCE_SLUGS = {
  "위비티": "wevity",
  "씽굿": "thinkcontest",
  "콘테스트코리아": "contestkorea",
  "올콘": "allcon",
  "링커리어": "linkareer",
  "대티즌": "detizen",
  "스펙토리": "spectory",
  "GPT 리서치": "gpt-research",
} as const satisfies Record<CollectorSource, string>;

export const CANDIDATE_PRODUCER_PREFIX = "iseol.collector.";
const CONTRACT_MAX_CANDIDATES = 200;
const PORTAL_SOURCES = (Object.keys(COLLECTOR_SOURCE_SLUGS) as CollectorSource[])
  .filter((source): source is ContestSource => source !== "GPT 리서치");

export type ContractCandidate = {
  listingId: string;
  title: string;
  sourceUrl: string;
  organizerUrlHint: string | null;
  attachments: { name: string; url: string; sha256: null }[];
  evidenceRefs: string[];
  field?: string;
  submissionDetails?: string;
  reportedPeriod?: string;
  reportedStatus?: string;
  scopeDecision?: GuinyoonContestScope;
};

export type ContractCandidateBatch = {
  schemaVersion: 1;
  batchId: string;
  producer: string;
  observedAt: string;
  sourceHealth: CandidateSourceHealth;
  candidates: ContractCandidate[];
};

export type CollectorExport = ReturnType<typeof buildOpportunityCandidateBatch> & {
  collectionRan: boolean;
  failedSources?: readonly ContestSource[];
  partialSources?: readonly { source: ContestSource; listComplete: boolean; detailFailures: number }[];
};

const URI_CHAR = "A-Za-z0-9._~!$&'()*+,;=:@\\-";
const RFC3986_TAIL = new RegExp(
  `^(?:/(?:[${URI_CHAR}]|%[0-9A-Fa-f]{2}|/)*)?(?:\\?(?:[${URI_CHAR}/?]|%[0-9A-Fa-f]{2})*)?(?:#(?:[${URI_CHAR}/?]|%[0-9A-Fa-f]{2})*)?$`,
);

/**
 * Normalizes an https link to the strict web URI form the v1 contract accepts. Characters that WHATWG
 * leaves raw (`|`, `^`, `[`, `]`, stray `%`) are percent-encoded; anything still invalid returns null.
 */
export function contractWebUrl(value: string | null | undefined): string | null {
  const link = httpsLink(value ?? undefined);
  if (!link) return null;
  const match = /^(https:\/\/[^/?#]+)(.*)$/.exec(link);
  if (!match?.[1]) return null;
  const encoded = (match[2] ?? "").replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/[^A-Za-z0-9._~!$&'()*+,;=:@/?#%-]/g, (char) => encodeURIComponent(char));
  const hash = encoded.indexOf("#");
  const tail = hash < 0 ? encoded : encoded.slice(0, hash + 1) + encoded.slice(hash + 1).replace(/#/g, "%23");
  if (!/^[A-Za-z0-9.-]+(?::\d+)?$/.test(match[1].slice("https://".length)) || !RFC3986_TAIL.test(tail)) return null;
  return match[1] + tail;
}

function collectorSourceHealth(exported: CollectorExport, source: ContestSource): CandidateSourceHealth {
  if (!exported.collectionRan) return "not_run";
  if (exported.failedSources?.includes(source)) return "failed";
  if (exported.partialSources?.some((partial) => partial.source === source)) return "partial";
  return "complete";
}

export function candidateBatchId(producer: string, observedAt: string, chunk: number): string {
  // Same collection run (observedAt) → same batchId, so a resend is an idempotent replay.
  return "iseol-" + createHash("sha256").update(JSON.stringify([producer, observedAt, chunk])).digest("hex").slice(0, 48);
}

/**
 * Splits one collector export into v1 candidate batches: one batch (or 200-row chunks) per source,
 * each carrying that source's health. Failed / not-run sources still get an empty batch so the ledger
 * records that they were not checked. A listing that cannot be expressed in the contract is dropped
 * and downgrades its source to "partial" instead of disappearing silently.
 */
export function toCandidateContractBatches(exported: CollectorExport): {
  batches: ContractCandidateBatch[];
  dropped: { listings: number; attachments: number };
} {
  const dropped = { listings: 0, attachments: 0 };
  const observedAt = new Date(exported.observedAt).toISOString();
  const bySource = new Map<CollectorSource, ContractCandidate[]>();
  const lossySources = new Set<CollectorSource>();
  for (const row of exported.candidates) {
    const sourceUrl = contractWebUrl(row.listingUrl);
    if (!sourceUrl) {
      dropped.listings++;
      lossySources.add(row.source);
      continue;
    }
    const attachments = row.attachments.flatMap(({ name, url }) => {
      const link = contractWebUrl(url);
      if (!link) dropped.attachments++;
      return link ? [{ name: name.trim() || "첨부파일", url: link, sha256: null }] : [];
    });
    const list = bySource.get(row.source) ?? [];
    list.push({
      listingId: "iseol:" + row.listingId, title: row.title, sourceUrl,
      organizerUrlHint: contractWebUrl(row.organizerUrlHint), attachments, evidenceRefs: [],
      ...(row.field ? { field: row.field } : {}),
      ...(row.submissionDetails ? { submissionDetails: row.submissionDetails } : {}),
      ...(row.reportedPeriod ? { reportedPeriod: row.reportedPeriod } : {}),
      ...(row.reportedStatus ? { reportedStatus: row.reportedStatus } : {}),
      scopeDecision: row.scopeDecision,
    });
    bySource.set(row.source, list);
  }

  const batches: ContractCandidateBatch[] = [];
  const emit = (source: CollectorSource, health: CandidateSourceHealth) => {
    const candidates = [...(bySource.get(source) ?? [])].sort((a, b) => a.listingId.localeCompare(b.listingId));
    // The contract forbids candidates in failed/not_run batches; rows that exist anyway mean partial data.
    let sourceHealth: CandidateSourceHealth =
      (health === "failed" || health === "not_run") && candidates.length > 0 ? "partial" : health;
    if (sourceHealth === "complete" && lossySources.has(source)) sourceHealth = "partial";
    const producer = CANDIDATE_PRODUCER_PREFIX + COLLECTOR_SOURCE_SLUGS[source];
    const chunks = Math.max(1, Math.ceil(candidates.length / CONTRACT_MAX_CANDIDATES));
    for (let chunk = 0; chunk < chunks; chunk++) {
      batches.push({
        schemaVersion: 1, batchId: candidateBatchId(producer, observedAt, chunk), producer, observedAt, sourceHealth,
        candidates: candidates.slice(chunk * CONTRACT_MAX_CANDIDATES, (chunk + 1) * CONTRACT_MAX_CANDIDATES),
      });
    }
  };
  for (const source of PORTAL_SOURCES) emit(source, collectorSourceHealth(exported, source));
  // Research leads are not a crawled source: a batch exists only when leads were supplied.
  if (bySource.has("GPT 리서치") || lossySources.has("GPT 리서치")) emit("GPT 리서치", "complete");
  return { batches, dropped };
}

// ----- ledger export (backend → bot) -----

export type LedgerSource = {
  producer: string;
  sourceHealth: CandidateSourceHealth;
  latestObservedAt: string;
  lastCompleteAt: string | null;
  inLatestRun: boolean;
};

export type LedgerCandidate = ContractCandidate & {
  producer: string;
  firstSeenAt: string;
  lastSeenAt: string;
  seenInLatestRun: boolean;
};

export type CandidateLedgerExport = {
  schemaVersion: 1;
  kind: "candidate-ledger-export";
  generatedAt: string;
  allSourcesComplete: boolean;
  incompleteSources: string[];
  sources: LedgerSource[];
  candidates: LedgerCandidate[];
};

const HEALTH_VALUES: readonly string[] = ["complete", "partial", "failed", "not_run"];
const SCOPE_KINDS = ["planning_only", "software_deliverable", "excluded", "needs_review"] as const;
const SCOPE_REASONS = ["idea_plan_without_artifact", "software_artifact_required", "excluded_game", "excluded_music",
  "nonsoftware_artifact_required", "submission_requirements_unknown", "conflicting_source_requirements"] as const;
const SCOPE_REASON_BY_KIND: Record<typeof SCOPE_KINDS[number], readonly typeof SCOPE_REASONS[number][]> = {
  planning_only: ["idea_plan_without_artifact"],
  software_deliverable: ["software_artifact_required"],
  excluded: ["excluded_game", "excluded_music", "nonsoftware_artifact_required"],
  needs_review: ["submission_requirements_unknown", "conflicting_source_requirements"],
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Validates the backend export shape. Throws instead of returning an empty list for a bad file. */
export function parseCandidateLedgerExport(input: unknown): CandidateLedgerExport {
  const fail = (what: string): never => {
    throw new Error(`후보 원장 내보내기 형식 오류: ${what}`);
  };
  if (!isRecord(input) || input.schemaVersion !== 1 || input.kind !== "candidate-ledger-export") return fail("schemaVersion/kind");
  const { generatedAt, allSourcesComplete, incompleteSources } = input;
  if (!isText(generatedAt) || Number.isNaN(Date.parse(generatedAt))) return fail("generatedAt");
  if (typeof allSourcesComplete !== "boolean" || !Array.isArray(incompleteSources) || !incompleteSources.every(isText)) {
    return fail("source summary");
  }
  if (!Array.isArray(input.sources) || !Array.isArray(input.candidates)) return fail("sources/candidates");
  const sources = input.sources.map((source: unknown, index: number) => {
    if (!isRecord(source) || !isText(source.producer) || !HEALTH_VALUES.includes(String(source.sourceHealth)) ||
        !isText(source.latestObservedAt) || typeof source.inLatestRun !== "boolean" ||
        !(source.lastCompleteAt === null || isText(source.lastCompleteAt))) return fail(`sources[${index}]`);
    return source as unknown as LedgerSource;
  });
  const candidates = input.candidates.map((candidate: unknown, index: number) => {
    if (!isRecord(candidate) || !isText(candidate.producer) || !isText(candidate.listingId) ||
        !isText(candidate.title) || !isText(candidate.sourceUrl) || contractWebUrl(candidate.sourceUrl) === null ||
        !(candidate.organizerUrlHint === null || isText(candidate.organizerUrlHint)) ||
        (candidate.field !== undefined && !isText(candidate.field)) ||
        (candidate.submissionDetails !== undefined && !isText(candidate.submissionDetails)) ||
        (candidate.reportedPeriod !== undefined && !isText(candidate.reportedPeriod)) ||
        (candidate.reportedStatus !== undefined && !isText(candidate.reportedStatus)) ||
        (candidate.scopeDecision !== undefined && (!isRecord(candidate.scopeDecision)
          || !SCOPE_KINDS.includes(candidate.scopeDecision.kind as typeof SCOPE_KINDS[number])
          || !SCOPE_REASONS.includes(candidate.scopeDecision.reasonCode as typeof SCOPE_REASONS[number])
          || !SCOPE_REASON_BY_KIND[candidate.scopeDecision.kind as typeof SCOPE_KINDS[number]]
            .includes(candidate.scopeDecision.reasonCode as typeof SCOPE_REASONS[number]))) ||
        !Array.isArray(candidate.attachments) || typeof candidate.seenInLatestRun !== "boolean" ||
        !isText(candidate.lastSeenAt)) return fail(`candidates[${index}]`);
    return candidate as unknown as LedgerCandidate;
  });
  // A summary that claims completeness while sources are incomplete is contradictory: reject it.
  const incomplete = sources.filter((s) => s.sourceHealth !== "complete" || !s.inLatestRun).map((s) => s.producer);
  if (allSourcesComplete && (incomplete.length > 0 || sources.length === 0)) return fail("allSourcesComplete");
  return {
    schemaVersion: 1, kind: "candidate-ledger-export", generatedAt, allSourcesComplete,
    incompleteSources: [...new Set([...incompleteSources, ...incomplete])].sort(),
    sources, candidates,
  };
}

const SOURCE_BY_PRODUCER = new Map<string, ContestSource>(
  PORTAL_SOURCES.map((source) => [CANDIDATE_PRODUCER_PREFIX + COLLECTOR_SOURCE_SLUGS[source], source]),
);

export type LedgerFeed = {
  contests: Contest[];
  /** Producers whose latest run was failed/partial/not_run or missing: "no new postings" is not provable. */
  incompleteSources: string[];
  /** True only when every source completed the latest run. Never true for an empty export. */
  canReportNoNewPostings: boolean;
};

/**
 * Turns the ledger export into feed listings. One listing per (producer, listingId): never merged by
 * title or domain. Reported period/status and scope evidence survive the contract; target, host, and
 * prizes remain undefined rather than guessed. A stale export throws.
 */
export function ledgerFeedListings(exported: CandidateLedgerExport, now: Date, maxAgeMs: number): LedgerFeed {
  const age = now.getTime() - Date.parse(exported.generatedAt);
  if (!(age <= maxAgeMs)) throw new Error(`후보 원장 내보내기가 오래되었습니다 (${exported.generatedAt})`);
  const incompleteSet = new Set(exported.incompleteSources);
  const contests: Contest[] = [];
  for (const candidate of exported.candidates) {
    const source = SOURCE_BY_PRODUCER.get(candidate.producer);
    if (!source) continue; // research leads and other producers stay in the ledger but are not portal postings
    // A listing missing from a complete latest run is treated as gone; with an incomplete run it is kept.
    if (!candidate.seenInLatestRun && !incompleteSet.has(candidate.producer)) continue;
    contests.push({
      title: candidate.title,
      url: candidate.sourceUrl,
      sources: [source],
      homepage: candidate.organizerUrlHint ?? undefined,
      field: candidate.field ?? "",
      period: candidate.reportedPeriod,
      status: candidate.reportedStatus,
      submissionDetails: candidate.submissionDetails,
      scopeDecision: candidate.scopeDecision,
      attachments: candidate.attachments.map(({ name, url }) => ({ name, url })),
    });
  }
  return {
    contests,
    incompleteSources: exported.incompleteSources,
    canReportNoNewPostings: exported.allSourcesComplete && exported.incompleteSources.length === 0,
  };
}

/** Feed key for a ledger listing: the listing identity (source + URL), never the normalized title. */
export function ledgerListingKey(contest: Pick<Contest, "url" | "sources">): string {
  return "ledger:" + JSON.stringify([contest.sources[0] ?? "", contest.url]);
}
