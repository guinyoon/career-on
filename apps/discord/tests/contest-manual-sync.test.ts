import assert from "node:assert/strict";
import test from "node:test";
import { contestCommandV2 } from "../src/commands/contest-v2.js";
import { formatContestManualSyncReply, syncConfiguredContestFeedsForGuild } from "../src/services/contest-manual-sync.js";

const primaryFeed = {
  guildId: "guild-a", categoryId: "category-a", channelId: "main-a", postedKeys: [],
  createdAt: "2026-12-15T00:00:00.000Z",
};
const audienceFeed = (audienceFilter: "all" | "high-school" | "university") => ({
  guildId: "guild-a", categoryId: "category-a", channelId: `audience-${audienceFilter}`,
  audienceFilter, postedKeys: [], createdAt: "2026-12-15T00:00:00.000Z",
});

test("registers a manual contest sync command", () => {
  const names = contestCommandV2.toJSON().options?.map((option) => option.name) ?? [];
  assert.ok(names.includes("sync"));
});

test("syncs all configured feeds for only the requested Discord server", async () => {
  const lookups: string[] = [];
  const syncs: string[] = [];
  const result = await syncConfiguredContestFeedsForGuild({} as never, "guild-a", {
    findPrimaryFeed: async (guildId) => {
      lookups.push(`primary:${guildId}`);
      return primaryFeed;
    },
    findAudienceFeed: async (guildId, filter) => {
      lookups.push(`${filter}:${guildId}`);
      return filter === "all" || filter === "university" ? audienceFeed(filter) : null;
    },
    syncPrimary: async (_client, feed) => { syncs.push(feed.guildId); return 2; },
    syncAudience: async (_client, feed) => { syncs.push(`${feed.guildId}:${feed.audienceFilter}`); return 1; },
  });

  assert.deepEqual(lookups, ["primary:guild-a", "all:guild-a", "high-school:guild-a", "university:guild-a"]);
  assert.deepEqual(syncs, ["guild-a", "guild-a:all", "guild-a:university"]);
  assert.deepEqual(result, { channelCount: 3, postedCount: 4, failures: [], incompleteSources: [] });
});

test("collects contest listings once and reuses the same snapshot for each configured feed", async () => {
  const snapshot = { source: "collector", contests: [], excludedByScope: [], expiredCount: 0,
    unknownDeadlineCount: 0, tooCloseDeadlineCount: 0, keysOf: () => [], incompleteSources: [],
    canReportNoNewPostings: true } as const;
  let collectionCount = 0;
  const received: unknown[] = [];
  await syncConfiguredContestFeedsForGuild({} as never, "guild-a", {
    findPrimaryFeed: async () => primaryFeed,
    findAudienceFeed: async (_guildId, filter) => filter === "all" ? audienceFeed(filter) : null,
    loadListings: async () => { collectionCount += 1; return snapshot; },
    syncPrimary: async (_client, _feed, listings) => { received.push(listings); return 1; },
    syncAudience: async (_client, _feed, listings) => { received.push(listings); return 2; },
  });

  assert.equal(collectionCount, 1);
  assert.equal(received.length, 2);
  assert.ok(received.every((listings) => listings === snapshot));
});

test("reports incomplete source health from the shared collection snapshot", async () => {
  const snapshot = { source: "collector", contests: [], excludedByScope: [], expiredCount: 0,
    unknownDeadlineCount: 0, tooCloseDeadlineCount: 0, keysOf: () => [], incompleteSources: ["링커리어"],
    canReportNoNewPostings: false };
  const result = await syncConfiguredContestFeedsForGuild({} as never, "guild-a", {
    findPrimaryFeed: async () => primaryFeed,
    findAudienceFeed: async () => null,
    loadListings: async () => snapshot,
    syncPrimary: async () => 0,
    syncAudience: async () => 0,
  });
  assert.deepEqual(result, { channelCount: 1, postedCount: 0, failures: [], incompleteSources: ["링커리어"] });
  const reply = formatContestManualSyncReply(result);
  assert.match(reply, /일부 출처 확인 필요/);
  assert.match(reply, /불완전 출처 \*\*1개\*\*/);
  assert.match(reply, /링커리어/);
});

test("continues other configured feeds when one channel sync fails", async () => {
  const result = await syncConfiguredContestFeedsForGuild({} as never, "guild-a", {
    findPrimaryFeed: async () => primaryFeed,
    findAudienceFeed: async (_guildId, filter) => filter === "all" ? audienceFeed(filter) : null,
    syncPrimary: async () => { throw new Error("source unavailable"); },
    syncAudience: async () => 3,
  });

  assert.deepEqual(result, {
    channelCount: 2,
    postedCount: 3,
    failures: ["main:Error"],
    incompleteSources: [],
  });
});

test("reports an unconfigured guild without syncing another guild's feeds", async () => {
  const result = await syncConfiguredContestFeedsForGuild({} as never, "guild-empty", {
    findPrimaryFeed: async () => null,
    findAudienceFeed: async () => null,
    syncPrimary: async () => 99,
    syncAudience: async () => 99,
  });

  assert.deepEqual(result, { channelCount: 0, postedCount: 0, failures: [], incompleteSources: [] });
});
