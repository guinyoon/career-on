import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { Contest } from "../src/services/contests.js";
import {
  describeContestSyncOutcome,
  loadContestFeedListings,
  resolveContestFeedSource,
} from "../src/services/contest-feed.js";
import {
  buildOpportunityCandidateBatch,
  contractWebUrl,
  ledgerFeedListings,
  parseCandidateLedgerExport,
  toCandidateContractBatches,
  type CollectorExport,
} from "../src/services/opportunity-candidates.js";

// The backend is reached only through its CLI (process boundary), never by import.
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const intakeCli = join(repoRoot, "src", "intake", "cli.mjs");
const observedAt = new Date("2026-12-02T00:00:00Z");

const listing = (title: string, url: string, source: Contest["sources"][number] = "위비티"): Contest => ({
  title, url, sources: [source], field: "IT", attachments: [],
  homepage: "https://organizer.example/notice/42",
});

function collectorExport(listings: Contest[], extra: Partial<CollectorExport> = {}): CollectorExport {
  return { ...buildOpportunityCandidateBatch(listings, observedAt), collectionRan: true, failedSources: [], partialSources: [], ...extra };
}

function runCli(args: string[], input: string, cwd: string) {
  const result = spawnSync(process.execPath, [intakeCli, ...args], { input, cwd, encoding: "utf8", windowsHide: true });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

test("collector output becomes one contract batch per source with that source's health", () => {
  const exported = collectorExport([
    listing("고등학생 SW 해커톤", "https://www.wevity.com/?c=find&ix=1"),
    listing("고등학생 SW 해커톤", "https://www.wevity.com/?c=find&ix=2"),
    listing("링커리어 AI 공모전", "https://linkareer.com/activity/7", "링커리어"),
  ], { failedSources: ["씽굿"], partialSources: [{ source: "링커리어", listComplete: true, detailFailures: 1 }] });
  const { batches, dropped } = toCandidateContractBatches(exported);
  assert.deepEqual(dropped, { listings: 0, attachments: 0 });
  const health = Object.fromEntries(batches.map((b) => [b.producer, b.sourceHealth]));
  assert.deepEqual(health, {
    "iseol.collector.wevity": "complete",
    "iseol.collector.thinkcontest": "failed",
    "iseol.collector.contestkorea": "complete",
    "iseol.collector.allcon": "complete",
    "iseol.collector.linkareer": "partial",
    "iseol.collector.detizen": "complete",
    "iseol.collector.spectory": "complete",
  });
  // Same title, two postings: two candidates, nothing merged.
  const wevity = batches.find((b) => b.producer === "iseol.collector.wevity");
  assert.equal(wevity?.candidates.length, 2);
  assert.equal(new Set(wevity?.candidates.map((c) => c.listingId)).size, 2);
  assert.equal(batches.find((b) => b.sourceHealth === "failed")?.candidates.length, 0);
  assert.ok(batches.every((b) => b.schemaVersion === 1 && /^[A-Za-z0-9_-]{8,80}$/.test(b.batchId)));
});

test("batch IDs are deterministic per collection run and change with a new run", () => {
  const exported = collectorExport([listing("A", "https://www.wevity.com/?ix=1")]);
  const first = toCandidateContractBatches(exported).batches;
  const resend = toCandidateContractBatches(structuredClone(exported)).batches;
  assert.deepEqual(resend, first);
  const nextRun = toCandidateContractBatches({ ...exported, observedAt: "2026-12-02T01:00:00.000Z" }).batches;
  assert.notDeepEqual(nextRun.map((b) => b.batchId), first.map((b) => b.batchId));
});

test("a not-run collection, oversized sources and unsafe links never look like a clean empty run", () => {
  const notRun = toCandidateContractBatches({ ...collectorExport([]), collectionRan: false }).batches;
  assert.equal(notRun.length, 7);
  assert.ok(notRun.every((b) => b.sourceHealth === "not_run" && b.candidates.length === 0));

  const many = Array.from({ length: 205 }, (_, i) => listing("공모전 " + i, `https://www.wevity.com/?ix=${i}`));
  const chunks = toCandidateContractBatches(collectorExport(many)).batches.filter((b) => b.producer === "iseol.collector.wevity");
  assert.deepEqual(chunks.map((b) => b.candidates.length), [200, 5]);
  assert.equal(new Set(chunks.map((b) => b.batchId)).size, 2);

  const exported = collectorExport([listing("A", "https://www.wevity.com/?ix=1")]);
  exported.candidates[0]!.listingUrl = "https://bad host.example/x";
  const lossy = toCandidateContractBatches(exported);
  assert.equal(lossy.dropped.listings, 1);
  assert.equal(lossy.batches.find((b) => b.producer === "iseol.collector.wevity")?.sourceHealth, "partial");
});

test("links are normalized to the strict contract URI form or rejected", () => {
  assert.equal(contractWebUrl("https://portal.example/a|b?q=[1]^2"), "https://portal.example/a%7Cb?q=%5B1%5D%5E2");
  assert.equal(contractWebUrl("https://portal.example/한글?x=%zz"), "https://portal.example/%ED%95%9C%EA%B8%80?x=%25zz");
  assert.equal(contractWebUrl("http://portal.example/a"), null);
  assert.equal(contractWebUrl("https://user:pw@portal.example/a"), null);
  assert.equal(contractWebUrl(null), null);
});

test("converted batches pass the backend contract validator (CLI validate)", () => {
  const exported = collectorExport([
    listing("A", "https://www.wevity.com/?c=find&ix=1|2"),
    { ...listing("B", "https://linkareer.com/activity/9", "링커리어"), attachments: [{ name: " ", url: "https://linkareer.com/f/요강.pdf" }] },
  ], { failedSources: ["대티즌"] });
  const { batches } = toCandidateContractBatches(exported);
  const result = runCli(["validate"], JSON.stringify(batches), repoRoot);
  assert.equal(result.status, 0, result.out + result.err);
  assert.ok(JSON.parse(result.out).results.every((r: { status: string }) => r.status === "valid"));
});

test("collector → backend ledger → feed round trip keeps source status and distinct postings", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iseol-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const init = spawnSync(process.execPath, [join(repoRoot, "src", "init.mjs")], { cwd: dir, encoding: "utf8", windowsHide: true });
  assert.equal(init.status, 0, init.stderr);

  const exported = collectorExport([
    listing("고등학생 SW 해커톤", "https://www.wevity.com/?ix=1"),
    listing("고등학생 SW 해커톤", "https://www.wevity.com/?ix=2"),
  ], { failedSources: ["올콘"] });
  const { batches } = toCandidateContractBatches(exported);
  const recorded = runCli(["record"], JSON.stringify(batches), dir);
  assert.equal(recorded.status, 0, recorded.out + recorded.err);
  const resent = runCli(["record"], JSON.stringify(batches), dir);
  assert.equal(resent.status, 0);
  assert.ok(JSON.parse(resent.out).results.every((r: { status: string }) => r.status === "replayed"));

  const changed = structuredClone(batches);
  changed[0]!.candidates[0]!.title = "제목 변경";
  assert.equal(runCli(["record"], JSON.stringify(changed.slice(0, 1)), dir).status, 3);

  const out = join(dir, "ledger-export.json");
  assert.equal(runCli(["export", "--out", out], "", dir).status, 0);
  const view = parseCandidateLedgerExport(JSON.parse(readFileSync(out, "utf8")));
  assert.equal(view.allSourcesComplete, false);
  assert.deepEqual(view.incompleteSources, ["iseol.collector.allcon"]);
  const feed = ledgerFeedListings(view, new Date(Date.parse(view.generatedAt) + 60_000), 3_600_000);
  assert.equal(feed.contests.length, 2);
  assert.deepEqual(feed.contests.map((c) => c.title), ["고등학생 SW 해커톤", "고등학생 SW 해커톤"]);
  assert.equal(feed.canReportNoNewPostings, false);
});

