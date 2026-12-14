import { createHash } from "node:crypto";
import type { ContestVote } from "./contest-votes.js";

/** A digest-bound snapshot of the contest facts currently stored on its intake card. */
export function createContestWorkflowSourceSnapshot(vote: Pick<ContestVote,
  "id" | "title" | "url" | "homepage" | "field" | "target" | "host" | "sponsor" | "period" | "deadlineDate"
  | "status" | "totalPrize" | "firstPrize" | "attachments" | "createdAt">): {
    revisionKind: "intake_card_snapshot";
    filename: string;
    text: string;
    sha256: string;
  } {
  const text = JSON.stringify({
    title: vote.title, official_notice: vote.url, application_page: vote.homepage,
    intake_recorded_at: vote.createdAt,
    field: vote.field, eligibility: vote.target, host: vote.host, sponsor: vote.sponsor,
    period: vote.period, deadline: vote.deadlineDate, status: vote.status,
    total_prize: vote.totalPrize, first_prize: vote.firstPrize, attachments: vote.attachments,
  }, null, 2);
  return {
    revisionKind: "intake_card_snapshot",
    filename: `contest-${vote.id}.json`,
    text,
    sha256: createHash("sha256").update(text).digest("hex"),
  };
}
