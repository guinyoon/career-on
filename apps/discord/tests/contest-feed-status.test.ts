import assert from "node:assert/strict";
import test from "node:test";
import { contestFeedSyncFailure, moveContestFeed, type ContestFeedState } from "../src/services/contest-feed.js";

test("failed contest polls persist a safe error class for the private status command", () => {
  const state: ContestFeedState = {
    guildId: "guild-private", categoryId: "category-private", channelId: "channel-private",
    postedKeys: [], createdAt: "2026-12-14T00:00:00.000Z", lastSyncedAt: "2026-12-13T00:00:00.000Z",
  };
  const result = contestFeedSyncFailure(state, new Error("private token=do-not-store and channel body"));
  assert.equal(result.lastSyncError, "Error");
  assert.equal(result.lastSyncedAt, state.lastSyncedAt);
  assert.equal(JSON.stringify(result).includes("do-not-store"), false);
  assert.equal(state.lastSyncError, undefined);
  assert.equal(contestFeedSyncFailure(state, Object.assign(new Error("private token"), { code: 50_013 })).lastSyncError,
    "discord_missing_permissions");
  assert.equal(contestFeedSyncFailure(state, Object.assign(new Error("private token"), { code: 54_321 })).lastSyncError,
    "Error");
  const moved = moveContestFeed({ ...state, lastSyncError: "discord_unknown_channel" }, "new-category", "new-channel");
  assert.equal(moved.categoryId, "new-category");
  assert.equal(moved.channelId, "new-channel");
  assert.deepEqual(moved.postedKeys, []);
  assert.equal(moved.lastSyncError, undefined);
});
