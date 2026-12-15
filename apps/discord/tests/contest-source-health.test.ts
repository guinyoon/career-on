// P1-E: collector side of per-source collection status. Synthetic fetch stubs only, no network, no tokens.
import assert from "node:assert/strict";
import test from "node:test";
import { collectOpportunityCandidateBatch } from "../src/services/contests.js";
import { toCandidateContractBatches } from "../src/services/opportunity-candidates.js";

const PORTAL_PRODUCERS = [
  "iseol.collector.wevity", "iseol.collector.thinkcontest", "iseol.collector.contestkorea", "iseol.collector.allcon",
  "iseol.collector.linkareer", "iseol.collector.detizen", "iseol.collector.spectory",
];

test("a 503 on a detail page keeps the already-found candidate and marks only that source partial", async (t) => {
  t.mock.method(console, "warn", () => {});
  const listRequests: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.searchParams.has("gp") || url.searchParams.has("page")) listRequests.push(url);
    if (url.hostname !== "www.wevity.com") return new Response("<html></html>");
    if (url.searchParams.get("ix") === "41") return new Response("<h1>합성 SW 공모전 A</h1>");
    if (url.searchParams.get("ix") === "42") return new Response("", { status: 503 });
    if (url.searchParams.get("gp") === "1") {
      return new Response('<a href="/?ix=41">합성 SW 공모전 A</a><a href="/?ix=42">합성 SW 공모전 B</a>');
    }
    return new Response("<html></html>"); // page 2 has no listings: the list itself is complete
  });

  const run = await collectOpportunityCandidateBatch();
  const listUrl = (host: string) => listRequests.find((url) => url.hostname === host);
  assert.equal(listUrl("www.wevity.com")?.searchParams.has("cidx"), false, "Wevity reads all categories");
  assert.equal(listUrl("www.spectory.net")?.searchParams.has("cat"), false, "Spectory reads all categories");
  assert.equal(listUrl("www.contestkorea.com")?.searchParams.has("Txt_bcode"), false, "Contest Korea reads all categories");
  assert.deepEqual(run.failedSources, []);
  assert.deepEqual(run.partialSources, [{ source: "위비티", listComplete: true, detailFailures: 1 }]);
  const wevity = run.candidates.filter((c) => c.source === "위비티");
  assert.equal(wevity.length, 2, "the candidate whose detail page failed must not be dropped");
  assert.equal(wevity.find((c) => c.listingUrl.endsWith("ix=42"))?.detailStatus, "unavailable");
  assert.equal(wevity.find((c) => c.listingUrl.endsWith("ix=41"))?.detailStatus, "available");

  const stats = new Map(run.sourceStats.map((s) => [s.producer, s]));
  assert.deepEqual([...stats.keys()].sort(), [...PORTAL_PRODUCERS].sort(), "every portal source reports metrics");
  assert.deepEqual(stats.get("iseol.collector.wevity"), {
    source: "위비티", producer: "iseol.collector.wevity", sourceHealth: "partial",
    pagesFetched: 2, listingsFound: 2, detailFailures: 1,
  });
  assert.equal(stats.get("iseol.collector.linkareer")?.sourceHealth, "complete");
  assert.equal(stats.get("iseol.collector.linkareer")?.pagesFetched, 1);

  // The v1 contract batch for that source carries both candidates with health "partial".
  const { batches } = toCandidateContractBatches({ ...run, collectionRan: true });
  const batch = batches.find((b) => b.producer === "iseol.collector.wevity");
  assert.equal(batch?.sourceHealth, "partial");
  assert.equal(batch?.candidates.length, 2);
});

test("a 503 on the first list page fails only that source, with zero pages fetched", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "www.thinkcontest.com") return new Response("", { status: 503 });
    return new Response("<html></html>");
  });

  const run = await collectOpportunityCandidateBatch();
  assert.deepEqual(run.failedSources, ["씽굿"]);
  const failed = run.sourceStats.find((s) => s.producer === "iseol.collector.thinkcontest");
  assert.deepEqual(failed, {
    source: "씽굿", producer: "iseol.collector.thinkcontest", sourceHealth: "failed",
    pagesFetched: 0, listingsFound: 0, detailFailures: 0,
  });
  assert.equal(run.sourceStats.filter((s) => s.sourceHealth === "complete").length, 6);
  const { batches } = toCandidateContractBatches({ ...run, collectionRan: true });
  assert.equal(batches.find((b) => b.producer === "iseol.collector.thinkcontest")?.sourceHealth, "failed");
});

