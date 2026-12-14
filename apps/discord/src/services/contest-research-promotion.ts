import type { Contest } from "./contests.js";
import { hasKnownContestDeadline } from "./contest-time.js";
import { classifyGuinyoonContest, isGuinyoonContestEligible } from "./contest-fit.js";
import { isPromotionReady, type OfficialContestCitation, type OfficialContestResearchResult } from "./official-contest-research-result.js";

export type ContestResearchPromotion = { result: OfficialContestResearchResult; revisionDigest: string };

/** Maps only current, structured research to a card; ambiguous dates/scope stay out of the feed. */
export function promoteResearchedContest(contest: Contest, promotion: ContestResearchPromotion): Contest | undefined {
  const { result } = promotion;
  if (!result || promotion.revisionDigest !== result.revisionDigest || !isPromotionReady(result)) return undefined;
  const rawDeadline = result.facts.deadline.value?.trim() ?? "";
  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/u.exec(rawDeadline);
  const dateTime = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/u.exec(rawDeadline);
  if (!dateOnly && !dateTime) return undefined;
  const deadlineDate = dateOnly?.[1] ?? dateTime?.[1];
  const deadlineAt = dateTime ? `${dateTime[1]} ${dateTime[2]}:${dateTime[3]}${dateTime[4] ? `:${dateTime[4]}` : ""}` : undefined;
  if (!hasKnownContestDeadline({ deadlineDate, deadlineAt })) return undefined;

  const details = [
    "AI 공식자료 조사 요약 · 공식 사이트 소유와 주장 진위는 자동 증명되지 않으므로 접수 전 원문을 직접 확인하세요.",
    `공식 공고 제목(조사 결과): ${plainText(result.title, 300)}`,
    `주최기관(조사 결과 · 원문 확인 필요): ${plainText(result.organizer ?? "확인 필요", 180)}`,
    factLine("참가 자격", result.facts.eligibility),
    factLine("마감 (KST)", result.facts.deadline),
    factLine("평가기준", result.facts.rubric),
    factLine("필수 제출물", result.facts.deliverables),
    factLine("분량·파일 규격", result.facts.specifications),
    `접수 페이지 (조사 결과): <${result.applicationUrl}>`,
    `공고 링크 (조사 결과): <${result.officialNoticeUrl}>`,
    `범위 판단: ${result.scope.decision} — ${plainText(result.scope.rationale, 360)}`,
    ...result.unknowns.slice(0, 8).map((unknown) => `추가 확인 필요: ${plainText(unknown, 200)}`),
  ].filter((line): line is string => Boolean(line)).join("\n").slice(0, 3_500);
  const scopeDecision = classifyGuinyoonContest({ title: result.title, field: contest.field, submissionDetails: details });
  if (!isGuinyoonContestEligible(scopeDecision)) return undefined;

  const attachments = uniqueCitations(result).filter((citation) => citation.sourceType === "official_attachment")
    .slice(0, 5).map((citation) => ({ name: citation.section.slice(0, 100), url: citation.url }));
  return {
    title: contest.title,
    url: contest.url,
    sources: contest.sources,
    field: contest.field,
    ...(contest.topic ? { topic: contest.topic } : {}),
    target: result.facts.eligibility.value ?? undefined,
    deadlineDate,
    ...(deadlineAt ? { deadlineAt } : {}),
    homepage: result.officialNoticeUrl,
    applicationUrl: result.applicationUrl,
    submissionDetails: details,
    attachments,
    status: "AI 조사 결과 · 원문 확인 필요",
    researchDigest: promotion.revisionDigest,
    scopeDecision,
  };
}

function factLine(label: string, fact: OfficialContestResearchResult["facts"][keyof OfficialContestResearchResult["facts"]]): string {
  if (fact.status !== "verified" || !fact.value) return `${label}: 확인 필요`;
  const sources = fact.citations.map((citation) => citationText(citation)).join("; ");
  return `${label}: ${plainText(fact.value, 700)}${sources ? ` (근거: ${sources})` : " (근거 확인 필요)"}`;
}

function uniqueCitations(result: OfficialContestResearchResult): OfficialContestCitation[] {
  const citations = [...Object.values(result.facts).flatMap((fact) => fact.citations), ...result.scope.citations];
  return [...new Map(citations.map((citation) => [`${citation.url}\n${citation.sourceType}\n${citation.section}`, citation])).values()];
}

function citationText(citation: OfficialContestCitation): string {
  return `<${citation.url}> § ${plainText(citation.section, 120)}`;
}

function plainText(value: string, limit: number): string {
  return value.replace(/[\r\n]+/gu, " ").replace(/<@!?\d{17,20}>/gu, "[mention removed]").trim().slice(0, limit);
}
