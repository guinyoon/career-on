import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  ChannelType,
  Client,
  EmbedBuilder,
  Guild,
  PermissionFlagsBits,
  TextChannel,
} from "discord.js";
import {
  contestAudienceFilterLabel,
  contestVoteComponents,
  contestVoteEmbed,
  deadlineReminderEmbed,
  hasLegacyContestVoteButton,
  describeContestSyncOutcome,
  findContestFeed,
  getEligibleHumans,
  loadContestFeedListings,
  majorityOf,
  type ContestAudienceFilter,
  type ContestFeedListings,
} from "./contest-feed.js";
import { matchesStrictContestAudience } from "./contest-audience-match.js";
import {
  createContestVoteId,
  listContestVotesForChannel,
  saveContestVote,
  updateContestVote,
} from "./contest-votes.js";
import { isContestDeadlinePassed, resolveContestDeadline, seoulDateKey } from "./contest-time.js";
import { type Contest } from "./contests.js";
import { safeErrorType } from "./safe-error.js";

const DATA_FILE = resolve(process.cwd(), "data", "contest-audience-feeds.json");
const POLL_INTERVAL_MS = 60 * 60 * 1000;

export type ContestAudienceFeedState = {
  guildId: string;
  categoryId: string;
  channelId: string;
  audienceFilter: ContestAudienceFilter;
  postedKeys: string[];
  createdAt: string;
  lastSyncedAt?: string;
};

async function readStates(): Promise<ContestAudienceFeedState[]> {
  try {
    return JSON.parse(await readFile(DATA_FILE, "utf8")) as ContestAudienceFeedState[];
  } catch {
    return [];
  }
}

async function writeStates(states: ContestAudienceFeedState[]): Promise<void> {
  await mkdir(dirname(DATA_FILE), { recursive: true });
  await writeFile(DATA_FILE, JSON.stringify(states, null, 2), "utf8");
}

async function saveState(state: ContestAudienceFeedState): Promise<void> {
  const states = await readStates();
  const index = states.findIndex((item) =>
    item.guildId === state.guildId && item.audienceFilter === state.audienceFilter,
  );
  if (index >= 0) states[index] = state;
  else states.push(state);
  await writeStates(states);
}

export async function findContestAudienceFeed(
  guildId: string,
  audienceFilter: ContestAudienceFilter,
): Promise<ContestAudienceFeedState | null> {
  const states = await readStates();
  return states.find((state) =>
    state.guildId === guildId && state.audienceFilter === audienceFilter,
  ) ?? null;
}

function channelName(filter: ContestAudienceFilter): string {
  if (filter === "high-school") return "🎓・고등학생-공모전";
  if (filter === "university") return "🎓・대학생-공모전";
  return "📢・전체-공모전";
}

async function ensureContestCategory(guild: Guild): Promise<string> {
  const baseFeed = await findContestFeed(guild.id);
  if (baseFeed) {
    const category = await guild.channels.fetch(baseFeed.categoryId).catch(() => null);
    if (category?.type === ChannelType.GuildCategory) return category.id;
  }

  const cached = guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildCategory && channel.name === "🏆 공모전",
  );
  if (cached) return cached.id;

  const category = await guild.channels.create({
    name: "🏆 공모전",
    type: ChannelType.GuildCategory,
    reason: "참가대상별 IT 공모전 채널 생성",
  });
  return category.id;
}

