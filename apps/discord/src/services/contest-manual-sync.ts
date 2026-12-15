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
  incompleteSources: string[];
};

export function formatContestManualSyncReply(result: ContestManualSyncResult): string {
  const failedCount = result.failures.length;
  const incompleteCount = result.incompleteSources.length;
  const state = failedCount > 0
    ? "⚠️ 일부 채널 재수집 실패"
    : incompleteCount > 0 ? "⚠️ 일부 출처 확인 필요" : "✅ 재수집 완료";
  return `${state}\n설정 채널 **${result.channelCount}개** 확인 · 새로 게시 **${result.postedCount}개** · 채널 실패 **${failedCount}개** · 불완전 출처 **${incompleteCount}개**\n` +
    "현재 수집 가능한 진행 중 공고를 다시 확인했습니다. 이미 등록된 카드는 중복 게시하지 않습니다. 지난 공고와 게임·음악 분야는 포함하지 않습니다." +
    (incompleteCount > 0 ? `\n일부 출처 결과가 불완전합니다: ${result.incompleteSources.join(", ")}` : "") +
    (failedCount > 0 ? "\n오류 종류: " + result.failures.map((failure) => `\`${failure}\``).join(", ") : "");
}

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

  const result: ContestManualSyncResult = { channelCount: targets.length, postedCount: 0, failures: [], incompleteSources: [] };
  if (targets.length === 0) return result;

  let listings: ContestFeedListings | undefined;
  if (dependencies.loadListings) {
    try {
      listings = await dependencies.loadListings();
      result.incompleteSources = [...listings.incompleteSources];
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
