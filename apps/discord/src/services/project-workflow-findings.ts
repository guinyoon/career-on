import { createHash } from "node:crypto";
import { z } from "zod";

const findingCoreSchema = z.object({
  criterion: z.string().trim().min(1).max(180),
  perspective: z.enum(["user", "judge", "administrator", "operator", "business", "technical", "safety"]),
  target: z.string().trim().min(1).max(300),
  severity: z.enum(["blocking", "required", "optional"]),
  issue: z.string().trim().min(1).max(1_500),
  cause: z.string().trim().min(1).max(1_000),
  impact: z.string().trim().min(1).max(1_000),
  evidenceRefs: z.array(z.string().trim().min(1).max(300)).max(8),
  requestedChange: z.string().trim().min(1).max(1_000),
  acceptanceCriteria: z.string().trim().min(1).max(1_000),
});

export const planningFindingSchema = findingCoreSchema.extend({
  id: z.string().regex(/^PF-[a-f0-9]{16}$/u),
  status: z.enum(["open", "needs_evidence", "disputed", "resolved"]),
  resolutionEvidence: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  authorResponse: z.object({
    position: z.enum(["accept", "partial", "dispute", "needs_evidence"]),
    rationale: z.string().trim().min(1).max(1_000),
    changedLocation: z.string().trim().min(1).max(300).optional(),
    evidenceRefs: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  }).strict().optional(),
}).strict();

const findingDraftSchema = findingCoreSchema.extend({ findingId: z.string().regex(/^PF-[a-f0-9]{16}$/u).optional() }).strict();
const resolutionSchema = z.object({
  findingId: z.string().regex(/^PF-[a-f0-9]{16}$/u),
  changedLocation: z.string().trim().min(1).max(300),
  rationale: z.string().trim().min(1).max(1_000),
  evidenceRefs: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
  acceptanceEvidence: z.array(z.object({
    criterion: z.string().trim().min(1).max(1_000),
    excerpt: z.string().trim().min(1).max(500),
  }).strict()).min(1).max(8),
}).strict();

export type PlanningFinding = z.infer<typeof planningFindingSchema>;

export function parsePlanningReviewFindings(
  value: unknown,
  prior: PlanningFinding[],
  reviewedPlan = "",
): { findings: PlanningFinding[]; requiredRevisions: string[]; optionalNotes: string[]; blockingIssues: string[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("planning_finding_review_invalid");
  const raw = value as Record<string, unknown>;
  const findings = z.array(findingDraftSchema).max(24).parse(raw.findings ?? []);
  const resolutions = z.array(resolutionSchema).max(24).parse(raw.resolvedFindings ?? []);
  const priorById = new Map(prior.map((finding) => [finding.id, finding]));
  const normalized = findings.map((draft) => {
    const computedId = stablePlanningFindingId(draft);
    const id = draft.findingId ?? computedId;
    const existing = priorById.get(id);
    if (draft.findingId && !existing) throw new Error("planning_finding_unknown_id");
    if (existing && (existing.target !== draft.target || existing.criterion !== draft.criterion)) throw new Error("planning_finding_identity_changed");
    const { findingId: _findingId, ...fields } = draft;
    return planningFindingSchema.parse({
      ...fields,
      id,
      status: draft.evidenceRefs.length ? "open" : "needs_evidence",
      resolutionEvidence: existing?.resolutionEvidence ?? [],
      ...(existing?.authorResponse ? { authorResponse: existing.authorResponse } : {}),
    });
  });
  if (new Set(normalized.map((finding) => finding.id)).size !== normalized.length) throw new Error("planning_finding_duplicate_id");
  const resolvedIds = new Set<string>();
  for (const resolution of resolutions) {
    const existing = priorById.get(resolution.findingId);
    if (!existing || existing.status === "resolved" || resolvedIds.has(resolution.findingId)) throw new Error("planning_finding_resolution_invalid");
    const sectionText = markdownSectionAtHeading(reviewedPlan, resolution.changedLocation);
    const acceptanceIsProved = resolution.acceptanceEvidence.length === 1
      && resolution.acceptanceEvidence[0]!.criterion === existing.acceptanceCriteria
      && sectionText.includes(resolution.acceptanceEvidence[0]!.excerpt);
    if (!sectionText || !resolution.evidenceRefs.some((ref) => sectionText.includes(ref)) || !acceptanceIsProved) {
      throw new Error("planning_finding_resolution_evidence_missing");
    }
    resolvedIds.add(resolution.findingId);
  }
  for (const existing of prior) {
    if (existing.status !== "resolved" && !normalized.some((finding) => finding.id === existing.id) && !resolvedIds.has(existing.id)) {
      throw new Error("planning_finding_resolution_missing");
    }
  }
  const resolved = resolutions.map((resolution) => {
    const existing = priorById.get(resolution.findingId)!;
    return planningFindingSchema.parse({ ...existing, status: "resolved", resolutionEvidence: [...new Set([
      ...resolution.evidenceRefs, ...resolution.acceptanceEvidence.map((item) => item.excerpt),
    ])].slice(0, 8) });
  });
  const combined = new Map(prior.map((finding) => [finding.id, finding]));
  for (const finding of normalized) combined.set(finding.id, finding);
  for (const finding of resolved) combined.set(finding.id, finding);
  const allFindings = [...combined.values()];
  return {
    findings: allFindings,
    requiredRevisions: allFindings.filter((finding) => finding.status !== "resolved" && finding.severity === "required")
      .map((finding) => `${finding.target}: ${finding.requestedChange}`),
    optionalNotes: allFindings.filter((finding) => finding.status !== "resolved" && finding.severity === "optional")
      .map((finding) => `${finding.target}: ${finding.requestedChange}`),
    blockingIssues: allFindings.filter((finding) => finding.status !== "resolved" && finding.severity === "blocking")
      .map((finding) => `${finding.target}: ${finding.issue}`),
  };
}

function markdownSectionAtHeading(markdown: string, heading: string): string {
  const lines = markdown.split(/\r?\n/u);
  const start = lines.findIndex((line) => line.trim() === heading.trim());
  if (start < 0) return "";
  const headingMatch = /^(#{1,6})\s+.+$/u.exec(lines[start]!.trim());
  if (!headingMatch) return "";
  const level = headingMatch[1]!.length;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const next = /^(#{1,6})\s+.+$/u.exec(lines[index]!.trim());
    if (next && next[1]!.length <= level) { end = index; break; }
  }
  return lines.slice(start, end).join("\n");
}

export function stablePlanningFindingId(finding: Pick<z.infer<typeof findingCoreSchema>, "criterion" | "target" | "evidenceRefs">): string {
  const identity = [finding.criterion, finding.target, ...finding.evidenceRefs.slice().sort()]
    .map((item) => item.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/gu, " ").trim()).join("\n");
  return `PF-${createHash("sha256").update(identity).digest("hex").slice(0, 16)}`;
}

export function planningRevisionFingerprint(markdown: string): string {
  const normalized = markdown.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/gu, "");
  return createHash("sha256").update(normalized).digest("hex");
}