const ledgerExport = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1, kind: "candidate-ledger-export", generatedAt: "2026-12-02T00:00:00.000Z",
  allSourcesComplete: true, incompleteSources: [],
  sources: [{ producer: "iseol.collector.wevity", sourceHealth: "complete", latestObservedAt: "2026-12-02T00:00:00.000Z", lastCompleteAt: "2026-12-02T00:00:00.000Z", inLatestRun: true }],
  candidates: [
    { producer: "iseol.collector.wevity", listingId: "iseol:a", title: "A", sourceUrl: "https://www.wevity.com/?ix=1", organizerUrlHint: null, attachments: [], evidenceRefs: [], firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-02T00:00:00.000Z", seenInLatestRun: true },
    { producer: "iseol.collector.wevity", listingId: "iseol:old", title: "Old", sourceUrl: "https://www.wevity.com/?ix=0", organizerUrlHint: null, attachments: [], evidenceRefs: [], firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-01T00:00:00.000Z", seenInLatestRun: false },
    { producer: "iseol.collector.gpt-research", listingId: "iseol:lead", title: "Lead", sourceUrl: "https://lead.example/", organizerUrlHint: null, attachments: [], evidenceRefs: [], firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-01T00:00:00.000Z", seenInLatestRun: true },
  ],
  ...overrides,
});

test("ledger export parsing fails closed on malformed or contradictory files", () => {
  assert.throws(() => parseCandidateLedgerExport({}), /형식 오류/);
  assert.throws(() => parseCandidateLedgerExport(ledgerExport({ candidates: [{ title: "x" }] })), /candidates\[0\]/);
  const contradictory = ledgerExport({
    sources: [{ producer: "iseol.collector.wevity", sourceHealth: "failed", latestObservedAt: "2026-12-02T00:00:00.000Z", lastCompleteAt: null, inLatestRun: true }],
  });
  assert.throws(() => parseCandidateLedgerExport(contradictory), /allSourcesComplete/);
  assert.throws(() => parseCandidateLedgerExport(ledgerExport({ allSourcesComplete: true, sources: [], candidates: [] })), /allSourcesComplete/);
});

test("feed reads current portal listings only and refuses a stale export", () => {
  const parsed = parseCandidateLedgerExport(ledgerExport());
  const feed = ledgerFeedListings(parsed, new Date("2026-12-02T01:00:00Z"), 3 * 3_600_000);
  assert.deepEqual(feed.contests.map((c) => c.title), ["A"]);
  assert.equal(feed.canReportNoNewPostings, true);
  assert.throws(() => ledgerFeedListings(parsed, new Date("2026-12-02T04:00:01Z"), 3 * 3_600_000), /오래되었습니다/);

  // With an incomplete latest run, listings not re-seen are kept rather than treated as closed.
  const partial = parseCandidateLedgerExport(ledgerExport({
    allSourcesComplete: false, incompleteSources: ["iseol.collector.wevity"],
    sources: [{ producer: "iseol.collector.wevity", sourceHealth: "partial", latestObservedAt: "2026-12-02T00:00:00.000Z", lastCompleteAt: null, inLatestRun: true }],
  }));
  const partialFeed = ledgerFeedListings(partial, new Date("2026-12-02T01:00:00Z"), 3 * 3_600_000);
  assert.deepEqual(partialFeed.contests.map((c) => c.title), ["A", "Old"]);
  assert.equal(partialFeed.canReportNoNewPostings, false);
});

test("feed source switch defaults to the current collector and validates ledger settings", () => {
  assert.deepEqual(resolveContestFeedSource({}), { mode: "collector" });
  assert.deepEqual(resolveContestFeedSource({ CONTEST_FEED_SOURCE: " collector " }), { mode: "collector" });
  assert.throws(() => resolveContestFeedSource({ CONTEST_FEED_SOURCE: "ledgr" }), /collector 또는 ledger/);
  assert.throws(() => resolveContestFeedSource({ CONTEST_FEED_SOURCE: "ledger" }), /CONTEST_LEDGER_EXPORT_PATH/);
  assert.throws(() => resolveContestFeedSource({ CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_EXPORT_PATH: "x.json", CONTEST_LEDGER_MAX_AGE_MINUTES: "0" }), /올바르지 않습니다/);
  const ledger = resolveContestFeedSource({ CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_EXPORT_PATH: "x.json", CONTEST_LEDGER_MAX_AGE_MINUTES: "30" });
  assert.equal(ledger.mode === "ledger" && ledger.maxAgeMs, 1_800_000);
});

test("collector mode keeps the title key; ledger mode keys by listing and fails loudly", async () => {
  const collected = [listing("SW 해커톤", "https://www.wevity.com/?ix=1")];
  const collector = await loadContestFeedListings({}, { collect: async () => collected });
  assert.equal(collector.source, "collector");
  assert.equal(collector.contests, collected);
  assert.deepEqual(collector.keysOf(collected[0]!), ["sw해커톤"]);

  const env = { CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_EXPORT_PATH: "ledger.json" };
  const now = () => new Date("2026-12-02T01:00:00Z");
  const ledger = await loadContestFeedListings(env, { readText: async () => JSON.stringify(ledgerExport()), now });
  assert.equal(ledger.source, "ledger");
  const keys = ledger.keysOf(ledger.contests[0]!);
  assert.equal(keys[0], 'ledger:["위비티","https://www.wevity.com/?ix=1"]');
  assert.equal(keys[1], "a", "legacy title key only guards against reposting");

  await assert.rejects(loadContestFeedListings(env, { readText: async () => { throw new Error("ENOENT"); }, now }), /ENOENT/);
  await assert.rejects(loadContestFeedListings(env, { readText: async () => "{not json", now }), /읽을 수 없습니다/);
});

test("an incomplete run is reported as such and never as 'no new postings'", () => {
  const incomplete = { source: "ledger" as const, incompleteSources: ["iseol.collector.allcon"], canReportNoNewPostings: false };
  assert.equal(describeContestSyncOutcome(0, incomplete), "일부 출처를 확인하지 못했어요 (iseol.collector.allcon)");
  assert.match(describeContestSyncOutcome(2, incomplete) ?? "", /^새 IT 공모전 게시 완료: 2개 · 일부 출처를/);
  assert.equal(describeContestSyncOutcome(0, { source: "ledger", incompleteSources: [], canReportNoNewPostings: true }), "모든 출처 확인 완료 · 새 공모전 없음");
  // Collector mode is unchanged: success logs the count, nothing is claimed when nothing was added.
  const collector = { source: "collector" as const, incompleteSources: [], canReportNoNewPostings: false };
  assert.equal(describeContestSyncOutcome(3, collector), "새 IT 공모전 게시 완료: 3개");
  assert.equal(describeContestSyncOutcome(0, collector), null);
});