test("unrelated navigation and related-contest keywords do not change the parsed notice scope", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname !== "www.wevity.com") return new Response("<html></html>");
    if (url.searchParams.has("ix")) {
      if (url.searchParams.get("ix") === "44") return new Response(null, { status: 302, headers: { location: "https://outside.example/notice" } });
      if (url.pathname === "/") return new Response(null, { status: 302, headers: { location: "/notice/?ix=43" } });
      return new Response("<nav>게임 공모전 · 음악 경연</nav><h1>지역 복지 아이디어 공모전</h1><div>분야</div><div>복지</div><div>제출물</div><div>아이디어 제안서 제출</div>");
    }
    if (url.searchParams.get("gp") === "1") return new Response('<a href="/?ix=43">지역 복지 아이디어 공모전</a><a href="/?ix=44">외부로 이동하는 공고</a>');
    return new Response("<html></html>");
  });

  const run = await collectOpportunityCandidateBatch();
  const candidate = run.candidates.find((item) => item.title === "지역 복지 아이디어 공모전");
  assert.equal(candidate?.detailStatus, "available", "same-origin canonical redirect is followed");
  assert.deepEqual(candidate?.scopeDecision, { kind: "planning_only", reasonCode: "idea_plan_without_artifact" });
  assert.equal(run.candidates.find((item) => item.title === "외부로 이동하는 공고")?.detailStatus, "unavailable",
    "cross-origin redirects are blocked and stay unclassified");
});

test("a 503 on a later list page keeps earlier candidates and marks the list incomplete", async (t) => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => { warnings.push(args.join(" ")); });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname !== "linkareer.com") return new Response("<html></html>");
    if (url.pathname === "/activity/7") return new Response("<h1>합성 해커톤</h1>");
    if (url.searchParams.get("page") === "1") return new Response('<a href="/activity/7">합성 해커톤</a>');
    return new Response("", { status: 503 });
  });

  const run = await collectOpportunityCandidateBatch();
  assert.deepEqual(run.partialSources, [{ source: "링커리어", listComplete: false, detailFailures: 0 }]);
  assert.equal(run.candidates.filter((c) => c.source === "링커리어").length, 1);
  const stat = run.sourceStats.find((s) => s.producer === "iseol.collector.linkareer");
  assert.equal(stat?.sourceHealth, "partial");
  assert.equal(stat?.pagesFetched, 1);
  assert.equal(stat?.listingsFound, 1);
  assert.deepEqual(warnings, ["Contest list pagination incomplete · source=링커리어 · page=2 · error=HTTP_503"]);
});

test("detail error diagnostics retain only a safe HTTP status code", async (t) => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => { warnings.push(args.join(" ")); });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname !== "www.wevity.com") return new Response("<html></html>");
    if (url.searchParams.has("ix")) return new Response("private response body", { status: 429 });
    if (url.searchParams.get("gp") === "1") return new Response('<a href="/?ix=41">합성 SW 공모전</a>');
    return new Response("<html></html>");
  });

  const run = await collectOpportunityCandidateBatch();
  assert.equal(run.partialSources.find((item) => item.source === "위비티")?.detailFailures, 1);
  assert.equal(warnings.find((line) => line.includes("Contest detail lookup failed · source=위비티")),
    "Contest detail lookup failed · source=위비티 · count=1 · types=HTTP_429:1");
  assert.equal(warnings.some((line) => line.includes("private response body")), false);
  assert.equal(warnings.some((line) => line.includes("ix=41")), false);
});

test("opens a per-source detail circuit after server throttling and preserves unverified listings", async (t) => {
  const warnings: string[] = [];
  let detailRequests = 0;
  t.mock.method(console, "warn", (...args: unknown[]) => { warnings.push(args.join(" ")); });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname !== "linkareer.com") return new Response("<html></html>");
    if (url.pathname.startsWith("/activity/")) {
      detailRequests += 1;
      return new Response("rate limited", { status: 429 });
    }
    if (url.searchParams.get("page") === "1") {
      const links = Array.from({ length: 20 }, (_, index) => `<a href="/activity/${index + 1}">합성 SW 해커톤 ${index + 1}</a>`).join("");
      return new Response(links);
    }
    return new Response("<html></html>");
  });

  const run = await collectOpportunityCandidateBatch();
  const listings = run.candidates.filter((candidate) => candidate.source === "링커리어");
  assert.equal(listings.length, 20);
  assert.ok(listings.every((candidate) => candidate.detailStatus === "unavailable"));
  assert.equal(detailRequests, 6, "the six in-flight requests are allowed; remaining detail requests stop after the first 429");
  assert.deepEqual(run.partialSources.find((item) => item.source === "링커리어"), {
    source: "링커리어", listComplete: true, detailFailures: 6,
  });
  assert.ok(warnings.includes("Contest detail lookup failed · source=링커리어 · count=6 · types=HTTP_429:6"));
  assert.ok(warnings.includes("Contest detail circuit open · source=링커리어 · skipped=14 · reason=HTTP_429"));
  assert.equal(warnings.some((line) => line.includes("rate limited") || line.includes("/activity/")), false);
});
