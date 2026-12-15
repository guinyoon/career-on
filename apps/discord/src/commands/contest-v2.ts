import { ChatInputCommandInteraction, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { handleContestCommand as handleLegacyContestCommand } from "./contest.js";
import {
  createContestAudienceFeed,
  syncContestAudienceFeed,
} from "../services/contest-audience-feed.js";
import {
  contestAudienceFilterLabel,
  formatContestPeriod,
  findContestFeed,
  isContestAutoCollectorEnabled,
  type ContestAudienceFilter,
} from "../services/contest-feed.js";
import { gmailContestIntakeStatus } from "../services/gmail-contest-intake.js";
import { repostAllContests } from "../services/contest-repost-all.js";
import { syncConfiguredContestFeedsForGuild } from "../services/contest-manual-sync.js";
import { resolveContestDeadline } from "../services/contest-time.js";
import { fetchPreparationPreview } from "../services/preparation-preview.js";
import {
  listContestVotesByUser,
  type ContestVote,
} from "../services/contest-votes.js";

const syncingContestGuilds = new Set<string>();

export const contestCommandV2 = new SlashCommandBuilder()
  .setName("contest")
  .setDescription("IT 공모전 자동 수집 공간을 관리합니다.")
  .addSubcommand((subcommand) => subcommand
    .setName("setup")
    .setDescription("공모전 카테고리와 자동 수집 채널을 생성합니다."))
  .addSubcommand((subcommand) => subcommand
    .setName("status")
    .setDescription("공모전 자동 수집과 접수 상태를 확인합니다."))
  .addSubcommand((subcommand) => subcommand
    .setName("filter")
    .setDescription("참가대상 전용 새 공모전 채널을 만들고 현재 공모전을 가져옵니다.")
    .addStringOption((option) => option
      .setName("target")
      .setDescription("새 채널에서 모아볼 공모전 참가대상")
      .setRequired(true)
      .addChoices(
        { name: "전체", value: "all" },
        { name: "고등학생", value: "high-school" },
        { name: "대학생", value: "university" },
      )))
  .addSubcommand((subcommand) => subcommand
    .setName("repost")
    .setDescription("현재 진행 중인 공모전을 모든 설정된 공모전 채널에 다시 올립니다.")
    .addBooleanOption((option) => option
      .setName("all")
      .setDescription("현재 진행 중인 공모전을 전부 다시 게시")
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName("sync")
    .setDescription("이 서버의 설정된 공모전 채널을 지금 다시 수집해 누락된 공고를 반영합니다."))
  .addSubcommand((subcommand) => subcommand
    .setName("prep-plan")
    .setDescription("확정 마감에서 역산한 준비 일정을 나에게만 보여줍니다.")
    .addStringOption((option) => option.setName("opportunity").setDescription("공고 ID").setRequired(true).setMaxLength(160))
    .addIntegerOption((option) => option.setName("revision").setDescription("현재 공고 리비전").setRequired(true).setMinValue(1))
    .addStringOption((option) => option.setName("deadline").setDescription("확정 마감 ID").setRequired(true).setMaxLength(160))
    .addStringOption((option) => option.setName("stages").setDescription("예: research:45;draft:90:research (단계:분:선행단계)").setRequired(true).setMaxLength(6000))
    .addIntegerOption((option) => option.setName("buffer").setDescription("마감 전에 남길 여유 시간(분)").setMinValue(0)))
  .addSubcommand((subcommand) => subcommand
    .setName("my-votes")
    .setDescription("내가 투표한 공모전 목록을 확인합니다."));

function parseAudienceFilter(value: string): ContestAudienceFilter {
  if (value === "all" || value === "high-school" || value === "university") return value;
  throw new Error("지원하지 않는 참가대상 필터입니다.");
}

function normalizeContestTitle(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function uniqueUserVotes(votes: ContestVote[]): ContestVote[] {
  const unique = new Map<string, ContestVote>();

  for (const vote of votes) {
    const key = normalizeContestTitle(vote.title) || vote.homepage || vote.url;
    const current = unique.get(key);
    if (!current || (!current.finalized && vote.finalized)) {
      unique.set(key, vote);
    }
  }

  return [...unique.values()];
}

function myVotesEmbeds(votes: ContestVote[]): EmbedBuilder[] {
  const lines = votes.map((vote, index) => {
    const link = vote.homepage || vote.url;
    const state = vote.finalized ? "✅ 참여 확정" : "🗳️ 투표 중";
    const formattedPeriod = formatContestPeriod(resolveContestDeadline(vote));
    const period = formattedPeriod ? ` · ${formattedPeriod}` : "";
    return `**${index + 1}. [${vote.title}](${link})**\n${state}${period}`;
  });

  const chunks: string[] = [];
  let current = "";

  for (const line of lines) {
    const next = current ? `${current}\n\n${line}` : line;
    if (next.length > 3800) {
      if (current) chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);

  return chunks.slice(0, 10).map((description, index) => new EmbedBuilder()
    .setTitle(index === 0 ? "🗳️ 내가 투표한 공모전" : `🗳️ 내가 투표한 공모전 (${index + 1})`)
    .setDescription(description));
}

export async function handleContestCommandV2(
  interaction: ChatInputCommandInteraction,
  loadPreparationPreview = fetchPreparationPreview,
): Promise<void> {
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "status") {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
      return;
    }
    const [feed] = await Promise.all([findContestFeed(interaction.guild.id)]);
    const portal = !isContestAutoCollectorEnabled()
      ? "꺼짐 (CONTEST_AUTO_COLLECTOR_ENABLED=false)"
      : feed ? feed.lastSyncError
        ? `오류 · ${feed.lastSyncError}`
        : feed.lastSyncedAt ? `정상 · 마지막 확인 ${new Date(feed.lastSyncedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} KST`
          : "실행 대기 · 아직 성공한 수집 기록 없음"
        : "채널 미설정 · /contest setup 필요";
    const channel = feed ? `\n공고 채널: <#${feed.channelId}>` : "";
    await interaction.reply({
      content: `**공모전 자동화 상태**\n포털 수집: ${portal}${channel}\nGmail 접수: ${gmailContestIntakeStatus()}\n기획 요청: 공고 카드의 **기획** 버튼으로 시작 (창업자 계정 필요)`,
      ephemeral: true,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (subcommand === "sync") {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
      return;
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "공모전 전체 재수집은 서버 관리 권한이 필요합니다.", ephemeral: true });
      return;
    }
    if (syncingContestGuilds.has(interaction.guild.id)) {
      await interaction.reply({ content: "이 서버의 공모전 재수집이 이미 진행 중입니다. 완료 후 다시 실행해주세요.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    syncingContestGuilds.add(interaction.guild.id);
    try {
      await interaction.editReply("⏳ 공모전 채널을 확인하고 한 번의 수집 결과를 재사용해 반영하고 있습니다. 일부 출처가 느리면 몇 분 걸릴 수 있습니다.");
      const result = await syncConfiguredContestFeedsForGuild(interaction.client, interaction.guild.id);
      if (result.channelCount === 0) {
        await interaction.editReply("이 서버에 설정된 공모전 채널이 없습니다. 먼저 `/contest setup` 또는 `/contest filter`를 실행해주세요.");
        return;
      }

      const failedCount = result.failures.length;
      const state = failedCount === 0 ? "✅ 재수집 완료" : "⚠️ 일부 채널 재수집 실패";
      await interaction.editReply(
        `${state}\n설정 채널 **${result.channelCount}개** 확인 · 새로 게시 **${result.postedCount}개** · 실패 **${failedCount}개**\n` +
        "현재 수집 가능한 진행 중 공고를 다시 확인했습니다. 이미 등록된 카드는 중복 게시하지 않습니다. 지난 공고와 게임·음악 분야는 포함하지 않습니다." +
        (failedCount > 0 ? "\n오류 종류: " + result.failures.map((failure) => `\`${failure}\``).join(", ") : ""),
      );
    } catch {
      await interaction.editReply("❌ 공모전 재수집을 시작하지 못했습니다. 오류 상세는 비밀값을 제외한 서버 로그를 확인해주세요.");
    } finally {
      syncingContestGuilds.delete(interaction.guild.id);
    }
    return;
  }

  if (subcommand === "prep-plan") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const reply = await loadPreparationPreview({
        opportunityId: interaction.options.getString("opportunity", true),
        revision: interaction.options.getInteger("revision", true),
        deadlineId: interaction.options.getString("deadline", true),
        stages: interaction.options.getString("stages", true),
        bufferMinutes: interaction.options.getInteger("buffer") ?? 0,
      });
      await interaction.editReply(reply);
    } catch (error) {
      const content = error instanceof Error ? error.message : "준비 일정을 불러올 수 없어요.";
      await interaction.editReply({ content, allowedMentions: { parse: [] } });
    }
    return;
  }

  if (subcommand === "my-votes") {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const votes = uniqueUserVotes(await listContestVotesByUser(interaction.guild.id, interaction.user.id));
      if (votes.length === 0) {
        await interaction.editReply("아직 투표한 공모전이 없습니다.");
        return;
      }

      await interaction.editReply({
        content: `내가 투표한 공모전은 **${votes.length}개**입니다.`,
        embeds: myVotesEmbeds(votes),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 투표한 공모전 조회 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand === "repost") {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const all = interaction.options.getBoolean("all", true);
      if (!all) {
        await interaction.editReply("전체 재게시를 실행하려면 `all`을 `True`로 선택해주세요.");
        return;
      }

      const result = await repostAllContests(interaction.client, interaction.guild.id);
      await interaction.editReply(
        `✅ 현재 진행 중인 IT 공모전 **${result.contestCount}개**를 다시 확인했습니다.\n` +
        `설정된 공모전 채널 **${result.channelCount}개**에 총 **${result.postedCount}건**을 다시 게시했습니다.\n` +
        "참가대상별 채널에는 각 채널 조건에 맞는 공모전만 게시됩니다.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 공모전 전체 재게시 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand !== "filter") {
    await handleLegacyContestCommand(interaction);
    return;
  }

  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  await interaction.deferReply();

  try {
    const filter = parseAudienceFilter(interaction.options.getString("target", true));
    const { state, created } = await createContestAudienceFeed(interaction.guild, filter);
    const added = await syncContestAudienceFeed(interaction.client, state);
    const label = contestAudienceFilterLabel(filter);

    await interaction.editReply(
      `${created ? "✅" : "ℹ️"} **${label}** 대상 공모전 전용 채널을 ${created ? "만들었습니다" : "이미 사용 중입니다"}.\n` +
      `<#${state.channelId}>에 조건에 맞는 현재 진행 중 IT 공모전을 가져왔습니다. 새로 게시한 공모전: **${added}개**\n` +
      "이후 **1시간마다** 같은 참가대상 조건으로 새 공모전을 확인합니다. 기존 공모전 채널의 필터 설정은 변경하지 않습니다.",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ 참가대상별 공모전 채널 생성 실패\n\`${message}\``);
  }
}
