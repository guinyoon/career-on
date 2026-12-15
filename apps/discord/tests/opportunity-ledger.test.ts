import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { Contest } from "../src/services/contests.js";
import { promoteResearchedContest } from "../src/services/contest-research-promotion.js";
import type { OfficialContestResearchResult } from "../src/services/official-contest-research-result.js";
import { contestAudienceFeedKeys } from "../src/services/contest-audience-feed.js";
import { gmailContestIntakeStatus } from "../src/services/gmail-contest-intake.js";
import {
  DEFAULT_CONTEST_LEDGER_API_URL,
  describeContestSyncOutcome,
  contestPublicationHoldReason,
  configureContestResearchFeedGate,
  isContestAutoCollectorEnabled,
  loadContestFeedListings,
  resolveContestFeedSource,
  type LedgerFetch,
} from "../src/services/contest-feed.js";
import { contestActionHoldReason, hasKnownContestDeadline, isContestDeadlinePassed, isContestDeadlineTooClose } from "../src/services/contest-time.js";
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

test("portal contest polling is on by default and can be explicitly disabled", () => {
  assert.equal(isContestAutoCollectorEnabled({}), true);
  assert.equal(isContestAutoCollectorEnabled({ CONTEST_AUTO_COLLECTOR_ENABLED: "true" }), true);
  for (const value of ["false", "0", "off"]) {
    assert.equal(isContestAutoCollectorEnabled({ CONTEST_AUTO_COLLECTOR_ENABLED: value }), false);
  }
});

test("contest intake status exposes missing setup without revealing credential values", () => {
  assert.match(gmailContestIntakeStatus({}), /꺼짐/u);
  assert.match(gmailContestIntakeStatus({ CONTEST_GMAIL_INTAKE_ENABLED: "true" }), /OAuth client ID/u);
  const ready = gmailContestIntakeStatus({
    CONTEST_GMAIL_INTAKE_ENABLED: "true",
    CONTEST_GMAIL_CLIENT_ID: "private-client-id",
    CONTEST_GMAIL_CLIENT_SECRET: "private-secret",
    CONTEST_GMAIL_ALLOWED_SENDERS: "curated@example.org",
  });
  assert.match(ready, /활성 설정됨/u);
  assert.doesNotMatch(ready, /private/u);
});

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
    { ...listing("고등학생 SW 해커톤", "https://www.wevity.com/?c=find&ix=1"), period: "2026.12.01 ~ 2026.12.20 18:00", status: "접수중" },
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
  assert.equal(wevity?.candidates.find((candidate) => candidate.reportedStatus)?.reportedStatus, "접수중");
  assert.equal(wevity?.candidates.find((candidate) => candidate.reportedStatus)?.reportedPeriod, "2026.12.01 ~ 2026.12.20 18:00");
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
    { producer: "iseol.collector.wevity", listingId: "iseol:a", title: "A 아이디어 공모전", sourceUrl: "https://www.wevity.com/?ix=1", organizerUrlHint: null, field: "복지", submissionDetails: "아이디어 제안서", reportedPeriod: "2026-12-20 18:00", reportedStatus: "접수중", scopeDecision: { kind: "planning_only", reasonCode: "idea_plan_without_artifact" }, attachments: [], evidenceRefs: [], firstSeenAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-02T00:00:00.000Z", seenInLatestRun: true },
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
  const mismatchedScope = ledgerExport({ candidates: [{
    producer: "iseol.collector.wevity", listingId: "iseol:a", title: "A", sourceUrl: "https://www.wevity.com/?ix=1",
    organizerUrlHint: null, attachments: [], evidenceRefs: [], firstSeenAt: "2026-12-01T00:00:00.000Z",
    lastSeenAt: "2026-12-02T00:00:00.000Z", seenInLatestRun: true,
    scopeDecision: { kind: "planning_only", reasonCode: "excluded_game" },
  }] });
  assert.throws(() => parseCandidateLedgerExport(mismatchedScope), /candidates\[0\]/);
});

