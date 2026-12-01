import { createHash } from "node:crypto";
import type { Contest, ContestSource } from "./contests.js";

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
    if (listing.sources.length !== 1 || !source || !listingUrl || !title) continue;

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
