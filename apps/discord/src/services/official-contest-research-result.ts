import { isIP } from "node:net";

export type OfficialContestCitation = {
  url: string;
  sourceType: "official_notice" | "official_application" | "official_organizer" | "official_attachment";
  section: string;
};

export type OfficialContestFact = {
  status: "verified" | "unknown" | "conflicting";
  value: string | null;
  citations: OfficialContestCitation[];
};

export type OfficialContestResearchResult = {
  schemaVersion: 1;
  revisionDigest: string;
  outcome: "sources_found" | "needs_review" | "expired" | "out_of_scope";
  title: string;
  organizer: string | null;
  officialNoticeUrl: string;
  applicationUrl: string;
  facts: {
    eligibility: OfficialContestFact;
    deadline: OfficialContestFact;
    rubric: OfficialContestFact;
    deliverables: OfficialContestFact;
    specifications: OfficialContestFact;
  };
  scope: {
    decision: "planning_only" | "software_deliverable" | "excluded_game" | "excluded_music" | "excluded_nonsoftware_artifact" | "needs_review";
    rationale: string;
    citations: OfficialContestCitation[];
  };
  unknowns: string[];
};

export type OfficialResearchParseResult =
  | { ok: true; result: OfficialContestResearchResult; promotionReady: boolean }
  | { ok: false; errorCode: OfficialResearchParseError };

export type OfficialResearchParseError =
  | "malformed_json" | "unsupported_schema" | "invalid_result" | "revision_mismatch"
  | "unsafe_url" | "aggregator_citation" | "missing_official_citation";

const AGGREGATOR_HOSTS = new Set([
  "wevity.com", "thinkcontest.com", "contestkorea.com", "all-con.co.kr", "linkareer.com",
  "datizen.com", "specstory.com", "contestkorea.co.kr", "contestkorea.net",
]);
const HEX_SHA256 = /^[a-f0-9]{64}$/u;
const FACT_KEYS = ["eligibility", "deadline", "rubric", "deliverables", "specifications"] as const;
const SCOPE_DECISIONS = ["planning_only", "software_deliverable", "excluded_game", "excluded_music",
  "excluded_nonsoftware_artifact", "needs_review"] as const;
const OUTCOMES = ["sources_found", "needs_review", "expired", "out_of_scope"] as const;
const SOURCE_TYPES = ["official_notice", "official_application", "official_organizer", "official_attachment"] as const;

/** Strictly parses the Codex research payload. A valid citation is a claim, not independent proof that the source is official. */
export function parseOfficialContestResearchResult(input: unknown, expectedRevisionDigest: string): OfficialResearchParseResult {
  let raw: unknown = input;
  if (typeof input === "string") {
    try { raw = JSON.parse(input); } catch { return { ok: false, errorCode: "malformed_json" }; }
  }
  if (!isRecord(raw)) return { ok: false, errorCode: "invalid_result" };
  if (raw.schemaVersion !== 1) return { ok: false, errorCode: "unsupported_schema" };
  if (typeof expectedRevisionDigest !== "string" || !HEX_SHA256.test(expectedRevisionDigest)
    || typeof raw.revisionDigest !== "string" || !HEX_SHA256.test(raw.revisionDigest)
    || raw.revisionDigest !== expectedRevisionDigest) return { ok: false, errorCode: "revision_mismatch" };

  if (!OUTCOMES.includes(raw.outcome as typeof OUTCOMES[number]) || !isText(raw.title, 1, 500)
    || !(raw.organizer === null || isText(raw.organizer, 1, 300))) return { ok: false, errorCode: "invalid_result" };

  const noticeUrl = normalizeOfficialUrl(raw.officialNoticeUrl);
  const applicationUrl = normalizeOfficialUrl(raw.applicationUrl);
  if (!noticeUrl || !applicationUrl) return { ok: false, errorCode: "unsafe_url" };
  if (!isRecord(raw.facts) || !isRecord(raw.scope) || !Array.isArray(raw.unknowns)) return { ok: false, errorCode: "invalid_result" };

  const citationsSeen: OfficialContestCitation[] = [];
  const facts = {} as OfficialContestResearchResult["facts"];
  for (const key of FACT_KEYS) {
    const parsed = parseFact(raw.facts[key]);
    if (!parsed.ok) return parsed;
    facts[key] = parsed.fact;
    citationsSeen.push(...parsed.fact.citations);
  }

  const scopeDecision = raw.scope.decision;
  if (!SCOPE_DECISIONS.includes(scopeDecision as typeof SCOPE_DECISIONS[number])
    || !isText(raw.scope.rationale, 1, 2_000)) return { ok: false, errorCode: "invalid_result" };
  const scopeCitations = parseCitations(raw.scope.citations);
  if (!scopeCitations.ok) return scopeCitations;
  if (scopeCitations.citations.length === 0) return { ok: false, errorCode: "invalid_result" };
  citationsSeen.push(...scopeCitations.citations);

  const unknowns: string[] = [];
  for (const value of raw.unknowns) {
    if (!isText(value, 1, 300)) return { ok: false, errorCode: "invalid_result" };
    unknowns.push(value);
  }
  if (unknowns.length > 30) return { ok: false, errorCode: "invalid_result" };
  if (FACT_KEYS.some((key) => facts[key].status === "unknown") && unknowns.length === 0) return { ok: false, errorCode: "invalid_result" };

  const hasOfficialNotice = citationsSeen.some((citation) => citation.url === noticeUrl && citation.sourceType === "official_notice");
  const hasOfficialApplication = citationsSeen.some((citation) => citation.url === applicationUrl && citation.sourceType === "official_application");
  if (!hasOfficialNotice || !hasOfficialApplication) return { ok: false, errorCode: "missing_official_citation" };

  const result: OfficialContestResearchResult = {
    schemaVersion: 1,
    revisionDigest: raw.revisionDigest as string,
    outcome: raw.outcome as OfficialContestResearchResult["outcome"],
    title: raw.title as string,
    organizer: raw.organizer as string | null,
    officialNoticeUrl: noticeUrl,
    applicationUrl,
    facts,
    scope: { decision: scopeDecision as OfficialContestResearchResult["scope"]["decision"], rationale: raw.scope.rationale as string, citations: scopeCitations.citations },
    unknowns,
  };
  return { ok: true, result, promotionReady: isPromotionReady(result) };
}