test("feed reads current portal listings only and refuses a stale export", () => {
  const parsed = parseCandidateLedgerExport(ledgerExport());
  const feed = ledgerFeedListings(parsed, new Date("2026-12-02T01:00:00Z"), 3 * 3_600_000);
  assert.deepEqual(feed.contests.map((c) => c.title), ["A 아이디어 공모전"]);
  assert.equal(feed.canReportNoNewPostings, true);
  assert.throws(() => ledgerFeedListings(parsed, new Date("2026-12-02T04:00:01Z"), 3 * 3_600_000), /오래되었습니다/);

  // With an incomplete latest run, listings not re-seen are kept rather than treated as closed.
  const partial = parseCandidateLedgerExport(ledgerExport({
    allSourcesComplete: false, incompleteSources: ["iseol.collector.wevity"],
    sources: [{ producer: "iseol.collector.wevity", sourceHealth: "partial", latestObservedAt: "2026-12-02T00:00:00.000Z", lastCompleteAt: null, inLatestRun: true }],
  }));
  const partialFeed = ledgerFeedListings(partial, new Date("2026-12-02T01:00:00Z"), 3 * 3_600_000);
  assert.deepEqual(partialFeed.contests.map((c) => c.title), ["A 아이디어 공모전", "Old"]);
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
  const collected = [{ ...listing("SW 해커톤", "https://www.wevity.com/?ix=1"), submissionDetails: "실행 앱과 소스코드 제출", deadlineDate: "2026-12-20" }];
  const collector = await loadContestFeedListings({}, { collect: async () => collected });
  assert.equal(collector.source, "collector");
  assert.deepEqual(collector.contests, [], "raw collector leads are never public without a research resolver");
  assert.equal(collector.heldForResearchCount, 1);

  const partialCollector = await loadContestFeedListings({}, { collect: async () => ({ contests: collected, incompleteSources: ["링커리어"] }) });
  assert.deepEqual(partialCollector.incompleteSources, ["링커리어"], "manual sync can report partial live source health");

  const env = { CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_EXPORT_PATH: "ledger.json" };
  const now = () => new Date("2026-12-02T01:00:00Z");
  const ledger = await loadContestFeedListings(env, { readText: async () => JSON.stringify(ledgerExport()), now });
  assert.equal(ledger.source, "ledger");
  assert.deepEqual(ledger.contests, [], "ledger candidates also require structured official research");
  assert.equal(ledger.heldForResearchCount, 1);
  assert.equal(ledger.unknownDeadlineCount, 0);

  await assert.rejects(loadContestFeedListings(env, { readText: async () => { throw new Error("ENOENT"); }, now }), /ENOENT/);
  await assert.rejects(loadContestFeedListings(env, { readText: async () => "{not json", now }), /읽을 수 없습니다/);
});

