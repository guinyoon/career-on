import assert from "node:assert/strict";
import test from "node:test";
import type { Contest } from "../src/services/contests.js";
import { promoteResearchedContest } from "../src/services/contest-research-promotion.js";
import type { OfficialContestResearchResult } from "../src/services/official-contest-research-result.js";

const notice = "https://organizer.example/contests/notice";
const application = "https://organizer.example/contests/apply";
const citation = (url: string, sourceType: OfficialContestResearchResult["facts"]["eligibility"]["citations"][number]["sourceType"]) => ({ url, sourceType, section: "공고 본문" });
const verified = (value: string, url = notice, sourceType: "official_notice" | "official_application" = "official_notice") => ({
  status: "verified" as const, value, citations: [citation(url, sourceType)],
});
const unknown = { status: "unknown" as const, value: null, citations: [] };

function makeResult(overrides: Partial<OfficialContestResearchResult> = {}): OfficialContestResearchResult {
  return {
    schemaVersion: 1, revisionDigest: "a".repeat(64), outcome: "sources_found", title: "지역 공공서비스 개선 아이디어 공모전",
    organizer: "공공기관", officialNoticeUrl: notice, applicationUrl: application,
    facts: {
      eligibility: verified("대한민국 국민"), deadline: verified("2027-01-20 18:00", notice), rubric: unknown,
      deliverables: verified("공공서비스 개선 아이디어 제안서", application, "official_application"), specifications: unknown,
    },
    scope: { decision: "planning_only", rationale: "기획 제안서만 요구", citations: [citation(notice, "official_notice")] },
    unknowns: ["공식 평가기준", "파일 형식"],
    ...overrides,
  };
}
const listing: Contest = {
  title: "지역 공공서비스 개선 아이디어 공모전", url: "https://linkareer.com/activity/123", sources: ["링커리어"],
  field: "정책/아이디어", attachments: [],
};

test("research promotion maps cited fields and direct source links onto a reviewable feed candidate", () => {
  const promoted = promoteResearchedContest(listing, { result: makeResult(), revisionDigest: "a".repeat(64) });
  assert.ok(promoted);
  assert.equal(promoted.homepage, notice);
  assert.equal(promoted.applicationUrl, application);
  assert.equal(promoted.deadlineAt, "2027-01-20 18:00");
  assert.equal(promoted.target, "대한민국 국민");
  assert.equal(promoted.host, undefined, "model-reported organizer is not asserted as a verified organizer on the card");
  assert.match(promoted.submissionDetails ?? "", /원문을 직접 확인/u);
  assert.match(promoted.submissionDetails ?? "", /https:\/\/organizer\.example\/contests\/apply/u);
  assert.match(promoted.submissionDetails ?? "", /평가기준: 확인 필요/u);
  assert.equal(promoted.attachments?.length, 0, "unverified scraped attachments are not copied into the promoted card");
});

test("promotion fails closed on stale digest, noncanonical deadline, conflicts, and excluded scope", () => {
  assert.equal(promoteResearchedContest(listing, { result: makeResult(), revisionDigest: "b".repeat(64) }), undefined);
  assert.equal(promoteResearchedContest(listing, { result: makeResult({ facts: { ...makeResult().facts, deadline: verified("마감: 2027년 1월 20일 오후 6시") } }), revisionDigest: "a".repeat(64) }), undefined);
  assert.equal(promoteResearchedContest(listing, { result: makeResult({ outcome: "expired" }), revisionDigest: "a".repeat(64) }), undefined);
  assert.equal(promoteResearchedContest(listing, { result: makeResult({ scope: { decision: "excluded_game", rationale: "게임 제작", citations: [citation(notice, "official_notice")] } }), revisionDigest: "a".repeat(64) }), undefined);
});

test("promotion retains software hackathons and discards unverified listing attachments", () => {
  const hackathon: Contest = { ...listing, title: "공공 SW 해커톤", field: "소프트웨어", attachments: [{ name: "수상작 모음", url: "https://linkareer.com/file.pdf" }] };
  const result = makeResult({ title: hackathon.title, scope: { decision: "software_deliverable", rationale: "앱과 코드를 구현해 제출", citations: [citation(notice, "official_notice")] },
    facts: { ...makeResult().facts, deliverables: verified("웹 서비스 구현 및 소스코드 제출", application, "official_application") } });
  const promoted = promoteResearchedContest(hackathon, { result, revisionDigest: "a".repeat(64) });
  assert.ok(promoted);
  assert.equal(promoted.attachments?.length, 0);
});
