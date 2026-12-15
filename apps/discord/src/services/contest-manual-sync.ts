import { Client } from "discord.js";
import {
  findContestAudienceFeed,
  syncContestAudienceFeed,
  type ContestAudienceFeedState,
} from "./contest-audience-feed.js";
import {
  findContestFeed,
  syncContestFeed,
  type ContestFeedState,
} from "./contest-feed.js";
import { safeErrorType } from "./safe-error.js";

const AUDIENCE_FILTERS = ["all", "high-school", "university"] as const;

export type ContestManualSyncResult = {
  channelCount: number;
  postedCount: number;
  failures: string[];
};

export type ContestManualSyncDependencies = {
  findPrimaryFeed: (guildId: string) => Promise<ContestFeedState | null>;
  findAudienceFeed: (guildId: string, filter: (typeof AUDIENCE_FILTERS)[number]) => Promise<ContestAudienceFeedState | null>;
  syncPrimary: (client: Client, feed: ContestFeedState) => Promise<number>;
  syncAudience: (client: Client, feed: ContestAudienceFeedState) => Promise<number>;
};

const defaultDependencies: ContestManualSyncDependencies = {
  findPrimaryFeed: findContestFeed,
  findAudienceFeed: findContestAudienceFeed,
  syncPrimary: syncContestFeed,
  syncAudience: syncContestAudienceFeed,
};

/** Re-run collection for this Discord server's existing feeds; each feed's durable keys prevent duplicate cards. */
export async function syncConfiguredContestFeedsForGuild(
  client: Client,
  guildId: string,
  dependencies: ContestManualSyncDependencies = defaultDependencies,
): Promise<ContestManualSyncResult> {
  const targets: Array<{ label: string; run: () => Promise<number> }> = [];
  const primaryFeed = await dependencies.findPrimaryFeed(guildId);
  if (primaryFeed) targets.push({
    label: "main",
    run: () => dependencies.syncPrimary(client, primaryFeed),
  });

  for (const filter of AUDIENCE_FILTERS) {
    const feed = await dependencies.findAudienceFeed(guildId, filter);
    if (feed) targets.push({
      label: `audience-${filter}`,
      run: () => dependencies.syncAudience(client, feed),
    });
  }

  const result: ContestManualSyncResult = { channelCount: targets.length, postedCount: 0, failures: [] };
  for (const target of targets) {
    try {
      result.postedCount += await target.run();
    } catch (error) {
      result.failures.push(`${target.label}:${safeErrorType(error)}`);
    }
  }
  return result;
}