test("known expired notices are withheld from both collector and ledger feeds with Seoul deadline semantics", async () => {
  const now = () => new Date("2026-12-15T09:00:00.001Z");
  const collected = [
    { ...listing("마감된 SW 아이디어 공모전", "https://example.org/expired"), field: "소프트웨어", submissionDetails: "아이디어 제안서", deadlineDate: "2026-12-14" },
    { ...listing("오늘 마감 SW 해커톤", "https://example.org/today"), field: "소프트웨어", submissionDetails: "실행 앱과 코드", deadlineDate: "2026-12-15" },
    { ...listing("여유 있는 SW 해커톤", "https://example.org/future"), field: "소프트웨어", submissionDetails: "실행 앱과 코드", deadlineDate: "2026-12-17" },
    { ...listing("마감일 미확인 SW 공모전", "https://example.org/unknown-deadline"), field: "소프트웨어", submissionDetails: "실행 앱과 코드" },
  ];
  const collector = await loadContestFeedListings({}, { collect: async () => collected, now, resolveResearchedCandidate: (contest) => contest });
  assert.deepEqual(collector.contests.map(({ title }) => title), ["여유 있는 SW 해커톤"]);
  assert.equal(collector.expiredCount, 1);
  assert.equal(collector.unknownDeadlineCount, 1);
  assert.equal(collector.tooCloseDeadlineCount, 1);
  assert.match(describeContestSyncOutcome(0, collector) ?? "", /마감된 공고 제외: 1개/u);

  assert.equal(isContestDeadlinePassed({ deadlineDate: "2026-12-15" }, new Date("2026-12-15T14:59:59.998Z")), false);
  assert.equal(isContestDeadlinePassed({ deadlineDate: "2026-12-15" }, new Date("2026-12-15T14:59:59.999Z")), true);
  assert.equal(isContestDeadlinePassed({ deadlineAt: "2026-12-15 18:00" }, new Date("2026-12-15T09:00:00.000Z")), true);
  assert.equal(isContestDeadlinePassed({ deadlineAt: "2026-12-15 18:00" }, now()), true);
  assert.equal(isContestDeadlinePassed({ period: "2026.12.14 오후 6시" }, new Date("2026-12-14T09:00:00.000Z")), true);
  assert.equal(isContestDeadlinePassed({ period: "2026.12.14 18시" }, new Date("2026-12-14T09:00:00.000Z")), true);
  assert.equal(isContestDeadlinePassed({ period: "2026년 12월 14일 오후 6시" }, new Date("2026-12-14T09:00:00.000Z")), true);
  assert.equal(isContestDeadlinePassed({ period: "2026.12.14 ~ 2026.12.15 18시" }, new Date("2026-12-15T09:00:00.000Z")), true);
  assert.equal(hasKnownContestDeadline({ deadlineAt: "2026-12-14" }), true);
  assert.equal(isContestDeadlinePassed({ deadlineAt: "2026-12-14" }, new Date("2026-12-15T00:00:00Z")), true);
  assert.equal(isContestDeadlinePassed({ period: "2026-12-14 18:00" }, new Date("2026-12-14T09:00:00.001Z")), true);
  assert.equal(isContestDeadlineTooClose({ deadlineDate: "2026-12-14" }, new Date("2026-12-14T14:54:00Z")), true);
  assert.equal(isContestDeadlineTooClose({ deadlineDate: "2026-12-14" }, new Date("2026-12-12T14:54:00Z")), false);
  assert.equal(contestActionHoldReason({ deadlineDate: "2000-01-01" }, now()), "deadline_passed");
  assert.equal(contestActionHoldReason({ period: "D-2", createdAt: "2026-12-01T00:00:00.000Z" }, now()), "deadline_passed");
  assert.equal(contestActionHoldReason({ period: "접수 중" }, now()), "deadline_unverified");
  assert.equal(contestPublicationHoldReason({ ...listing("메일 공고", "https://example.org/mail"), submissionDetails: "아이디어 제안서" }, now()), "deadline_unverified");
  assert.equal(contestPublicationHoldReason({ ...listing("AI 게임 공모전", "https://example.org/game"), deadlineDate: "2026-12-20", field: "게임", submissionDetails: "게임 파일" }, now()), "scope:excluded_game");
  assert.equal(isContestDeadlinePassed({ deadlineDate: "unknown" }, now()), false);
  assert.equal(isContestDeadlinePassed({ status: "접수 종료" }, now()), true);
});

test("official research handoff queues uncertain deadlines and requirements but excludes definite out-of-scope notices", async () => {
  const now = () => new Date("2026-12-15T09:00:00.000Z");
  const collected = [
    { ...listing("적합한 SW 기획 해커톤", "https://example.org/future"), field: "소프트웨어", submissionDetails: "앱과 코드 제출", deadlineDate: "2026-12-18" },
    { ...listing("마감된 SW 공모전", "https://example.org/expired"), field: "소프트웨어", submissionDetails: "아이디어 제안서", deadlineDate: "2026-12-14" },
    { ...listing("마감 임박 SW 해커톤", "https://example.org/soon"), field: "소프트웨어", submissionDetails: "앱과 코드 제출", deadlineDate: "2026-12-15" },
    { ...listing("마감일 미확인", "https://example.org/unknown-deadline"), field: "소프트웨어", submissionDetails: "아이디어 제안서" },
    { ...listing("제출물 미확인", "https://example.org/unknown-requirements"), field: "정책", deadlineDate: "2026-12-18" },
    { ...listing("출처 간 제출요건 충돌", "https://example.org/conflict"), field: "소프트웨어", submissionDetails: "실행 앱과 코드 제출 · 실물 시제품 제작",
      deadlineDate: "2026-12-18", scopeDecision: { kind: "needs_review" as const, reasonCode: "conflicting_source_requirements" as const } },
    { ...listing("게임잼", "https://example.org/game"), field: "게임", submissionDetails: "게임 프로토타입", deadlineDate: "2026-12-18" },
    { ...listing("음악 공모전", "https://example.org/music"), field: "음악", submissionDetails: "노래 제출", deadlineDate: "2026-12-18" },
    { ...listing("실물 포스터 제작 공모전", "https://example.org/nonsoftware"), field: "포스터", submissionDetails: "포스터 제작물 제출", deadlineDate: "2026-12-18" },
  ];
  let handedOff: readonly typeof collected[number][] = [];
  const feed = await loadContestFeedListings({}, { collect: async () => collected, now, onCollectedCandidates: (items) => { handedOff = items; } });
  assert.deepEqual(feed.contests, [], "the observer alone cannot authorize publication");
  assert.equal(feed.heldForResearchCount, 6);
  assert.deepEqual(handedOff.map(({ title }) => title), [
    "적합한 SW 기획 해커톤", "마감된 SW 공모전", "마감 임박 SW 해커톤", "마감일 미확인", "제출물 미확인", "출처 간 제출요건 충돌",
  ]);
});

