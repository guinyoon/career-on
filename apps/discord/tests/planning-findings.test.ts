import assert from "node:assert/strict";
import test from "node:test";
import { parsePlanningReviewFindings } from "../src/services/project-workflow-findings.js";
import { parseConstructivePlanReview, requestConstructivePlanReview } from "../src/services/project-workflow-planning.js";

const finding = (overrides = {}) => ({
  criterion: "문제 근거",
  perspective: "administrator",
  target: "## 문제 정의 / 첫 문단",
  severity: "required",
  issue: "표본 범위를 알 수 없다.",
  cause: "관찰 시점과 대상이 없다.",
  impact: "주최기관이 문제 규모를 재검증할 수 없다.",
  evidenceRefs: ["research:iseol#problem-1"],
  requestedChange: "표본과 관찰 시점을 밝혀라.",
  acceptanceCriteria: "대상·기간·표본 수 또는 공개 출처가 본문에 연결된다.",
  ...overrides,
});

test("assigns a stable issue ID from criterion, target, and evidence identity", () => {
  const parsed = parsePlanningReviewFindings({ findings: [finding()], resolvedFindings: [] }, []);
  const paraphrased = parsePlanningReviewFindings({ findings: [finding({ issue: "대상 표본의 범위가 제시되지 않았다." })], resolvedFindings: [] }, []);
  assert.match(parsed.findings[0]!.id, /^PF-[a-f0-9]{16}$/u);
  assert.equal(parsed.findings[0]!.id, paraphrased.findings[0]!.id);
});

test("does not treat an unsupported factual critique as verified evidence", () => {
  const parsed = parsePlanningReviewFindings({ findings: [finding({ evidenceRefs: [] })], resolvedFindings: [] }, []);
  assert.equal(parsed.findings[0]!.status, "needs_evidence");
  assert.equal(parsed.findings[0]!.severity, "required");
});

test("keeps every open prior issue until the reviewer supplies changed-plan evidence", () => {
  const prior = parsePlanningReviewFindings({ findings: [finding()], resolvedFindings: [] }, []).findings;
  assert.throws(() => parsePlanningReviewFindings({ findings: [], resolvedFindings: [] }, prior), /planning_finding_resolution_missing/u);
  const revisedPlan = "## 문제 정의 / 표본 기준 단락\n\n모집 대상과 측정 기간을 명시했다.\n\n## 다른 절\n\n이 문구는 관련 근거가 아니다.";
  assert.throws(() => parsePlanningReviewFindings({ findings: [], resolvedFindings: [{
    findingId: prior[0]!.id,
    changedLocation: "## 문제 정의 / 표본 기준 단락",
    rationale: "수정했다고 설명하지만 본문 인용은 없다.",
    evidenceRefs: ["없는 수정 문구"],
  }] }, prior, revisedPlan));
  assert.throws(() => parsePlanningReviewFindings({ findings: [], resolvedFindings: [{
    findingId: prior[0]!.id,
    changedLocation: "## 문제 정의 / 표본 기준 단락",
    rationale: "다른 절의 문구를 잘못 근거로 인용했다.",
    evidenceRefs: ["이 문구는 관련 근거가 아니다."],
    acceptanceEvidence: [{ criterion: prior[0]!.acceptanceCriteria, excerpt: "이 문구는 관련 근거가 아니다." }],
  }] }, prior, revisedPlan), /planning_finding_resolution_evidence_missing/u);
  const resolved = parsePlanningReviewFindings({ findings: [], resolvedFindings: [{
    findingId: prior[0]!.id,
    changedLocation: "## 문제 정의 / 표본 기준 단락",
    rationale: "수정 본문에 모집 대상과 측정 기간을 명시했다.",
    evidenceRefs: ["모집 대상과 측정 기간을 명시했다."],
    acceptanceEvidence: [{ criterion: prior[0]!.acceptanceCriteria, excerpt: "모집 대상과 측정 기간을 명시했다." }],
  }] }, prior, revisedPlan);
  assert.equal(resolved.findings[0]!.status, "resolved");
  assert.deepEqual(resolved.findings[0]!.resolutionEvidence, ["모집 대상과 측정 기간을 명시했다."]);
});

test("preserves a safe finding validation code for targeted peer review repair", () => {
  const prior = parsePlanningReviewFindings({ findings: [finding()], resolvedFindings: [] }, []).findings;
  const raw = JSON.stringify({ feedback: [], blockingIssues: [], findings: [], resolvedFindings: [] });
  assert.throws(() => parseConstructivePlanReview(raw, prior, "## 문제 정의\n수정된 본문"), (error: unknown) => {
    assert.equal((error as { code?: string }).code, "planning_peer_review_invalid");
    assert.equal((error as { validationCode?: string }).validationCode, "planning_finding_resolution_missing");
    return true;
  });
});

test("repairs a missing finding resolution using only the safe validation code and explicit evidence contract", async () => {
  const prior = parsePlanningReviewFindings({ findings: [finding()], resolvedFindings: [] }, []).findings;
  const id = prior[0]!.id;
  const recovered = JSON.stringify({ requiredRevisions: [], optionalNotes: [], blockingIssues: [],
    findings: [{ ...finding(), findingId: id }], resolvedFindings: [] });
  parsePlanningReviewFindings(JSON.parse(recovered), prior, "## 문제 근거\n수정 전 본문");
  assert.doesNotThrow(() => parseConstructivePlanReview(recovered, prior, "## 문제 근거\n수정 전 본문"));
  const repairPrompts: string[] = [];
  let calls = 0;
  const codex = { request: async (request: { text: string }) => {
    calls += 1;
    if (calls > 1) repairPrompts.push(request.text);
    return { model: { slug: "fixture", display_name: "fixture" },
      text: calls === 1 ? JSON.stringify({ feedback: [], blockingIssues: [], findings: [], resolvedFindings: [] }) : recovered };
  } };
  const request = { purpose: "review", persona: "iseol", requestKey: "fixture-review", text: "fixture review",
    signal: new AbortController().signal } as Parameters<typeof requestConstructivePlanReview>[1];
  const result = await requestConstructivePlanReview(codex, request, prior, "## 문제 근거\n수정 전 본문");
  assert.equal(calls, 2);
  assert.equal(repairPrompts.length, 1);
  assert.ok(repairPrompts[0]!.includes("검증 실패 코드: planning_finding_resolution_missing"));
  assert.ok(repairPrompts[0]!.includes("acceptanceEvidence"));
  assert.equal(result.text.includes("planning_finding_resolution_missing"), false);
  assert.equal(JSON.parse(result.text).findings[0].status, "open");
});

