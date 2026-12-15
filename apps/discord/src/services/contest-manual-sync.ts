import { Client } from "discord.js";
import {
  findContestAudienceFeed,
  syncContestAudienceFeed,
  type ContestAudienceFeedState,
} from "./contest-audience-feed.js";
import {
  findContestFeed,
  loadContestFeedListings,
  syncContestFeed,
  type ContestFeedListings,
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
  syncPrimary: (client: Client, feed: ContestFeedState, listings?: ContestFeedListings) => Promise<number>;
  syncAudience: (client: Client, feed: ContestAudienceFeedState, listings?: ContestFeedListings) => Promise<number>;
  loadListings?: () => Promise<ContestFeedListings>;
};

const defaultDependencies: ContestManualSyncDependencies = {
  findPrimaryFeed: findContestFeed,
  findAudienceFeed: findContestAudienceFeed,
  syncPrimary: (client, feed, listings) => syncContestFeed(client, feed, listings),
  syncAudience: (client, feed, listings) => syncContestAudienceFeed(client, feed, listings),
  loadListings: () => loadContestFeedListings(),
};

/** Re-run collection for this Discord server's existing feeds; each feed's durable keys prevent duplicate cards. */
export async function syncConfiguredContestFeedsForGuild(
  client: Client,
  guildId: string,
  dependencies: ContestManualSyncDependencies = defaultDependencies,
): Promise<ContestManualSyncResult> {
  const targets: Array<{ label: string; run: (listings?: ContestFeedListings) => Promise<number> }> = [];
  const primaryFeed = await dependencies.findPrimaryFeed(guildId);
  if (primaryFeed) targets.push({
    label: "main",
    run: (listings) => dependencies.syncPrimary(client, primaryFeed, listings),
  });

  for (const filter of AUDIENCE_FILTERS) {
    const feed = await dependencies.findAudienceFeed(guildId, filter);
    if (feed) targets.push({
      label: `audience-${filter}`,
      run: (listings) => dependencies.syncAudience(client, feed, listings),
    });
  }

  const result: ContestManualSyncResult = { channelCount: targets.length, postedCount: 0, failures: [] };
  if (targets.length === 0) return result;

  let listings: ContestFeedListings | undefined;
  if (dependencies.loadListings) {
    try {
      listings = await dependencies.loadListings();
    } catch (error) {
      result.failures.push(`collection:${safeErrorType(error)}`);
      return result;
    }
  }

  for (const target of targets) {
    try {
      result.postedCount += await target.run(listings);
    } catch (error) {
      result.failures.push(`${target.label}:${safeErrorType(error)}`);
    }
  }
  return result;
}