test("collector feed holds unresearched cards and promotes a completed structured result on the next poll", async () => {
  const now = () => new Date("2026-12-15T09:00:00.000Z");
  const candidate = { ...listing("지역 데이터 활용 아이디어 공모전", "https://wevity.com/contest/43"), field: "정책",
    submissionDetails: "아이디어 제안서 제출", deadlineDate: "2027-01-20" };
  const digest = "a".repeat(64);
  const citation = { url: "https://organizer.example/notice", sourceType: "official_notice" as const, section: "공고 본문" };
  const applicationCitation = { url: "https://organizer.example/apply", sourceType: "official_application" as const, section: "접수 안내" };
  const verified = (value: string, citations = [citation]) => ({ status: "verified" as const, value, citations });
  const unknown = { status: "unknown" as const, value: null, citations: [] };
  const result: OfficialContestResearchResult = {
    schemaVersion: 1, revisionDigest: digest, outcome: "sources_found", title: candidate.title, organizer: "공공기관",
    officialNoticeUrl: citation.url, applicationUrl: applicationCitation.url,
    facts: { eligibility: verified("대한민국 국민"), deadline: verified("2027-01-20"), rubric: unknown,
      deliverables: verified("아이디어 제안서", [applicationCitation]), specifications: unknown },
    scope: { decision: "planning_only", rationale: "기획서만 제출", citations: [citation] },
    unknowns: ["평가기준 확인 필요", "분량·규격 확인 필요"],
  };
  let observationCompleted = false;
  const handoff = (items: readonly Contest[]) => { assert.deepEqual(items, [candidate]); observationCompleted = true; };
  const held = await loadContestFeedListings({}, { collect: async () => [candidate], now, onCollectedCandidates: handoff,
    resolveResearchedCandidate: () => { assert.equal(observationCompleted, true); return undefined; } });
  assert.deepEqual(held.contests, []);

  observationCompleted = false;
  const promoted = await loadContestFeedListings({}, { collect: async () => [candidate], now, onCollectedCandidates: handoff,
    resolveResearchedCandidate: (current) => { assert.equal(observationCompleted, true); return promoteResearchedContest(current, { result, revisionDigest: digest }); } });
  assert.equal(promoted.contests.length, 1);
  assert.equal(promoted.contests[0]?.homepage, citation.url);
  assert.equal(promoted.contests[0]?.target, "대한민국 국민");
  assert.match(promoted.contests[0]?.submissionDetails ?? "", /접수 페이지.*organizer\.example\/apply/u);
});

test("shared feed gate replays durable Gmail candidates only through current-research resolution", async () => {
  const emailCandidate = { ...listing("이메일 접수 SW 기획 공모전", "https://mail.example/notice", "이메일"),
    field: "소프트웨어", submissionDetails: "기획 제안서 제출", deadlineDate: "2027-01-20" };
  let resolved = 0;
  configureContestResearchFeedGate({
    observe: () => undefined,
    listCandidates: () => [emailCandidate],
    resolve: (candidate) => { resolved += 1; return { ...candidate, homepage: "https://organizer.example/notice", applicationUrl: "https://organizer.example/apply", researchDigest: "a".repeat(64) }; },
  });
  try {
    const feed = await loadContestFeedListings({}, { collect: async () => [], now: () => new Date("2026-12-15T00:00:00Z") });
    assert.equal(feed.contests.length, 1);
    assert.equal(feed.contests[0]?.sources[0], "이메일");
    assert.equal(feed.contests[0]?.researchDigest, "a".repeat(64));
    assert.equal(resolved, 1);
  } finally { configureContestResearchFeedGate(undefined); }
});