/** The promotion gate intentionally remains stricter than parse success and never treats unknown facts as verified. */
export function isPromotionReady(result: OfficialContestResearchResult): boolean {
  return result.outcome === "sources_found"
    && (result.scope.decision === "planning_only" || result.scope.decision === "software_deliverable")
    && result.facts.eligibility.status === "verified"
    && result.facts.deadline.status === "verified"
    && result.facts.rubric.status !== "conflicting"
    && result.facts.deliverables.status === "verified"
    && result.facts.specifications.status !== "conflicting"
    && result.facts.deadline.citations.length > 0;
}

function parseFact(value: unknown): { ok: true; fact: OfficialContestFact } | { ok: false; errorCode: OfficialResearchParseError } {
  if (!isRecord(value) || !["verified", "unknown", "conflicting"].includes(String(value.status))
    || !(value.value === null || isText(value.value, 1, 4_000))) return { ok: false, errorCode: "invalid_result" };
  const parsed = parseCitations(value.citations);
  if (!parsed.ok) return parsed;
  const status = value.status as OfficialContestFact["status"];
  if ((status === "verified" && (value.value === null || parsed.citations.length === 0))
    || (status === "unknown" && value.value !== null)
    || (status === "conflicting" && new Set(parsed.citations.map((citation) => citation.url)).size < 2)) {
    return { ok: false, errorCode: "invalid_result" };
  }
  return { ok: true, fact: { status, value: value.value as string | null, citations: parsed.citations } };
}

function parseCitations(value: unknown): { ok: true; citations: OfficialContestCitation[] } | { ok: false; errorCode: OfficialResearchParseError } {
  if (!Array.isArray(value) || value.length > 20) return { ok: false, errorCode: "invalid_result" };
  const citations: OfficialContestCitation[] = [];
  for (const citation of value) {
    if (!isRecord(citation) || !SOURCE_TYPES.includes(citation.sourceType as typeof SOURCE_TYPES[number])
      || !isText(citation.section, 1, 300)) return { ok: false, errorCode: "invalid_result" };
    const url = normalizeOfficialUrl(citation.url);
    if (!url) return { ok: false, errorCode: "unsafe_url" };
    if (isAggregatorUrl(url)) return { ok: false, errorCode: "aggregator_citation" };
    citations.push({ url, sourceType: citation.sourceType as OfficialContestCitation["sourceType"], section: citation.section });
  }
  return { ok: true, citations };
}

function normalizeOfficialUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2_048) return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
    if (url.protocol !== "https:" || url.username || url.password || !host || isIP(host) !== 0
      || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".test")) return undefined;
    for (const key of url.searchParams.keys()) {
      const normalized = key.replace(/[^a-z0-9]/giu, "");
      if (/(?:token|session(?:id)?|auth|signature|password|passwd|secret|credential|apikey)$/iu.test(normalized)
        || /^(?:sid|code|clientid)$/iu.test(normalized)) return undefined;
    }
    url.hash = "";
    return url.href;
  } catch { return undefined; }
}

function isAggregatorUrl(value: string): boolean {
  const host = new URL(value).hostname.toLowerCase();
  return [...AGGREGATOR_HOSTS].some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isText(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.trim().length >= min && value.length <= max;
}
