import {
  ButtonInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder,
  TextChannel,
} from "discord.js";
import { createHash, randomUUID } from "node:crypto";
import {
  contestAudienceFilterLabel,
  contestInfoEmbed,
  contestVoteComponents,
  contestVoteEmbed,
  createContestFeed,
  findContestFeed,
  getEligibleHumans,
  majorityOf,
  repostContest,
  setContestAudienceFilter,
  syncContestFeed,
  type ContestAudienceFilter,
} from "../services/contest-feed.js";
import {
  findContestVote,
  listContestVotesByUser,
  updateContestVote,
  type ContestVote,
} from "../services/contest-votes.js";
import { ChatGPTPlanClient, ChatGPTPlanError } from "../services/chatgpt-plan.js";
import { executeContestPlanning } from "../services/contest-planning.js";
import { SQLiteProjectWorkflowStore } from "../services/project-workflow.js";
import { projectWorkflowCard } from "../services/project-workflow-discord-controls.js";
import { DiscordGuildProjectWorkflowPort, provisionProjectWorkflowSpace } from "../services/project-workflow-discord.js";

export const contestCommand = new SlashCommandBuilder()
  .setName("contest")
  .setDescription("IT 공모전 자동 수집 공간을 관리합니다.")
  .addSubcommand((subcommand) => subcommand
    .setName("setup")
    .setDescription("공모전 카테고리와 자동 수집 채널을 생성합니다."))
  .addSubcommand((subcommand) => subcommand
    .setName("filter")
    .setDescription("참가대상 기준으로 새 공모전을 필터링합니다.")
    .addStringOption((option) => option
      .setName("target")
      .setDescription("공모전에 참가할 사람의 대상")
      .setRequired(true)
      .addChoices(
        { name: "전체 (필터 없음)", value: "all" },
        { name: "고등학생", value: "high-school" },
        { name: "대학생", value: "university" },
      )))
  .addSubcommand((subcommand) => subcommand
    .setName("repost")
    .setDescription("테스트용으로 이미 게시한 공모전을 다시 올립니다.")
    .addStringOption((option) => option
      .setName("name")
      .setDescription("다시 올릴 공모전 이름 또는 이름 일부")
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName("my-votes")
    .setDescription("내가 투표한 공모전 목록을 확인합니다."));

const processingVotes = new Set<string>();
const processingPlans = new Set<string>();

function voterMentions(voterIds: string[]): string {
  if (voterIds.length === 0) return "아직 투표한 사람이 없습니다.";
  return voterIds.map((id) => `<@${id}>`).join(" ");
}

function escapeMarkdownLinkText(value: string): string {
  return value.replace(/([\\[\]])/g, "\\$1");
}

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
    const period = vote.period ? ` · ${vote.period}` : "";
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

function prepCategoryName(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return `🏆 ${clean} 준비`.slice(0, 100);
}

async function createPrepRoom(source: TextChannel, vote: ContestVote) {
  const permissionOverwrites = source.permissionOverwrites.cache.map((overwrite) => ({
    id: overwrite.id,
    type: overwrite.type,
    allow: overwrite.allow.bitfield,
    deny: overwrite.deny.bitfield,
  }));

  const category = await source.guild.channels.create({
    name: prepCategoryName(vote.title),
    type: ChannelType.GuildCategory,
    permissionOverwrites,
  });
  const createdChannelIds: string[] = [];

  try {
    const info = await source.guild.channels.create({
      name: "📋・공모전-정보",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(info.id);

    const infoMessage = await info.send({ embeds: [contestInfoEmbed(vote)] });
    await infoMessage.pin();

    const idea = await source.guild.channels.create({
      name: "💡・아이디어",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(idea.id);

    const discussion = await source.guild.channels.create({
      name: "💬・토론",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(discussion.id);

    const personal = await source.guild.channels.create({
      name: "🔒・개인정보",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(personal.id);

    return {
      categoryId: category.id,
      infoChannelId: info.id,
      ideaChannelId: idea.id,
      discussionChannelId: discussion.id,
      personalChannelId: personal.id,
    };
  } catch (error) {
    for (const channelId of createdChannelIds.reverse()) {
      await source.guild.channels.delete(channelId, "공모전 준비방 생성 실패 롤백").catch(() => undefined);
    }
    await category.delete("공모전 준비방 생성 실패 롤백").catch(() => undefined);
    throw error;
  }
}

export async function handleContestCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "filter") {
    await interaction.deferReply();
    try {
      const filter = parseAudienceFilter(interaction.options.getString("target", true));
      const state = await setContestAudienceFilter(interaction.guild.id, filter);
      const added = await syncContestFeed(interaction.client, state);
      const label = contestAudienceFilterLabel(filter);

      await interaction.editReply(
        `✅ 공모전 참가대상 필터를 **${label}** 기준으로 설정했습니다.\n` +
        "**일반인 / 누구나 / 제한없음** 대상 공모전은 모든 필터에서 포함됩니다.\n" +
        `기존에 올라온 공모전은 삭제하지 않고, 앞으로 새로 수집되는 공모전에 적용됩니다.${added > 0 ? `\n조건에 맞는 미게시 공모전 **${added}개**를 바로 추가했습니다.` : ""}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 공모전 참가대상 필터 설정 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand === "my-votes") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const votes = uniqueUserVotes(await listContestVotesByUser(interaction.guild.id, interaction.user.id));
      if (votes.length === 0) {
        await interaction.editReply("아직 투표한 공모전이 없습니다.");
        return;
      }

      const embeds = myVotesEmbeds(votes);
      await interaction.editReply({
        content: `내가 투표한 공모전은 **${votes.length}개**입니다.`,
        embeds,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 투표한 공모전 조회 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand === "repost") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const name = interaction.options.getString("name", true).trim();
      const contest = await repostContest(interaction.client, interaction.guild.id, name);
      await interaction.editReply(`✅ **${contest.title}** 공모전을 중복 기록과 상관없이 다시 게시했습니다.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 공모전 재게시 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand !== "setup") return;

  await interaction.deferReply();

  try {
    const existing = await findContestFeed(interaction.guild.id);
    if (existing) {
      const filter = contestAudienceFilterLabel(existing.audienceFilter ?? "all");
      await interaction.editReply(`🏆 공모전 자동 수집 공간이 이미 설정되어 있습니다.\n<#${existing.channelId}>에서 새 공모전을 계속 확인합니다.\n현재 참가대상 필터: **${filter}**`);
      return;
    }

    const state = await createContestFeed(interaction.guild);
    const added = await syncContestFeed(interaction.client, state);

    await interaction.editReply(`✅ 공모전 자동 수집 공간을 만들었습니다.\n<#${state.channelId}>에 현재 진행 중인 IT 공모전 **${added}개**를 게시했고, 이후 **1시간마다** 새 공모전을 확인합니다.\n기본 참가대상 필터는 **전체**입니다.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ 공모전 자동 수집 설정에 실패했습니다.\n\`${message}\``);
  }
}

export async function handleContestVoteButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.customId.startsWith("contest_vote:")) return;

  const voteId = interaction.customId.split(":")[1];
  if (!voteId) return;

  if (processingVotes.has(voteId)) {
    await interaction.reply({ content: "다른 투표를 처리 중입니다. 잠시 후 다시 눌러주세요.", ephemeral: true });
    return;
  }

  processingVotes.add(voteId);
  await interaction.deferUpdate();

  try {
    const vote = await findContestVote(voteId);
    if (!vote || !interaction.guild || interaction.guildId !== vote.guildId) {
      await interaction.followUp({ content: "투표 정보를 찾을 수 없습니다.", ephemeral: true });
      return;
    }

    const channel = await interaction.guild.channels.fetch(vote.channelId).catch(() => null);
    if (!(channel instanceof TextChannel)) {
      await interaction.followUp({ content: "투표가 진행된 채널을 찾을 수 없습니다.", ephemeral: true });
      return;
    }

    let eligibleVoterIds = vote.eligibleVoterIds;
    let majority = vote.majority;

    if (!eligibleVoterIds || majority === undefined) {
      const eligibleHumans = await getEligibleHumans(channel);
      eligibleVoterIds = [...eligibleHumans.keys()];
      majority = majorityOf(eligibleVoterIds.length);

      const migrated = await updateContestVote(vote.id, {
        eligibleVoterIds,
        majority,
      });
      if (!migrated) throw new Error("기존 투표의 참여 기준을 저장하지 못했습니다.");
    }

    const contestLink = vote.homepage || vote.url;

    if (!eligibleVoterIds.includes(interaction.user.id)) {
      await interaction.followUp({ content: "이 투표의 참여 대상이 아닙니다.", ephemeral: true });
      return;
    }

    if (vote.finalized) {
      await interaction.message.edit({
        embeds: [contestVoteEmbed(vote, vote.voterIds.length, majority, true, vote.planningStatus)],
        components: contestVoteComponents(vote.id, contestLink, true, vote.planningStatus),
      });
      await interaction.followUp({ content: "이미 참여가 확정된 공모전입니다.", ephemeral: true });
      return;
    }

    if (vote.voterIds.includes(interaction.user.id)) {
      await interaction.followUp({
        content: `이미 투표했습니다. 현재 **${vote.voterIds.length}/${majority}명**이 투표했습니다.`,
        ephemeral: true,
      });
      return;
    }

    const voterIds = [...vote.voterIds, interaction.user.id];
    const reachedMajority = voterIds.length >= majority;
    let prepRoom: Awaited<ReturnType<typeof createPrepRoom>> | null = null;

    if (reachedMajority) {
      prepRoom = await createPrepRoom(channel, { ...vote, eligibleVoterIds, majority, voterIds });
    }

    const updated = await updateContestVote(vote.id, {
      eligibleVoterIds,
      majority,
      voterIds,
      finalized: reachedMajority,
      prepCategoryId: prepRoom?.categoryId,
    });
    if (!updated) throw new Error("투표 상태를 저장하지 못했습니다.");

    await interaction.message.edit({
      embeds: [contestVoteEmbed(updated, voterIds.length, majority, reachedMajority, updated.planningStatus)],
      components: contestVoteComponents(updated.id, updated.homepage || updated.url, reachedMajority, updated.planningStatus),
    });

    const voteMessageUrl = `https://discord.com/channels/${updated.guildId}/${updated.channelId}/${updated.messageId}`;
    await channel.send({
      content: `@everyone\n<@${interaction.user.id}> 님이 **[${escapeMarkdownLinkText(updated.title)}](${voteMessageUrl})** 공모전에 투표했습니다.`,
      allowedMentions: { parse: ["everyone"], users: [interaction.user.id] },
    });

    if (!reachedMajority || !prepRoom) return;

    await channel.send({
      embeds: [new EmbedBuilder()
        .setTitle("✅ 공모전 참여 확정")
        .setDescription(`**${updated.title}** 공모전이 과반수 투표로 확정되었습니다.\n\n투표한 사람: ${voterMentions(voterIds)}\n투표 결과: **${voterIds.length}/${eligibleVoterIds.length}명**`)
        .addFields(
          { name: "공모전 정보", value: `<#${prepRoom.infoChannelId}>`, inline: true },
          { name: "아이디어", value: `<#${prepRoom.ideaChannelId}>`, inline: true },
          { name: "토론", value: `<#${prepRoom.discussionChannelId}>`, inline: true },
          { name: "개인정보", value: `<#${prepRoom.personalChannelId}>`, inline: true },
        )
        .setURL(updated.homepage || updated.url)],
    });
  } catch (error) {
    console.error(`공모전 투표 처리 실패 (${voteId})`, error);
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.followUp({ content: `❌ 투표 처리에 실패했습니다.\n\`${message}\``, ephemeral: true }).catch(() => undefined);
  } finally {
    processingVotes.delete(voteId);
  }
}

export async function handleContestPlanButton(
  interaction: ButtonInteraction,
  deps?: { workflow: { store: SQLiteProjectWorkflowStore; enabled: boolean; isOwner: (userId: string) => boolean } },
): Promise<void> {
  if (!interaction.customId.startsWith("contest_plan:")) return;
  const voteId = interaction.customId.slice("contest_plan:".length);
  if (!voteId) return;
  if (processingPlans.has(voteId)) {
    await interaction.reply({ content: "이미 기획 요청을 처리 중입니다. 잠시 뒤 준비 공간을 확인해 주세요.", ephemeral: true });
    return;
  }

  processingPlans.add(voteId);
  await interaction.deferUpdate();
  try {
    const vote = await findContestVote(voteId);
    if (!vote || !interaction.guild || interaction.guildId !== vote.guildId
      || (interaction.message.id !== vote.messageId && interaction.message.id !== vote.deadlineReminderMessageId)) {
      await interaction.followUp({ content: "이 공고 카드의 기획 정보를 찾을 수 없습니다.", ephemeral: true });
      return;
    }
    if (vote.eligibleVoterIds && !vote.eligibleVoterIds.includes(interaction.user.id) && !deps?.workflow?.isOwner(interaction.user.id)) {
      await interaction.followUp({ content: "이 채널에서 공모전 기획을 시작할 수 있는 대상이 아닙니다.", ephemeral: true });
      return;
    }
    if (vote.planningStatus === "in_progress") {
      await interaction.followUp({ content: "이미 기획을 진행 중입니다. 준비 공간을 확인해 주세요.", ephemeral: true });
      return;
    }
    if (vote.planningStatus === "complete") {
      await interaction.followUp({ content: "이미 기획 초안이 기록되어 있습니다. 준비 공간을 확인해 주세요.", ephemeral: true });
      return;
    }

    const source = await interaction.guild.channels.fetch(vote.channelId).catch(() => null);
    if (!(source instanceof TextChannel)) {
      await interaction.followUp({ content: "공고 채널을 찾지 못해 기획을 시작하지 못했습니다.", ephemeral: true });
      return;
    }

    if (deps?.workflow && !deps.workflow.enabled) {
      await interaction.followUp({ content: "프로젝트 자동화가 켜져 있지만 오너 ID 또는 worker 설정이 없어 시작을 차단했습니다.", ephemeral: true });
      return;
    }
    if (deps?.workflow && !deps.workflow.isOwner(interaction.user.id)) {
      await interaction.followUp({ content: "기획 workflow는 등록된 창업자 계정만 시작할 수 있습니다.", ephemeral: true });
      return;
    }
    if (deps?.workflow?.enabled) {
      const content = JSON.stringify({
        title: vote.title, official_notice: vote.url, application_page: vote.homepage,
        field: vote.field, eligibility: vote.target, host: vote.host, sponsor: vote.sponsor,
        period: vote.period, deadline: vote.deadlineDate, status: vote.status,
        total_prize: vote.totalPrize, first_prize: vote.firstPrize, attachments: vote.attachments,
      }, null, 2);
      const sha256 = createHash("sha256").update(content).digest("hex");
      let workflow = deps.workflow.store.create({
        id: randomUUID(), idempotencyKey: `contest:${vote.guildId}:${vote.id}`,
        ownerId: interaction.user.id, guildId: vote.guildId, title: vote.title,
        source: { kind: "contest", ref: vote.homepage || vote.url, filename: `contest-${vote.id}.json`, sha256 },
      });
      workflow = deps.workflow.store.attachSourceContext(workflow.id, interaction.user.id, workflow.version, {
        filename: `contest-${vote.id}.json`, text: content, sha256,
      });
      const space = await provisionProjectWorkflowSpace({
        store: deps.workflow.store,
        port: new DiscordGuildProjectWorkflowPort(interaction.guild, source),
        workflowId: workflow.id,
        guildId: vote.guildId,
        actorId: interaction.user.id,
      });
      workflow = space.workflow;
      const overview = await interaction.guild.channels.fetch(space.channels.overview).catch(() => null);
      if (!(overview instanceof TextChannel)) throw new Error("workflow_overview_channel_unavailable");
      let card = workflow.controlMessageId ? await overview.messages.fetch(workflow.controlMessageId).catch(() => null) : null;
      if (!card) {
        card = await overview.send({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
        workflow = deps.workflow.store.setControlMessage(workflow.id, interaction.user.id, workflow.version, card.id);
      }
      await card.edit(projectWorkflowCard(workflow));
      await interaction.followUp({
        content: `✅ **${vote.title}** 프로젝트 작업공간을 열고 조사·이설/구인윤 검토를 시작했습니다.\n📁 ${space.categoryName}\n<#${space.channels.overview}>`,
        ephemeral: false,
        allowedMentions: { parse: [] },
      });
      return;
    }

    const outcome = await executeContestPlanning(vote, {
      actorId: interaction.user.id,
      save: async (updates) => {
        const updated = await updateContestVote(vote.id, updates);
        if (!updated) throw new Error("contest_record_update_failed");
      },
      ensureRoom: async () => {
        if (vote.prepCategoryId && vote.prepIdeaChannelId) {
          const idea = await interaction.guild!.channels.fetch(vote.prepIdeaChannelId).catch(() => null);
          if (idea instanceof TextChannel) return { categoryId: vote.prepCategoryId, ideaChannelId: idea.id };
        }
        if (vote.prepCategoryId) {
          const channels = await interaction.guild!.channels.fetch().catch(() => null);
          const idea = channels?.find((channel) => channel != null && channel.parentId === vote.prepCategoryId && channel.name.includes("아이디어"));
          if (idea instanceof TextChannel) return { categoryId: vote.prepCategoryId, ideaChannelId: idea.id };
        }
        const room = await createPrepRoom(source, vote);
        return { categoryId: room.categoryId, ideaChannelId: room.ideaChannelId };
      },
      generate: async (prompt) => {
        // This button belongs to the existing Iseol application, so use Iseol's separate GPT profile.
        const result = await new ChatGPTPlanClient().request({ name: "iseol", purpose: "plan", text: prompt });
        return { modelName: result.model.display_name, text: result.text };
      },
      publish: async (room, text) => {
        const idea = await interaction.guild!.channels.fetch(room.ideaChannelId).catch(() => null);
        if (!(idea instanceof TextChannel)) throw new Error("contest_idea_channel_unavailable");
        const chunks = splitContestPlanningText(text);
        const first = await idea.send({ content: chunks[0], allowedMentions: { parse: [] } });
        for (const chunk of chunks.slice(1, 8)) await idea.send({ content: chunk, allowedMentions: { parse: [] } });
        if (chunks.length > 8) await idea.send({ content: "응답이 길어 일부만 기록했습니다. 기획 범위를 나눠 이어서 요청해 주세요.", allowedMentions: { parse: [] } });
        return first.id;
      },
    });

    const finalVote = await findContestVote(vote.id);
    if (outcome.status === "complete") {
      await interaction.followUp({
        content: `✅ **${vote.title}** 기획 초안을 준비 공간에 기록했습니다.${finalVote?.prepIdeaChannelId ? `\n<#${finalVote.prepIdeaChannelId}>` : ""}`,
        ephemeral: false,
        allowedMentions: { parse: [] },
      });
    }
    const updated = finalVote;
    if (updated) await interaction.message.edit({
      embeds: [contestVoteEmbed(updated, updated.voterIds.length, updated.majority ?? 1, updated.finalized, updated.planningStatus)],
      components: contestVoteComponents(updated.id, updated.homepage || updated.url, updated.finalized, updated.planningStatus),
    });
  } catch (error) {
    console.error(`공모전 기획 처리 실패 (${voteId})`, error instanceof ChatGPTPlanError ? error.code : error instanceof Error ? error.name : "unknown");
    await interaction.followUp({ content: contestPlanningErrorMessage(error), ephemeral: true }).catch(() => undefined);
    const vote = await findContestVote(voteId).catch(() => null);
    if (vote) await interaction.message.edit({
      embeds: [contestVoteEmbed(vote, vote.voterIds.length, vote.majority ?? 1, vote.finalized, vote.planningStatus)],
      components: contestVoteComponents(vote.id, vote.homepage || vote.url, vote.finalized, vote.planningStatus),
    }).catch(() => undefined);
  } finally {
    processingPlans.delete(voteId);
  }
}

function splitContestPlanningText(value: string, max = 1800): string[] {
  const safe = value.replace(/@/gu, "@\u200b");
  const chunks: string[] = [];
  let rest = safe;
  while (rest.length > max && chunks.length < 8) {
    let boundary = rest.lastIndexOf("\n", max);
    if (boundary < max * 0.6) boundary = max;
    chunks.push(rest.slice(0, boundary));
    rest = rest.slice(boundary).trimStart();
  }
  if (rest) chunks.push(rest.slice(0, max));
  return chunks;
}

function contestPlanningErrorMessage(error: unknown): string {
  const code = error instanceof ChatGPTPlanError ? error.code : "";
  if (code === "signin_required") return "기획 요청을 보내지 못했습니다. 이설 서버에 별도 연결된 GPT 계정이 필요합니다. `/gpt connect profile:이설`로 연결해 주세요.";
  if (code === "response_http_429" || code === "usage_limit_exceeded") return "GPT 사용 한도에 도달했습니다. 잠시 뒤 다시 시도해 주세요.";
  if (code === "planning_brief_not_found" || code === "planning_brief_invalid") return "서버에서 기획-v4.1 기준 파일을 읽지 못했습니다. 서버의 ZIP 경로를 확인해 주세요.";
  return "공모전 기획 초안을 만들지 못했습니다. GPT 연결과 서버의 기획-v4.1 파일을 확인한 뒤 다시 시도해 주세요.";
}