test("contest scope gate publishes idea-only and software deliverables but holds excluded or unclear notices", async () => {
  const collected = [
    { ...listing("지역 복지 아이디어 공모전", "https://example.org/idea"), field: "복지", submissionDetails: "아이디어 제안서 제출", deadlineDate: "2026-12-20" },
    { ...listing("청년 AI 해커톤", "https://example.org/software"), field: "AI·소프트웨어", submissionDetails: "실행 앱과 소스 코드 제출", deadlineDate: "2026-12-20" },
    { ...listing("봄 게임잼", "https://example.org/game"), field: "게임 개발", submissionDetails: "게임 프로토타입 제출", deadlineDate: "2026-12-20" },
    { ...listing("AI 게임 해커톤", "https://example.org/stale"), field: "AI 게임 개발", submissionDetails: "게임 앱과 코드 제출", deadlineDate: "2026-12-20",
      scopeDecision: { kind: "planning_only", reasonCode: "idea_plan_without_artifact" } },
    { ...listing("융합 서비스 공모전", "https://example.org/conflict"), field: "소프트웨어\n산업디자인", deadlineDate: "2026-12-20",
      submissionDetails: "실행 앱과 소스코드 제출\n시제품 제작과 실물 제출",
      scopeDecision: { kind: "needs_review", reasonCode: "conflicting_source_requirements" } },
    { ...listing("청년 정책 공모전", "https://example.org/unknown"), field: "정책", deadlineDate: "2026-12-20" },
  ];
  const feed = await loadContestFeedListings({}, { collect: async () => collected, resolveResearchedCandidate: (contest) => contest });
  assert.deepEqual(feed.contests.map((contest) => contest.title), ["지역 복지 아이디어 공모전", "청년 AI 해커톤"]);
  assert.deepEqual(feed.excludedByScope, [
    { reasonCode: "conflicting_source_requirements", count: 1 },
    { reasonCode: "excluded_game", count: 2 },
    { reasonCode: "submission_requirements_unknown", count: 1 },
  ]);
});

test("an incomplete run is reported as such and never as 'no new postings'", () => {
  const incomplete = { source: "ledger" as const, incompleteSources: ["iseol.collector.allcon"], canReportNoNewPostings: false };
  assert.equal(describeContestSyncOutcome(0, incomplete), "일부 출처를 확인하지 못했어요 (iseol.collector.allcon)");
  assert.match(describeContestSyncOutcome(2, incomplete) ?? "", /^새 IT 공모전 게시 완료: 2개 · 일부 출처를/);
  assert.equal(describeContestSyncOutcome(0, { source: "ledger", incompleteSources: [], canReportNoNewPostings: true }), "모든 출처 확인 완료 · 새 적합 공모전 없음");
  // Collector mode is unchanged: success logs the count, nothing is claimed when nothing was added.
  const collector = { source: "collector" as const, incompleteSources: [], canReportNoNewPostings: false };
  assert.equal(describeContestSyncOutcome(3, collector), "새 IT 공모전 게시 완료: 3개");
  assert.equal(describeContestSyncOutcome(0, collector), null);
});

// ----- P1-D2: ledger over HTTP /v1 -----

const syntheticToken = () => randomBytes(32).toString("base64url");
const httpEnv = (token: string, extra: Record<string, string> = {}) => ({ CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_API_TOKEN: token, ...extra });

test("ledger mode defaults to the loopback /v1 API and validates its settings", () => {
  const token = syntheticToken();
  const source = resolveContestFeedSource(httpEnv(token));
  assert.equal(source.mode === "ledger" && source.transport, "http");
  assert.equal(source.mode === "ledger" && source.transport === "http" && source.baseUrl, DEFAULT_CONTEST_LEDGER_API_URL);
  const custom = resolveContestFeedSource(httpEnv(token, { CONTEST_LEDGER_API_URL: "http://localhost:6100/" }));
  assert.equal(custom.mode === "ledger" && custom.transport === "http" && custom.baseUrl, "http://localhost:6100");
  for (const url of ["https://127.0.0.1:5186", "http://backend.example:5186", "http://127.0.0.1:5186/v1", "http://u:p@127.0.0.1:1", "nope"]) {
    assert.throws(() => resolveContestFeedSource(httpEnv(token, { CONTEST_LEDGER_API_URL: url })), /CONTEST_LEDGER_API_URL/, url);
  }
  assert.throws(() => resolveContestFeedSource(httpEnv("short")), /형식이 올바르지 않습니다/);
  assert.throws(() => resolveContestFeedSource(httpEnv(token, { CONTEST_LEDGER_EXPORT_PATH: "x.json" })), /하나만/);
  // The file export stays available as an explicit fallback.
  const file = resolveContestFeedSource({ CONTEST_FEED_SOURCE: "ledger", CONTEST_LEDGER_EXPORT_PATH: "x.json" });
  assert.equal(file.mode === "ledger" && file.transport, "file");
  // Default behaviour (no CONTEST_FEED_SOURCE) is the collector, even when ledger settings are present.
  assert.deepEqual(resolveContestFeedSource({ CONTEST_LEDGER_API_TOKEN: token }), { mode: "collector" });
});

