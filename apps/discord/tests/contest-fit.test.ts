import assert from "node:assert/strict";
import test from "node:test";
import { classifyGuinyoonContest, isGuinyoonContestEligible } from "../src/services/contest-fit.js";
import { mergeContest } from "../src/services/contests.js";

test("excludes game and music competitions even when their pages include software keywords", () => {
  assert.deepEqual(classifyGuinyoonContest({ title: "BAGELJAM AI 게임잼", field: "AI·게임 개발", submissionDetails: "게임 프로토타입 제출" }),
    { kind: "excluded", reasonCode: "excluded_game" });
  assert.deepEqual(classifyGuinyoonContest({ title: "AI 작곡 해커톤", field: "AI·음악", submissionDetails: "음원 파일 제출" }),
    { kind: "excluded", reasonCode: "excluded_music" });
});

test("accepts idea-only planning across non-software fields when no created artifact is required", () => {
  const result = classifyGuinyoonContest({ title: "지역사회 생활문제 아이디어 공모전", field: "복지·지역사회",
    submissionDetails: "아이디어 제안서와 운영 기획서 제출" });
  assert.deepEqual(result, { kind: "planning_only", reasonCode: "idea_plan_without_artifact" });
  assert.equal(isGuinyoonContestEligible(result), true);
});

test("accepts software build hackathons and excludes non-software production contests", () => {
  const software = classifyGuinyoonContest({ title: "청년 AI 해커톤", field: "AI·소프트웨어",
    submissionDetails: "실행 가능한 앱 프로토타입과 소스코드 제출" });
  assert.deepEqual(software, { kind: "software_deliverable", reasonCode: "software_artifact_required" });
  assert.equal(isGuinyoonContestEligible(software), true);
  assert.deepEqual(classifyGuinyoonContest({ title: "친환경 제품 디자인 공모전", field: "산업디자인",
    submissionDetails: "시제품 제작과 실물 제출" }),
  { kind: "excluded", reasonCode: "nonsoftware_artifact_required" });
});

test("holds uncertain or incomplete notices for research instead of guessing their scope", () => {
  assert.deepEqual(classifyGuinyoonContest({ title: "청년 정책 공모전", field: "정책" }),
    { kind: "needs_review", reasonCode: "submission_requirements_unknown" });
  assert.deepEqual(classifyGuinyoonContest({ title: "지역 복지 아이디어 공모전", field: "복지" }),
    { kind: "needs_review", reasonCode: "submission_requirements_unknown" }, "an idea title alone does not prove that no artifact is required");
  assert.equal(isGuinyoonContestEligible({ kind: "needs_review", reasonCode: "submission_requirements_unknown" }), false);
});

test("same-title source merge keeps the richer submission evidence and recomputes scope", () => {
  const base = { title: "생활문제 제안", url: "https://example.org/1", sources: ["위비티"] as const, field: "복지", attachments: [] };
  const merged = mergeContest(base, {
    ...base, url: "https://example.org/2", sources: ["링커리어"], field: "소프트웨어",
    submissionDetails: "웹 서비스 구현과 실행 가능한 소스코드 제출",
  });
  assert.equal(merged.submissionDetails, "웹 서비스 구현과 실행 가능한 소스코드 제출");
  assert.deepEqual(merged.scopeDecision, { kind: "software_deliverable", reasonCode: "software_artifact_required" });
});

test("same-title merge never drops a shorter conflicting game field or requirement", () => {
  const merged = mergeContest({
    title: "청년 융합 공모전", url: "https://example.org/1", sources: ["위비티"], field: "소프트웨어·인공지능",
    submissionDetails: "실행 가능한 인공지능 서비스 프로토타입과 전체 소스코드 제출", attachments: [],
  }, {
    title: "청년 융합 공모전", url: "https://example.org/2", sources: ["링커리어"], field: "게임",
    submissionDetails: "게임 프로토타입 제출", attachments: [],
  });
  assert.match(merged.field, /게임/u);
  assert.match(merged.submissionDetails ?? "", /게임 프로토타입/u);
  assert.deepEqual(merged.scopeDecision, { kind: "excluded", reasonCode: "excluded_game" });
});

test("same-title mixed software and physical-production requirements are held for review", () => {
  const merged = mergeContest({
    title: "융합 서비스 공모전", url: "https://example.org/sw", sources: ["위비티"], field: "소프트웨어",
    submissionDetails: "실행 가능한 웹 앱과 소스코드 제출", attachments: [],
  }, {
    title: "융합 서비스 공모전", url: "https://example.org/design", sources: ["링커리어"], field: "산업디자인",
    submissionDetails: "시제품 제작과 실물 제출", attachments: [],
  });
  assert.deepEqual(merged.scopeDecision, { kind: "needs_review", reasonCode: "conflicting_source_requirements" });
});