export async function createContestAudienceFeed(
  guild: Guild,
  audienceFilter: ContestAudienceFilter,
): Promise<{ state: ContestAudienceFeedState; created: boolean }> {
  const existing = await findContestAudienceFeed(guild.id, audienceFilter);
  if (existing) {
    const channel = await guild.channels.fetch(existing.channelId).catch(() => null);
    if (channel instanceof TextChannel) return { state: existing, created: false };
  }

  const categoryId = await ensureContestCategory(guild);
  const label = contestAudienceFilterLabel(audienceFilter);
  const channel = await guild.channels.create({
    name: channelName(audienceFilter),
    type: ChannelType.GuildText,
    parent: categoryId,
    reason: `${label} 대상 IT 공모전 자동 게시 채널 생성`,
  });

  const state: ContestAudienceFeedState = {
    guildId: guild.id,
    categoryId,
    channelId: channel.id,
    audienceFilter,
    postedKeys: [],
    createdAt: new Date().toISOString(),
  };
  await saveState(state);

  await channel.send({
    embeds: [new EmbedBuilder()
      .setTitle(`🏆 ${label} 대상 IT 공모전`)
      .setDescription(`이설이가 진행 중인 **웹/모바일/IT 공모전** 중 참가대상이 **${label}** 조건에 맞는 공모전만 이 채널에 올립니다.\n현재 공모전을 바로 가져오고 이후 **1시간마다** 새 공모전을 확인합니다. 공고 카드의 **기획 시작**을 누르면 공식 자료 확인과 기획 초안 작성이 시작됩니다.`)],
  });

  return { state, created: true };
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function contestKey(contest: Contest): string {
  return normalizeTitle(contest.title) || contest.url;
}

/**
 * Posted-state keys. Collector mode keeps the title key only (unchanged). Ledger mode (P1-D2) writes the listing
 * identity first and still honours the title key, so a switch never reposts what collector mode already posted and
 * two postings with the same title are not merged.
 */
export function contestAudienceFeedKeys(contest: Contest, listings: Pick<ContestFeedListings, "source" | "keysOf">): string[] {
  const legacy = contestKey(contest);
  if (listings.source !== "ledger") return [legacy];
  const [listingKey] = listings.keysOf(contest);
  return listingKey ? [listingKey, legacy] : [legacy];
}

/** Collector mode keeps its zero-result warning; ledger mode reports incomplete sources, never "no new postings". */
function warnAboutListings(listings: ContestFeedListings): void {
  if (listings.source === "collector") {
    if (listings.contests.length === 0) console.warn("진행 중 IT 공모전 수집 결과가 0개입니다. 출처 파서/네트워크 상태를 확인해주세요.");
    return;
  }
  if (listings.incompleteSources.length > 0) console.warn(describeContestSyncOutcome(0, listings));
}

function cachedEligibleVoterIds(channel: TextChannel): string[] {
  return [...channel.guild.members.cache.values()]
    .filter((member) => !member.user.bot)
    .filter((member) => channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel) === true)
    .map((member) => member.id);
}

async function resolveEligibleVoterIds(channel: TextChannel): Promise<string[]> {
  try {
    return [...(await getEligibleHumans(channel)).keys()];
  } catch (error) {
    const cached = cachedEligibleVoterIds(channel);
    console.warn(
      `공모전 투표 대상 멤버 전체 조회 실패 (${channel.guild.id}/${channel.id}); 캐시 ${cached.length}명으로 계속 진행합니다.`,
      error,
    );
    return cached;
  }
}

async function publishContest(
  channel: TextChannel,
  contest: Contest,
  eligibleVoterIds: string[],
): Promise<void> {
  const majority = majorityOf(eligibleVoterIds.length);
  const voteId = createContestVoteId();
  const contestLink = contest.applicationUrl || contest.homepage || contest.url;
  const createdAt = new Date().toISOString();
  const renderedDate = seoulDateKey();
  const contestWithDeadline = resolveContestDeadline({ ...contest, createdAt });

  const message = await channel.send({
    embeds: [contestVoteEmbed(contestWithDeadline, 0, majority, false)],
    components: contestVoteComponents(voteId, contestLink, false, undefined, false, false, contest.homepage),
  });

  await saveContestVote({
    id: voteId,
    guildId: channel.guild.id,
    channelId: channel.id,
    messageId: message.id,
    title: contest.title,
    url: contest.url,
    sources: contest.sources,
    field: contest.field,
    target: contest.target,
    host: contest.host,
    sponsor: contest.sponsor,
    period: contest.period,
    deadlineDate: contestWithDeadline.deadlineDate,
    deadlineLastRenderedDate: renderedDate,
    totalPrize: contest.totalPrize,
    firstPrize: contest.firstPrize,
    homepage: contest.homepage,
    applicationUrl: contest.applicationUrl,
    submissionDetails: contest.submissionDetails,
    researchDigest: contest.researchDigest,
    attachments: contest.attachments,
    status: contest.status,
    eligibleVoterIds,
    majority,
    voterIds: [],
    finalized: false,
  });
}