test("HTTP ledger client sends the bearer token, checks run freshness and fails loudly on errors", async () => {
  const token = syntheticToken();
  const calls: Array<{ url: string; auth?: string }> = [];
  const reply = (status: number, body: unknown): LedgerFetch => async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    return { status, text: async () => JSON.stringify(body) };
  };
  const now = () => new Date("2026-12-02T01:00:00Z");
  const view = { ...ledgerExport(), generatedAt: "2026-12-02T09:59:00.000Z", latestRunAt: "2026-12-02T00:00:00.000Z" };
  const ok = await loadContestFeedListings(httpEnv(token), { fetch: reply(200, view), now });
  assert.equal(ok.source, "ledger");
  assert.deepEqual(ok.contests, [], "ledger rows cannot bypass official research when no resolver is configured");
  assert.equal(ok.heldForResearchCount, 1);
  const researched = await loadContestFeedListings(httpEnv(token), { fetch: reply(200, view), now,
    resolveResearchedCandidate: (contest) => ({ ...contest, researchDigest: "a".repeat(64), submissionDetails: "기획 제안서 제출" }) });
  assert.deepEqual(researched.contests.map((c) => c.title), ["A 아이디어 공모전"]);
  assert.equal(ok.unknownDeadlineCount, 0);
  assert.equal(ok.canReportNoNewPostings, false, "held candidates prevent a clean-no-postings claim");
  assert.deepEqual(calls[0], { url: "http://127.0.0.1:5186/v1/candidates/ledger", auth: "Bearer " + token });

  // A fresh view of an old run is stale: the API always answers "now", the collection chain may have stopped.
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: reply(200, view), now: () => new Date("2026-12-02T03:00:01Z") }), /오래되었습니다/);
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: reply(200, { ...view, latestRunAt: null }), now }), /수집 기록이 없습니다/);
  const failure = { schemaVersion: 1, error: { code: "unavailable", message: "x", retryable: true }, correlationId: "c" };
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: reply(503, failure), now }), (error: Error) => {
    assert.match(error.message, /HTTP 503, unavailable/);
    assert.equal(error.message.includes(token), false, "the token never appears in errors");
    return true;
  });
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: async () => { throw new TypeError("fetch failed"); }, now }), /연결할 수 없습니다/);
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: async () => ({ status: 200, text: async () => "<html>" }), now }), /읽을 수 없습니다/);
  await assert.rejects(loadContestFeedListings(httpEnv(token), { fetch: reply(200, { kind: "other" }), now }), /형식 오류/);
});

