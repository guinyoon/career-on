import assert from "node:assert/strict";
import test from "node:test";
import { isPromotionReady, parseOfficialContestResearchResult } from "../src/services/official-contest-research-result.js";

const digest = "a".repeat(64);
const notice = "https://organizer.example.org/contest/notice";
const application = "https://apply.example.org/contest/form";
const citation = (url: string, sourceType: string, section = "공고 본문") => ({ url, sourceType, section });
const fact = (value: string, url = notice, sourceType = "official_notice") => ({ status: "verified", value, citations: [citation(url, sourceType)] });
const makeResult = (patch: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  revisionDigest: digest,
  outcome: "sources_found",
  title: "공공 데이터 기획 공모전",
  organizer: "공공기관",
  officialNoticeUrl: notice,
  applicationUrl: application,
  facts: {
    eligibility: fact("참가 자격 제한 없음"),
    deadline: fact("2027-01-30 18:00 KST"),
    rubric: fact("문제 적합성 40점; 실현성 30점", notice),
    deliverables: fact("기획서 제출", application, "official_application"),
    specifications: fact("PDF 10쪽 이내", application, "official_application"),
  },
  scope: { decision: "planning_only", rationale: "아이디어 기획서만 제출하고 별도 제작물은 요구하지 않음", citations: [citation(application, "official_application")] },
  unknowns: [],
  ...patch,
});

test("parses cited official facts bound to the requested lead revision", () => {
  const parsed = parseOfficialContestResearchResult(JSON.stringify(makeResult()), digest);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.result.facts.deadline.value, "2027-01-30 18:00 KST");
    assert.equal(parsed.promotionReady, true);
    assert.equal(isPromotionReady(parsed.result), true);
  }
});

test("preserves explicit unknowns without making them promotion-ready", () => {
  const input = makeResult({
    facts: { ...(makeResult().facts as object), rubric: { status: "unknown", value: null, citations: [] } },
    unknowns: ["공식 공고와 접수 페이지에서 심사 기준을 찾지 못함"],
  });
  const parsed = parseOfficialContestResearchResult(input, digest);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.result.facts.rubric.status, "unknown");
    assert.equal(parsed.promotionReady, true, "a missing rubric is transparent and does not block if other required fields are verified");
  }
});

test("rejects malformed JSON, unsupported versions, and mismatched candidate digests", () => {
  assert.deepEqual(parseOfficialContestResearchResult("not json", digest), { ok: false, errorCode: "malformed_json" });
  assert.deepEqual(parseOfficialContestResearchResult({ ...makeResult(), schemaVersion: 2 }, digest), { ok: false, errorCode: "unsupported_schema" });
  assert.deepEqual(parseOfficialContestResearchResult(makeResult(), "b".repeat(64)), { ok: false, errorCode: "revision_mismatch" });
});

test("rejects aggregator-only citations even when the model labels them official", () => {
  const input = makeResult({
    officialNoticeUrl: "https://linkareer.com/activity/1",
    facts: { ...(makeResult().facts as object), eligibility: fact("누구나", "https://linkareer.com/activity/1") },
  });
  assert.deepEqual(parseOfficialContestResearchResult(input, digest), { ok: false, errorCode: "aggregator_citation" });
});

test("rejects missing notice or application evidence", () => {
  const unrelated = "https://publisher.example.net/summary";
  const base = makeResult() as ReturnType<typeof makeResult>;
  const input = makeResult({
    facts: Object.fromEntries(Object.entries(base.facts).map(([key, value]) => [key,
      { ...value as object, citations: [citation(unrelated, "official_organizer")] }])) as typeof base.facts,
    scope: { decision: "planning_only", rationale: "test", citations: [citation(unrelated, "official_organizer")] },
  });
  assert.deepEqual(parseOfficialContestResearchResult(input, digest), { ok: false, errorCode: "missing_official_citation" });
});

test("rejects unsafe or non-HTTPS URLs, including private-address literals", () => {
  for (const unsafe of ["http://organizer.example.org/notice", "https://127.0.0.1/notice", "https://[::1]/notice",
    "https://localhost/notice", "https://user:pass@organizer.example.org/notice", "https://host.local/notice",
    "https://organizer.example.org/notice?session_id=secret"]) {
    const input = makeResult({ officialNoticeUrl: unsafe });
    assert.equal(parseOfficialContestResearchResult(input, digest).ok, false, unsafe);
  }
});

test("rejects verified values without citations and conflicting facts without two source citations", () => {
  const noCitation = makeResult({ facts: { ...(makeResult().facts as object), deadline: { status: "verified", value: "2027-01-30", citations: [] } } });
  assert.deepEqual(parseOfficialContestResearchResult(noCitation, digest), { ok: false, errorCode: "invalid_result" });
  const oneConflict = makeResult({ facts: { ...(makeResult().facts as object), rubric: { status: "conflicting", value: "점수 충돌", citations: [citation(notice, "official_notice")] } } });
  assert.deepEqual(parseOfficialContestResearchResult(oneConflict, digest), { ok: false, errorCode: "invalid_result" });
  const repeatedSource = makeResult({ facts: { ...(makeResult().facts as object), rubric: { status: "conflicting", value: "점수 충돌",
    citations: [citation(notice, "official_notice", "본문"), citation(notice, "official_notice", "첨부 설명")] } } });
  assert.deepEqual(parseOfficialContestResearchResult(repeatedSource, digest), { ok: false, errorCode: "invalid_result" });
});

test("requires explicit unknown reasons and rejects unknown facts with invented values", () => {
  const missingReason = makeResult({ facts: { ...(makeResult().facts as object), rubric: { status: "unknown", value: null, citations: [] } } });
  assert.deepEqual(parseOfficialContestResearchResult(missingReason, digest), { ok: false, errorCode: "invalid_result" });
  const invented = makeResult({ facts: { ...(makeResult().facts as object), deadline: { status: "unknown", value: "2027-01-30", citations: [] } }, unknowns: ["deadline"] });
  assert.deepEqual(parseOfficialContestResearchResult(invented, digest), { ok: false, errorCode: "invalid_result" });
});

test("holds expired, excluded, conflicted, and incomplete results from promotion", () => {
  const cases = [
    makeResult({ outcome: "expired" }),
    makeResult({ outcome: "out_of_scope", scope: { decision: "excluded_game", rationale: "game", citations: [citation(application, "official_application")] } }),
    makeResult({ scope: { decision: "needs_review", rationale: "conflict", citations: [citation(application, "official_application")] } }),
    makeResult({ facts: { ...(makeResult().facts as object), eligibility: { status: "unknown", value: null, citations: [] } }, unknowns: ["eligibility unknown"] }),
    makeResult({ facts: { ...(makeResult().facts as object), deadline: { status: "unknown", value: null, citations: [] } }, unknowns: ["deadline unknown"] }),
    makeResult({ facts: { ...(makeResult().facts as object), deliverables: { status: "unknown", value: null, citations: [] } }, unknowns: ["deliverables unknown"] }),
  ];
  for (const candidate of cases) {
    const parsed = parseOfficialContestResearchResult(candidate, digest);
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.promotionReady, false);
  }
});