async function refreshContestDeadlineCards(channel: TextChannel): Promise<void> {
  const today = seoulDateKey();
  const votes = await listContestVotesForChannel(channel.guild.id, channel.id);

  for (const vote of votes) {
    const resolved = resolveContestDeadline(vote);
    const message = await channel.messages.fetch(vote.messageId).catch(() => null);
    if (!message) continue;
    if (isContestDeadlinePassed(resolved)) {
      const majority = vote.majority ?? majorityOf(vote.eligibleVoterIds?.length ?? 0);
      const alreadyClosed = message.embeds[0]?.title?.startsWith("⏰ 마감 · ") === true;
      if (!alreadyClosed || !message.embeds[0]?.title?.startsWith("⏰ 마감 · ")) {
        await message.edit({
          embeds: [deadlineReminderEmbed(resolved, majority)],
          components: contestVoteComponents(vote.id, vote.applicationUrl || vote.homepage || vote.url, vote.finalized, vote.planningStatus, false, true, vote.homepage),
        });
        await updateContestVote(vote.id, { deadlineLastRenderedDate: today });
      }
      continue;
    }
    const refreshDeadline = vote.deadlineLastRenderedDate !== today;
    const migrateButton = hasLegacyContestVoteButton(message.components);
    if ((!refreshDeadline || !resolved.deadlineDate) && !migrateButton) continue;

    const majority = vote.majority ?? majorityOf(vote.eligibleVoterIds?.length ?? 0);
    await message.edit({
      embeds: [contestVoteEmbed(resolved, vote.voterIds.length, majority, vote.finalized, vote.planningStatus)],
      components: contestVoteComponents(vote.id, vote.applicationUrl || vote.homepage || vote.url, vote.finalized, vote.planningStatus, false, false, vote.homepage),
    });

    if (resolved.deadlineDate && refreshDeadline) await updateContestVote(vote.id, {
      deadlineDate: resolved.deadlineDate,
      deadlineLastRenderedDate: today,
    });
  }
}

async function syncContestAudienceFeedWithContests(
  client: Client,
  state: ContestAudienceFeedState,
  listings: ContestFeedListings,
): Promise<number> {
  const { contests } = listings;
  const guild = client.guilds.cache.get(state.guildId)
    ?? await client.guilds.fetch(state.guildId).catch(() => null);
  if (!guild) return 0;

  const fetched = await guild.channels.fetch(state.channelId).catch(() => null);
  if (!(fetched instanceof TextChannel)) return 0;

  await refreshContestDeadlineCards(fetched);

  const eligibleVoterIds = await resolveEligibleVoterIds(fetched);
  const posted = new Set(state.postedKeys);
  let count = 0;

  for (const contest of contests) {
    if (!matchesStrictContestAudience(contest, state.audienceFilter)) continue;
    const keys = contestAudienceFeedKeys(contest, listings);
    const key = keys[0]!;
    if (keys.some((candidate) => posted.has(candidate))) continue;

    try {
      await publishContest(fetched, contest, eligibleVoterIds);
    } catch (error) {
      console.error(
        `공모전 게시 실패; 다음 공모전으로 계속 진행 (${state.guildId}/${state.audienceFilter}/${contest.title})`,
        error,
      );
      continue;
    }

    posted.add(key);
    count += 1;

    state.postedKeys = [...posted];
    state.lastSyncedAt = new Date().toISOString();
    await saveState(state);
  }

  state.postedKeys = [...posted];
  state.lastSyncedAt = new Date().toISOString();
  await saveState(state);
  return count;
}

export async function syncContestAudienceFeed(
  client: Client,
  state: ContestAudienceFeedState,
  preloadedListings?: ContestFeedListings,
): Promise<number> {
  const listings = preloadedListings ?? await loadContestFeedListings();
  warnAboutListings(listings);
  return syncContestAudienceFeedWithContests(client, state, listings);
}

export async function syncAllContestAudienceFeeds(client: Client): Promise<void> {
  const states = await readStates();
  if (states.length === 0) return;

  // CONTEST_FEED_SOURCE selects the crawler (default, unchanged) or the backend candidate ledger (P1-D2).
  let listings: ContestFeedListings;
  try {
    listings = await loadContestFeedListings();
  } catch (error) {
    console.error("Contest audience feed source failed", safeErrorType(error));
    return;
  }
  warnAboutListings(listings);

  for (const state of states) {
    try {
      const added = await syncContestAudienceFeedWithContests(client, state, listings);
      if (added > 0) {
        console.log(`새 ${contestAudienceFilterLabel(state.audienceFilter)} 대상 IT 공모전 게시 완료: ${added}개`);
      }
    } catch (error) {
      console.error("Contest audience feed sync failed", safeErrorType(error));
    }
  }
}

export function startContestAudienceFeedPolling(
  client: Client,
  enabled = process.env.CONTEST_AUTO_COLLECTOR_ENABLED?.trim() === "true",
): void {
  if (!enabled) {
    console.log("Automatic contest audience polling disabled · founder-submitted intake only");
    return;
  }
  void syncAllContestAudienceFeeds(client);
  setInterval(() => void syncAllContestAudienceFeeds(client), POLL_INTERVAL_MS);
  console.log("참가대상별 IT 공모전 자동 수집 시작: 1시간 간격");
}