// Real round trip across the process boundary: the backend runs in a child process (never imported here), the test
// posts the collector's contract batches to POST /v1/candidates/batches and the feed reads GET /v1/candidates/ledger.
test("collector batches → POST /v1 → backend ledger → GET /v1 feed (real HTTP, synthetic data)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iseol-ledger-http-"));
  const ingestToken = syntheticToken(), readToken = syntheticToken();
  const digest = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
  const backend = `
    import { pathToFileURL } from "node:url";
    import { join } from "node:path";
    const src = p => pathToFileURL(join(process.env.REPO_ROOT, "src", p)).href;
    const { Store } = await import(src("store.mjs"));
    const { makeServer } = await import(src("server.mjs"));
    const store = new Store(join(process.env.DATA_DIR, "enterprise"), { initialize: true });
    const server = makeServer(store);
    server.listen(0, "127.0.0.1", () => console.log("PORT " + server.address().port));
    process.on("SIGTERM", () => server.close(() => { store.close(); process.exit(0); }));
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", backend], {
    env: {
      ...process.env, REPO_ROOT: repoRoot, DATA_DIR: dir, CAREERON_V1_CANDIDATE_WORKSPACE: "synthetic",
      CAREERON_V1_PRINCIPALS: JSON.stringify([
        { id: "plugin:collector", scopes: ["candidate:ingest"], tokenSha256: digest(ingestToken) },
        { id: "discord", scopes: ["opportunity:read"], tokenSha256: digest(readToken) },
      ]),
    },
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = new Promise((done) => child.once("exit", done));
      child.kill();
      await exited;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const port = await new Promise<string>((done, fail) => {
    let out = "", err = "";
    child.stdout.on("data", (chunk) => { out += chunk; const match = /PORT (\d+)/.exec(out); if (match) done(match[1]!); });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.once("exit", (code) => fail(new Error(`backend exited ${code}: ${err}`)));
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const { batches } = toCandidateContractBatches(collectorExport([
    { ...listing("고등학생 SW 해커톤", "https://www.wevity.com/?ix=1"), submissionDetails: "실행 앱과 소스코드 제출", period: "2026.12.20" },
    { ...listing("고등학생 SW 해커톤", "https://www.wevity.com/?ix=2"), submissionDetails: "실행 앱과 소스코드 제출", period: "2026.12.20" },
  ], { failedSources: ["올콘"] }));
  const post = (batch: (typeof batches)[number]) => fetch(`${baseUrl}/v1/candidates/batches`, {
    method: "POST", body: JSON.stringify(batch),
    headers: { Authorization: `Bearer ${ingestToken}`, "Content-Type": "application/json", "Idempotency-Key": batch.batchId },
  });
  for (const batch of batches) assert.equal((await post(batch)).status, 201);
  const resent = await post(batches[0]!);
  assert.equal(resent.headers.get("idempotent-replayed"), "true");

  const env = httpEnv(readToken, { CONTEST_LEDGER_API_URL: baseUrl });
  const unresearched = await loadContestFeedListings(env, { now: () => new Date(observedAt.getTime() + 60_000) });
  assert.equal(unresearched.contests.length, 0, "the backend ledger is an input source, not proof of official research");
  assert.equal(unresearched.heldForResearchCount, 2);
  const feed = await loadContestFeedListings(env, { now: () => new Date(observedAt.getTime() + 60_000),
    resolveResearchedCandidate: (contest) => ({ ...contest, researchDigest: "a".repeat(64) }) });
  assert.deepEqual(feed.contests.map((c) => c.title), ["고등학생 SW 해커톤", "고등학생 SW 해커톤"]);
  assert.equal(feed.unknownDeadlineCount, 0);
  assert.deepEqual(feed.incompleteSources, ["iseol.collector.allcon"]);
  assert.equal(feed.canReportNoNewPostings, false);

  // The ingest token cannot read the feed; a wrong token is refused.
  await assert.rejects(loadContestFeedListings(httpEnv(ingestToken, { CONTEST_LEDGER_API_URL: baseUrl })), /HTTP 403, scope_required/);
  await assert.rejects(loadContestFeedListings(httpEnv(syntheticToken(), { CONTEST_LEDGER_API_URL: baseUrl })), /HTTP 401, unauthorized/);
});

test("audience feed keeps title keys in collector mode and keys ledger postings by listing", async () => {
  const same = [
    { ...listing("SW 해커톤", "https://www.wevity.com/?ix=1"), submissionDetails: "실행 앱과 소스코드 제출" },
    { ...listing("SW 해커톤", "https://www.wevity.com/?ix=2"), submissionDetails: "실행 앱과 소스코드 제출" },
  ];
  const collector = await loadContestFeedListings({}, { collect: async () => same });
  assert.deepEqual(same.map((c) => contestAudienceFeedKeys(c, collector)), [["sw해커톤"], ["sw해커톤"]]);
  const ledger = { source: "ledger" as const, keysOf: (c: Contest) => ["ledger:" + c.url] };
  assert.deepEqual(same.map((c) => contestAudienceFeedKeys(c, ledger)), [
    ["ledger:https://www.wevity.com/?ix=1", "sw해커톤"],
    ["ledger:https://www.wevity.com/?ix=2", "sw해커톤"],
  ]);
});
