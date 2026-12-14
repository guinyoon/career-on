import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { Contest } from "../src/services/contests.js";
import { collectOpportunityCandidateBatch, listActiveItContests } from "../src/services/contests.js";
import { buildOpportunityCandidateBatch } from "../src/services/opportunity-candidates.js";

test("same contest title retains distinct listing provenance and stable IDs", () => {
  const listing: Contest = {
    title: "고등학생 SW 해커톤", url: "https://www.wevity.com/detail/42#poster",
    sources: ["위비티"], field: "IT", target: "고등학생", period: "12월 12일까지 **D-11**",
    homepage: "https://organizer.example/notice/42", attachments: [],
  };
  const other: Contest = {
    ...listing, url: "https://linkareer.com/activity/42", sources: ["링커리어"],
    period: "12월 10일까지",
  };
  const first = buildOpportunityCandidateBatch([listing, other, listing], new Date("2026-12-01T00:00:00Z"));
  const retry = buildOpportunityCandidateBatch([other, listing], new Date("2026-12-02T00:00:00Z"));

  assert.equal(first.schemaVersion, 1);
  assert.equal(first.candidates.length, 2);
  assert.deepEqual(first.candidates.map(({ listingId }) => listingId), retry.candidates.map(({ listingId }) => listingId));
  assert.deepEqual(new Set(first.candidates.map(({ reportedPeriod }) => reportedPeriod)), new Set(["12월 12일까지", "12월 10일까지"]));
  assert.ok(first.candidates.every(({ verification }) => verification === "unverified"));
  assert.ok(first.candidates.some(({ listingUrl }) => listingUrl === "https://www.wevity.com/detail/42"));
});

test("export drops unsafe links and refuses a merged row without original provenance", () => {
  const listing: Contest = {
    title: "SW 해커톤", url: "https://linkareer.com/activity/42", sources: ["링커리어"], field: "IT",
    homepage: "https://account:secret@organizer.example/notice",
    attachments: [{ name: "script", url: "javascript:alert(1)" }, { name: "안내 PDF", url: "https://organizer.example/guide.pdf" }],
  };
  const batch = buildOpportunityCandidateBatch([
    listing, { ...listing, url: "http://linkareer.com/activity/43" },
    { ...listing, sources: ["위비티", "링커리어"] },
  ], new Date("2026-12-01T00:00:00Z"));
  assert.equal(batch.candidates.length, 1);
  assert.equal(batch.candidates[0]?.organizerUrlHint, null);
  assert.deepEqual(batch.candidates[0]?.attachments, [{ name: "안내 PDF", url: "https://organizer.example/guide.pdf" }]);
});

test("existing collector exports raw rows and reports a failed source", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "www.thinkcontest.com") return new Response("", { status: 503 });
    if (url.hostname !== "www.wevity.com") return new Response("<html></html>");
    if (url.searchParams.has("ix")) return new Response("<h1>합성 SW 해커톤</h1>");
    if (url.searchParams.get("gp") === "1") return new Response('<a href="/?ix=42">합성 SW 해커톤</a>');
    return new Response("<html></html>");
  });

  const batch = await collectOpportunityCandidateBatch();
  assert.deepEqual(batch.failedSources, ["씽굿"]);
  assert.equal(batch.candidates.length, 1);
  assert.equal(batch.candidates[0]?.listingUrl, "https://www.wevity.com/?ix=42");
  assert.equal(batch.candidates[0]?.verification, "unverified");
  assert.equal((await listActiveItContests())[0]?.title, "합성 SW 해커톤");
});

test("candidate collection retains partial results and listings awaiting classification", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "linkareer.com" && url.pathname === "/activity/10") {
      return new Response("<h1>청소년 메이커 행사</h1>");
    }
    if (url.hostname === "linkareer.com" && url.searchParams.get("page") === "1") {
      return new Response('<a href="/activity/10">청소년 메이커 행사</a>');
    }
    if (url.hostname !== "www.wevity.com") return new Response("<html></html>");
    if (url.searchParams.has("ix") || url.searchParams.get("gp") === "2") {
      return new Response("", { status: 503 });
    }
    return new Response('<a href="/?ix=42">접수 상태 미확인 공고</a>');
  });

  const batch = await collectOpportunityCandidateBatch();
  assert.deepEqual(batch.failedSources, []);
  assert.deepEqual(batch.partialSources, [{ source: "위비티", listComplete: false, detailFailures: 1 }]);
  assert.equal(batch.candidates.find((x) => x.source === "위비티")?.detailStatus, "unavailable");
  assert.equal(batch.candidates.find((x) => x.source === "링커리어")?.topic, "needs_review");
  const retained = await listActiveItContests();
  assert.equal(retained[0]?.title, "접수 상태 미확인 공고");
  assert.deepEqual(retained[0]?.scopeDecision, { kind: "needs_review", reasonCode: "submission_requirements_unknown" });
});

test("GPT leads join only matching notice hints and preserve official deep links", () => {
  const listing: Contest = {
    title: "청소년 SW 해커톤", url: "https://linkareer.com/activity/99", sources: ["링커리어"], field: "IT",
    homepage: "https://organizer.example/app/#/notice/42",
    attachments: [{ name: "안내", url: "https://organizer.example/guide.pdf#page=7" }],
  };
  const batch = buildOpportunityCandidateBatch([listing], new Date("2026-12-01T00:00:00Z"), [
    { title: listing.title, sourceUrl: listing.homepage!, organizerUrlHint: listing.homepage },
    { title: "목록에 없던 장학금", sourceUrl: "https://foundation.example/notice/7" },
  ]);

  assert.equal(batch.candidates.length, 3);
  assert.equal(batch.possibleDuplicates.length, 1);
  assert.equal(batch.possibleDuplicates[0]?.listingIds.length, 2);
  const collected = batch.candidates.find((x) => x.source === "링커리어");
  assert.equal(collected?.organizerUrlHint, listing.homepage);
  assert.equal(collected?.attachments[0]?.url, "https://organizer.example/guide.pdf#page=7");
  assert.ok(batch.candidates.some((x) => x.title === "목록에 없던 장학금" && x.verification === "unverified"));
});

test("same title and organizer homepage do not merge distinct notices", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const batch = buildOpportunityCandidateBatch([], now, [
    { title: "SW 해커톤", sourceUrl: "https://organizer.example/notice/1", organizerUrlHint: "https://organizer.example/" },
    { title: "SW 해커톤", sourceUrl: "https://organizer.example/notice/2", organizerUrlHint: "https://organizer.example/" },
  ]);
  assert.equal(batch.candidates.length, 2);
  assert.deepEqual(batch.possibleDuplicates, []);
});

test("research-only CLI exports JSON without collector credentials", () => {
  const response = spawnSync(process.execPath, ["--import", "tsx", "src/export-opportunities.ts", "--research-only"], {
    input: JSON.stringify([{ title: "학교 추천 장학금", sourceUrl: "https://foundation.example/notice/7" }]),
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(response.status, 0, response.stderr);
  const batch = JSON.parse(response.stdout);
  assert.equal(batch.collectionRan, false);
  assert.equal(batch.candidates[0].title, "학교 추천 장학금");
  assert.equal(batch.candidates[0].detailStatus, "not_fetched");
});
